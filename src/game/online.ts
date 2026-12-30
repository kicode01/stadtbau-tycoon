import type { GameState, OnlinePlayerTower } from './types';

export const FALLBACK_NEIGHBORS: OnlinePlayerTower[] = [
  {
    playerId: 'comm_lena_berlin',
    handle: '@lena.berlin',
    towerName: 'ALEXANDER-GALERIE',
    cityName: 'Berlin',
    floors: 5,
    basements: 2,
    stars: 3,
    incomePerSec: 440,
    hasHelipad: true,
    hasSubway: true,
    applause: 24,
    accentColor: '#facc15',
    rooms: [
      { floor: 0, slot: 0, kind: 'bakery', level: 2 },
      { floor: 0, slot: 1, kind: 'market', level: 2 },
      { floor: 0, slot: 2, kind: 'cafe', level: 2 },
      { floor: 1, slot: 0, kind: 'boutique', level: 2 },
      { floor: 1, slot: 1, kind: 'bookstore', level: 2 },
      { floor: 2, slot: 1, kind: 'ramen', level: 3 },
      { floor: 3, slot: 1, kind: 'zen', level: 2 },
      { floor: 4, slot: 1, kind: 'penthouse', level: 1 },
    ],
    updatedAt: Date.now() - 120_000,
  },
  {
    playerId: 'comm_lukas_muc',
    handle: '@lukas.muc',
    towerName: 'VIKTUALIENHOF',
    cityName: 'München',
    floors: 4,
    basements: 1,
    stars: 2,
    incomePerSec: 290,
    hasHelipad: false,
    hasSubway: false,
    applause: 16,
    accentColor: '#38bdf8',
    rooms: [
      { floor: 0, slot: 0, kind: 'bakery', level: 2 },
      { floor: 0, slot: 1, kind: 'cafe', level: 2 },
      { floor: 1, slot: 0, kind: 'boutique', level: 2 },
      { floor: 1, slot: 2, kind: 'cinema', level: 1 },
      { floor: 2, slot: 1, kind: 'zen', level: 2 },
      { floor: 3, slot: 1, kind: 'loft', level: 2 },
    ],
    updatedAt: Date.now() - 240_000,
  },
  {
    playerId: 'comm_finn_hh',
    handle: '@finn.hh',
    towerName: 'ELB-PASSAGE',
    cityName: 'Hamburg',
    floors: 3,
    basements: 1,
    stars: 2,
    incomePerSec: 215,
    hasHelipad: false,
    hasSubway: false,
    applause: 12,
    accentColor: '#f472b6',
    rooms: [
      { floor: 0, slot: 0, kind: 'market', level: 2 },
      { floor: 0, slot: 1, kind: 'techstore', level: 2 },
      { floor: 1, slot: 0, kind: 'startup', level: 2 },
      { floor: 2, slot: 1, kind: 'loft', level: 1 },
    ],
    updatedAt: Date.now() - 300_000,
  },
];

export class OnlineSkylineClient {
  public online = false;

  public async fetchSkyline(selfPlayerId: string): Promise<OnlinePlayerTower[]> {
    try {
      const res = await fetch('/api/skyline');
      if (!res.ok) throw new Error('offline');
      const data = await res.json();
      if (Array.isArray(data.towers)) {
        this.online = true;
        return (data.towers as OnlinePlayerTower[]).filter((t) => t.playerId !== selfPlayerId);
      }
    } catch {
      this.online = false;
    }
    return FALLBACK_NEIGHBORS;
  }

  public async publishTower(state: GameState): Promise<OnlinePlayerTower[]> {
    const payload: OnlinePlayerTower = {
      playerId: state.playerId,
      handle: state.playerHandle,
      towerName: state.towerName,
      cityName: state.cityName,
      floors: state.floorsUnlocked,
      basements: state.basementsUnlocked,
      stars: state.towerStars,
      incomePerSec: Math.round(state.incomePerSec),
      hasHelipad: state.hasHelipad,
      hasSubway: state.subway.hasStation,
      applause: 0,
      accentColor: '#fde047',
      rooms: state.rooms
        .filter((r) => r.buildProgress >= 1)
        .map((r) => ({ floor: r.floor, slot: r.slot, kind: r.kind, level: r.level })),
      updatedAt: Date.now(),
    };
    try {
      const res = await fetch('/api/skyline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tower: payload }),
      });
      if (!res.ok) throw new Error('offline');
      const data = await res.json();
      if (Array.isArray(data.towers)) {
        this.online = true;
        return (data.towers as OnlinePlayerTower[]).filter((t) => t.playerId !== state.playerId);
      }
    } catch {
      this.online = false;
    }
    return state.onlineNeighbors.length > 0 ? state.onlineNeighbors : FALLBACK_NEIGHBORS;
  }

  public async applaudTower(targetId: string, selfPlayerId: string): Promise<OnlinePlayerTower[] | null> {
    try {
      const res = await fetch('/api/skyline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'applaud', targetId }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (Array.isArray(data.towers)) {
        this.online = true;
        return (data.towers as OnlinePlayerTower[]).filter((t) => t.playerId !== selfPlayerId);
      }
    } catch {
      this.online = false;
    }
    return null;
  }
}
