import { makeRng } from '@pixelcore/core/rng.js';
import {
  HELIPAD_COST,
  MAX_BASEMENTS,
  ROOM_CATALOG,
  ROOMS_PER_FLOOR,
  SKYBRIDGE_COST,
  canBuildRoomOnFloor,
  computeRoomSynergies,
  formatFloorLabel,
  getBasementUnlockCost,
  getElevatorUpgradeCost,
  getFloorUnlockCost,
  getRoomUpgradeCost,
  isPeakHour,
} from './catalog';
import { sfx } from './audio';
import { FALLBACK_NEIGHBORS, OnlineSkylineClient } from './online';
import { AccountManager, type PlayerAccount } from './settings';
import type {
  EmojiMood,
  GameEvent,
  GameState,
  MilestoneGoal,
  OnlinePlayerTower,
  RoomInstance,
  RoomKind,
  Tenant,
  TenantRole,
  WeatherKind,
} from './types';

export type VfxTrigger =
  | { type: 'build'; floor: number; slot: number }
  | { type: 'coin'; floor: number; slot: number }
  | { type: 'upgrade'; floor: number; slot: number }
  | { type: 'synergy'; floor: number; slot: number }
  | { type: 'levelup'; floor: number }
  | { type: 'fireworks'; floor: number }
  | { type: 'vip'; floor: number; normX: number }
  | { type: 'prestige'; floor: number };

const SAVE_PREFIX = 'penthouse_mall_acc_';

const NAMES = [
  'Lukas', 'Lena', 'Finn', 'Mia', 'Jonas', 'Clara', 'Felix', 'Hannah',
  'Paul', 'Emma', 'Moritz', 'Sophie', 'Emil', 'Frieda', 'Theo', 'Grete',
];

const SKIN_TONES = ['#fbd3b0', '#f1c27d', '#e0ac69', '#c68642', '#8d5524'];
const HAIR_COLORS = ['#1e293b', '#451a03', '#92400e', '#eab308', '#dc2626', '#7c3aed'];
const SHIRT_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#f8fafc'];
const PANTS_COLORS = ['#1e293b', '#334155', '#1d4ed8', '#3f3f46', '#44403c'];
const BAG_COLORS = ['#ec4899', '#38bdf8', '#facc15', '#4ade80', '#f97316'];

const CITY_NAMES = [
  'Berlin',
  'München',
  'Hamburg',
  'Köln',
  'Heidelberg',
  'Dresden',
];

const WEATHER_ORDER: WeatherKind[] = ['clear', 'rain', 'blossom', 'snow'];

export class TowerSimulation {
  public state: GameState;
  public onlineClient = new OnlineSkylineClient();
  public accountManager = new AccountManager();
  public visitingTower: OnlinePlayerTower | null = null;
  public visitState: GameState | null = null;
  private rng = makeRng(20261230);
  private vfxListeners: Array<(ev: VfxTrigger) => void> = [];
  private idCounter = 1;
  private eventCooldown = 34;
  private vipSpawnCooldown = 22;
  private saveTimer = 0;
  private syncTimer = 0;
  public offlineBanner: { seconds: number; earned: number } | null = null;

  constructor() {
    const active = this.accountManager.getActiveAccount();
    this.state = this.createInitialState(0, 0, active ?? undefined);
    if (active) {
      this.load();
    }
    this.recomputeMetrics();
    this.syncOnlineSkyline();
  }

  public getRenderState(): GameState {
    return this.visitState ?? this.state;
  }

  public switchAccount(account: PlayerAccount) {
    if (this.accountManager.getActiveAccount()) {
      this.save();
    }
    this.visitingTower = null;
    this.visitState = null;
    this.accountManager.selectAccount(account.id);
    this.state = this.createInitialState(0, 0, account);
    this.load();
    this.state.playerId = account.id;
    this.state.playerHandle = account.handle;
    this.state.towerName = account.towerName;
    this.recomputeMetrics();
    this.save();
    this.syncOnlineSkyline();
  }

  public resetCurrentTower() {
    const acc = this.accountManager.getActiveAccount();
    this.visitingTower = null;
    this.visitState = null;
    this.state = this.createInitialState(0, 0, acc ?? undefined);
    this.recomputeMetrics();
    this.save();
    this.publishToSkyline();
  }

  public visitPlayerTower(playerId: string): boolean {
    const target = this.state.onlineNeighbors.find((n) => n.playerId === playerId);
    if (!target) return false;
    this.visitingTower = target;
    const vs = this.createInitialState(0, 0);
    vs.playerId = target.playerId;
    vs.playerHandle = target.handle;
    vs.towerName = target.towerName;
    vs.cityName = target.cityName;
    vs.floorsUnlocked = Math.max(1, target.floors);
    vs.basementsUnlocked = Math.max(0, Math.min(MAX_BASEMENTS, target.basements));
    vs.towerStars = Math.max(1, Math.min(5, target.stars));
    vs.hasHelipad = target.hasHelipad;
    vs.subway.hasStation = target.hasSubway;
    vs.incomePerSec = target.incomePerSec;
    vs.timeOfDay = this.state.timeOfDay;
    vs.weather = this.state.weather;
    vs.onlineNeighbors = this.state.onlineNeighbors.filter((n) => n.playerId !== target.playerId);
    vs.rooms = target.rooms.map((r) =>
      this.makeRoom(
        r.floor,
        r.slot,
        (r.kind in ROOM_CATALOG ? r.kind : 'bakery') as RoomKind,
        Math.max(1, r.level || 1),
        1,
        1,
        100
      )
    );
    // Populate lively shoppers across the visited player's tower
    vs.tenants = [];
    for (const rm of vs.rooms) {
      const t = this.createTenant(rm.floor, 'shopper');
      t.x = (rm.slot + 0.45) / ROOMS_PER_FLOOR;
      t.targetX = (rm.slot + 0.65) / ROOMS_PER_FLOOR;
      t.targetFloor = rm.floor;
      t.targetSlot = rm.slot;
      vs.tenants.push(t);
    }
    for (let i = 0; i < 4; i++) {
      const sp = this.createTenant(0, i === 0 ? 'janitor' : 'shopper');
      sp.state = 'street_walk';
      sp.streetX = -80 + i * 130;
      sp.targetX = i === 0 ? 410 : 54;
      vs.tenants.push(sp);
    }
    this.visitState = vs;
    sfx.synergy();
    return true;
  }

  public leaveVisit() {
    this.visitingTower = null;
    this.visitState = null;
    sfx.click();
  }

  public onVfx(cb: (ev: VfxTrigger) => void) {
    this.vfxListeners.push(cb);
  }

  private emitVfx(ev: VfxTrigger) {
    for (const cb of this.vfxListeners) cb(ev);
  }

  private nextId(prefix: string): string {
    return `${prefix}_${this.idCounter++}`;
  }

  private makePlayerId(): string {
    return `arch_${Math.floor(100000 + Math.random() * 900000)}`;
  }

  public createInitialState(prestigeLevel = 0, prestigeStars = 0, account?: PlayerAccount): GameState {
    // Start SMALLEST: 1F ground floor only, 0 basements, 1 cozy starter Artisan Bakery + 2 open slots!
    const rooms: RoomInstance[] = [
      this.makeRoom(0, 0, 'bakery', 1, 1, 1),
    ];

    const startingCash = 280 + prestigeStars * 250;
    const cityName = account?.cityName || CITY_NAMES[prestigeLevel % CITY_NAMES.length];

    const state: GameState = {
      playerId: account?.id ?? this.makePlayerId(),
      playerHandle: account?.handle ?? '@baumeister',
      towerName: account?.towerName ?? 'KLEINES KAUFHAUS',
      cash: startingCash,
      totalEarned: startingCash,
      xp: 0,
      level: 1,
      nextLevelXp: 120,
      towerStars: 1,
      floorsUnlocked: 1,
      basementsUnlocked: 0,
      rooms,
      elevator: {
        level: 1,
        speed: 1.9,
        capacity: 4,
        cabs: [
          {
            id: 'cab_1',
            y: 0,
            targetFloor: 0,
            doorOpen: 0,
            dwellTimer: 0,
            direction: 0,
            express: false,
          },
        ],
        avgWaitSec: 0,
      },
      subway: {
        trainX: -1.4,
        phase: 'away',
        doorOpen: 0,
        ridersOnBoard: 3,
        timer: 5,
        passengersDelivered: 0,
        hasStation: false,
      },
      taxi: {
        x: -140,
        targetX: 28,
        phase: 'cruising',
        doorOpen: 0,
        timer: 3,
      },
      helicopter: {
        x: 240,
        y: 60,
        phase: 'away',
        timer: 14,
      },
      hasHelipad: false,
      hasSkyBridge: false,
      tutorialDone: false,
      tenants: [],
      popups: [],
      onlineNeighbors: [...FALLBACK_NEIGHBORS],
      applaudedIds: [],
      timeOfDay: 9.2,
      dayCount: 1,
      speedMult: 1,
      rushHourLabel: 'MORNING RUSH',
      feverMeter: 0,
      feverTimer: 0,
      powerProduced: 10,
      powerUsed: 3,
      brownout: false,
      avgHappiness: 90,
      incomePerSec: 0,
      commutersServed: 0,
      activeEvent: null,
      selectedSlot: null,
      muted: false,
      lastSavedAt: Date.now(),
      weather: 'clear',
      weatherTimer: 65,
      prestigeLevel,
      prestigeStars,
      cityName,
      vipsCollected: 0,
      claimedGoals: [],
    };

    for (let i = 0; i < 3; i++) {
      state.tenants.push(this.createTenant(0, i === 0 ? 'worker' : 'shopper'));
    }
    // Spawn lively outside street pedestrians, a plaza janitor, and 1 commuter hailing a German Taxi!
    for (let i = 0; i < 5; i++) {
      const streetPerson = this.createTenant(0, i === 0 ? 'janitor' : 'shopper');
      if (i === 1) {
        streetPerson.state = 'hailing_taxi';
        streetPerson.streetX = 22;
        streetPerson.targetX = 22;
        streetPerson.emoji = 'taxi';
        streetPerson.emojiTimer = 8;
        streetPerson.stateTimer = 8;
      } else {
        streetPerson.state = i === 0 ? 'street_chore' : 'street_walk';
        streetPerson.streetX = -110 + i * 110;
        streetPerson.targetX = i === 0 ? 415 : i === 3 ? 434 : 54;
        streetPerson.stateTimer = 3.5;
      }
      state.tenants.push(streetPerson);
    }
    // Spawn 2 initial metro commuters buying a ticket & riding the subway stairs!
    const commuter1 = this.createTenant(-3, 'shopper');
    commuter1.state = 'buying_ticket';
    commuter1.streetX = 362;
    commuter1.targetX = 362;
    commuter1.stateTimer = 2.4;
    commuter1.emoji = 'ticket';
    commuter1.emojiTimer = 2.4;
    state.tenants.push(commuter1);

    const commuter2 = this.createTenant(-3, 'shopper');
    commuter2.state = 'subway_stairs_down';
    commuter2.streetX = 434;
    commuter2.stairsProgress = 0.25;
    state.tenants.push(commuter2);

    return state;
  }

  public async syncOnlineSkyline() {
    const neighbors = await this.onlineClient.fetchSkyline(this.state.playerId);
    if (neighbors.length > 0) {
      this.state.onlineNeighbors = neighbors;
    }
  }

  public async publishToSkyline() {
    const neighbors = await this.onlineClient.publishTower(this.state);
    if (neighbors.length > 0) {
      this.state.onlineNeighbors = neighbors;
    }
    sfx.synergy();
    this.addPopup(0.5, this.state.floorsUnlocked - 0.3, `🌐 PUBLISHED TO ONLINE CITY!`, '#38bdf8', 1.15);
  }

  public async applaudNeighbor(targetId: string) {
    if (this.state.applaudedIds.includes(targetId)) return;
    this.state.applaudedIds.push(targetId);
    const local = this.state.onlineNeighbors.find((n) => n.playerId === targetId);
    if (local) local.applause++;

    const bonus = 120;
    this.state.cash += bonus;
    this.state.totalEarned += bonus;
    sfx.coin();
    this.addPopup(0.5, 1.5, `👏 SENT APPLAUSE +€${bonus}`, '#f472b6', 1.1);
    const updated = await this.onlineClient.applaudTower(targetId, this.state.playerId);
    if (updated && updated.length > 0) {
      this.state.onlineNeighbors = updated;
    }
    this.save();
  }

  public renameTower(towerName: string, handle: string) {
    const cleanName = towerName.trim().toUpperCase().slice(0, 18);
    const cleanHandle = handle.trim().slice(0, 16);
    if (cleanName) this.state.towerName = cleanName;
    if (cleanHandle) this.state.playerHandle = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`;
    this.save();
    this.publishToSkyline();
  }

  private makeRoom(
    floor: number,
    slot: number,
    kind: RoomKind,
    level = 1,
    staff = 0,
    buildProgress = 0,
    condition = 100
  ): RoomInstance {
    return {
      id: this.nextId('rm'),
      floor,
      slot,
      kind,
      level,
      staff,
      buildProgress,
      condition,
      pendingCash: 0,
      incomeTimer: 0,
      synergies: [],
      synergyTotal: 1,
      happiness: 88,
      pulsePhase: this.rng.range(0, Math.PI * 2),
    };
  }

  private createTenant(floor: number, role: TenantRole): Tenant {
    const isVip = role === 'vip';
    const x = this.rng.range(0.14, 0.84);
    return {
      id: this.nextId('ten'),
      name: isVip ? `VIP ${this.rng.pick(NAMES)}` : this.rng.pick(NAMES),
      role,
      floor,
      x,
      targetX: this.rng.range(0.12, 0.86),
      targetFloor: floor,
      state: 'walking',
      waitTimer: 0,
      stateTimer: this.rng.range(2, 5.2),
      facing: this.rng.chance(0.5) ? 1 : -1,
      walkCycle: this.rng.range(0, 10),
      skinColor: this.rng.pick(SKIN_TONES),
      hairColor: this.rng.pick(HAIR_COLORS),
      shirtColor: isVip ? '#fbbf24' : this.rng.pick(SHIRT_COLORS),
      pantsColor: isVip ? '#0f172a' : this.rng.pick(PANTS_COLORS),
      hatColor: isVip ? '#111827' : this.rng.chance(0.24) ? this.rng.pick(SHIRT_COLORS) : null,
      bagColor: role === 'shopper' && this.rng.chance(0.65) ? this.rng.pick(BAG_COLORS) : null,
      emoji: isVip ? 'star' : null,
      emojiTimer: isVip ? 4 : 0,
      vipLife: isVip ? 50 : undefined,
    };
  }

  public getRoomAt(floor: number, slot: number): RoomInstance | undefined {
    return this.state.rooms.find((r) => r.floor === floor && r.slot === slot);
  }

  public getActiveVip(): Tenant | undefined {
    return this.state.tenants.find((t) => t.role === 'vip');
  }

  public getPrestigeMultiplier(): number {
    return 1 + this.state.prestigeStars * 0.5;
  }

  public getWeatherMultiplier(kind: RoomKind): number {
    if (this.state.weather === 'rain' && (kind === 'cafe' || kind === 'ramen' || kind === 'bakery' || kind === 'subway')) return 1.2;
    if (this.state.weather === 'blossom' && (kind === 'zen' || kind === 'market' || kind === 'boutique' || kind === 'penthouse')) return 1.2;
    if (this.state.weather === 'snow' && (kind === 'cinema' || kind === 'nightclub' || kind === 'arcade' || kind === 'speakeasy')) return 1.2;
    return 1;
  }

  public getRushHourLabel(hour: number): string | null {
    if (hour >= 7 && hour < 10) return 'MORNING RUSH';
    if (hour >= 12 && hour < 14) return 'LUNCH WAVE';
    if (hour >= 17 && hour < 20) return 'EVENING RUSH';
    if (hour >= 21 || hour < 1) return 'NIGHTLIFE';
    return null;
  }

  public getRoomIncomePerSec(room: RoomInstance): number {
    if (room.buildProgress < 1) return 0;
    const def = ROOM_CATALOG[room.kind];
    const levelMult = 1 + (room.level - 1) * 0.72;
    const staffMult = 1 + room.staff * 0.45;
    const peakMult = isPeakHour(def, this.state.timeOfDay) ? def.peakMultiplier : 1;
    const happyMult = 0.65 + (room.happiness / 100) * 0.55;
    const wearMult = room.condition < 45 ? 0.72 : 1;
    const powerMult = this.state.brownout && def.powerDelta < 0 ? 0.45 : 1;
    const feverMult = this.state.feverTimer > 0 ? 3.0 : 1;
    const weatherMult = this.getWeatherMultiplier(room.kind);
    const prestigeMult = this.getPrestigeMultiplier();

    const hasParking = this.state.rooms.some((r) => r.kind === 'parking' && r.buildProgress >= 1);
    const hasSubway = this.state.subway.hasStation;
    const transitMult =
      (hasParking && (def.category === 'retail' || def.category === 'food' || def.category === 'office') ? 1.2 : 1) *
      (hasSubway && def.category !== 'utility' ? 1.2 : 1) *
      (this.state.hasSkyBridge ? 1.25 : 1);

    const eventMult =
      this.state.activeEvent &&
      (!this.state.activeEvent.category || this.state.activeEvent.category === def.category)
        ? this.state.activeEvent.multiplier
        : 1;

    return (
      def.baseIncome *
      levelMult *
      staffMult *
      room.synergyTotal *
      peakMult *
      happyMult *
      wearMult *
      powerMult *
      feverMult *
      weatherMult *
      transitMult *
      prestigeMult *
      eventMult
    );
  }

  public recomputeMetrics() {
    let produced = 10;
    let used = 0;

    for (const room of this.state.rooms) {
      room.synergies = computeRoomSynergies(room, this.state.rooms);
      room.synergyTotal = Math.max(
        0.55,
        1 + room.synergies.reduce((acc, s) => acc + s.multiplier, 0)
      );

      const def = ROOM_CATALOG[room.kind];
      if (room.buildProgress >= 1) {
        if (def.powerDelta > 0) {
          produced += Math.round(def.powerDelta * (1 + (room.level - 1) * 0.35));
        } else {
          used += Math.abs(def.powerDelta);
        }
      }
    }

    this.state.powerProduced = produced;
    this.state.powerUsed = used;
    this.state.brownout = used > produced;
    this.state.subway.hasStation = this.state.rooms.some(
      (r) => r.kind === 'subway' && r.buildProgress >= 1
    );

    let totalHappy = 0;
    let builtCount = 0;
    let totalIncome = 0;

    const elevBonus = Math.min(20, (this.state.elevator.level - 1) * 5);
    const queuePenalty = Math.min(18, Math.max(0, Math.round((this.state.elevator.avgWaitSec - 5) * 2)));
    const hasGym = this.state.rooms.some((r) => r.kind === 'gym' && r.buildProgress >= 1);
    const hasZen = this.state.rooms.some((r) => r.kind === 'zen' && r.buildProgress >= 1);
    const hasMaint = this.state.rooms.some((r) => r.kind === 'maintenance' && r.buildProgress >= 1);

    for (const room of this.state.rooms) {
      if (room.buildProgress < 1) continue;
      builtCount++;
      const posSyn = room.synergies.filter((s) => s.multiplier > 0).length;
      const negSyn = room.synergies.filter((s) => s.multiplier < 0).length;
      let h = 75 + posSyn * 7 - negSyn * 12 + elevBonus - queuePenalty + room.staff * 3;
      if (hasGym) h += 5;
      if (hasZen) h += 6;
      if (hasMaint) h += 6;
      if (room.condition < 45) h -= 14;
      if (this.state.weather === 'blossom') h += 4;
      if (this.state.brownout) h -= 28;
      room.happiness = Math.max(20, Math.min(100, Math.round(h)));
      totalHappy += room.happiness;
      totalIncome += this.getRoomIncomePerSec(room);
    }

    this.state.avgHappiness = builtCount > 0 ? Math.round(totalHappy / builtCount) : 88;
    this.state.incomePerSec = totalIncome;
    this.state.rushHourLabel = this.getRushHourLabel(this.state.timeOfDay);

    const prevStars = this.state.towerStars;
    let stars = 1;
    if (builtCount >= 5 || this.state.floorsUnlocked >= 4 || this.state.basementsUnlocked >= 2) stars = 2;
    if (builtCount >= 8 && (this.state.subway.hasStation || this.state.basementsUnlocked >= 2)) stars = 3;
    if (builtCount >= 12 && this.state.floorsUnlocked >= 6 && (this.state.subway.hasStation || this.state.hasHelipad)) stars = 4;
    if (builtCount >= 16 && this.state.floorsUnlocked >= 8 && (this.state.hasHelipad || this.state.hasSkyBridge)) stars = 5;

    this.state.towerStars = Math.max(prevStars, stars);
    if (this.state.towerStars > prevStars) {
      sfx.levelUp();
      this.emitVfx({ type: 'fireworks', floor: this.state.floorsUnlocked - 1 });
      this.addPopup(0.5, this.state.floorsUnlocked - 0.3, `★ MALL RATING ${this.state.towerStars}★!`, '#fde047', 1.35);
    }

    const desiredRegular = Math.min(44, Math.max(8, builtCount * 2 + (this.state.subway.hasStation ? 6 : 2)));
    const vips = this.state.tenants.filter((t) => t.role === 'vip');
    const regulars = this.state.tenants.filter((t) => t.role !== 'vip');
    const builtRoomsList = this.state.rooms.filter((r) => r.buildProgress >= 1);
    while (regulars.length < desiredRegular) {
      const targetRm = builtRoomsList.length > 0 ? this.rng.pick(builtRoomsList) : null;
      const f = targetRm ? targetRm.floor : 0;
      const role: TenantRole = this.rng.chance(0.3) ? 'worker' : 'shopper';
      const ten = this.createTenant(f, role);
      if (targetRm) {
        ten.x = (targetRm.slot + this.rng.range(0.2, 0.72)) / ROOMS_PER_FLOOR;
        ten.targetX = (targetRm.slot + this.rng.range(0.2, 0.72)) / ROOMS_PER_FLOOR;
        ten.targetSlot = targetRm.slot;
      }
      regulars.push(ten);
    }
    regulars.length = Math.min(regulars.length, desiredRegular);
    this.state.tenants = [...regulars, ...vips];
  }

  public getActiveGoal(): MilestoneGoal | null {
    const builtRooms = this.state.rooms.filter((r) => r.buildProgress >= 1);
    const hasBoutique = builtRooms.some((r) => r.kind === 'boutique');
    const hasParking = builtRooms.some((r) => r.kind === 'parking');

    const defs = [
      {
        id: 'goal_boutique',
        label: 'Open a Fashion Boutique',
        progress: hasBoutique ? 1 : 0,
        target: 1,
        rewardCash: 320,
        rewardXp: 55,
      },
      {
        id: 'goal_parking',
        label: 'Build B1 Valet Parking',
        progress: hasParking ? 1 : 0,
        target: 1,
        rewardCash: 420,
        rewardXp: 75,
      },
      {
        id: 'goal_dig_b3',
        label: 'Dig down to B3 Subway',
        progress: this.state.basementsUnlocked,
        target: 3,
        rewardCash: 850,
        rewardXp: 120,
      },
      {
        id: 'goal_build_subway',
        label: 'Open B3 Subway Station',
        progress: this.state.subway.hasStation ? 1 : 0,
        target: 1,
        rewardCash: 1400,
        rewardXp: 180,
      },
      {
        id: 'goal_express_elev',
        label: 'Unlock Lv.3 Express Elevator',
        progress: this.state.elevator.level,
        target: 3,
        rewardCash: 1800,
        rewardXp: 220,
      },
      {
        id: 'goal_helipad',
        label: 'Build Rooftop Helipad',
        progress: this.state.hasHelipad ? 1 : 0,
        target: 1,
        rewardCash: 2800,
        rewardXp: 350,
      },
    ];

    for (const d of defs) {
      if (!this.state.claimedGoals.includes(d.id)) {
        return { ...d, claimed: false };
      }
    }
    return null;
  }

  public claimGoal(id: string): boolean {
    const goal = this.getActiveGoal();
    if (!goal || goal.id !== id || goal.progress < goal.target) return false;
    this.state.claimedGoals.push(id);
    this.state.cash += goal.rewardCash;
    this.state.totalEarned += goal.rewardCash;
    this.addXp(goal.rewardXp);
    this.addFever(20);
    sfx.levelUp();
    this.emitVfx({ type: 'levelup', floor: Math.max(1, this.state.floorsUnlocked - 1) });
    this.addPopup(0.5, this.state.floorsUnlocked - 0.5, `GOAL! +€${goal.rewardCash}`, '#4ade80', 1.25);
    this.save();
    return true;
  }

  public canPrestige(): boolean {
    return this.state.towerStars >= 5 || this.state.floorsUnlocked >= 8;
  }

  public getPendingPrestigeStars(): number {
    if (!this.canPrestige()) return 0;
    const floorStars = Math.max(1, Math.floor((this.state.floorsUnlocked - 4) / 2));
    const transitBonus =
      (this.state.subway.hasStation ? 1 : 0) +
      (this.state.hasHelipad ? 1 : 0) +
      (this.state.hasSkyBridge ? 1 : 0);
    return Math.max(1, floorStars + transitBonus);
  }

  public prestigeToNewCity(): boolean {
    if (!this.canPrestige()) return false;
    const earnedStars = this.getPendingPrestigeStars();
    const nextLevel = this.state.prestigeLevel + 1;
    const nextStars = this.state.prestigeStars + earnedStars;
    const wasMuted = this.state.muted;
    const savedId = this.state.playerId;
    const savedHandle = this.state.playerHandle;
    const savedName = this.state.towerName;

    this.state = this.createInitialState(nextLevel, nextStars);
    this.state.playerId = savedId;
    this.state.playerHandle = savedHandle;
    this.state.towerName = savedName;
    this.state.muted = wasMuted;
    sfx.muted = wasMuted;
    this.recomputeMetrics();
    sfx.levelUp();
    this.emitVfx({ type: 'prestige', floor: 2 });
    this.addPopup(0.5, 2.2, `NEW CITY: ${this.state.cityName.toUpperCase()}!`, '#fde047', 1.35);
    this.save();
    this.publishToSkyline();
    return true;
  }

  public collectVip(tenantId: string): number {
    const idx = this.state.tenants.findIndex((t) => t.id === tenantId && t.role === 'vip');
    if (idx === -1) return 0;
    const vip = this.state.tenants[idx];
    this.state.tenants.splice(idx, 1);

    const baseReward = Math.max(180, Math.round(this.state.incomePerSec * 14));
    const bonus = Math.round(baseReward * this.rng.range(0.9, 1.35));
    this.state.cash += bonus;
    this.state.totalEarned += bonus;
    this.state.vipsCollected++;
    this.addXp(Math.max(25, Math.round(bonus * 0.1)));
    this.addFever(30);
    sfx.upgrade();
    this.emitVfx({ type: 'vip', floor: vip.floor, normX: vip.x });
    this.addPopup(vip.x, vip.floor + 0.85, `VIP CRATE +€${bonus}!`, '#fde047', 1.25);
    this.vipSpawnCooldown = this.rng.range(26, 42);
    this.save();
    return bonus;
  }

  public cycleWeather() {
    const idx = WEATHER_ORDER.indexOf(this.state.weather);
    this.state.weather = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    this.state.weatherTimer = 65;
    sfx.click();
    this.recomputeMetrics();
  }

  public addXp(amount: number) {
    this.state.xp += amount;
    while (this.state.xp >= this.state.nextLevelXp) {
      this.state.xp -= this.state.nextLevelXp;
      this.state.level++;
      this.state.nextLevelXp = Math.round(this.state.nextLevelXp * 1.55);
      const reward = this.state.level * 180;
      this.state.cash += reward;
      this.state.totalEarned += reward;
      sfx.levelUp();
      this.emitVfx({ type: 'levelup', floor: Math.max(1, this.state.floorsUnlocked - 1) });
      this.addPopup(0.5, this.state.floorsUnlocked - 0.4, `LEVEL ${this.state.level}! +€${reward}`, '#fde047', 1.35);
    }
  }

  public addPopup(normX: number, floorFloat: number, text: string, color = '#fde047', scale = 1) {
    this.state.popups.push({
      id: this.nextId('pop'),
      x: normX,
      y: floorFloat,
      vy: 0.48,
      text,
      color,
      life: 0,
      maxLife: 1.45,
      scale,
    });
    if (this.state.popups.length > 42) this.state.popups.shift();
  }

  public buildRoom(floor: number, slot: number, kind: RoomKind): boolean {
    if (
      floor < -this.state.basementsUnlocked ||
      floor >= this.state.floorsUnlocked ||
      slot < 0 ||
      slot >= ROOMS_PER_FLOOR
    ) {
      return false;
    }
    if (this.getRoomAt(floor, slot)) return false;

    const def = ROOM_CATALOG[kind];
    if (!canBuildRoomOnFloor(def, floor) || this.state.towerStars < def.unlockStars || this.state.cash < def.cost) {
      sfx.error();
      return false;
    }

    this.state.cash -= def.cost;
    const room = this.makeRoom(floor, slot, kind, 1, 0, 0, 100);
    this.state.rooms.push(room);
    this.state.selectedSlot = { floor, slot };
    this.addFever(12);
    sfx.buildStart();
    this.emitVfx({ type: 'build', floor, slot });
    this.addPopup((slot + 0.5) / ROOMS_PER_FLOOR, floor + 0.5, `-€${def.cost}`, '#fca5a5', 0.95);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public repairRoom(floor: number, slot: number): boolean {
    const room = this.getRoomAt(floor, slot);
    if (!room || room.buildProgress < 1 || room.condition >= 98) return false;
    const cost = Math.max(25, Math.round((100 - room.condition) * 1.4));
    if (this.state.cash < cost) {
      sfx.error();
      return false;
    }
    this.state.cash -= cost;
    room.condition = 100;
    sfx.hire();
    this.emitVfx({ type: 'upgrade', floor, slot });
    this.addPopup((slot + 0.5) / ROOMS_PER_FLOOR, floor + 0.6, `REPAIRED!`, '#4ade80', 1.0);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public upgradeRoom(floor: number, slot: number): boolean {
    const room = this.getRoomAt(floor, slot);
    if (!room || room.buildProgress < 1 || room.level >= 5) return false;
    const cost = getRoomUpgradeCost(room);
    if (this.state.cash < cost) {
      sfx.error();
      return false;
    }
    this.state.cash -= cost;
    room.level++;
    room.condition = 100;
    this.addXp(25 * room.level);
    this.addFever(14);
    sfx.upgrade();
    this.emitVfx({ type: 'upgrade', floor, slot });
    this.addPopup((slot + 0.5) / ROOMS_PER_FLOOR, floor + 0.6, `LV.${room.level}!`, '#38bdf8', 1.15);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public hireStaff(floor: number, slot: number): boolean {
    const room = this.getRoomAt(floor, slot);
    if (!room || room.buildProgress < 1) return false;
    const def = ROOM_CATALOG[room.kind];
    if (room.staff >= def.maxStaff) return false;
    const cost = Math.round(def.staffCost * (1 + room.staff * 0.55));
    if (this.state.cash < cost) {
      sfx.error();
      return false;
    }
    this.state.cash -= cost;
    room.staff++;
    this.state.tenants.push(this.createTenant(floor, 'worker'));
    this.addXp(18);
    this.addFever(10);
    sfx.hire();
    this.emitVfx({ type: 'coin', floor, slot });
    this.addPopup((slot + 0.5) / ROOMS_PER_FLOOR, floor + 0.6, `+1 STAFF!`, '#4ade80', 1.05);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public demolishRoom(floor: number, slot: number): boolean {
    const idx = this.state.rooms.findIndex((r) => r.floor === floor && r.slot === slot);
    if (idx === -1) return false;
    const room = this.state.rooms[idx];
    const refund = Math.round(ROOM_CATALOG[room.kind].cost * 0.5);
    this.state.rooms.splice(idx, 1);
    this.state.cash += refund;
    sfx.buildStart();
    this.emitVfx({ type: 'build', floor, slot });
    this.addPopup((slot + 0.5) / ROOMS_PER_FLOOR, floor + 0.5, `+€${refund}`, '#fde047', 1.0);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public unlockNewFloor(): boolean {
    const cost = getFloorUnlockCost(this.state.floorsUnlocked);
    if (this.state.cash < cost) {
      sfx.error();
      return false;
    }
    this.state.cash -= cost;
    this.state.floorsUnlocked++;
    this.addXp(55);
    this.addFever(22);
    sfx.upgrade();
    this.emitVfx({ type: 'build', floor: this.state.floorsUnlocked - 1, slot: 1 });
    this.addPopup(0.5, this.state.floorsUnlocked - 0.3, `FLOOR ${this.state.floorsUnlocked} OPEN!`, '#fde047', 1.25);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public digBasement(): boolean {
    if (this.state.basementsUnlocked >= MAX_BASEMENTS) return false;
    const cost = getBasementUnlockCost(this.state.basementsUnlocked);
    if (this.state.cash < cost) {
      sfx.error();
      return false;
    }
    this.state.cash -= cost;
    this.state.basementsUnlocked++;
    const newFloor = -this.state.basementsUnlocked;
    this.addXp(65);
    this.addFever(20);
    sfx.upgrade();
    this.emitVfx({ type: 'build', floor: newFloor, slot: 1 });
    this.addPopup(0.5, newFloor + 0.5, `${formatFloorLabel(newFloor)} EXCAVATED!`, '#fb923c', 1.25);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public buildHelipad(): boolean {
    if (this.state.hasHelipad || this.state.cash < HELIPAD_COST) {
      sfx.error();
      return false;
    }
    this.state.cash -= HELIPAD_COST;
    this.state.hasHelipad = true;
    this.state.helicopter.timer = 4;
    this.addXp(140);
    this.addFever(30);
    sfx.levelUp();
    this.emitVfx({ type: 'fireworks', floor: this.state.floorsUnlocked - 1 });
    this.addPopup(0.5, this.state.floorsUnlocked + 0.2, `HELIPAD OPEN!`, '#38bdf8', 1.3);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public buildSkyBridge(): boolean {
    if (this.state.hasSkyBridge || this.state.floorsUnlocked < 4 || this.state.cash < SKYBRIDGE_COST) {
      sfx.error();
      return false;
    }
    this.state.cash -= SKYBRIDGE_COST;
    this.state.hasSkyBridge = true;
    this.addXp(180);
    this.addFever(35);
    sfx.levelUp();
    this.emitVfx({ type: 'fireworks', floor: 3 });
    this.addPopup(0.75, 3.6, `SKY-BRIDGE +25% RENT!`, '#a7f3d0', 1.3);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public upgradeElevator(): boolean {
    if (this.state.elevator.level >= 5) return false;
    const cost = getElevatorUpgradeCost(this.state.elevator.level);
    if (this.state.cash < cost) {
      sfx.error();
      return false;
    }
    this.state.cash -= cost;
    this.state.elevator.level++;
    this.state.elevator.speed = 1.9 + (this.state.elevator.level - 1) * 0.95;
    this.state.elevator.capacity = 4 + (this.state.elevator.level - 1) * 2;

    if (this.state.elevator.level >= 3 && this.state.elevator.cabs.length < 2) {
      this.state.elevator.cabs.push({
        id: 'cab_express',
        y: Math.max(0, this.state.floorsUnlocked - 1),
        targetFloor: 0,
        doorOpen: 0,
        dwellTimer: 0,
        direction: 0,
        express: true,
      });
      this.addPopup(0.95, 1.5, `EXPRESS CAB UNLOCKED!`, '#f472b6', 1.2);
    }

    this.addXp(35);
    sfx.upgrade();
    this.emitVfx({ type: 'upgrade', floor: Math.round(this.state.elevator.cabs[0].y), slot: 2 });
    this.addPopup(0.95, this.state.elevator.cabs[0].y + 0.5, `ELEVATOR LV.${this.state.elevator.level}!`, '#38bdf8', 1.15);
    this.recomputeMetrics();
    this.save();
    return true;
  }

  public collectRoomCash(floor: number, slot: number): number {
    const room = this.getRoomAt(floor, slot);
    if (!room || room.buildProgress < 1) return 0;

    const tapTip = Math.max(4, Math.round(this.getRoomIncomePerSec(room) * 0.55));
    const collected = Math.round(room.pendingCash) + tapTip;
    room.pendingCash = 0;

    this.state.cash += collected;
    this.state.totalEarned += collected;
    this.addXp(Math.max(1, Math.round(collected * 0.06)));
    this.addFever(8);
    sfx.coin();
    this.emitVfx({ type: 'coin', floor, slot });
    this.addPopup((slot + 0.5) / ROOMS_PER_FLOOR, floor + 0.65, `+€${collected}`, '#fde047', 1.05);
    return collected;
  }

  public collectAllCash(): number {
    let total = 0;
    for (const room of this.state.rooms) {
      if (room.buildProgress >= 1 && room.pendingCash >= 1) {
        const amt = Math.floor(room.pendingCash);
        room.pendingCash -= amt;
        total += amt;
        this.emitVfx({ type: 'coin', floor: room.floor, slot: room.slot });
      }
    }
    if (total > 0) {
      this.state.cash += total;
      this.state.totalEarned += total;
      this.addXp(Math.max(2, Math.round(total * 0.05)));
      this.addFever(15);
      sfx.coin();
      this.addPopup(0.5, Math.max(1, this.state.floorsUnlocked - 1), `COLLECTED +€${total}!`, '#fde047', 1.25);
    }
    return total;
  }

  public addFever(amount: number) {
    if (this.state.feverTimer > 0) return;
    this.state.feverMeter = Math.min(100, this.state.feverMeter + amount);
    if (this.state.feverMeter >= 100) {
      this.state.feverMeter = 0;
      this.state.feverTimer = 18;
      sfx.levelUp();
      this.emitVfx({ type: 'fireworks', floor: Math.max(1, this.state.floorsUnlocked - 1) });
      this.addPopup(0.5, this.state.floorsUnlocked - 0.5, `RUSH FEVER x3!`, '#f472b6', 1.35);
      this.recomputeMetrics();
    }
  }

  public toggleSpeed() {
    const next: Record<1 | 2 | 4, 1 | 2 | 4> = { 1: 2, 2: 4, 4: 1 };
    this.state.speedMult = next[this.state.speedMult];
    sfx.click();
  }

  public toggleMute() {
    this.state.muted = !this.state.muted;
    sfx.muted = this.state.muted;
  }

  public step(rawDt: number) {
    const dt = Math.min(rawDt, 0.08) * this.state.speedMult;

    const prevHour = Math.floor(this.state.timeOfDay);
    this.state.timeOfDay += dt * 0.25;
    if (this.state.timeOfDay >= 24) {
      this.state.timeOfDay -= 24;
      this.state.dayCount++;
    }
    if (Math.floor(this.state.timeOfDay) !== prevHour) {
      this.recomputeMetrics();
    }

    this.state.weatherTimer -= rawDt;
    if (this.state.weatherTimer <= 0) {
      this.state.weather = this.rng.pick(WEATHER_ORDER);
      this.state.weatherTimer = this.rng.range(55, 90);
      this.recomputeMetrics();
    }

    if (this.state.feverTimer > 0) {
      this.state.feverTimer = Math.max(0, this.state.feverTimer - rawDt);
      if (this.state.feverTimer === 0) this.recomputeMetrics();
    } else {
      this.state.feverMeter = Math.max(0, this.state.feverMeter - rawDt * 1.3);
    }

    if (this.state.activeEvent) {
      this.state.activeEvent.timeLeft -= rawDt;
      if (this.state.activeEvent.timeLeft <= 0) {
        this.state.activeEvent = null;
        this.recomputeMetrics();
      }
    } else {
      this.eventCooldown -= rawDt;
      if (this.eventCooldown <= 0 && this.state.rooms.length >= 3) {
        this.triggerRandomEvent();
        this.eventCooldown = this.rng.range(45, 75);
      }
    }

    if (!this.getActiveVip()) {
      this.vipSpawnCooldown -= rawDt;
      if (this.vipSpawnCooldown <= 0) {
        const floor = this.rng.int(0, Math.max(0, this.state.floorsUnlocked - 1));
        this.state.tenants.push(this.createTenant(floor, 'vip'));
        sfx.synergy();
        this.addPopup(0.5, floor + 0.8, `★ VIP ON ${formatFloorLabel(floor)}!`, '#fde047', 1.1);
        this.vipSpawnCooldown = this.state.hasHelipad ? this.rng.range(20, 32) : this.rng.range(32, 50);
      }
    }

    const hasMaint = this.state.rooms.some((r) => r.kind === 'maintenance' && r.buildProgress >= 1);
    let needsRecompute = false;

    for (const room of this.state.rooms) {
      room.pulsePhase += dt * 3.2;

      if (room.buildProgress < 1) {
        room.buildProgress = Math.min(1, room.buildProgress + dt * 0.72);
        if (room.buildProgress >= 1) {
          needsRecompute = true;
          sfx.buildFinish();
          this.addXp(30);
          this.emitVfx({ type: 'build', floor: room.floor, slot: room.slot });
          const syn = computeRoomSynergies(room, this.state.rooms);
          if (syn.length > 0) {
            const pos = syn.find((s) => s.multiplier > 0);
            const neg = syn.find((s) => s.multiplier < 0);
            if (pos) {
              sfx.synergy();
              this.emitVfx({ type: 'synergy', floor: room.floor, slot: room.slot });
              this.addPopup(
                (room.slot + 0.5) / ROOMS_PER_FLOOR,
                room.floor + 0.8,
                `★ ${pos.label} +${Math.round(pos.multiplier * 100)}%`,
                '#a7f3d0',
                1.1
              );
            } else if (neg) {
              this.addPopup(
                (room.slot + 0.5) / ROOMS_PER_FLOOR,
                room.floor + 0.8,
                `⚠ ${neg.label} -15%`,
                '#f87171',
                1.0
              );
            }
          }
        }
        continue;
      }

      const prevLow = room.condition < 30;
      if (hasMaint) {
        room.condition = Math.min(100, room.condition + dt * 1.4);
      } else if (room.kind !== 'maintenance') {
        room.condition = Math.max(25, room.condition - dt * 0.03);
      }
      if ((room.condition < 30) !== prevLow) needsRecompute = true;

      const ips = this.getRoomIncomePerSec(room);
      room.incomeTimer += dt;
      if (room.incomeTimer >= 2.2) {
        const elapsed = room.incomeTimer;
        room.incomeTimer = 0;

        if (room.staff > 0) {
          const rounded = Math.max(1, Math.round(ips * elapsed));
          this.state.cash += rounded;
          this.state.totalEarned += rounded;
          this.addXp(Math.max(1, Math.round(rounded * 0.03)));
          if (this.rng.chance(0.4)) {
            this.addPopup(
              (room.slot + 0.5) / ROOMS_PER_FLOOR,
              room.floor + 0.65,
              `+€${rounded}`,
              '#fde047',
              0.92
            );
          }
        } else {
          room.pendingCash += ips * elapsed;
          if (room.pendingCash > ips * 12) {
            const deposit = Math.round(room.pendingCash);
            room.pendingCash = 0;
            this.state.cash += deposit;
            this.state.totalEarned += deposit;
          }
        }
      }
    }

    if (needsRecompute) this.recomputeMetrics();

    this.stepSubway(dt);
    this.stepTaxi(dt);
    this.stepHelicopter(dt);
    this.stepElevator(dt);
    this.stepTenants(dt, rawDt);

    // Keep visited player's tower alive & animated while visiting!
    if (this.visitState) {
      this.visitState.timeOfDay = this.state.timeOfDay;
      this.visitState.weather = this.state.weather;
      this.visitState.subway = this.state.subway;
      for (const t of this.visitState.tenants) {
        if (t.state === 'street_walk') {
          const sx = t.streetX ?? 100;
          const dx = t.targetX - sx;
          if (Math.abs(dx) > 3) {
            t.facing = dx > 0 ? 1 : -1;
            t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 34 * dt);
            t.walkCycle += dt * 9;
          } else {
            t.targetX = sx > 200 ? -90 : 520;
          }
        } else {
          const dx = t.targetX - t.x;
          if (Math.abs(dx) > 0.015) {
            t.facing = dx > 0 ? 1 : -1;
            t.x += Math.sign(dx) * Math.min(Math.abs(dx), 0.18 * dt);
            t.walkCycle += dt * 8;
          } else {
            t.stateTimer -= dt;
            if (t.stateTimer <= 0) {
              t.targetX = this.rng.range(0.12, 0.85);
              t.stateTimer = this.rng.range(1.8, 4.2);
            }
          }
        }
      }
    }

    for (let i = this.state.popups.length - 1; i >= 0; i--) {
      const p = this.state.popups[i];
      p.life += rawDt;
      p.y += p.vy * rawDt;
      if (p.life >= p.maxLife) this.state.popups.splice(i, 1);
    }

    this.saveTimer += rawDt;
    if (this.saveTimer >= 10) {
      this.saveTimer = 0;
      this.save();
    }

    this.syncTimer += rawDt;
    if (this.syncTimer >= 30) {
      this.syncTimer = 0;
      this.syncOnlineSkyline();
    }
  }

  private stepSubway(dt: number) {
    const sub = this.state.subway;
    const isRush = this.state.rushHourLabel === 'MORNING RUSH' || this.state.rushHourLabel === 'EVENING RUSH';
    const SUBWAY_STAIRS_X = 412;
    // World X of the middle car's open door when stopped at trainX = 0.5 (TOWER_X=40, TOWER_W=364 -> center 222)
    const trainDoorX = 212;

    if (sub.phase === 'away') {
      sub.doorOpen = 0;
      sub.timer -= dt * (isRush ? 1.45 : 1);
      if (sub.timer <= 0) {
        sub.phase = 'approaching';
        sub.trainX = -1.4;
        sub.ridersOnBoard = 4;
      }
    } else if (sub.phase === 'approaching') {
      const targetX = 0.5;
      sub.doorOpen = 0;
      sub.trainX += 0.68 * dt;
      if (sub.trainX >= targetX) {
        sub.trainX = targetX;
        sub.phase = 'boarding';
        sub.timer = 4.8;
        if (sub.hasStation) sfx.elevatorDing();

        // Waiting platform commuters walk visibly INTO the open train doors!
        for (const t of this.state.tenants) {
          if (t.state === 'waiting_train') {
            t.state = 'boarding_train';
            t.targetX = trainDoorX + this.rng.range(-48, 48);
          }
        }

        // Arriving commuters step visibly OUT of the open train doors onto the platform!
        const waveCount = sub.hasStation ? (isRush ? 5 : 3) : 2;
        if (sub.hasStation) {
          const payout = Math.round(
            (50 + this.state.rooms.length * 16) * (isRush ? 1.5 : 1) * this.getPrestigeMultiplier()
          );
          this.state.cash += payout;
          this.state.totalEarned += payout;
          this.addFever(8);
          this.addPopup(0.5, -2.2, `🚇 +${waveCount} U-BAHN +€${payout}`, '#38bdf8', 1.05);
        }
        this.state.commutersServed += waveCount;
        sub.passengersDelivered += waveCount;

        for (let i = 0; i < waveCount; i++) {
          if (this.state.tenants.length < 52) {
            const c = this.createTenant(0, 'shopper');
            // ONLY allow direct U3 basement transfer if U3 is actually unlocked & U-Bahn station built!
            if (sub.hasStation && this.state.basementsUnlocked >= 3 && i % 2 === 0) {
              c.floor = -3;
              c.x = this.rng.range(0.18, 0.78);
              const unlockedBuilt = this.state.rooms.filter(
                (r) =>
                  r.buildProgress >= 1 &&
                  r.floor >= -this.state.basementsUnlocked &&
                  r.floor < this.state.floorsUnlocked
              );
              const dest = unlockedBuilt.length > 0 ? this.rng.pick(unlockedBuilt) : null;
              c.targetFloor = dest ? dest.floor : 0;
              c.targetSlot = dest ? dest.slot : 0;
              c.targetX = 0.92;
              c.state = 'walking';
            } else {
              // Step visibly OUT of the open U-Bahn door onto the platform -> walk to switchback stairs!
              c.state = 'exiting_train';
              c.streetX = trainDoorX + (i - 1) * 34;
              c.targetX = SUBWAY_STAIRS_X;
              c.facing = 1;
            }
            this.state.tenants.push(c);
          }
        }
      }
    } else if (sub.phase === 'boarding') {
      sub.timer -= dt;
      // Smoothly slide train doors open during boarding, then close cleanly before departure!
      if (sub.timer > 0.75) {
        sub.doorOpen = Math.min(1, sub.doorOpen + dt * 3.4);
      } else {
        sub.doorOpen = Math.max(0, sub.doorOpen - dt * 3.8);
      }
      if (sub.timer <= 0) {
        sub.doorOpen = 0;
        sub.phase = 'departing';
      }
    } else if (sub.phase === 'departing') {
      sub.doorOpen = 0;
      sub.trainX += 0.95 * dt;
      if (sub.trainX >= 2.5) {
        sub.phase = 'away';
        sub.timer = isRush ? 9 : 14;
      }
    }
  }

  private stepTaxi(dt: number) {
    const taxi = this.state.taxi;
    if (taxi.phase === 'cruising') {
      taxi.doorOpen = 0;
      taxi.passengerShirt = undefined;
      taxi.passengerSkin = undefined;
      taxi.passengerId = undefined;
      // Check if any pedestrian on the curb is hailing/booking a German Taxi!
      const hailer = this.state.tenants.find((t) => t.state === 'hailing_taxi');
      if (hailer && typeof hailer.streetX === 'number') {
        taxi.phase = 'approaching';
        taxi.passengerId = hailer.id;
        taxi.targetX = hailer.streetX - 16;
        if (taxi.x > taxi.targetX - 30 || taxi.x < -220) {
          taxi.x = -180;
        }
      } else {
        // Gentle idle cruise off-screen until hailed
        taxi.x += 48 * dt;
        if (taxi.x > 760) taxi.x = -180;
      }
    } else if (taxi.phase === 'approaching') {
      const dx = taxi.targetX - taxi.x;
      if (Math.abs(dx) > 2) {
        taxi.x += Math.sign(dx) * Math.min(Math.abs(dx), 78 * dt);
      } else {
        taxi.x = taxi.targetX;
        taxi.phase = 'doors_open';
        taxi.timer = 2.6;
        // Signal the hailing passenger to visibly walk into the open rear taxi door!
        const hailer = this.state.tenants.find((t) => t.id === taxi.passengerId);
        if (hailer) {
          hailer.state = 'boarding_taxi';
          hailer.targetX = taxi.x + 14;
        }
      }
    } else if (taxi.phase === 'doors_open') {
      const boarding = this.state.tenants.find(
        (t) => t.id === taxi.passengerId && t.state === 'boarding_taxi'
      );
      if (boarding) {
        taxi.doorOpen = Math.min(1, taxi.doorOpen + dt * 4.2);
      } else {
        // Passenger is seated inside! Close the rear door before driving off!
        taxi.timer -= dt;
        if (taxi.timer < 0.7) {
          taxi.doorOpen = Math.max(0, taxi.doorOpen - dt * 4.2);
        }
        if (taxi.timer <= 0 || taxi.doorOpen <= 0.02) {
          taxi.doorOpen = 0;
          taxi.phase = 'departing';
        }
      }
    } else if (taxi.phase === 'departing') {
      taxi.doorOpen = 0;
      taxi.x += 86 * dt;
      if (taxi.x > 780) {
        taxi.phase = 'cruising';
        taxi.x = -180;
      }
    }
  }

  private stepHelicopter(dt: number) {
    if (!this.state.hasHelipad) return;
    const heli = this.state.helicopter;
    if (heli.phase === 'away') {
      heli.timer -= dt;
      if (heli.timer <= 0) {
        heli.phase = 'landing';
        heli.x = 240;
        heli.y = 70;
      }
    } else if (heli.phase === 'landing') {
      heli.x += (0 - heli.x) * Math.min(1, dt * 1.6);
      heli.y += (0 - heli.y) * Math.min(1, dt * 1.4);
      if (Math.abs(heli.x) < 1.5 && Math.abs(heli.y) < 1.5) {
        heli.x = 0;
        heli.y = 0;
        heli.phase = 'landed';
        heli.timer = 4.2;
        const topFloor = Math.max(0, this.state.floorsUnlocked - 1);
        if (!this.getActiveVip()) {
          this.state.tenants.push(this.createTenant(topFloor, 'vip'));
          sfx.synergy();
          this.addPopup(0.5, topFloor + 0.9, `🚁 VIP LANDED ON ${formatFloorLabel(topFloor)}!`, '#fde047', 1.15);
        } else {
          const tip = Math.round(160 * this.getPrestigeMultiplier());
          this.state.cash += tip;
          this.state.totalEarned += tip;
          this.addPopup(0.5, topFloor + 0.9, `🚁 HELIPAD FEE +€${tip}`, '#38bdf8', 1.05);
        }
      }
    } else if (heli.phase === 'landed') {
      heli.timer -= dt;
      if (heli.timer <= 0) heli.phase = 'takeoff';
    } else if (heli.phase === 'takeoff') {
      heli.x -= 65 * dt;
      heli.y += 28 * dt;
      if (heli.x < -240) {
        heli.phase = 'away';
        heli.timer = 22;
      }
    }
  }

  public triggerRandomEvent() {
    const events: Omit<GameEvent, 'id' | 'timeLeft'>[] = [
      {
        title: '🍺 OKTOBERFEST-WOCHE!',
        subtitle: 'Bäckerei, Kaffeehaus & Imbiss x2.0',
        multiplier: 2.0,
        category: 'food',
        duration: 24,
        accentColor: '#f59e0b',
      },
      {
        title: '🎄 WEIHNACHTSMARKT!',
        subtitle: 'Wochenmarkt, Mode & Bücher x2.0',
        multiplier: 2.0,
        category: 'retail',
        duration: 24,
        accentColor: '#ef4444',
      },
      {
        title: '🎭 KÖLNER KARNEVAL!',
        subtitle: 'All German City Income x1.85',
        multiplier: 1.85,
        duration: 22,
        accentColor: '#ec4899',
      },
      {
        title: '⚽ FUßBALL-ABEND!',
        subtitle: 'Kino, Ratskeller & Club x2.0',
        multiplier: 2.0,
        category: 'entertainment',
        duration: 22,
        accentColor: '#22c55e',
      },
    ];
    const pick = this.rng.pick(events);
    this.state.activeEvent = { ...pick, id: this.nextId('evt'), timeLeft: pick.duration };
    sfx.synergy();
    this.recomputeMetrics();
  }

  private stepElevator(dt: number) {
    const el = this.state.elevator;
    const waiting = this.state.tenants.filter((t) => t.state === 'waiting_elevator');
    el.avgWaitSec =
      waiting.length > 0 ? waiting.reduce((acc, w) => acc + w.waitTimer, 0) / waiting.length : 0;

    const claimedWaitFloors = new Set<number>();

    for (const cab of el.cabs) {
      const riding = this.state.tenants.filter(
        (t) => t.state === 'riding_elevator' && t.cabId === cab.id
      );
      const boarding = this.state.tenants.filter(
        (t) => t.state === 'boarding_elevator' && t.cabId === cab.id
      );

      const stopFloor = Math.round(cab.y);
      const hasDropHere = riding.some((r) => r.targetFloor === stopFloor);
      const hasPickupHere =
        riding.length + boarding.length < el.capacity &&
        waiting.some((w) => w.floor === stopFloor);
      const isHolding = cab.dwellTimer > 0 || boarding.length > 0;

      if (Math.abs(cab.targetFloor - cab.y) <= 0.03 && (hasDropHere || hasPickupHere || isHolding)) {
        // Park cab cleanly, open doors, and HOLD open while passengers walk out & board!
        cab.y = cab.targetFloor;
        cab.direction = 0;
        const wasOpening = cab.doorOpen < 0.85;
        cab.doorOpen = Math.min(1, cab.doorOpen + dt * 3.5);

        if (cab.doorOpen >= 0.85) {
          let exchanged = false;
          const floorRooms = this.state.rooms.filter(
            (rm) => rm.floor === stopFloor && rm.buildProgress >= 1
          );

          // 1. Disembark arriving riders smoothly from the open elevator threshold (x = 1.01 -> room)
          for (const r of riding) {
            if (r.targetFloor === stopFloor) {
              r.floor = stopFloor;
              r.x = 1.01;
              r.state = 'walking';
              r.cabId = undefined;
              const destRoom =
                (typeof r.targetSlot === 'number'
                  ? floorRooms.find((rm) => rm.slot === r.targetSlot)
                  : undefined) ?? (floorRooms.length > 0 ? this.rng.pick(floorRooms) : undefined);
              r.targetX = destRoom
                ? (destRoom.slot + this.rng.range(0.24, 0.58)) / ROOMS_PER_FLOOR
                : 0.5;
              r.facing = -1;
              exchanged = true;
            }
          }

          // 2. Invite waiting passengers to WALK into the open cab (no teleporting!)
          const activeCount = this.state.tenants.filter(
            (t) =>
              (t.state === 'riding_elevator' || t.state === 'boarding_elevator') &&
              t.cabId === cab.id
          ).length;
          let roomLeft = el.capacity - activeCount;
          for (const w of waiting) {
            if (roomLeft <= 0) break;
            if (w.state === 'waiting_elevator' && w.floor === stopFloor) {
              w.state = 'boarding_elevator';
              w.cabId = cab.id;
              w.targetX = 1.02;
              w.facing = 1;
              w.waitTimer = 0;
              roomLeft--;
              exchanged = true;
            }
          }

          if (exchanged) {
            cab.dwellTimer = Math.max(cab.dwellTimer, 1.55);
            if (wasOpening) sfx.elevatorDing();
          }

          // Count down dwell timer ONLY after everyone boarding has stepped inside
          const stillBoarding = this.state.tenants.some(
            (t) => t.state === 'boarding_elevator' && t.cabId === cab.id
          );
          if (!stillBoarding) {
            cab.dwellTimer = Math.max(0, cab.dwellTimer - dt);
          }
        }
        continue;
      }

      // Choose next destination floor
      if (riding.length > 0) {
        let best = riding[0].targetFloor;
        let bestDist = Math.abs(best - cab.y);
        for (const r of riding) {
          const d = Math.abs(r.targetFloor - cab.y);
          if (d < bestDist) {
            best = r.targetFloor;
            bestDist = d;
          }
        }
        cab.targetFloor = best;
      } else {
        const unclaimed = waiting.filter((w) => !claimedWaitFloors.has(w.floor));
        if (unclaimed.length > 0) {
          let best = unclaimed[0].floor;
          let bestScore = Math.abs(best - cab.y) - (cab.express ? Math.abs(best) * 0.4 : 0);
          for (const w of unclaimed) {
            const score = Math.abs(w.floor - cab.y) - (cab.express ? Math.abs(w.floor) * 0.4 : 0);
            if (score < bestScore) {
              best = w.floor;
              bestScore = score;
            }
          }
          cab.targetFloor = best;
          claimedWaitFloors.add(best);
        }
      }

      const cabSpeed = cab.express ? el.speed * 1.35 : el.speed;
      const diff = cab.targetFloor - cab.y;
      if (Math.abs(diff) > 0.03) {
        // Close doors completely BEFORE moving so passengers never glitch out of open doors!
        if (cab.doorOpen > 0.05) {
          cab.doorOpen = Math.max(0, cab.doorOpen - dt * 4.5);
          cab.direction = 0;
        } else {
          cab.doorOpen = 0;
          cab.direction = diff > 0 ? 1 : -1;
          cab.y += Math.sign(diff) * Math.min(Math.abs(diff), cabSpeed * dt);
        }
      } else {
        cab.y = cab.targetFloor;
        cab.direction = 0;
        // Gently close doors when idle
        cab.doorOpen = Math.max(0, cab.doorOpen - dt * 2.5);
      }
    }
  }

  private stepTenants(dt: number, rawDt: number) {
    // STRICT UNLOCK FILTER: Shoppers/workers may ONLY visit rooms on UNLOCKED floors that are built!
    const builtRooms = this.state.rooms.filter(
      (r) =>
        r.buildProgress >= 1 &&
        r.floor >= -this.state.basementsUnlocked &&
        r.floor < this.state.floorsUnlocked
    );
    const lobbyEntranceX = 54; // ground-floor glass mall entrance
    const subwayStairsX = 434; // street-level 'U' U-Bahn Entrance & Switchback Stairs!
    const ticketMachineX = 362; // underground U-Bahn ticket vending machines
    const turnstileX = 326; // underground U-Bahn fare turnstiles

    // Ensure there are always lively street pedestrians & a plaza janitor outside
    const outsideCount = this.state.tenants.filter(
      (t) => t.state === 'street_walk' || t.state === 'street_chore' || t.state === 'entering_mall'
    ).length;
    if (outsideCount < 4 && this.state.tenants.length < 52) {
      const hasJanitor = this.state.tenants.some((t) => t.role === 'janitor');
      const p = this.createTenant(0, !hasJanitor ? 'janitor' : 'shopper');
      p.state = 'street_walk';
      p.streetX = this.rng.chance(0.5) ? -140 : 580;
      p.targetX = !hasJanitor
        ? 410
        : this.rng.chance(0.45)
        ? lobbyEntranceX
        : this.rng.chance(0.75)
        ? subwayStairsX
        : this.rng.range(-40, 500);
      this.state.tenants.push(p);
    }

    for (let i = this.state.tenants.length - 1; i >= 0; i--) {
      const t = this.state.tenants[i];

      if (t.role === 'vip' && typeof t.vipLife === 'number') {
        t.vipLife -= rawDt;
        if (t.vipLife <= 0) {
          this.state.tenants.splice(i, 1);
          continue;
        }
      }

      if (t.emojiTimer > 0) {
        t.emojiTimer -= dt;
        if (t.emojiTimer <= 0) t.emoji = null;
      }

      // ===== 0. REAL-LIFE SUBWAY STAIRS, TICKET MACHINES, TURNSTILES & PLATFORM =====
      if (t.state === 'subway_stairs_down') {
        t.stairsProgress = Math.min(1, (t.stairsProgress ?? 0) + dt * 0.36);
        t.streetX = subwayStairsX;
        t.facing = -1;
        t.walkCycle += dt * 8;
        if (t.stairsProgress >= 1) {
          // Arrived at underground metro concourse -> walk to Ticket Vending Machine!
          t.state = 'buying_ticket';
          t.streetX = 412;
          t.targetX = ticketMachineX + this.rng.range(-10, 10);
          t.stateTimer = 1.9;
        }
        continue;
      }

      if (t.state === 'buying_ticket') {
        const sx = t.streetX ?? subwayStairsX;
        const dx = t.targetX - sx;
        if (Math.abs(dx) > 2) {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 36 * dt);
          t.walkCycle += dt * 9;
        } else {
          t.stateTimer -= dt;
          if (!t.emoji) {
            t.emoji = 'ticket';
            t.emojiTimer = 1.8;
          }
          if (t.stateTimer <= 0) {
            // Bought ticket! Now walk to the Metro Turnstile!
            if (this.state.subway.hasStation) {
              this.state.cash += 5;
              this.state.totalEarned += 5;
            }
            t.state = 'passing_turnstile';
            t.targetX = turnstileX;
            t.stateTimer = 0.85;
            t.emoji = 'card';
            t.emojiTimer = 1.2;
          }
        }
        continue;
      }

      if (t.state === 'passing_turnstile') {
        const sx = t.streetX ?? ticketMachineX;
        const dx = t.targetX - sx;
        if (Math.abs(dx) > 2) {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 36 * dt);
          t.walkCycle += dt * 9;
        } else {
          t.stateTimer -= dt;
          if (t.stateTimer <= 0) {
            // Tapped Metro Card through turnstile -> walk onto boarding platform!
            t.state = 'waiting_train';
            t.targetX = this.rng.range(150, 295);
            t.facing = -1;
          }
        }
        continue;
      }

      if (t.state === 'waiting_train') {
        const sx = t.streetX ?? turnstileX;
        const dx = t.targetX - sx;
        if (Math.abs(dx) > 2) {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 34 * dt);
          t.walkCycle += dt * 9;
        } else {
          t.facing = 1;
        }
        continue;
      }

      // Walk visibly INTO the open U-Bahn train doors!
      if (t.state === 'boarding_train') {
        const sx = t.streetX ?? 212;
        const dx = t.targetX - sx;
        if (Math.abs(dx) > 3 && this.state.subway.phase === 'boarding') {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 48 * dt);
          t.walkCycle += dt * 11;
        } else {
          this.state.subway.ridersOnBoard = Math.min(6, this.state.subway.ridersOnBoard + 1);
          this.state.tenants.splice(i, 1);
        }
        continue;
      }

      // Step visibly OUT of the open U-Bahn doors -> walk to switchback stairs!
      if (t.state === 'exiting_train') {
        const sx = t.streetX ?? 212;
        const dx = t.targetX - sx;
        if (Math.abs(dx) > 3) {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 40 * dt);
          t.walkCycle += dt * 9;
        } else {
          t.state = 'subway_stairs_up';
          t.streetX = subwayStairsX;
          t.stairsProgress = 1.0;
        }
        continue;
      }

      // Hailing / Booking a Cream German Taxi on the boulevard curb!
      if (t.state === 'hailing_taxi') {
        t.facing = 1;
        t.emoji = 'taxi';
        t.emojiTimer = 1.5;
        t.stateTimer -= dt;
        if (t.stateTimer <= 0 && this.state.taxi.passengerId !== t.id) {
          t.state = 'street_walk';
          t.targetX = lobbyEntranceX;
        }
        continue;
      }

      // Walking visibly INTO the open rear door of the German Taxi!
      if (t.state === 'boarding_taxi') {
        const sx = t.streetX ?? 22;
        const dx = t.targetX - sx;
        if (Math.abs(dx) > 2.5) {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), 34 * dt);
          t.walkCycle += dt * 10;
        } else {
          this.state.taxi.passengerShirt = t.shirtColor;
          this.state.taxi.passengerSkin = t.skinColor;
          this.state.taxi.timer = 0.85;
          this.state.cash += 15;
          this.state.totalEarned += 15;
          this.addPopup(0.08, 0.35, `🚕 +€15`, '#fde047', 0.9);
          this.state.tenants.splice(i, 1);
        }
        continue;
      }

      if (t.state === 'subway_stairs_up') {
        t.stairsProgress = Math.max(0, (t.stairsProgress ?? 1) - dt * 0.36);
        t.streetX = subwayStairsX;
        t.facing = -1;
        t.walkCycle += dt * 8;
        if (t.stairsProgress <= 0) {
          // Emerged from subway stairs onto the boulevard! Walk into the Mall!
          t.state = 'entering_mall';
          t.streetX = subwayStairsX;
          t.targetX = lobbyEntranceX;
          t.stairsProgress = undefined;
        }
        continue;
      }

      // ===== 1. OUTSIDE BOULEVARD & PLAZA CHORES =====
      if (t.state === 'street_walk' || t.state === 'entering_mall') {
        const sx = t.streetX ?? 200;
        const dx = t.targetX - sx;
        const speed = t.role === 'janitor' ? 28 : 38;
        if (Math.abs(dx) > 3) {
          t.facing = dx > 0 ? 1 : -1;
          t.streetX = sx + Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
          t.walkCycle += dt * 9;
        } else {
          if (t.role === 'janitor') {
            t.state = 'street_chore';
            t.stateTimer = this.rng.range(4.5, 7.5);
            t.emoji = 'broom';
            t.emojiTimer = 3.5;
          } else if (Math.abs(sx - subwayStairsX) < 10) {
            // Walk DOWN the subway stairs into the Metro Station!
            t.state = 'subway_stairs_down';
            t.stairsProgress = 0;
          } else if (Math.abs(sx - lobbyEntranceX) < 10 && builtRooms.length > 0) {
            // Walk right through the ground-floor lobby entrance into the mall!
            const targetRoom = this.rng.pick(builtRooms);
            t.floor = 0;
            t.x = 0.05;
            t.streetX = undefined;
            t.targetFloor = targetRoom.floor;
            t.targetSlot = targetRoom.slot;
            t.targetX =
              targetRoom.floor === 0
                ? (targetRoom.slot + 0.35) / ROOMS_PER_FLOOR
                : 0.92;
            t.state = 'walking';
          } else {
            t.state = 'street_chore';
            t.stateTimer = this.rng.range(1.6, 3.4);
            t.emoji = this.rng.chance(0.5) ? 'heart' : 'cool';
            t.emojiTimer = 2.0;
          }
        }
        continue;
      }

      if (t.state === 'street_chore') {
        t.stateTimer -= dt;
        t.walkCycle += dt * 5;
        if (t.stateTimer <= 0) {
          if (t.role === 'janitor') {
            const spots = [-20, 12, 180, 410, 462];
            t.targetX = this.rng.pick(spots);
            t.state = 'street_walk';
          } else if (this.rng.chance(0.45)) {
            t.targetX = lobbyEntranceX;
            t.state = 'entering_mall';
          } else if (this.rng.chance(0.5)) {
            t.targetX = subwayStairsX;
            t.state = 'street_walk';
          } else {
            t.targetX = this.rng.range(-120, 560);
            t.state = 'street_walk';
          }
        }
        continue;
      }

      // ===== 2. ELEVATOR STATES =====
      if (t.state === 'boarding_elevator') {
        const cab = this.state.elevator.cabs.find((c) => c.id === t.cabId);
        if (!cab || Math.abs(cab.y - t.floor) > 0.25) {
          // Safety fallback if cab somehow departed
          t.state = 'waiting_elevator';
          t.cabId = undefined;
          t.x = 0.92;
          continue;
        }
        t.facing = 1;
        t.x = Math.min(1.02, t.x + 0.3 * dt);
        t.walkCycle += dt * 10;
        if (t.x >= 1.0) {
          t.state = 'riding_elevator';
        }
        continue;
      }

      if (t.state === 'riding_elevator') {
        const cab =
          this.state.elevator.cabs.find((c) => c.id === t.cabId) ?? this.state.elevator.cabs[0];
        t.floor = Math.round(cab.y);
        t.x = 1.01;
        continue;
      }

      if (t.state === 'waiting_elevator') {
        t.waitTimer += dt;
        t.facing = 1;
        if (t.waitTimer > 7 && !t.emoji) {
          t.emoji = 'shock';
          t.emojiTimer = 2.5;
        }
        continue;
      }

      // ===== 3. INSIDE-MALL WALKING & ROOM INTERACTIONS =====
      // Safety guard: never allow an inside-mall person on an unexcavated/locked floor!
      if (t.floor < -this.state.basementsUnlocked || t.floor >= this.state.floorsUnlocked) {
        t.floor = 0;
        t.targetFloor = 0;
        t.x = 0.16;
        t.targetX = 0.16;
        t.state = 'walking';
      }

      if (t.state === 'walking') {
        const dx = t.targetX - t.x;
        const speed = t.role === 'vip' ? 0.14 : 0.21;
        if (Math.abs(dx) > 0.015) {
          t.facing = dx > 0 ? 1 : -1;
          t.x += Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
          t.walkCycle += dt * 9;
        } else {
          if (t.targetFloor !== t.floor && t.x > 0.86) {
            t.state = 'waiting_elevator';
            t.waitTimer = 0;
          } else if (t.floor === 0 && t.x < 0.06 && t.bagColor && this.rng.chance(0.55)) {
            // Shopper exits mall onto the boulevard — sometimes books a German Taxi right at the curb!
            const anyHailing = this.state.tenants.some(
              (other) => other.state === 'hailing_taxi' || other.state === 'boarding_taxi'
            );
            if (!anyHailing && this.state.taxi.phase === 'cruising' && this.rng.chance(0.55)) {
              t.state = 'hailing_taxi';
              t.streetX = 22;
              t.targetX = 22;
              t.stateTimer = 10;
              t.emoji = 'taxi';
              t.emojiTimer = 4;
            } else {
              t.state = 'street_walk';
              t.streetX = lobbyEntranceX;
              t.targetX = this.rng.chance(0.5) ? -130 : 570;
            }
          } else {
            const slot = Math.min(ROOMS_PER_FLOOR - 1, Math.floor(t.x * ROOMS_PER_FLOOR));
            const room = this.getRoomAt(t.floor, slot);
            if (room && room.buildProgress >= 1) {
              const def = ROOM_CATALOG[room.kind];
              if (t.role === 'worker') {
                t.state = 'working';
                t.stateTimer = this.rng.range(4.0, 8.0);
              } else if (def.category === 'retail' || def.category === 'food') {
                // Step 1: Browse the shelves/pastry case!
                t.state = 'browsing';
                t.stateTimer = this.rng.range(1.8, 3.2);
                t.emoji = def.category === 'food' ? 'coffee' : 'bag';
                t.emojiTimer = 2.0;
              } else if (def.category === 'living') {
                // Check into apartment / loft / penthouse!
                t.state = 'sitting';
                t.stateTimer = this.rng.range(3.5, 6.0);
                t.emoji = 'key';
                t.emojiTimer = 2.4;
              } else {
                t.state = 'idle';
                t.stateTimer = this.rng.range(2.2, 4.4);
                t.emoji = def.category === 'entertainment' ? 'music' : 'heart';
                t.emojiTimer = 2.2;
              }
            } else {
              t.state = 'idle';
              t.stateTimer = this.rng.range(1.5, 3.0);
            }
          }
        }
        continue;
      }

      // ===== 4. BROWSING -> CHECKOUT AT REGISTER -> SITTING / NEXT SHOP =====
      if (t.state === 'browsing') {
        t.stateTimer -= dt;
        if (t.stateTimer <= 0) {
          const slot = Math.min(ROOMS_PER_FLOOR - 1, Math.floor(t.x * ROOMS_PER_FLOOR));
          // Walk to the right-side checkout counter of this shop!
          t.targetX = (slot + 0.78) / ROOMS_PER_FLOOR;
          t.state = 'checkout';
          t.stateTimer = 1.6;
        }
        continue;
      }

      if (t.state === 'checkout') {
        const dx = t.targetX - t.x;
        if (Math.abs(dx) > 0.015) {
          t.facing = dx > 0 ? 1 : -1;
          t.x += Math.sign(dx) * Math.min(Math.abs(dx), 0.22 * dt);
          t.walkCycle += dt * 9;
        } else {
          t.stateTimer -= dt;
          if (!t.emoji) {
            t.emoji = 'card';
            t.emojiTimer = 1.5;
          }
          if (t.stateTimer <= 0) {
            // Complete purchase at register!
            const slot = Math.min(ROOMS_PER_FLOOR - 1, Math.floor(t.x * ROOMS_PER_FLOOR));
            const room = this.getRoomAt(t.floor, slot);
            if (room && room.buildProgress >= 1) {
              const def = ROOM_CATALOG[room.kind];
              const purchase = Math.max(3, Math.round(def.baseIncome * 0.35));
              this.state.cash += purchase;
              this.state.totalEarned += purchase;
              t.bagColor = this.rng.pick(BAG_COLORS);
              if (this.rng.chance(0.45)) {
                this.addPopup(t.x, t.floor + 0.7, `+€${purchase}`, '#4ade80', 0.85);
              }
              if (def.category === 'food' && this.rng.chance(0.6)) {
                // Sit down at café / ramen table to enjoy!
                t.state = 'sitting';
                t.stateTimer = this.rng.range(2.6, 4.5);
                t.emoji = 'coffee';
                t.emojiTimer = 2.4;
                continue;
              }
            }
            t.state = 'idle';
            t.stateTimer = 0.6;
          }
        }
        continue;
      }

      // ===== 5. SITTING / WORKING / IDLE -> PICK NEXT BUILT ROOM DESTINATION =====
      t.stateTimer -= dt;
      if (t.stateTimer <= 0) {
        if (t.role === 'shopper' && t.floor === 0 && t.bagColor && this.rng.chance(0.32)) {
          // Head out the ground-floor lobby door onto the street!
          t.targetFloor = 0;
          t.targetX = 0.04;
          t.state = 'walking';
        } else if (builtRooms.length > 0) {
          const dest = this.rng.pick(builtRooms);
          t.targetFloor = dest.floor;
          t.targetSlot = dest.slot;
          t.targetX =
            dest.floor === t.floor
              ? (dest.slot + this.rng.range(0.22, 0.62)) / ROOMS_PER_FLOOR
              : 0.92;
          t.state = 'walking';
        } else {
          t.stateTimer = 2.0;
        }
      }
    }
  }

  public save() {
    try {
      const payload = {
        playerId: this.state.playerId,
        playerHandle: this.state.playerHandle,
        towerName: this.state.towerName,
        cash: this.state.cash,
        totalEarned: this.state.totalEarned,
        xp: this.state.xp,
        level: this.state.level,
        nextLevelXp: this.state.nextLevelXp,
        towerStars: this.state.towerStars,
        floorsUnlocked: this.state.floorsUnlocked,
        basementsUnlocked: this.state.basementsUnlocked,
        hasHelipad: this.state.hasHelipad,
        hasSkyBridge: this.state.hasSkyBridge,
        tutorialDone: this.state.tutorialDone,
        rooms: this.state.rooms.map((r) => ({
          floor: r.floor,
          slot: r.slot,
          kind: r.kind,
          level: r.level,
          staff: r.staff,
          buildProgress: r.buildProgress,
          condition: r.condition,
        })),
        elevatorLevel: this.state.elevator.level,
        timeOfDay: this.state.timeOfDay,
        dayCount: this.state.dayCount,
        muted: this.state.muted,
        weather: this.state.weather,
        prestigeLevel: this.state.prestigeLevel,
        prestigeStars: this.state.prestigeStars,
        cityName: this.state.cityName,
        vipsCollected: this.state.vipsCollected,
        commutersServed: this.state.commutersServed,
        claimedGoals: this.state.claimedGoals,
        applaudedIds: this.state.applaudedIds,
        savedAt: Date.now(),
      };
      localStorage.setItem(`${SAVE_PREFIX}${this.state.playerId}`, JSON.stringify(payload));
      this.state.lastSavedAt = payload.savedAt;
    } catch {
      // Ignore storage errors
    }
  }

  public load() {
    try {
      const raw = localStorage.getItem(`${SAVE_PREFIX}${this.state.playerId}`);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.rooms)) return;

      if (typeof data.playerId === 'string') this.state.playerId = data.playerId;
      if (typeof data.playerHandle === 'string') this.state.playerHandle = data.playerHandle;
      if (typeof data.towerName === 'string') this.state.towerName = data.towerName;
      this.state.cash = Number(data.cash) || 280;
      this.state.totalEarned = Number(data.totalEarned) || this.state.cash;
      this.state.xp = Number(data.xp) || 0;
      this.state.level = Math.max(1, Number(data.level) || 1);
      this.state.nextLevelXp = Math.max(100, Number(data.nextLevelXp) || 120);
      this.state.towerStars = Math.max(1, Math.min(5, Number(data.towerStars) || 1));
      this.state.floorsUnlocked = Math.max(1, Number(data.floorsUnlocked) || 1);
      this.state.basementsUnlocked = Math.max(0, Math.min(MAX_BASEMENTS, Number(data.basementsUnlocked) || 0));
      this.state.hasHelipad = Boolean(data.hasHelipad);
      this.state.hasSkyBridge = Boolean(data.hasSkyBridge);
      this.state.tutorialDone = Boolean(data.tutorialDone);

      this.state.rooms = data.rooms.map((r: Partial<RoomInstance>) =>
        this.makeRoom(
          Number(r.floor) || 0,
          Number(r.slot) || 0,
          (r.kind && r.kind in ROOM_CATALOG ? r.kind : 'bakery') as RoomKind,
          Math.max(1, Number(r.level) || 1),
          Math.max(0, Number(r.staff) || 0),
          typeof r.buildProgress === 'number' ? r.buildProgress : 1,
          typeof r.condition === 'number' ? r.condition : 100
        )
      );

      const elevLv = Math.max(1, Number(data.elevatorLevel) || 1);
      this.state.elevator.level = elevLv;
      this.state.elevator.speed = 1.9 + (elevLv - 1) * 0.95;
      this.state.elevator.capacity = 4 + (elevLv - 1) * 2;
      if (elevLv >= 3 && this.state.elevator.cabs.length < 2) {
        this.state.elevator.cabs.push({
          id: 'cab_express',
          y: 1,
          targetFloor: 0,
          doorOpen: 0,
          dwellTimer: 0,
          direction: 0,
          express: true,
        });
      }

      if (typeof data.timeOfDay === 'number') this.state.timeOfDay = data.timeOfDay % 24;
      if (typeof data.dayCount === 'number') this.state.dayCount = Math.max(1, data.dayCount);
      if (typeof data.muted === 'boolean') {
        this.state.muted = data.muted;
        sfx.muted = data.muted;
      }
      if (WEATHER_ORDER.includes(data.weather)) this.state.weather = data.weather;
      this.state.prestigeLevel = Math.max(0, Number(data.prestigeLevel) || 0);
      this.state.prestigeStars = Math.max(0, Number(data.prestigeStars) || 0);
      if (typeof data.cityName === 'string' && data.cityName) this.state.cityName = data.cityName;
      this.state.vipsCollected = Math.max(0, Number(data.vipsCollected) || 0);
      this.state.commutersServed = Math.max(0, Number(data.commutersServed) || 0);
      if (Array.isArray(data.claimedGoals)) {
        this.state.claimedGoals = data.claimedGoals.filter((g: unknown) => typeof g === 'string');
      }
      if (Array.isArray(data.applaudedIds)) {
        this.state.applaudedIds = data.applaudedIds.filter((g: unknown) => typeof g === 'string');
      }

      this.recomputeMetrics();

      if (typeof data.savedAt === 'number') {
        const elapsedSec = Math.min(4 * 3600, Math.floor((Date.now() - data.savedAt) / 1000));
        if (elapsedSec >= 30 && this.state.incomePerSec > 0) {
          const earned = Math.round(elapsedSec * this.state.incomePerSec * 0.4);
          if (earned > 0) {
            this.state.cash += earned;
            this.state.totalEarned += earned;
            this.offlineBanner = { seconds: elapsedSec, earned };
          }
        }
      }
    } catch {
      // ignore
    }
  }
}
