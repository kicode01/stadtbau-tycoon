import {
  HELIPAD_COST,
  MAX_BASEMENTS,
  ROOM_CATALOG,
  ROOM_ORDER,
  SKYBRIDGE_COST,
  canBuildRoomOnFloor,
  formatFloorLabel,
  getBasementUnlockCost,
  getElevatorUpgradeCost,
  getFloorUnlockCost,
  getRoomUpgradeCost,
  isPeakHour,
} from './catalog';
import { TowerSimulation } from './simulation';
import { sfx } from './audio';
import { icon, titleIllustrationSvg, type IconName } from './icons';
import {
  ACCOUNT_ACCENTS,
  GERMAN_CITIES,
  type GameSettings,
  type GraphicStyle,
  type StopMotionFps,
  type UiLanguage,
} from './settings';
import type { RoomKind, WeatherKind } from './types';

function fmtMoney(n: number): string {
  const v = Math.floor(n);
  if (v >= 1_000_000) return `€${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `€${(v / 1_000).toFixed(1)}K`;
  return `€${v.toLocaleString()}`;
}

function fmtClock(hour: number): string {
  const h24 = Math.floor(hour) % 24;
  const mins = Math.floor((hour - Math.floor(hour)) * 60);
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const icon = h24 >= 6 && h24 < 18 ? '☀' : '☾';
  return `${icon} ${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${ampm}`;
}

const WEATHER_LABELS: Record<WeatherKind, { icon: IconName; tip: string }> = {
  clear: { icon: 'sun', tip: 'Clear Skies' },
  rain: { icon: 'cloudRain', tip: 'Rain (+20% Kaffeehaus, Bäckerei, Imbiss & U-Bahn)' },
  blossom: { icon: 'flower', tip: 'Blossom (+20% Markt, Mode & Biergarten)' },
  snow: { icon: 'snowflake', tip: 'Snow (+20% Kino, Spiele, Club & Ratskeller)' },
};

export class HudController {
  private root: HTMLElement;
  private sim: TowerSimulation;
  public settings: GameSettings;
  private onCenterTower: () => void;
  private onFocusFloor: (floor: number) => void;
  private onFocusNeighbor: (side: 'left' | 'right') => void;
  private onSettingsChange: (next: GameSettings) => void;
  public titleOpen = true;
  public settingsOpen = false;
  public settingsTab: 'graphics' | 'audio' | 'account' = 'graphics';
  public creatingAccount = false;
  private draftAccent = '#fde047';
  private draftCity: string = 'Berlin';
  public tutorialStep: number | null = null;
  public transitOpen = false;
  public onlineOpen = false;
  public inspectedNeighborId: string | null = null;
  public prestigeModalOpen = false;
  private lastRenderHash = '';

  constructor(
    root: HTMLElement,
    sim: TowerSimulation,
    initialSettings: GameSettings,
    callbacks: {
      onCenterTower: () => void;
      onFocusFloor: (floor: number) => void;
      onFocusNeighbor: (side: 'left' | 'right') => void;
      onSettingsChange: (next: GameSettings) => void;
    }
  ) {
    this.root = root;
    this.sim = sim;
    this.settings = { ...initialSettings };
    this.onCenterTower = callbacks.onCenterTower;
    this.onFocusFloor = callbacks.onFocusFloor;
    this.onFocusNeighbor = callbacks.onFocusNeighbor;
    this.onSettingsChange = callbacks.onSettingsChange;
    this.creatingAccount = !this.sim.accountManager.getActiveAccount();

    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!btn) return;
      e.stopPropagation();
      this.handleAction(btn.dataset.action || '', btn.dataset);
    });

    this.root.addEventListener('input', (e) => {
      const target = e.target as HTMLInputElement;
      if (target?.dataset?.action === 'set-volume') {
        const vol = Math.max(0, Math.min(1, Number(target.value) / 100));
        this.updateSettings({ masterVolume: vol, muted: vol === 0 ? true : this.settings.muted });
        const label = this.root.querySelector<HTMLElement>('#vol-pct-label');
        if (label) label.textContent = `${Math.round(vol * 100)}%`;
      }
    });
  }

  private updateSettings(patch: Partial<GameSettings>) {
    this.settings = { ...this.settings, ...patch };
    this.onSettingsChange(this.settings);
  }

  public openNeighborInspector(playerId: string) {
    this.sim.state.selectedSlot = null;
    this.transitOpen = false;
    this.onlineOpen = true;
    this.inspectedNeighborId = playerId;
    this.forceRender();
  }

  private handleAction(action: string, data: DOMStringMap) {
    const s = this.sim.state;
    switch (action) {
      case 'speed':
        this.sim.toggleSpeed();
        break;
      case 'mute':
        this.updateSettings({ muted: !this.settings.muted });
        break;
      case 'open-settings':
        this.settingsOpen = true;
        sfx.click();
        break;
      case 'close-settings':
        this.settingsOpen = false;
        sfx.click();
        break;
      case 'settings-tab':
        if (data.tab === 'graphics' || data.tab === 'audio' || data.tab === 'account') {
          this.settingsTab = data.tab;
          sfx.click();
        }
        break;
      case 'set-lang':
        if (data.lang === 'en' || data.lang === 'de') {
          this.updateSettings({ language: data.lang as UiLanguage });
          sfx.click();
        }
        break;
      case 'pick-city':
        if (data.city) {
          this.draftCity = data.city;
          sfx.click();
        }
        break;
      case 'set-style':
        if (data.style === 'claymation' || data.style === 'pixel') {
          this.updateSettings({ graphicStyle: data.style as GraphicStyle });
          sfx.click();
        }
        break;
      case 'set-fps': {
        const fps = Number(data.fps);
        if (fps === 10 || fps === 24 || fps === 60) {
          this.updateSettings({ stopMotionFps: fps as StopMotionFps });
          sfx.click();
        }
        break;
      }
      case 'toggle-lighting':
        this.updateSettings({ dynamicLighting: !this.settings.dynamicLighting });
        sfx.click();
        break;
      case 'toggle-weather':
        this.updateSettings({ weatherEffects: !this.settings.weatherEffects });
        sfx.click();
        break;
      case 'toggle-grain':
        this.updateSettings({ clayGrainAndVignette: !this.settings.clayGrainAndVignette });
        sfx.click();
        break;
      case 'toggle-popups':
        this.updateSettings({ showPopups: !this.settings.showPopups });
        sfx.click();
        break;
      case 'toggle-sfx':
        this.updateSettings({ sfxEnabled: !this.settings.sfxEnabled });
        if (this.settings.sfxEnabled) sfx.click();
        break;
      case 'test-sound':
        sfx.testChime();
        break;
      case 'save-now':
        this.sim.save();
        sfx.hire();
        this.sim.addPopup(0.5, Math.max(0.5, s.floorsUnlocked - 0.3), '💾 GAME SAVED!', '#4ade80', 1.1);
        break;
      case 'reset-tower':
        this.sim.resetCurrentTower();
        this.settingsOpen = false;
        this.onCenterTower();
        sfx.buildStart();
        break;
      case 'return-title':
        this.sim.save();
        this.sim.leaveVisit();
        this.settingsOpen = false;
        this.titleOpen = true;
        sfx.click();
        break;
      case 'pick-accent':
        if (data.color) this.draftAccent = data.color;
        break;
      case 'show-create-account':
        this.creatingAccount = true;
        break;
      case 'cancel-create-account':
        if (this.sim.accountManager.getActiveAccount()) {
          this.creatingAccount = false;
        }
        break;
      case 'submit-create-account': {
        const handleInput = this.root.querySelector<HTMLInputElement>('#acc-handle-input');
        const towerInput = this.root.querySelector<HTMLInputElement>('#acc-tower-input');
        const handle = handleInput?.value || '@baumeister';
        const towerName = towerInput?.value || 'KLEINES KAUFHAUS';
        const acc = this.sim.accountManager.createAccount(handle, towerName, this.draftAccent, this.draftCity);
        this.sim.switchAccount(acc);
        this.creatingAccount = false;
        this.titleOpen = false;
        this.tutorialStep = this.sim.state.tutorialDone ? null : 0;
        this.onCenterTower();
        sfx.levelUp();
        break;
      }
      case 'enter-game': {
        if (!this.sim.accountManager.getActiveAccount()) {
          const acc = this.sim.accountManager.createAccount('@baumeister', 'KLEINES KAUFHAUS', this.draftAccent, this.draftCity);
          this.sim.switchAccount(acc);
        }
        this.titleOpen = false;
        if (!this.sim.state.tutorialDone) this.tutorialStep = 0;
        this.onCenterTower();
        sfx.hire();
        break;
      }
      case 'tutorial-next':
        if (this.tutorialStep !== null) {
          if (this.tutorialStep >= 3) {
            this.tutorialStep = null;
            this.sim.state.tutorialDone = true;
            this.sim.save();
            sfx.levelUp();
          } else {
            this.tutorialStep++;
            sfx.click();
          }
        }
        break;
      case 'tutorial-skip':
        this.tutorialStep = null;
        this.sim.state.tutorialDone = true;
        this.sim.save();
        sfx.click();
        break;
      case 'replay-tutorial':
        this.settingsOpen = false;
        this.titleOpen = false;
        this.tutorialStep = 0;
        sfx.click();
        break;
      case 'switch-account': {
        if (data.accountId) {
          const acc = this.sim.accountManager.selectAccount(data.accountId);
          if (acc) {
            this.sim.switchAccount(acc);
            this.creatingAccount = false;
            this.onCenterTower();
            sfx.hire();
          }
        }
        break;
      }
      case 'save-profile': {
        const handleInput = this.root.querySelector<HTMLInputElement>('#set-handle-input');
        const towerInput = this.root.querySelector<HTMLInputElement>('#set-tower-input');
        const handle = handleInput?.value || s.playerHandle;
        const towerName = towerInput?.value || s.towerName;
        const updated = this.sim.accountManager.updateActiveAccount(handle, towerName);
        if (updated) {
          this.sim.renameTower(updated.towerName, updated.handle);
        }
        sfx.hire();
        break;
      }
      case 'enter-visit': {
        if (!this.sim.accountManager.getActiveAccount()) {
          const acc = this.sim.accountManager.createAccount('@architect', 'TINY GALLERIA', this.draftAccent);
          this.sim.switchAccount(acc);
        }
        this.titleOpen = false;
        this.onlineOpen = true;
        this.sim.syncOnlineSkyline();
        sfx.click();
        break;
      }
      case 'visit-tower':
        if (data.playerId && this.sim.visitPlayerTower(data.playerId)) {
          this.onlineOpen = false;
          this.transitOpen = false;
          this.onCenterTower();
        }
        break;
      case 'leave-visit':
        this.sim.leaveVisit();
        this.onCenterTower();
        break;
      case 'weather':
        this.sim.cycleWeather();
        break;
      case 'collect-all':
        this.sim.collectAllCash();
        break;
      case 'new-floor':
        this.sim.unlockNewFloor();
        break;
      case 'dig-basement':
        if (this.sim.digBasement()) this.onFocusFloor(-s.basementsUnlocked);
        break;
      case 'open-transit':
        s.selectedSlot = null;
        this.onlineOpen = false;
        this.transitOpen = !this.transitOpen;
        break;
      case 'open-online':
        s.selectedSlot = null;
        this.transitOpen = false;
        this.onlineOpen = !this.onlineOpen;
        if (this.onlineOpen) this.sim.syncOnlineSkyline();
        break;
      case 'publish-tower':
        this.sim.publishToSkyline();
        break;
      case 'applaud-neighbor':
        if (data.playerId) this.sim.applaudNeighbor(data.playerId);
        break;
      case 'visit-neighbor':
        if (data.side === 'left' || data.side === 'right') {
          this.onFocusNeighbor(data.side);
        }
        break;
      case 'rename-tower': {
        const name = window.prompt('Enter your Mall / Tower Name:', s.towerName);
        if (name !== null) {
          const handle = window.prompt('Enter your @Architect Handle:', s.playerHandle) ?? s.playerHandle;
          this.sim.renameTower(name, handle);
        }
        break;
      }
      case 'upgrade-elevator':
        this.sim.upgradeElevator();
        break;
      case 'build-helipad':
        if (this.sim.buildHelipad()) this.onFocusFloor(s.floorsUnlocked - 1);
        break;
      case 'build-skybridge':
        if (this.sim.buildSkyBridge()) this.onFocusFloor(3);
        break;
      case 'center':
        this.onCenterTower();
        break;
      case 'goto-underground':
        this.onFocusFloor(-Math.max(1, s.basementsUnlocked));
        break;
      case 'goto-vip': {
        const vip = this.sim.getActiveVip();
        if (vip) {
          this.onFocusFloor(vip.floor);
          this.sim.collectVip(vip.id);
        }
        break;
      }
      case 'claim-goal':
        if (data.goalId) this.sim.claimGoal(data.goalId);
        break;
      case 'open-prestige':
        this.prestigeModalOpen = true;
        break;
      case 'close-prestige':
        this.prestigeModalOpen = false;
        break;
      case 'confirm-prestige':
        if (this.sim.prestigeToNewCity()) {
          this.prestigeModalOpen = false;
          this.onCenterTower();
        }
        break;
      case 'close-drawer':
        s.selectedSlot = null;
        this.transitOpen = false;
        this.onlineOpen = false;
        this.inspectedNeighborId = null;
        break;
      case 'build': {
        const kind = data.kind as RoomKind;
        if (s.selectedSlot && kind) {
          this.sim.buildRoom(s.selectedSlot.floor, s.selectedSlot.slot, kind);
        }
        break;
      }
      case 'repair-room':
        if (s.selectedSlot) this.sim.repairRoom(s.selectedSlot.floor, s.selectedSlot.slot);
        break;
      case 'upgrade-room':
        if (s.selectedSlot) this.sim.upgradeRoom(s.selectedSlot.floor, s.selectedSlot.slot);
        break;
      case 'hire-staff':
        if (s.selectedSlot) this.sim.hireStaff(s.selectedSlot.floor, s.selectedSlot.slot);
        break;
      case 'collect-room':
        if (s.selectedSlot) this.sim.collectRoomCash(s.selectedSlot.floor, s.selectedSlot.slot);
        break;
      case 'demolish-room':
        if (s.selectedSlot) this.sim.demolishRoom(s.selectedSlot.floor, s.selectedSlot.slot);
        break;
      case 'dismiss-offline':
        this.sim.offlineBanner = null;
        break;
    }
    this.forceRender();
  }

  public forceRender() {
    this.lastRenderHash = '';
    this.update();
  }

  public update() {
    // Never blow away an active text input while the user is typing their handle or tower name!
    const activeEl = document.activeElement as HTMLElement | null;
    if (
      activeEl &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
      this.root.contains(activeEl)
    ) {
      return;
    }

    const s = this.sim.state;
    const sel = s.selectedSlot;
    const selRoom = sel ? this.sim.getRoomAt(sel.floor, sel.slot) : undefined;
    const pendingTotal = Math.floor(s.rooms.reduce((acc, r) => acc + r.pendingCash, 0));
    const vip = this.sim.getActiveVip();
    const goal = this.sim.getActiveGoal();
    const canPrestige = this.sim.canPrestige();

    const settingsHash = [
      this.titleOpen ? 1 : 0,
      this.settingsOpen ? 1 : 0,
      this.settingsTab,
      this.creatingAccount ? 1 : 0,
      this.draftAccent,
      this.draftCity,
      this.tutorialStep ?? -1,
      this.sim.accountManager.accounts.length,
      this.sim.accountManager.activeAccountId ?? '',
      this.settings.language,
      this.settings.graphicStyle,
      this.settings.stopMotionFps,
      this.settings.dynamicLighting ? 1 : 0,
      this.settings.weatherEffects ? 1 : 0,
      this.settings.clayGrainAndVignette ? 1 : 0,
      this.settings.showPopups ? 1 : 0,
      this.settings.sfxEnabled ? 1 : 0,
      this.settings.muted ? 1 : 0,
      Math.round(this.settings.masterVolume * 100),
    ].join('|');

    const hash = this.titleOpen
      ? `TITLE|${settingsHash}`
      : [
          Math.floor(s.cash),
          Math.round(s.incomePerSec),
          s.towerStars,
          s.powerProduced,
          s.powerUsed,
          s.avgHappiness,
          Math.floor(s.timeOfDay * 4),
          s.dayCount,
          s.rushHourLabel ?? '',
          s.speedMult,
          s.muted ? 1 : 0,
          s.weather,
          s.prestigeStars,
          canPrestige ? 1 : 0,
          this.prestigeModalOpen ? 1 : 0,
          vip ? `${vip.id}:${vip.floor}` : '',
          goal ? `${goal.id}:${goal.progress}` : '',
          Math.floor(s.feverMeter / 4),
          Math.ceil(s.feverTimer),
          s.floorsUnlocked,
          s.basementsUnlocked,
          s.hasHelipad ? 1 : 0,
          s.hasSkyBridge ? 1 : 0,
          s.elevator.level,
          s.subway.hasStation ? 1 : 0,
          s.onlineNeighbors.length,
          s.applaudedIds.length,
          s.towerName,
          pendingTotal > 0 ? Math.floor(pendingTotal / 5) : 0,
          s.activeEvent?.id ?? '',
          Math.ceil(s.activeEvent?.timeLeft ?? 0),
          sel ? `${sel.floor}:${sel.slot}` : '',
          selRoom
            ? `${selRoom.kind}:${selRoom.level}:${selRoom.staff}:${selRoom.buildProgress >= 1 ? 1 : 0}:${Math.floor(selRoom.condition / 5)}:${Math.floor(selRoom.pendingCash)}`
            : '',
          this.transitOpen ? 1 : 0,
          this.onlineOpen ? 1 : 0,
          this.inspectedNeighborId ?? '',
          this.sim.offlineBanner ? 1 : 0,
          this.sim.visitingTower?.playerId ?? '',
          settingsHash,
        ].join('|');

    if (hash === this.lastRenderHash) return;
    this.lastRenderHash = hash;

    const feverPct =
      s.feverTimer > 0
        ? Math.min(100, Math.round((s.feverTimer / 18) * 100))
        : Math.min(100, Math.round(s.feverMeter));
    const nextFloorCost = getFloorUnlockCost(s.floorsUnlocked);
    const digCost = getBasementUnlockCost(s.basementsUnlocked);
    const elevCost = getElevatorUpgradeCost(s.elevator.level);
    const weatherMeta = WEATHER_LABELS[s.weather];
    const starsStr = '★'.repeat(s.towerStars) + '☆'.repeat(5 - s.towerStars);

    let drawerHtml = '';
    if (this.onlineOpen) {
      const cards = s.onlineNeighbors
        .map((n, idx) => {
          const already = s.applaudedIds.includes(n.playerId);
          const side = idx === 0 ? 'right' : idx === 1 ? 'left' : '';
          const shops = n.rooms
            .slice(0, 4)
            .map((r) => (r.kind in ROOM_CATALOG ? ROOM_CATALOG[r.kind as RoomKind].shortName : r.kind))
            .join(' · ');
          return `
            <div class="build-card" style="flex:0 0 185px;cursor:default;border-color:${n.accentColor || '#38bdf8'}">
              <div class="build-card-top">
                <span>${n.towerName}</span>
                <span style="color:#fde047">${'★'.repeat(n.stars)}</span>
              </div>
              <div class="build-card-meta">
                <span>${n.handle}</span>
                <span>${n.floors}F · +$${n.incomePerSec}/s</span>
              </div>
              <div class="drawer-desc" style="font-size:9px;margin:2px 0">${shops || 'New Mall'}</div>
              <div style="display:flex;gap:4px;margin-top:auto">
                <button class="hud-btn hud-btn-cyan" style="padding:3px 6px;font-size:10px" data-action="visit-tower" data-player-id="${n.playerId}">✈ VISIT</button>
                <button class="hud-btn hud-btn-gold" style="padding:3px 6px;font-size:10px" data-action="applaud-neighbor" data-player-id="${n.playerId}" ${already ? 'disabled' : ''}>
                  👏 ${already ? n.applause : `+1 ($120)`}
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      drawerHtml = `
        <div class="drawer">
          <div class="drawer-header">
            <div class="drawer-title">🌐 ONLINE SKYLINE · ${s.onlineNeighbors.length} NEIGHBORS LIVE</div>
            <div style="display:flex;gap:6px">
              <button class="hud-btn hud-btn-cyan" data-action="publish-tower">☁ PUBLISH MY MALL</button>
              <button class="hud-btn" data-action="rename-tower">✏ RENAME</button>
              <button class="hud-btn" data-action="close-drawer">✕</button>
            </div>
          </div>
          <div class="drawer-desc">
            Your mall <strong>${s.towerName} (${s.playerHandle})</strong> shares the live skyline! Visit neighboring players across the boulevard and send Applause for a +$120 bonus.
          </div>
          <div class="build-grid">${cards}</div>
        </div>
      `;
    } else if (this.transitOpen) {
      drawerHtml = `
        <div class="drawer">
          <div class="drawer-header">
            <div class="drawer-title">🚇 TRANSIT & MEGA-UPGRADES</div>
            <button class="hud-btn" data-action="close-drawer">✕</button>
          </div>
          <div class="drawer-desc">
            Elevators: LV.${s.elevator.level} (${s.elevator.cabs.length} ${s.elevator.cabs.length > 1 ? 'Cabs · Express Active' : 'Cab · Lv.3 unlocks Express'}) ·
            Subway: ${s.subway.hasStation ? `ACTIVE (${s.subway.passengersDelivered} shoppers)` : 'Dig to B3 & build Station'}
          </div>
          <div class="inspector-actions">
            ${
              s.elevator.level < 5
                ? `<button class="hud-btn hud-btn-cyan" data-action="upgrade-elevator" ${s.cash < elevCost ? 'disabled' : ''}>🛗 ELEV LV.${s.elevator.level + 1} (${fmtMoney(elevCost)})</button>`
                : `<span class="synergy-tag">★ MAX ELEVATOR</span>`
            }
            ${
              s.basementsUnlocked < MAX_BASEMENTS
                ? `<button class="hud-btn hud-btn-gold" data-action="dig-basement" ${s.cash < digCost ? 'disabled' : ''}>⛏ DIG B${s.basementsUnlocked + 1}${s.basementsUnlocked === 2 ? ' SUBWAY' : ''} (${fmtMoney(digCost)})</button>`
                : `<span class="synergy-tag">⛏ B1–B3 EXCAVATED</span>`
            }
            ${
              !s.hasHelipad
                ? `<button class="hud-btn hud-btn-primary" data-action="build-helipad" ${s.cash < HELIPAD_COST ? 'disabled' : ''}>🚁 HELIPAD (${fmtMoney(HELIPAD_COST)})</button>`
                : `<span class="synergy-tag">🚁 HELIPAD LIVE</span>`
            }
            ${
              !s.hasSkyBridge
                ? `<button class="hud-btn hud-btn-prestige" data-action="build-skybridge" ${s.cash < SKYBRIDGE_COST || s.floorsUnlocked < 4 ? 'disabled' : ''}>🌉 SKY-BRIDGE ${s.floorsUnlocked < 4 ? '(NEED 4F)' : `(${fmtMoney(SKYBRIDGE_COST)})`}</button>`
                : `<span class="synergy-tag">🌉 SKY-BRIDGE +25%</span>`
            }
          </div>
        </div>
      `;
    } else if (sel && !selRoom) {
      const floorLabel = formatFloorLabel(sel.floor);
      const isBasement = sel.floor < 0;
      const validKinds = ROOM_ORDER.filter((k) => canBuildRoomOnFloor(ROOM_CATALOG[k], sel.floor));
      const cards = validKinds
        .map((kind) => {
          const def = ROOM_CATALOG[kind];
          const locked = s.towerStars < def.unlockStars;
          const cantAfford = s.cash < def.cost;
          const pwrText = def.powerDelta > 0 ? `+${def.powerDelta}⚡` : `${def.powerDelta}⚡`;
          const noiseTag = def.noise >= 2 ? '🔊' : '';
          return `
            <button class="build-card" data-action="build" data-kind="${kind}" ${locked || cantAfford ? 'disabled' : ''}>
              <div class="build-card-top">
                <span>${def.shortName} ${noiseTag}</span>
                <span class="build-swatch" style="background:${def.trimColor}"></span>
              </div>
              <div class="build-card-meta">
                <span>+${def.baseIncome}/s</span>
                <span style="color:${def.powerDelta > 0 ? '#4ade80' : '#94a3b8'}">${pwrText}</span>
              </div>
              <div class="build-card-cost">${locked ? `${def.unlockStars}★ REQ` : fmtMoney(def.cost)}</div>
            </button>
          `;
        })
        .join('');

      drawerHtml = `
        <div class="drawer">
          <div class="drawer-header">
            <div class="drawer-title">${isBasement ? '⛏ BASEMENT' : '🛍 OPEN SHOP / ROOM'} · ${floorLabel} SLOT ${sel.slot + 1}</div>
            <button class="hud-btn" data-action="close-drawer">✕</button>
          </div>
          <div class="build-grid">${cards}</div>
        </div>
      `;
    } else if (sel && selRoom) {
      const def = ROOM_CATALOG[selRoom.kind];
      const upgCost = getRoomUpgradeCost(selRoom);
      const staffCost = Math.round(def.staffCost * (1 + selRoom.staff * 0.55));
      const repairCost = Math.max(25, Math.round((100 - selRoom.condition) * 1.4));
      const ips = Math.round(this.sim.getRoomIncomePerSec(selRoom));
      const peak = isPeakHour(def, s.timeOfDay);
      const synHtml = selRoom.synergies.length
        ? selRoom.synergies
            .map((sy) =>
              sy.multiplier < 0
                ? `<span class="synergy-tag synergy-neg">⚠ ${sy.label} ${Math.round(sy.multiplier * 100)}%</span>`
                : `<span class="synergy-tag">★ ${sy.label} +${Math.round(sy.multiplier * 100)}%</span>`
            )
            .join('')
        : `<span class="drawer-desc">Tip: Pair Bakery + Café, Market + Fashion, or Cinema + Ramen for big synergy bonuses!</span>`;

      drawerHtml = `
        <div class="drawer">
          <div class="drawer-header">
            <div class="drawer-title">
              <span>${def.name} · LV.${selRoom.level}</span>
              <span class="pill-sub">+${fmtMoney(ips)}/s${peak ? ' 🔥PEAK' : ''}</span>
              <span class="pill-cond ${selRoom.condition < 45 ? 'cond-low' : ''}">🔧${Math.round(selRoom.condition)}%</span>
            </div>
            <button class="hud-btn" data-action="close-drawer">✕</button>
          </div>
          <div class="drawer-desc">${def.description}</div>
          <div class="synergy-list">${synHtml}</div>
          <div class="inspector-actions">
            <button class="hud-btn hud-btn-gold" data-action="collect-room">
              💰 COLLECT${selRoom.pendingCash >= 1 ? ` (${fmtMoney(selRoom.pendingCash)})` : ' TIP'}
            </button>
            ${
              selRoom.condition < 90
                ? `<button class="hud-btn hud-btn-primary" data-action="repair-room" ${s.cash < repairCost ? 'disabled' : ''}>🔧 REPAIR (${fmtMoney(repairCost)})</button>`
                : ''
            }
            ${
              selRoom.level < 5
                ? `<button class="hud-btn hud-btn-cyan" data-action="upgrade-room" ${s.cash < upgCost ? 'disabled' : ''}>⬆ LV.${selRoom.level + 1} (${fmtMoney(upgCost)})</button>`
                : `<span class="synergy-tag">★ MAX LV</span>`
            }
            ${
              selRoom.staff < def.maxStaff
                ? `<button class="hud-btn hud-btn-primary" data-action="hire-staff" ${s.cash < staffCost ? 'disabled' : ''}>👤 HIRE ${selRoom.staff}/${def.maxStaff} (${fmtMoney(staffCost)})</button>`
                : `<span class="synergy-tag">FULL STAFF</span>`
            }
            <button class="hud-btn hud-btn-danger" data-action="demolish-room">🗑 50%</button>
          </div>
        </div>
      `;
    }

    const eventHtml = s.activeEvent
      ? `
        <div class="event-banner" style="border-color:${s.activeEvent.accentColor}">
          <span>⚡ ${s.activeEvent.title}</span>
          <span style="color:${s.activeEvent.accentColor}">${s.activeEvent.subtitle}</span>
          <span>${Math.ceil(s.activeEvent.timeLeft)}s</span>
        </div>
      `
      : '';

    const goalHtml = goal
      ? goal.progress >= goal.target
        ? `<button class="hud-btn hud-btn-primary goal-pill" data-action="claim-goal" data-goal-id="${goal.id}">🎯 CLAIM ${goal.label} (+${fmtMoney(goal.rewardCash)})</button>`
        : `<div class="pill goal-pill"><span>🎯 ${goal.label}</span><span class="pill-sub">${Math.min(goal.progress, goal.target)}/${goal.target}</span></div>`
      : '';

    const vipHtml = vip
      ? `<button class="hud-btn hud-btn-vip" data-action="goto-vip" title="Tap to collect Golden VIP crate!">👑 VIP ${formatFloorLabel(vip.floor)}!</button>`
      : '';

    const prestigeModalHtml = this.prestigeModalOpen
      ? `
        <div class="modal-backdrop">
          <div class="modal-card">
            <h2>✨ LAUNCH NEW CITY</h2>
            <p>
              Sell <strong>${s.towerName}</strong> in <strong>${s.cityName}</strong> and expand to a brand new skyline!
              You will earn <strong>+${this.sim.getPendingPrestigeStars()} ★ Prestige Stars</strong> (+${this.sim.getPendingPrestigeStars() * 50}% permanent income).
            </p>
            <div class="inspector-actions" style="justify-content:center">
              <button class="hud-btn hud-btn-prestige" data-action="confirm-prestige">🚀 PRESTIGE NOW</button>
              <button class="hud-btn" data-action="close-prestige">CANCEL</button>
            </div>
          </div>
        </div>
      `
      : '';

    const offlineHtml = this.sim.offlineBanner
      ? `
        <div class="modal-backdrop">
          <div class="modal-card">
            <h2>WELCOME BACK, ARCHITECT!</h2>
            <p>Your mall & subway kept bustling while you were away (${Math.floor(this.sim.offlineBanner.seconds / 60)}m). Collected <strong>${fmtMoney(this.sim.offlineBanner.earned)}</strong>!</p>
            <button class="hud-btn hud-btn-gold" data-action="dismiss-offline">COLLECT & CONTINUE</button>
          </div>
        </div>
      `
      : '';

    const settingsModalHtml = this.settingsOpen ? this.renderSettingsModal() : '';
    const titleScreenHtml = this.titleOpen ? this.renderTitleScreen() : '';

    // If Title Screen is open, render only Title Screen + Settings Modal cleanly over the live city!
    if (this.titleOpen) {
      this.root.innerHTML = `${titleScreenHtml}${settingsModalHtml}`;
      return;
    }

    const isDe = this.settings.language === 'de';
    const tutorialHtml = this.tutorialStep !== null ? this.renderTutorialCard() : '';

    // If Visiting another player's tower, show a dedicated Visit Mode HUD!
    if (this.sim.visitingTower) {
      const vt = this.sim.visitingTower;
      const already = s.applaudedIds.includes(vt.playerId);
      this.root.innerHTML = `
        <div class="hud-top" style="justify-content:center">
          <div class="visit-banner">
            <span>${icon('globe', 14, '#c084fc')} ${isDe ? 'BESUCH BEI' : 'VISITING'} <strong>${vt.towerName}</strong> (${vt.handle} · ${vt.cityName})</span>
            <button class="hud-btn hud-btn-gold" data-action="applaud-neighbor" data-player-id="${vt.playerId}" ${already ? 'disabled' : ''}>
              ${icon('heart', 13)} ${already ? `${isDe ? 'APPLAUDIERT' : 'APPLAUDED'} (${vt.applause})` : `${isDe ? 'APPLAUS' : 'APPLAUD'} (+€120)`}
            </button>
            <button class="hud-btn hud-btn-primary" data-action="leave-visit">${icon('home', 13)} ${isDe ? 'ZURÜCK' : 'MY MALL'}</button>
            <button class="hud-btn icon-only" data-action="open-settings" title="Settings">${icon('settings', 15)}</button>
          </div>
        </div>
        <div class="hud-bottom">
          <div class="dock-bar">
            <button class="hud-btn" data-action="goto-underground">${icon('train', 14)} ${isDe ? 'U-BAHN & KELLER' : 'U-BAHN'}</button>
            <button class="hud-btn" data-action="center">${icon('building', 14)} ${isDe ? 'ZENTRIEREN' : 'CENTER'}</button>
            <button class="hud-btn hud-btn-primary" data-action="leave-visit">${icon('home', 14)} ${isDe ? 'MEIN HAUS' : 'MY MALL'}</button>
          </div>
        </div>
        ${settingsModalHtml}
      `;
      return;
    }

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-group">
          <div class="pill pill-gold">
            ${icon('coins', 14, '#fde047')}
            <span>${fmtMoney(s.cash)}</span>
            <span class="pill-sub">+${fmtMoney(s.incomePerSec)}/s</span>
          </div>
          <div class="pill" title="German City & Star Rating">
            ${icon('mapPin', 13, '#38bdf8')}
            <span>${s.cityName}</span>
            <span style="color:#fde047">${starsStr}</span>
          </div>
          <div class="pill ${s.brownout ? 'pill-danger' : ''}">
            ${icon('zap', 13, s.brownout ? '#fb7185' : '#facc15')}
            <span>${s.powerUsed}/${s.powerProduced}</span>
          </div>
          <div class="pill hide-xs">
            ${icon('smile', 13, '#4ade80')}
            <span>${s.avgHappiness}%</span>
          </div>
        </div>
        <div class="hud-group">
          <div class="pill">
            ${icon('clock', 13, '#d6c7d9')}
            <span>${isDe ? 'T' : 'D'}${s.dayCount} · ${fmtClock(s.timeOfDay)}</span>
            ${s.rushHourLabel ? `<span class="rush-tag hide-xs">${s.rushHourLabel}</span>` : ''}
          </div>
          <button class="hud-btn icon-only" data-action="weather" title="${weatherMeta.tip}">${icon(weatherMeta.icon, 15)}</button>
          <div class="pill hide-xs" title="Rush Fever x3">
            ${icon('flame', 13, s.feverTimer > 0 ? '#f472b6' : '#f59e0b')}
            <div class="fever-bar-wrap"><div class="fever-bar-fill" style="width:${feverPct}%"></div></div>
          </div>
          <button class="hud-btn" data-action="speed" title="Game Speed">${icon('gauge', 13)} ${s.speedMult}x</button>
          <button class="hud-btn icon-only" data-action="mute" title="Mute">${icon(this.settings.muted ? 'volumeX' : 'volume2', 15)}</button>
          <button class="hud-btn icon-only" data-action="open-settings" title="${isDe ? 'Einstellungen' : 'Settings & Account'}">${icon('settings', 15)}</button>
        </div>
      </div>

      <div class="hud-mid-alerts">
        ${eventHtml}
        ${tutorialHtml}
        <div class="hud-group" style="justify-content:center">
          ${vipHtml}
          ${goalHtml}
        </div>
      </div>

      <div class="hud-bottom">
        ${drawerHtml}
        <div class="dock-bar">
          ${
            pendingTotal >= 5
              ? `<button class="hud-btn hud-btn-gold" data-action="collect-all">${icon('coins', 14)} ${fmtMoney(pendingTotal)}</button>`
              : ''
          }
          <button class="hud-btn hud-btn-primary" data-action="new-floor" ${s.cash < nextFloorCost ? 'disabled' : ''}>
            ${icon('plus', 14)} ${formatFloorLabel(s.floorsUnlocked)} (${fmtMoney(nextFloorCost)})
          </button>
          <button class="hud-btn hud-btn-cyan" data-action="open-transit">
            ${icon('train', 14)} ${isDe ? 'U-BAHN & AUFZUG' : 'U-BAHN & ELEV'}
          </button>
          <button class="hud-btn" data-action="goto-underground">${icon('layers', 14)} U-BAHN</button>
          <button class="hud-btn" data-action="center">${icon('building', 14)} ${isDe ? 'MEIN HAUS' : 'MY MALL'}</button>
          <button class="hud-btn hud-btn-prestige" data-action="open-online">${icon('globe', 14)} ${isDe ? 'BESUCHEN' : 'VISIT'} (${s.onlineNeighbors.length})</button>
          ${
            canPrestige
              ? `<button class="hud-btn hud-btn-gold" data-action="open-prestige">${icon('sparkles', 14)} ${isDe ? 'NEUE STADT' : 'NEW CITY'}</button>`
              : ''
          }
        </div>
      </div>

      ${prestigeModalHtml}
      ${offlineHtml}
      ${settingsModalHtml}
    `;
  }

  private renderTutorialCard(): string {
    const isDe = this.settings.language === 'de';
    const steps = isDe
      ? [
          {
            title: 'Willkommen bei STADTBAU!',
            body: 'Du startest klein im Erdgeschoss (EG) mit deiner ersten Bäckerei. Beobachte, wie Kunden einkaufen und am Straßenrand ein deutsches Taxi rufen!',
          },
          {
            title: 'Eröffne dein nächstes Geschäft',
            body: 'Tippe auf ein leeres "+"-Feld im EG und baue ein Kaffeehaus (+25% Kaffee & Kuchen Bonus!) oder einen Wochenmarkt.',
          },
          {
            title: 'Nach oben & zur U-Bahn bauen',
            body: 'Erweitere nach oben (1.OG+) oder grabe U1–U3 aus, um dein Haus direkt mit der gelben Berliner U-Bahn zu verbinden!',
          },
          {
            title: 'Spieler besuchen & Einstellungen',
            body: 'Tippe auf "Besuchen", um andere deutsche Städte anzusehen, und wechsle in den Einstellungen jederzeit zwischen Knet-Look, Pixel-Art, Sound & Sprache.',
          },
        ]
      : [
          {
            title: 'Welcome to STADTBAU!',
            body: 'You start small on the ground floor (EG) with a cozy Bäckerei. Watch shoppers browse, pay, and hail cream German taxis right at the curb!',
          },
          {
            title: 'Open Your Second Shop',
            body: 'Tap any empty "+" slot on EG to build a Kaffeehaus (+25% Kaffee & Kuchen synergy!) or a Wochenmarkt.',
          },
          {
            title: 'Build Up & Dig to the U-Bahn',
            body: 'Expand upward (1.OG+) or dig U1–U3 basements to connect directly to the yellow Berlin U-Bahn below!',
          },
          {
            title: 'Visit Players & Customize',
            body: 'Tap "Visit" to explore other players\' German towers, send Applause, and customize Claymation/Pixel style, Audio, or DE/EN in Settings.',
          },
        ];

    const stepIdx = Math.max(0, Math.min(steps.length - 1, this.tutorialStep ?? 0));
    const cur = steps[stepIdx];
    const isLast = stepIdx === steps.length - 1;

    return `
      <div class="tutorial-card">
        <div class="tutorial-head">
          <span class="tutorial-step">${icon('helpCircle', 13, '#fde047')} ${isDe ? 'ANLEITUNG' : 'TUTORIAL'} ${stepIdx + 1}/${steps.length}</span>
          <button class="hud-btn icon-only" style="padding:3px 6px" data-action="tutorial-skip" title="Skip">${icon('x', 13)}</button>
        </div>
        <div class="tutorial-title">${cur.title}</div>
        <div class="tutorial-body">${cur.body}</div>
        <div class="tutorial-actions">
          <button class="hud-btn" style="padding:5px 10px;font-size:11px" data-action="tutorial-skip">${isDe ? 'Überspringen' : 'Skip'}</button>
          <button class="hud-btn hud-btn-primary" style="padding:5px 12px;font-size:11px" data-action="tutorial-next">
            ${isLast ? `${icon('check', 13)} ${isDe ? 'Los geht’s!' : 'Got it!'}` : `${isDe ? 'Weiter' : 'Next'} ${icon('chevronRight', 13)}`}
          </button>
        </div>
      </div>
    `;
  }

  private renderTitleScreen(): string {
    const isDe = this.settings.language === 'de';
    const active = this.sim.accountManager.getActiveAccount();
    const allAccounts = this.sim.accountManager.accounts;
    const styleLabel = this.settings.graphicStyle === 'claymation' ? '2.5D CLAYMATION' : 'RETRO PIXEL';

    const accentDots = ACCOUNT_ACCENTS.map(
      (col) =>
        `<button class="accent-dot ${this.draftAccent === col ? 'active' : ''}" style="background:${col}" data-action="pick-accent" data-color="${col}" title="Pick Accent"></button>`
    ).join('');

    const cityPills = GERMAN_CITIES.map(
      (city) =>
        `<button class="hud-btn ${this.draftCity === city ? 'hud-btn-gold' : ''}" style="padding:4px 8px;font-size:11px" data-action="pick-city" data-city="${city}">${city}</button>`
    ).join('');

    const accountSection = this.creatingAccount || !active
      ? `
        <div class="account-box">
          <div class="account-box-title">${icon('user', 13, '#fde047')} ${isDe ? 'BAUMEISTER-KONTO ERSTELLEN' : 'CREATE ARCHITECT ACCOUNT'}</div>
          <div class="account-inputs-grid">
            <input id="acc-handle-input" class="clay-input" maxlength="16" placeholder="@deinname" value="${active ? '' : '@baumeister'}" />
            <input id="acc-tower-input" class="clay-input" maxlength="18" placeholder="${isDe ? 'Hausname' : 'Mall Name'}" value="${active ? '' : 'KLEINES KAUFHAUS'}" />
          </div>
          <div class="account-label">${icon('mapPin', 12, '#38bdf8')} ${isDe ? 'Startstadt wählen' : 'Choose German City'}</div>
          <div class="city-pill-row">${cityPills}</div>
          <div class="accent-row">
            <span class="account-label">${icon('palette', 12, '#f472b6')} ${isDe ? 'Farbe:' : 'Badge:'}</span>
            ${accentDots}
          </div>
          <div class="title-actions-row">
            <button class="hud-btn hud-btn-primary hud-btn-lg" data-action="submit-create-account">${icon('play', 14)} ${isDe ? 'KLEIN STARTEN (EG)' : 'START SMALL (EG)'}</button>
            ${active ? `<button class="hud-btn" data-action="cancel-create-account">${icon('arrowLeft', 14)}</button>` : ''}
          </div>
        </div>
      `
      : `
        <div class="account-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <div>
              <div style="font-size:14px;font-weight:800;color:${active.accentColor}">${active.towerName}</div>
              <div style="font-size:11px;color:var(--muted);display:flex;align-items:center;gap:6px">
                <span>${active.handle}</span> · <span>${this.sim.state.cityName}</span> · <span>${fmtMoney(this.sim.state.cash)}</span>
              </div>
            </div>
            <button class="hud-btn" style="padding:5px 9px;font-size:11px" data-action="show-create-account">${icon('plus', 12)} ${isDe ? 'NEU' : 'NEW'}</button>
          </div>
          ${
            allAccounts.length > 1
              ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:2px">
                  ${allAccounts
                    .map(
                      (a) =>
                        `<button class="hud-btn ${a.id === active.id ? 'hud-btn-gold' : ''}" style="padding:4px 8px;font-size:11px" data-action="switch-account" data-account-id="${a.id}">${a.handle}</button>`
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>
        <div class="title-actions">
          <button class="hud-btn hud-btn-primary hud-btn-lg" data-action="enter-game">${icon('play', 15)} ${isDe ? 'WEITERSPIELEN' : 'PLAY · CONTINUE'}</button>
          <div class="title-actions-row">
            <button class="hud-btn hud-btn-prestige" data-action="enter-visit">${icon('globe', 14)} ${isDe ? 'BESUCHEN' : 'VISIT PLAYERS'}</button>
            <button class="hud-btn" data-action="open-settings">${icon('settings', 14)} ${isDe ? 'OPTIONEN' : 'SETTINGS'}</button>
          </div>
        </div>
      `;

    return `
      <div class="title-backdrop">
        <div class="title-card">
          ${titleIllustrationSvg()}
          <div class="title-header-row">
            <div>
              <div class="title-badge">${styleLabel} · GERMANY</div>
              <h1 class="title-logo">STADTBAU TYCOON</h1>
            </div>
            <div class="lang-switch">
              <button class="hud-btn ${!isDe ? 'hud-btn-gold' : ''}" style="padding:4px 8px;font-size:11px" data-action="set-lang" data-lang="en">EN</button>
              <button class="hud-btn ${isDe ? 'hud-btn-gold' : ''}" style="padding:4px 8px;font-size:11px" data-action="set-lang" data-lang="de">DE</button>
            </div>
          </div>
          ${accountSection}
          ${
            this.creatingAccount || !active
              ? `<button class="hud-btn" style="width:100%" data-action="open-settings">${icon('settings', 14)} ${isDe ? 'GRAFIK & AUDIO EINSTELLUNGEN' : 'GRAPHICS & AUDIO SETTINGS'}</button>`
              : ''
          }
        </div>
      </div>
    `;
  }

  private renderSettingsModal(): string {
    const isDe = this.settings.language === 'de';
    const st = this.settings;
    const s = this.sim.state;
    const active = this.sim.accountManager.getActiveAccount();
    const allAccounts = this.sim.accountManager.accounts;
    let bodyHtml = '';

    if (this.settingsTab === 'graphics') {
      bodyHtml = `
        <div class="settings-list">
          <div class="setting-row">
            <div>${isDe ? 'Sprache / Language' : 'Language / Sprache'}<small>${isDe ? 'Sofort zwischen Deutsch & Englisch wechseln' : 'Switch live between English & Deutsch'}</small></div>
            <div class="setting-controls">
              <button class="hud-btn ${st.language === 'en' ? 'hud-btn-gold' : ''}" data-action="set-lang" data-lang="en">🇬🇧 EN</button>
              <button class="hud-btn ${st.language === 'de' ? 'hud-btn-gold' : ''}" data-action="set-lang" data-lang="de">🇩🇪 DE</button>
            </div>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Grafikstil' : 'Graphic Style'}<small>${isDe ? 'Live wechseln zwischen 2.5D Knete & Retro Pixel' : 'Switch live between 2.5D Claymation & Retro Pixel Art'}</small></div>
            <div class="setting-controls">
              <button class="hud-btn ${st.graphicStyle === 'claymation' ? 'hud-btn-gold' : ''}" data-action="set-style" data-style="claymation">🏺 Clay</button>
              <button class="hud-btn ${st.graphicStyle === 'pixel' ? 'hud-btn-gold' : ''}" data-action="set-style" data-style="pixel">👾 Pixel</button>
            </div>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Stop-Motion FPS' : 'Animation Feel'}<small>${isDe ? 'Stop-Motion Bildrate für Figuren & Fahrzeuge' : 'Stop-motion frame stepping for characters & vehicles'}</small></div>
            <div class="setting-controls">
              <button class="hud-btn ${st.stopMotionFps === 10 ? 'hud-btn-cyan' : ''}" data-action="set-fps" data-fps="10">10</button>
              <button class="hud-btn ${st.stopMotionFps === 24 ? 'hud-btn-cyan' : ''}" data-action="set-fps" data-fps="24">24</button>
              <button class="hud-btn ${st.stopMotionFps === 60 ? 'hud-btn-cyan' : ''}" data-action="set-fps" data-fps="60">60</button>
            </div>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Dynamisches Licht' : 'Dynamic Lighting & Glow'}<small>${isDe ? 'Tag/Nacht-Beleuchtung & warme Raumlichter' : 'Day/night studio shading & warm room pools'}</small></div>
            <button class="hud-btn ${st.dynamicLighting ? 'hud-btn-primary' : ''}" data-action="toggle-lighting">${st.dynamicLighting ? 'ON' : 'OFF'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Wettereffekte' : 'Weather Effects'}<small>${isDe ? 'Schnee, Regen & Frühlingsblüten' : 'Falling clay snow, rain & cherry blossoms'}</small></div>
            <button class="hud-btn ${st.weatherEffects ? 'hud-btn-primary' : ''}" data-action="toggle-weather">${st.weatherEffects ? 'ON' : 'OFF'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Knet-Textur & Vignette' : 'Clay Grain & Studio Vignette'}<small>${isDe ? 'Handgemachte Knet-Oberfläche' : 'Handcrafted polymer-clay texture overlay'}</small></div>
            <button class="hud-btn ${st.clayGrainAndVignette ? 'hud-btn-primary' : ''}" data-action="toggle-grain">${st.clayGrainAndVignette ? 'ON' : 'OFF'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Euro-Popups' : 'Floating Euro Popups'}<small>${isDe ? '+€ Einnahmen in der Welt anzeigen' : 'Show +€ income & synergy popups in world'}</small></div>
            <button class="hud-btn ${st.showPopups ? 'hud-btn-primary' : ''}" data-action="toggle-popups">${st.showPopups ? 'ON' : 'OFF'}</button>
          </div>
        </div>
      `;
    } else if (this.settingsTab === 'audio') {
      const volPct = Math.round(st.masterVolume * 100);
      bodyHtml = `
        <div class="settings-list">
          <div class="setting-row">
            <div>${isDe ? 'Gesamtlautstärke' : 'Master Volume'}<small>${isDe ? 'Lautstärke aller Spielgeräusche' : 'Adjust all game audio output'}</small></div>
            <div class="setting-controls">
              <input class="clay-range" type="range" min="0" max="100" value="${volPct}" data-action="set-volume" />
              <span id="vol-pct-label" style="min-width:34px;text-align:right">${volPct}%</span>
            </div>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Stummschalten' : 'Mute All Audio'}<small>${isDe ? 'Sofort stumm (Taste: M)' : 'Instant silence toggle (shortcut: M)'}</small></div>
            <button class="hud-btn ${st.muted ? 'hud-btn-danger' : 'hud-btn-primary'}" data-action="mute">${st.muted ? '🔇 MUTED' : '🔊 ACTIVE'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Soundeffekte (SFX)' : 'Sound Effects (SFX)'}<small>${isDe ? 'Münzen, Aufzug-Ding & Baugeräusche' : 'Coins, elevator ding, build & upgrade chimes'}</small></div>
            <button class="hud-btn ${st.sfxEnabled ? 'hud-btn-primary' : ''}" data-action="toggle-sfx">${st.sfxEnabled ? 'ON' : 'OFF'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Sound testen' : 'Test Audio Output'}<small>${isDe ? 'Testklang abspielen' : 'Play a test chime at current volume'}</small></div>
            <button class="hud-btn hud-btn-gold" data-action="test-sound">🔔 ${isDe ? 'TESTKLANG' : 'TEST CHIME'}</button>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="settings-list">
          <div class="account-box">
            <div style="font-size:11px;font-weight:800;color:#fde047">${isDe ? 'AKTIVES KONTO' : 'ACTIVE ACCOUNT PROFILE'} · 🇩🇪 ${s.cityName}</div>
            <input id="set-handle-input" class="clay-input" maxlength="16" value="${s.playerHandle}" placeholder="@handle" />
            <input id="set-tower-input" class="clay-input" maxlength="18" value="${s.towerName}" placeholder="Kaufhaus Name" />
            <button class="hud-btn hud-btn-cyan" data-action="save-profile">☁ ${isDe ? 'SPEICHERN & TEILEN' : 'SAVE & PUBLISH PROFILE'}</button>
          </div>
          ${
            allAccounts.length > 0
              ? `<div class="setting-row" style="flex-direction:column;align-items:flex-start;gap:6px">
                  <div>${isDe ? 'Konto wechseln' : 'Switch Account'} (${allAccounts.length})</div>
                  <div style="display:flex;gap:5px;flex-wrap:wrap">
                    ${allAccounts
                      .map(
                        (a) =>
                          `<button class="hud-btn ${a.id === active?.id ? 'hud-btn-gold' : ''}" style="padding:4px 8px;font-size:11px" data-action="switch-account" data-account-id="${a.id}">${a.handle}</button>`
                      )
                      .join('')}
                  </div>
                </div>`
              : ''
          }
          <div class="setting-row">
            <div>${isDe ? 'Manuell speichern' : 'Manual Save'}<small>${isDe ? 'Speichert dein Kaufhaus sofort' : 'Saves your tower immediately to this account'}</small></div>
            <button class="hud-btn hud-btn-primary" data-action="save-now">💾 ${isDe ? 'SPEICHERN' : 'SAVE NOW'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Neu klein starten (EG)' : 'Restart Small (EG)'}<small>${isDe ? 'Auf kleine EG-Bäckerei zurücksetzen' : 'Reset this account back to EG starter Bäckerei'}</small></div>
            <button class="hud-btn hud-btn-danger" data-action="reset-tower">↺ RESET</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Anleitung wiederholen' : 'Replay Tutorial'}<small>${isDe ? 'Schritt-für-Schritt Einführung anzeigen' : 'Show step-by-step gameplay guide'}</small></div>
            <button class="hud-btn hud-btn-cyan" data-action="replay-tutorial">${icon('helpCircle', 13)} ${isDe ? 'STARTEN' : 'REPLAY'}</button>
          </div>
          <div class="setting-row">
            <div>${isDe ? 'Startseite' : 'Title Screen'}<small>${isDe ? 'Zurück zur Startseite & Kontowahl' : 'Return to start page & account switcher'}</small></div>
            <button class="hud-btn" data-action="return-title">${icon('home', 13)} ${isDe ? 'STARTSEITE' : 'TITLE PAGE'}</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="modal-backdrop" style="z-index:50">
        <div class="modal-card">
          <div class="drawer-header">
            <h2 style="margin:0">⚙ ${isDe ? 'EINSTELLUNGEN' : 'SETTINGS'}</h2>
            <button class="hud-btn" data-action="close-settings">✕</button>
          </div>
          <div class="settings-tabs">
            <button class="hud-btn ${this.settingsTab === 'graphics' ? 'active' : ''}" data-action="settings-tab" data-tab="graphics">🎨 ${isDe ? 'Grafik' : 'Graphics'}</button>
            <button class="hud-btn ${this.settingsTab === 'audio' ? 'active' : ''}" data-action="settings-tab" data-tab="audio">🔊 Audio</button>
            <button class="hud-btn ${this.settingsTab === 'account' ? 'active' : ''}" data-action="settings-tab" data-tab="account">👤 ${isDe ? 'Konto' : 'Account'}</button>
          </div>
          ${bodyHtml}
        </div>
      </div>
    `;
  }
}
