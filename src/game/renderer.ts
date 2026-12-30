import { hash2 } from '@pixelcore/core/rng.js';
import {
  MAX_BASEMENTS,
  ROOM_CATALOG,
  ROOMS_PER_FLOOR,
  formatFloorLabel,
  getBasementUnlockCost,
  getFloorUnlockCost,
  isPeakHour,
} from './catalog';
import { ART_ROOM_H, ART_ROOM_W, drawDetailedRoom, setArtStyle } from './roomArt';
import { clayBlob, clayBox, getClayGrainCanvas, roundedPath } from './clay';
import { DEFAULT_SETTINGS, type GameSettings } from './settings';
import type { EmojiMood, GameState, OnlinePlayerTower, RoomInstance, RoomKind, Tenant, WeatherKind } from './types';
import { PixelFxManager } from './vfx';

// High-Detail Cutaway World Metrics (4x room pixel density!)
export const ROOM_W = ART_ROOM_W; // 108 px
export const ROOM_H = ART_ROOM_H; // 50 px
export const WALL_T = 6;
export const SHAFT_W = 28;
export const TOWER_W = WALL_T + ROOM_W * ROOMS_PER_FLOOR + SHAFT_W + WALL_T; // 364 px
export const TOWER_X = 40;
export const GROUND_Y = 0;
export const STREET_H = 26; // Dedicated unobstructed boulevard & road band between 1F and B1!
export const SUBWAY_FLOOR = -4; // Metro Line & Concourse sits cleanly BELOW B1-B3 so basements never block it!

// 3-flight zig-zag switchback subway staircase geometry (replaces straight vertical ladder!)
function getSwitchbackStairsPos(
  prog: number,
  topY: number,
  botY: number,
  goingUp = false
): { worldX: number; worldY: number; facing: 1 | -1 } {
  const p = Math.max(0, Math.min(1, prog));
  const y1 = lerp(topY, botY, 0.33);
  const y2 = lerp(topY, botY, 0.66);
  const leftX = 419;
  const rightX = 449;
  let worldX: number;
  let worldY: number;
  let downFacing: 1 | -1;

  if (p <= 0.3) {
    const t = p / 0.3;
    worldX = lerp(rightX, leftX, t);
    worldY = lerp(topY, y1, t);
    downFacing = -1;
  } else if (p <= 0.35) {
    worldX = leftX;
    worldY = y1;
    downFacing = 1;
  } else if (p <= 0.65) {
    const t = (p - 0.35) / 0.3;
    worldX = lerp(leftX, rightX, t);
    worldY = lerp(y1, y2, t);
    downFacing = 1;
  } else if (p <= 0.7) {
    worldX = rightX;
    worldY = y2;
    downFacing = -1;
  } else {
    const t = (p - 0.7) / 0.3;
    worldX = lerp(rightX, 412, t);
    worldY = lerp(y2, botY, t);
    downFacing = -1;
  }
  return { worldX, worldY, facing: goingUp ? (downFacing === 1 ? -1 : 1) : downFacing };
}

export function floorTopY(floor: number): number {
  return floor >= 0 ? GROUND_Y - (floor + 1) * ROOM_H : STREET_H + (-floor - 1) * ROOM_H;
}

export function floorBottomY(floor: number): number {
  return floorTopY(floor) + ROOM_H;
}

export function floorFloatBottomY(floorFloat: number): number {
  if (floorFloat >= 0) return GROUND_Y - floorFloat * ROOM_H;
  if (floorFloat > -1) {
    // Smoothly interpolate elevator cab across the street band between 1F (0) and B1 (-1)
    const t = -floorFloat; // 0..1
    return GROUND_Y + t * (STREET_H + ROOM_H);
  }
  return STREET_H + (-floorFloat) * ROOM_H;
}

// Online Neighboring Player Towers flanking across the boulevard!
export const NEIGHBOR_W = 148;
export const NEIGHBOR_RIGHT_X = TOWER_X + TOWER_W + 74;
export const NEIGHBOR_LEFT_X = TOWER_X - 74 - NEIGHBOR_W;

export type HitTarget =
  | { type: 'vip'; tenantId: string; floor: number }
  | { type: 'room'; floor: number; slot: number }
  | { type: 'empty_slot'; floor: number; slot: number }
  | { type: 'neighbor'; playerId: string }
  | { type: 'new_floor' }
  | { type: 'dig_basement' }
  | { type: 'elevator' }
  | { type: 'none' };

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRGB(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t)),
  ];
}

function rgbStr(c: [number, number, number], a = 1): string {
  return a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

export class PixelRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private pixelCanvas: HTMLCanvasElement;
  private pctx: CanvasRenderingContext2D;
  private lightCanvas: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;

  public viewW = 640;
  public viewH = 360;
  public scale = 2;
  public isPortrait = false;

  public camX = 0;
  public camY = -200;
  public targetCamX = 0;
  public targetCamY = -200;
  private userPanned = false;

  public vfx = new PixelFxManager();
  private clock = 0;
  private stopClock = 0; // Configurable stop-motion claymation clock (10/24/60 FPS)!
  private grainPattern: CanvasPattern | null = null;
  public settings: GameSettings = { ...DEFAULT_SETTINGS };

  public applySettings(next: GameSettings) {
    const styleChanged = this.settings.graphicStyle !== next.graphicStyle;
    this.settings = { ...next };
    setArtStyle(next.graphicStyle);
    this.canvas.style.imageRendering = next.graphicStyle === 'pixel' ? 'pixelated' : 'auto';
    if (styleChanged) {
      this.resize();
    }
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;

    this.pixelCanvas = document.createElement('canvas');
    const pctx = this.pixelCanvas.getContext('2d');
    if (!pctx) throw new Error('Offscreen 2D context unavailable');
    this.pctx = pctx;

    this.lightCanvas = document.createElement('canvas');
    const lctx = this.lightCanvas.getContext('2d');
    if (!lctx) throw new Error('Lightmap 2D context unavailable');
    this.lctx = lctx;

    this.grainPattern = this.ctx.createPattern(getClayGrainCanvas(), 'repeat');
    this.resize();
  }

  public resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    this.isPortrait = cssH > cssW * 1.05;

    const targetInternalW = this.isPortrait ? 380 : 640;
    const rawW = Math.max(320, Math.round(cssW * dpr));
    const rawH = Math.max(240, Math.round(cssH * dpr));

    if (this.settings.graphicStyle === 'pixel') {
      // Crisp integer pixel-art scaling
      this.scale = Math.max(1, Math.round(rawW / targetInternalW));
      this.viewW = Math.max(300, Math.floor(rawW / this.scale));
      this.viewH = Math.max(240, Math.floor(rawH / this.scale));
      this.canvas.width = this.viewW * this.scale;
      this.canvas.height = this.viewH * this.scale;
    } else {
      // Smooth native Hi-DPI rendering for crisp 2.5D claymation diorama!
      this.scale = rawW / targetInternalW;
      this.viewW = targetInternalW;
      this.viewH = rawH / this.scale;
      this.canvas.width = rawW;
      this.canvas.height = rawH;
    }

    this.pixelCanvas.width = Math.ceil(this.viewW);
    this.pixelCanvas.height = Math.ceil(this.viewH);
    this.lightCanvas.width = Math.ceil(this.viewW);
    this.lightCanvas.height = Math.ceil(this.viewH);

    const smooth = this.settings.graphicStyle !== 'pixel';
    this.ctx.imageSmoothingEnabled = smooth;
    if (smooth) this.ctx.imageSmoothingQuality = 'high';
    this.pctx.imageSmoothingEnabled = smooth;
    this.lctx.imageSmoothingEnabled = smooth;

    if (!this.userPanned) {
      this.centerDefaultCamera(1, 0);
    }
  }

  public centerDefaultCamera(floorsUnlocked: number, basementsUnlocked = 1) {
    if (this.isPortrait) {
      this.targetCamX = TOWER_X + TOWER_W / 2 - this.viewW / 2;
    } else {
      // Frame your detailed Hero Mall + right neighboring online player tower!
      const center = TOWER_X + TOWER_W * 0.64;
      this.targetCamX = center - this.viewW / 2;
    }
    const groundScreenPos = this.isPortrait ? this.viewH * 0.62 : this.viewH * 0.6;
    const topFloorY = -floorsUnlocked * ROOM_H;
    this.targetCamY = Math.min(GROUND_Y - groundScreenPos, topFloorY - 62 + basementsUnlocked * 8);
    this.camX = this.targetCamX;
    this.camY = this.targetCamY;
  }

  public panBy(screenDx: number, screenDy: number, floorsUnlocked: number, basementsUnlocked = 3) {
    this.userPanned = true;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const wx = (screenDx * dpr) / this.scale;
    const wy = (screenDy * dpr) / this.scale;
    this.targetCamX -= wx;
    this.targetCamY -= wy;
    this.clampCamera(floorsUnlocked, basementsUnlocked);
  }

  public scrollVertical(deltaY: number, floorsUnlocked: number, basementsUnlocked = 3) {
    this.userPanned = true;
    this.targetCamY += deltaY * 0.45;
    this.clampCamera(floorsUnlocked, basementsUnlocked);
  }

  public focusFloor(floor: number) {
    const floorCenterY = floorTopY(floor) + ROOM_H / 2;
    this.targetCamY = floorCenterY - this.viewH * 0.5;
  }

  public focusNeighbor(side: 'left' | 'right') {
    const nx = side === 'right' ? NEIGHBOR_RIGHT_X + NEIGHBOR_W / 2 : NEIGHBOR_LEFT_X + NEIGHBOR_W / 2;
    this.targetCamX = nx - this.viewW / 2;
    this.focusFloor(1);
  }

  private clampCamera(floorsUnlocked: number, basementsUnlocked: number) {
    const minX = NEIGHBOR_LEFT_X - 40;
    const maxX = Math.max(minX, NEIGHBOR_RIGHT_X + NEIGHBOR_W + 40 - this.viewW);
    this.targetCamX = Math.max(minX, Math.min(maxX, this.targetCamX));

    const maxTopY = -(floorsUnlocked + 2) * ROOM_H - 90;
    const maxBottomY = STREET_H + Math.max(4, basementsUnlocked + 1) * ROOM_H + 70 - this.viewH;
    this.targetCamY = Math.max(maxTopY, Math.min(maxBottomY, this.targetCamY));
  }

  public roomCenterWorld(floor: number, slot: number): { x: number; y: number } {
    return {
      x: TOWER_X + WALL_T + slot * ROOM_W + ROOM_W / 2,
      y: floorTopY(floor) + ROOM_H / 2,
    };
  }

  public tenantWorldPos(floor: number, normX: number): { x: number; y: number } {
    const floorW = ROOM_W * ROOMS_PER_FLOOR;
    return {
      x: TOWER_X + WALL_T + normX * (floorW - 14) + 7,
      y: floorBottomY(floor) - 16,
    };
  }

  public hitTest(clientX: number, clientY: number, state: GameState): HitTarget {
    const rect = this.canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const wx = this.camX + nx * this.viewW;
    const wy = this.camY + ny * this.viewH;

    // 0. Clickable Golden VIP guests FIRST
    for (const t of state.tenants) {
      if (t.role !== 'vip' || t.state === 'riding_elevator') continue;
      const pos = this.tenantWorldPos(t.floor, t.x);
      if (Math.abs(wx - pos.x) <= 15 && Math.abs(wy - pos.y) <= 18) {
        return { type: 'vip', tenantId: t.id, floor: t.floor };
      }
    }

    const roofY = GROUND_Y - state.floorsUnlocked * ROOM_H;
    const basementBottomY = STREET_H + state.basementsUnlocked * ROOM_H;

    // 1. Rooftop "+ FLOOR" banner
    if (
      wx >= TOWER_X + 60 &&
      wx <= TOWER_X + TOWER_W - 60 &&
      wy >= roofY - 26 &&
      wy <= roofY - 4
    ) {
      return { type: 'new_floor' };
    }

    // 2. Underground "+ DIG B#" banner
    if (
      state.basementsUnlocked < MAX_BASEMENTS &&
      wx >= TOWER_X + 60 &&
      wx <= TOWER_X + TOWER_W - 60 &&
      wy >= basementBottomY + 4 &&
      wy <= basementBottomY + 26
    ) {
      return { type: 'dig_basement' };
    }

    // 3. Elevator shaft
    const shaftX = TOWER_X + WALL_T + ROOM_W * ROOMS_PER_FLOOR;
    if (wx >= shaftX && wx <= shaftX + SHAFT_W && wy <= basementBottomY && wy >= roofY) {
      return { type: 'elevator' };
    }

    // 4. Tower & Basement room slots (skipping the unobstructed STREET_H boulevard band!)
    if (wx >= TOWER_X + WALL_T && wx < shaftX) {
      let floor: number | null = null;
      if (wy <= GROUND_Y && wy > roofY) {
        floor = Math.floor((GROUND_Y - wy) / ROOM_H);
      } else if (wy >= STREET_H && wy < basementBottomY) {
        floor = -1 - Math.floor((wy - STREET_H) / ROOM_H);
      }
      const slot = Math.floor((wx - (TOWER_X + WALL_T)) / ROOM_W);
      if (
        floor !== null &&
        floor >= -state.basementsUnlocked &&
        floor < state.floorsUnlocked &&
        slot >= 0 &&
        slot < ROOMS_PER_FLOOR
      ) {
        const existing = state.rooms.find((r) => r.floor === floor && r.slot === slot);
        return existing ? { type: 'room', floor, slot } : { type: 'empty_slot', floor, slot };
      }
    }

    // 5. Clickable Online Neighbor Player Towers!
    const rightNeighbor = state.onlineNeighbors[0];
    if (rightNeighbor) {
      const topY = GROUND_Y - rightNeighbor.floors * ROOM_H;
      if (wx >= NEIGHBOR_RIGHT_X && wx <= NEIGHBOR_RIGHT_X + NEIGHBOR_W && wy >= topY && wy <= GROUND_Y) {
        return { type: 'neighbor', playerId: rightNeighbor.playerId };
      }
    }
    const leftNeighbor = state.onlineNeighbors[1];
    if (leftNeighbor) {
      const topY = GROUND_Y - leftNeighbor.floors * ROOM_H;
      if (wx >= NEIGHBOR_LEFT_X && wx <= NEIGHBOR_LEFT_X + NEIGHBOR_W && wy >= topY && wy <= GROUND_Y) {
        return { type: 'neighbor', playerId: leftNeighbor.playerId };
      }
    }

    return { type: 'none' };
  }

  public render(state: GameState, rawDt: number) {
    this.clock += rawDt;
    const fps = this.settings.stopMotionFps;
    this.stopClock = fps >= 60 ? this.clock : Math.floor(this.clock * fps) / fps;
    this.vfx.update(rawDt);

    this.camX += (this.targetCamX - this.camX) * Math.min(1, rawDt * 10);
    this.camY += (this.targetCamY - this.camY) * Math.min(1, rawDt * 10);
    const isPixel = this.settings.graphicStyle === 'pixel';
    const cx = isPixel ? Math.round(this.camX) : this.camX;
    const cy = isPixel ? Math.round(this.camY) : this.camY;

    const g = isPixel ? this.pctx : this.ctx;
    g.save();
    if (!isPixel) {
      g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
    } else {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
    }

    const { nightFactor, skyTop, skyBot, ambientRgb } = this.getSkyLighting(
      state.timeOfDay,
      state.weather
    );

    // 1. Soft Studio Clay Sky + Puffy Clay Clouds + Sun/Moon
    this.drawSky(g, state.timeOfDay, nightFactor, skyTop, skyBot, state.weather);

    // 2. Parallax Clay Diorama City Skyline
    this.drawCitySkyline(g, cx, cy, nightFactor);

    // 3. Boulevard Street, Clay Plaza Fountain, Geological Cutaway & Deep B4 Metro Tunnel
    this.drawGroundAndUnderground(g, cx, cy, state, nightFactor);

    // 4. Real Online Neighboring Clay Player Towers flanking across the boulevard!
    if (state.onlineNeighbors[0]) {
      this.drawOnlineNeighborTower(g, NEIGHBOR_RIGHT_X - cx, cy, state.onlineNeighbors[0], nightFactor);
    }
    if (state.onlineNeighbors[1]) {
      this.drawOnlineNeighborTower(g, NEIGHBOR_LEFT_X - cx, cy, state.onlineNeighbors[1], nightFactor);
    }
    if (state.hasSkyBridge && state.onlineNeighbors[0]) {
      this.drawSkyBridge(g, cx, cy, nightFactor);
    }

    // 5. Player's 2.5D Claymation Mall & Skyscraper (Above Ground + Basements + Dual Elevator + Clay Shoppers)
    this.drawPlayerTower(g, cx, cy, state, nightFactor);

    // 6. Always-Visible Metro Ticket Concourse Props, Commuters, Unobstructed Clay Traffic & 3-Car Clay Train!
    this.drawMetroConcourseAndCommuters(g, cx, cy, state);
    this.drawBoulevardVehicles(g, cx, cy, state, nightFactor);
    this.drawSubwayTrain(g, cx, cy, state);

    // 7. Animated Clay Helicopter (if Helipad built)
    if (state.hasHelipad) {
      this.drawHelicopter(g, cx, cy, state);
    }

    // 8. Dynamic 2D Studio Lighting & Warm Bloom Pass (respects Settings toggle!)
    if (this.settings.dynamicLighting) {
      this.applyDynamicLighting(g, cx, cy, state, nightFactor, ambientRgb);
    }

    // 9. Sculpted Clay Weather Overlay (respects Settings toggle!)
    if (this.settings.weatherEffects && state.weather !== 'clear') {
      this.drawWeather(g, cx, cy, state.weather, state.floorsUnlocked);
    }

    // 10. Live VFX & Floating Popups (respects Settings toggle!)
    this.vfx.drawAll(g, cx, cy);
    if (this.settings.showPopups) {
      this.drawPopups(g, cx, cy, state);
    }

    // 11. Subtle Polymer Clay Grain & Miniature Tabletop Studio Vignette (respects Settings toggle!)
    if (!isPixel && this.settings.clayGrainAndVignette) {
      if (this.grainPattern) {
        g.fillStyle = this.grainPattern;
        g.fillRect(0, 0, this.viewW, this.viewH);
      }
      const vig = g.createRadialGradient(
        this.viewW * 0.5,
        this.viewH * 0.5,
        Math.min(this.viewW, this.viewH) * 0.36,
        this.viewW * 0.5,
        this.viewH * 0.5,
        Math.max(this.viewW, this.viewH) * 0.72
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(22, 12, 28, 0.24)');
      g.fillStyle = vig;
      g.fillRect(0, 0, this.viewW, this.viewH);
    }

    g.restore();

    if (isPixel) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.drawImage(this.pixelCanvas, 0, 0, this.canvas.width, this.canvas.height);
    }
  }

  private getSkyLighting(hour: number, weather: WeatherKind) {
    const keys: Array<{
      h: number;
      top: [number, number, number];
      bot: [number, number, number];
      night: number;
      amb: [number, number, number];
    }> = [
      { h: 0, top: [10, 14, 34], bot: [22, 30, 62], night: 0.92, amb: [72, 86, 138] },
      { h: 5, top: [18, 22, 50], bot: [52, 46, 86], night: 0.78, amb: [105, 105, 150] },
      { h: 7, top: [70, 118, 185], bot: [248, 174, 122], night: 0.25, amb: [235, 212, 195] },
      { h: 12, top: [72, 156, 232], bot: [176, 224, 250], night: 0.0, amb: [255, 255, 255] },
      { h: 17.5, top: [64, 92, 165], bot: [246, 138, 92], night: 0.3, amb: [242, 196, 168] },
      { h: 20, top: [20, 26, 58], bot: [68, 44, 92], night: 0.82, amb: [92, 92, 145] },
      { h: 24, top: [10, 14, 34], bot: [22, 30, 62], night: 0.92, amb: [72, 86, 138] },
    ];

    let a = keys[0];
    let b = keys[1];
    for (let i = 0; i < keys.length - 1; i++) {
      if (hour >= keys[i].h && hour <= keys[i + 1].h) {
        a = keys[i];
        b = keys[i + 1];
        break;
      }
    }
    const t = (hour - a.h) / Math.max(0.001, b.h - a.h);
    let skyTop = lerpRGB(a.top, b.top, t);
    let skyBot = lerpRGB(a.bot, b.bot, t);
    let nightFactor = lerp(a.night, b.night, t);
    let ambientRgb = lerpRGB(a.amb, b.amb, t);

    if (weather === 'rain') {
      skyTop = lerpRGB(skyTop, [32, 44, 68], 0.45);
      skyBot = lerpRGB(skyBot, [62, 76, 102], 0.45);
      ambientRgb = lerpRGB(ambientRgb, [155, 175, 210], 0.32);
      nightFactor = Math.min(1, nightFactor + 0.14);
    } else if (weather === 'snow') {
      skyTop = lerpRGB(skyTop, [110, 134, 168], 0.3);
      skyBot = lerpRGB(skyBot, [196, 214, 232], 0.3);
    }

    return { skyTop, skyBot, nightFactor, ambientRgb };
  }

  private drawSky(
    g: CanvasRenderingContext2D,
    hour: number,
    night: number,
    top: [number, number, number],
    bot: [number, number, number],
    weather: WeatherKind
  ) {
    // Smooth pastel studio clay sky backdrop
    const skyGrad = g.createLinearGradient(0, 0, 0, this.viewH);
    skyGrad.addColorStop(0, rgbStr(top));
    skyGrad.addColorStop(1, rgbStr(bot));
    g.fillStyle = skyGrad;
    g.fillRect(0, 0, this.viewW, this.viewH);

    if (night > 0.35 && weather !== 'rain') {
      const alpha = Math.min(1, (night - 0.35) / 0.45);
      for (let i = 0; i < 55; i++) {
        const sx = hash2(i, 11, 7) * this.viewW;
        const sy = hash2(i, 29, 7) * (this.viewH * 0.58);
        const twinkle = 0.5 + 0.5 * Math.sin(this.stopClock * 2.6 + i * 1.9);
        g.fillStyle = `rgba(255, 250, 224, ${(alpha * twinkle).toFixed(2)})`;
        g.beginPath();
        g.arc(sx, sy, 0.9 + (i % 2) * 0.45, 0, Math.PI * 2);
        g.fill();
      }
    }

    const isDay = hour >= 6 && hour <= 18;
    const arcT = isDay ? (hour - 6) / 12 : ((hour + 6) % 24) / 12;
    const bodyX = lerp(this.viewW * 0.12, this.viewW * 0.88, arcT);
    const bodyY = this.viewH * 0.42 - Math.sin(arcT * Math.PI) * (this.viewH * 0.3);

    if (isDay) {
      // Soft studio glow behind sculpted clay sun
      const sunGlow = g.createRadialGradient(bodyX, bodyY, 5, bodyX, bodyY, 28);
      sunGlow.addColorStop(0, 'rgba(254, 240, 138, 0.45)');
      sunGlow.addColorStop(1, 'rgba(254, 240, 138, 0)');
      g.fillStyle = sunGlow;
      g.beginPath();
      g.arc(bodyX, bodyY, 28, 0, Math.PI * 2);
      g.fill();
      clayBlob(g, bodyX, bodyY, 10, 10, '#fde047', false);
    } else {
      clayBlob(g, bodyX, bodyY, 8.5, 8.5, '#f1f5f9', false);
      clayBlob(g, bodyX - 2.5, bodyY - 2, 1.8, 1.6, '#cbd5e1', false);
      clayBlob(g, bodyX + 2.2, bodyY + 1.8, 1.3, 1.2, '#cbd5e1', false);
    }

    // Puffy multi-lobe sculpted clay clouds moving in 10-FPS stop-motion!
    const cloudCol = rgbStr(
      lerpRGB(weather === 'rain' ? [126, 138, 160] : [255, 251, 242], [68, 76, 112], night)
    );
    for (let i = 0; i < 7; i++) {
      const baseW = 34 + (i % 3) * 14;
      const speed = 2.8 + (i % 2) * 1.8;
      const cx = ((i * 127 + this.stopClock * speed) % (this.viewW + 100)) - 50;
      const cy = 24 + (i % 4) * 26;
      const r = baseW * 0.22;
      clayBlob(g, cx, cy + 2, r * 0.9, r * 0.65, cloudCol, true);
      clayBlob(g, cx + baseW * 0.46, cy + 2, r * 0.95, r * 0.65, cloudCol, true);
      clayBlob(g, cx + baseW * 0.23, cy - 1.5, r * 1.15, r * 0.85, cloudCol, false);
    }
  }

  private drawCitySkyline(g: CanvasRenderingContext2D, cx: number, cy: number, night: number) {
    const horizonY = GROUND_Y - cy;

    const farColor = rgbStr(lerpRGB([156, 174, 198], [32, 38, 66], night));
    const farWin = rgbStr(lerpRGB([212, 226, 244], [253, 218, 128], night), night > 0.35 ? 0.82 : 0.28);
    for (let i = -4; i < 20; i++) {
      const bw = 34 + Math.floor(hash2(i, 1, 3) * 26);
      const bh = 70 + Math.floor(hash2(i, 2, 3) * 120);
      const bx = i * 52 - cx * 0.25;
      const by = horizonY - bh;
      clayBox(g, bx, by, bw, bh + 4, farColor, { radius: 4, shadow: false, outline: false, gloss: 0.14 });

      if (bh > 130) {
        clayBox(g, bx + bw / 2 - 1, by - 13, 2, 13, farColor, { radius: 1, shadow: false, outline: false });
        if (night > 0.4 && Math.sin(this.stopClock * 4 + i) > 0) {
          clayBlob(g, bx + bw / 2, by - 14, 1.8, 1.8, '#fb7185', false);
        }
      }

      g.fillStyle = farWin;
      for (let wy = by + 9; wy < horizonY - 10; wy += 9) {
        for (let wx = bx + 5; wx < bx + bw - 6; wx += 7) {
          if (hash2(Math.round(wx), Math.round(wy), 9) > 0.45) {
            roundedPath(g, wx, wy, 3.2, 4.2, 1.1);
            g.fill();
          }
        }
      }
    }

    const midColor = rgbStr(lerpRGB([124, 140, 168], [44, 52, 82], night));
    for (let i = -4; i < 18; i++) {
      const bw = 38 + Math.floor(hash2(i, 5, 19) * 24);
      const bh = 46 + Math.floor(hash2(i, 6, 19) * 76);
      const bx = i * 64 - cx * 0.5;
      const by = horizonY - bh;
      clayBox(g, bx, by, bw, bh + 4, midColor, { radius: 4.5, shadow: false, outline: false, gloss: 0.16 });
    }

    // Iconic German City Skyline Landmarks (Berlin Fernsehturm, Kölner Dom, Frauenkirche, Brandenburger Tor!)
    const landCol = rgbStr(lerpRGB([138, 154, 182], [52, 60, 92], night));
    // 1. Berlin Fernsehturm (TV Tower) on the left-mid horizon
    const ftX = 95 - cx * 0.3;
    clayBox(g, ftX - 3, horizonY - 132, 6, 132, landCol, { radius: 2, shadow: false, outline: false });
    clayBlob(g, ftX, horizonY - 118, 11.5, 11.5, rgbStr(lerpRGB([186, 198, 218], [92, 102, 136], night)), false);
    clayBox(g, ftX - 1, horizonY - 168, 2, 38, landCol, { radius: 1, shadow: false, outline: false });
    if (night > 0.35 && Math.sin(this.stopClock * 4) > 0) {
      clayBlob(g, ftX, horizonY - 169, 2.2, 2.2, '#fb7185', false);
    }

    // 2. Kölner Dom (Twin Gothic Spires) on the right horizon
    const domX = 485 - cx * 0.32;
    clayBox(g, domX - 18, horizonY - 66, 36, 66, landCol, { radius: 3, shadow: false, outline: false });
    for (const dx of [-11, 11]) {
      clayBox(g, domX + dx - 5, horizonY - 104, 10, 42, landCol, { radius: 2, shadow: false, outline: false });
      g.fillStyle = landCol;
      g.beginPath();
      g.moveTo(domX + dx - 5, horizonY - 102);
      g.lineTo(domX + dx, horizonY - 132);
      g.lineTo(domX + dx + 5, horizonY - 102);
      g.closePath();
      g.fill();
    }

    // 3. München Frauenkirche Twin Onion Domes on far right
    const fkX = 635 - cx * 0.32;
    clayBox(g, fkX - 16, horizonY - 58, 32, 58, landCol, { radius: 3, shadow: false, outline: false });
    for (const dx of [-9, 9]) {
      clayBox(g, fkX + dx - 4.5, horizonY - 94, 9, 40, landCol, { radius: 2, shadow: false, outline: false });
      clayBlob(g, fkX + dx, horizonY - 96, 5.5, 6.2, rgbStr(lerpRGB([96, 148, 132], [48, 86, 82], night)), false);
    }
  }

  private drawGroundAndUnderground(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    state: GameState,
    night: number
  ) {
    const gy = Math.round(GROUND_Y - cy);
    if (gy > this.viewH + 180) return;

    // 1. Deep Underground Geological Cutaway Strata (starts cleanly BELOW the boulevard road!)
    g.fillStyle = '#44403c';
    g.fillRect(0, gy + STREET_H, this.viewW, ROOM_H);
    g.fillStyle = '#292524';
    g.fillRect(0, gy + STREET_H + ROOM_H, this.viewW, ROOM_H);
    g.fillStyle = '#1c1917';
    g.fillRect(0, gy + STREET_H + ROOM_H * 2, this.viewW, this.viewH + 180);

    // Rock & pipe texture in earth strata
    g.fillStyle = '#57534e';
    for (let i = 0; i < 48; i++) {
      const rx =
        Math.round((((hash2(i, 1, 55) * 760 - cx) % (this.viewW + 60)) + (this.viewW + 60)) % (this.viewW + 60)) -
        30;
      const ry = gy + STREET_H + 6 + Math.floor(hash2(i, 2, 55) * (ROOM_H * 3));
      g.fillRect(rx, ry, 5, 3);
    }

    // 2. Deep Metro Subway Tunnel, Platform & Switchback Stairwell (cleanly BELOW B3 so B1-B3 NEVER block it!)
    const tunnelTop = Math.round(floorTopY(SUBWAY_FLOOR) - cy) + 4;
    const tunnelH = ROOM_H - 8;
    const tunnelBot = tunnelTop + tunnelH;
    g.fillStyle = '#0f172a';
    g.fillRect(0, tunnelTop, this.viewW, tunnelH);
    g.fillStyle = '#334155';
    g.fillRect(0, tunnelTop, this.viewW, 5);
    const lightSpacing = 54;
    const lightOff = ((-cx % lightSpacing) + lightSpacing) % lightSpacing;
    for (let lx = lightOff - lightSpacing; lx < this.viewW; lx += lightSpacing) {
      g.fillStyle = '#f59e0b';
      g.fillRect(lx, tunnelTop + 5, 10, 3);
      g.fillStyle = 'rgba(251, 191, 36, 0.14)';
      g.fillRect(lx - 6, tunnelTop + 8, 22, tunnelH - 14);
    }

    // Tiled Public German U-Bahn Station Concourse & Platform (x = 90..456)
    const platX = Math.round(90 - cx);
    const platW = 366;
    g.fillStyle = '#334155';
    g.fillRect(platX, tunnelTop + 5, platW, tunnelH - 11);
    g.fillStyle = '#1d4ed8'; // Bold German U-Bahn blue transit stripe
    g.fillRect(platX, tunnelTop + 13, platW, 4);
    g.fillStyle = '#facc15'; // Yellow tactile platform safety edge
    g.fillRect(platX, tunnelBot - 7, 235, 2);

    // Authentic U-Bahn Station Sign
    g.fillStyle = '#1d4ed8';
    roundedPath(g, Math.round(196 - cx), tunnelTop + 8, 104, 12, 3);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = '800 6.2px "Trebuchet MS", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`U-BAHN · ${state.cityName.toUpperCase()}`, Math.round(248 - cx), tunnelTop + 16.5);

    // Realistic 3-Flight Zig-Zag Switchback Subway Stairwell with Landings (worldX = 412..456)
    const swLeft = Math.round(412 - cx);
    const swW = 44;
    const shaftTop = gy + STREET_H;
    const shaftBot = tunnelBot - 6;
    const shaftH = shaftBot - shaftTop;
    if (shaftH > 20) {
      // Concrete stairwell enclosure
      g.fillStyle = '#0f172a';
      g.fillRect(swLeft - 2, shaftTop, swW + 4, shaftH);
      g.fillStyle = '#1e293b';
      g.fillRect(swLeft, shaftTop, swW, shaftH);

      // Warm overhead stairwell wall sconces on each level
      const y1 = Math.round(lerp(shaftTop, shaftBot, 0.33));
      const y2 = Math.round(lerp(shaftTop, shaftBot, 0.66));
      for (const ly of [shaftTop + 14, y1 + 14, y2 + 14]) {
        g.fillStyle = '#fde047';
        g.fillRect(swLeft + Math.floor(swW / 2) - 3, ly, 6, 2);
        g.fillStyle = 'rgba(253, 224, 71, 0.12)';
        g.fillRect(swLeft + 4, ly + 2, swW - 8, 18);
      }

      // Concrete intermediate landing platforms
      g.fillStyle = '#475569';
      g.fillRect(swLeft, y1, 14, 4);
      g.fillRect(swLeft + swW - 14, y2, 14, 4);
      g.fillStyle = '#94a3b8';
      g.fillRect(swLeft, y1, 14, 1);
      g.fillRect(swLeft + swW - 14, y2, 14, 1);

      // Draw diagonal stepped flights + angled safety handrails!
      const drawFlight = (xA: number, yA: number, xB: number, yB: number, steps: number) => {
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const sx = Math.round(lerp(xA, xB, t0));
          const sy = Math.round(lerp(yA, yB, t0));
          g.fillStyle = '#64748b';
          g.fillRect(sx - 3, sy, 7, 3);
          g.fillStyle = '#cbd5e1';
          g.fillRect(sx - 3, sy, 7, 1);
          // Angled orange handrail above step
          g.fillStyle = '#f59e0b';
          g.fillRect(sx - 1, sy - 6, 3, 1);
        }
      };
      drawFlight(swLeft + 36, shaftTop + 4, swLeft + 7, y1, 11);
      drawFlight(swLeft + 7, y1 + 3, swLeft + 36, y2, 11);
      drawFlight(swLeft + 36, y2 + 3, swLeft + 3, shaftBot, 11);

      // Open archway exit at bottom-left leading directly into the Metro Ticket Concourse!
      g.fillStyle = '#334155';
      g.fillRect(swLeft - 2, tunnelTop + 14, 4, tunnelBot - tunnelTop - 20);
    }

    // Steel subway rail & ties at bottom of tunnel
    g.fillStyle = '#475569';
    g.fillRect(0, tunnelBot - 5, this.viewW, 3);
    g.fillStyle = '#94a3b8';
    g.fillRect(0, tunnelBot - 6, this.viewW, 1);

    // 3. Boulevard Sidewalk, Crosswalk, Traffic Light & Asphalt Road
    g.fillStyle = state.weather === 'snow' ? '#e2e8f0' : '#cbd5e1';
    g.fillRect(0, gy, this.viewW, 7);
    g.fillStyle = '#64748b';
    g.fillRect(0, gy + 7, this.viewW, 2);
    g.fillStyle = state.weather === 'rain' ? '#1e293b' : '#334155';
    g.fillRect(0, gy + 9, this.viewW, 18);
    g.fillStyle = '#eab308';
    const dashOffset = ((-cx % 28) + 28) % 28;
    for (let x = dashOffset - 28; x < this.viewW; x += 28) {
      g.fillRect(x, gy + 17, 14, 2);
    }

    // Zebra crosswalk right in front of the plaza!
    const crossX = Math.round(TOWER_X + TOWER_W + 18 - cx);
    g.fillStyle = '#e2e8f0';
    for (let cyStripe = 0; cyStripe < 4; cyStripe++) {
      g.fillRect(crossX, gy + 10 + cyStripe * 4, 14, 2);
    }

    // Cycling Traffic Light at crosswalk (Green -> Yellow -> Red)
    const tlX = crossX - 6;
    g.fillStyle = '#334155';
    g.fillRect(tlX, gy - 32, 2, 32);
    g.fillStyle = '#0f172a';
    g.fillRect(tlX - 2, gy - 35, 6, 13);
    const tlPhase = Math.floor(this.clock * 0.45) % 3;
    g.fillStyle = tlPhase === 2 ? '#ef4444' : '#450a0a';
    g.fillRect(tlX - 1, gy - 34, 4, 3);
    g.fillStyle = tlPhase === 1 ? '#facc15' : '#422006';
    g.fillRect(tlX - 1, gy - 30, 4, 3);
    g.fillStyle = tlPhase === 0 ? '#22c55e' : '#052e16';
    g.fillRect(tlX - 1, gy - 26, 4, 3);

    // 4. Street-Level Clay Mall Plaza: Sculpted Fountain, Bench, Trees, Streetlamps & 'M' Subway Canopy!
    const fountainX = TOWER_X + TOWER_W + 40 - cx;
    clayBox(g, fountainX - 15, gy - 6.5, 30, 6.5, '#94a3b8', { radius: 3, gloss: 0.3 });
    clayBox(g, fountainX - 12, gy - 7.5, 24, 2.5, '#38bdf8', { radius: 1.5, shadow: false, outline: false });
    const jet = Math.floor(this.stopClock * 8) % 3;
    clayBlob(g, fountainX, gy - 12 - jet * 1.4, 2.0, 4.5 + jet, '#bae6fd', false);
    clayBlob(g, fountainX - 4.5, gy - 10.5 - (jet % 2), 1.6, 2.6, '#7dd3fc', false);
    clayBlob(g, fountainX + 4.5, gy - 10.5 - ((jet + 1) % 2), 1.6, 2.6, '#7dd3fc', false);

    // Street-Level Authentic German Blue 'U' U-Bahn Entrance Canopy!
    const metroEntX = 434 - cx;
    clayBox(g, metroEntX - 15, gy - 23, 30, 23, '#334155', { radius: 4, shadow: true });
    clayBox(g, metroEntX - 12, gy - 18, 24, 18, '#1e293b', { radius: 2.5, shadow: false, outline: false });
    clayBox(g, metroEntX - 17, gy - 25, 34, 5, '#1d4ed8', { radius: 2.5, gloss: 0.36 });
    clayBox(g, metroEntX - 15, gy - 20.5, 30, 3.2, '#facc15', { radius: 1.5, shadow: false });
    clayBox(g, metroEntX - 9, gy - 5.5, 18, 2.2, '#64748b', { radius: 1, shadow: false, outline: false });
    clayBox(g, metroEntX - 9, gy - 10.5, 18, 2.2, '#64748b', { radius: 1, shadow: false, outline: false });
    // Iconic German Blue Square 'U' U-Bahn Pylon Sign
    clayBox(g, metroEntX - 19, gy - 32, 2.5, 32, '#475569', { radius: 1, shadow: false });
    clayBox(g, metroEntX - 23, gy - 37, 11, 11, '#1d4ed8', { radius: 2.8, gloss: 0.34 });
    g.fillStyle = '#ffffff';
    g.font = '800 7.5px "Trebuchet MS", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('U', metroEntX - 17.5, gy - 28.8);

    // Classic Berlin Litfaßsäule (German Round Cultural Poster Column with Green Copper Cap!)
    const litX = TOWER_X - 38 - cx;
    clayBox(g, litX, gy - 22, 9, 22, '#e2e8f0', { radius: 3, shadow: true, gloss: 0.25 });
    clayBox(g, litX + 1, gy - 18, 7, 5, '#ef4444', { radius: 1, shadow: false, outline: false });
    clayBox(g, litX + 1, gy - 11, 7, 5, '#facc15', { radius: 1, shadow: false, outline: false });
    clayBlob(g, litX + 4.5, gy - 22.5, 5.4, 2.6, '#15803d', false);

    // Cozy sculpted clay wooden park bench, green bin & red fire hydrant
    const benchX = TOWER_X - 28 - cx;
    clayBox(g, benchX, gy - 7.5, 16, 2.5, '#92400e', { radius: 1.2, shadow: false });
    clayBox(g, benchX, gy - 4.5, 16, 2.5, '#b45309', { radius: 1.2, shadow: false });
    clayBox(g, benchX + 2, gy - 4, 2, 4, '#334155', { radius: 0.8, shadow: false, outline: false });
    clayBox(g, benchX + 12, gy - 4, 2, 4, '#334155', { radius: 0.8, shadow: false, outline: false });
    clayBox(g, benchX + 19, gy - 7.5, 5.5, 7.5, '#16a34a', { radius: 2, gloss: 0.28 });
    clayBox(g, fountainX + 20, gy - 6.5, 4.5, 6.5, '#ef4444', { radius: 2, gloss: 0.32 });
    clayBlob(g, fountainX + 22.2, gy - 6.8, 2.4, 1.5, '#ef4444', false);

    // Sculpted clay streetlamps
    const lampXs = [TOWER_X - 8, TOWER_X + TOWER_W + 8, NEIGHBOR_RIGHT_X - 12];
    for (const lx of lampXs) {
      const sx = lx - cx;
      clayBox(g, sx, gy - 34, 2.4, 34, '#334155', { radius: 1.2, shadow: false });
      clayBox(g, sx - 4.5, gy - 36, 11, 2.6, '#475569', { radius: 1.3, shadow: false });
      clayBlob(g, sx + 1, gy - 32.5, 4.2, 2.5, night > 0.3 || state.weather === 'rain' ? '#fde047' : '#f1f5f9', false);
    }

    // Lush puffy 3-lobe sculpted clay boulevard trees!
    const treeXs = [TOWER_X - 48, TOWER_X + TOWER_W + 60];
    for (const tx of treeXs) {
      const sx = tx - cx;
      clayBox(g, sx + 5.5, gy - 16, 6, 16, '#854d0e', { radius: 2.5, shadow: true });
      const cDark = state.weather === 'blossom' ? '#db2777' : state.weather === 'snow' ? '#cbd5e1' : '#15803d';
      const cMid = state.weather === 'blossom' ? '#f472b6' : state.weather === 'snow' ? '#f1f5f9' : '#16a34a';
      const cHi = state.weather === 'blossom' ? '#fbcfe8' : state.weather === 'snow' ? '#ffffff' : '#4ade80';
      clayBlob(g, sx + 2, gy - 22, 9.5, 8.5, cDark, true);
      clayBlob(g, sx + 15, gy - 22, 9.5, 8.5, cDark, true);
      clayBlob(g, sx + 8.5, gy - 28, 11, 9.5, cMid, false);
      clayBlob(g, sx + 7, gy - 31.5, 6.5, 5.2, cHi, false);
    }
  }

  private drawMetroConcourseAndCommuters(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    state: GameState
  ) {
    const tunnelTop = Math.round(floorTopY(SUBWAY_FLOOR) - cy) + 4;
    const tunnelH = ROOM_H - 8;
    const tunnelBot = tunnelTop + tunnelH;
    const metroFloorY = floorBottomY(SUBWAY_FLOOR) - 10;

    // Always-visible Ticket Vending Machines (x = 352 & 372)
    for (const mx of [352, 372]) {
      const sx = Math.round(mx - cx);
      g.fillStyle = '#0f172a';
      g.fillRect(sx - 1, tunnelBot - 24, 14, 19);
      g.fillStyle = '#475569';
      g.fillRect(sx, tunnelBot - 23, 12, 17);
      g.fillStyle = '#38bdf8';
      g.fillRect(sx + 2, tunnelBot - 21, 8, 7);
      g.fillStyle = '#fde047';
      g.fillRect(sx + 3, tunnelBot - 12, 6, 2);
    }

    // Always-visible Animated Metro Turnstile Gate (x = 326)
    const turnX = Math.round(326 - cx);
    const turnActive = state.tenants.some((t) => t.state === 'passing_turnstile');
    g.fillStyle = '#0f172a';
    g.fillRect(turnX - 4, tunnelBot - 18, 12, 13);
    g.fillStyle = '#94a3b8';
    g.fillRect(turnX - 3, tunnelBot - 17, 10, 11);
    g.fillStyle = turnActive ? '#22c55e' : '#ef4444';
    g.fillRect(turnX - 1, tunnelBot - 16, 6, 2);
    if (!turnActive) {
      g.fillStyle = '#ef4444';
      g.fillRect(turnX - 7, tunnelBot - 13, 5, 2);
    }

    // Draw Metro Switchback Stairs & Concourse Commuters IN FRONT of the ticket machines & turnstiles!
    for (const tenant of state.tenants) {
      if (
        tenant.state === 'subway_stairs_down' ||
        tenant.state === 'subway_stairs_up'
      ) {
        const prog = tenant.stairsProgress ?? 0;
        const pos = getSwitchbackStairsPos(
          prog,
          GROUND_Y + STREET_H + 4,
          metroFloorY,
          tenant.state === 'subway_stairs_up'
        );
        const sx = Math.round(pos.worldX - cx);
        const sy = Math.round(pos.worldY - cy);
        const prevFacing = tenant.facing;
        tenant.facing = pos.facing;
        this.drawCharacterSprite(g, sx, sy, tenant, false);
        tenant.facing = prevFacing;
      } else if (
        tenant.state === 'buying_ticket' ||
        tenant.state === 'passing_turnstile' ||
        tenant.state === 'waiting_train' ||
        tenant.state === 'boarding_train' ||
        tenant.state === 'exiting_train'
      ) {
        const sx = Math.round((tenant.streetX ?? 340) - cx);
        const sy = Math.round(metroFloorY - cy);
        this.drawCharacterSprite(g, sx, sy, tenant, false);
      }
    }
  }

  private drawBoulevardVehicles(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    state: GameState,
    night: number
  ) {
    const gy = GROUND_Y - cy;
    if (gy > this.viewH + 40 || gy < -40) return;

    // 1. Ambient German Boulevard Traffic: Red Compact & BVG Yellow City Bus!
    for (let i = 1; i <= 2; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const bounce = Math.sin(this.stopClock * 16 + i * 2) * 0.55;
      const laneY = (dir > 0 ? gy + 15 : gy + 23) + bounce;
      const span = 920;
      const rawX = (((this.stopClock * (40 + i * 14) * dir + i * 310) % span) + span) % span - 100;
      const sx = rawX - cx;
      const isBus = i === 2;
      const w = isBus ? 56 : 32;
      const h = isBus ? 15 : 10;

      // Soft contact shadow on clay asphalt
      g.fillStyle = 'rgba(18, 10, 24, 0.35)';
      g.beginPath();
      g.ellipse(sx + w / 2, laneY + 1.5, w * 0.48, 2.2, 0, 0, Math.PI * 2);
      g.fill();

      const bodyCol = isBus ? '#facc15' : '#e11d48';
      if (!isBus) {
        clayBox(g, sx + 6, laneY - h - 5.5, 20, 7, bodyCol, { radius: 4, shadow: false, gloss: 0.34 });
        clayBox(g, sx + 8, laneY - h - 4.2, 7.2, 4.2, '#bae6fd', { radius: 2, shadow: false, outline: false });
        clayBox(g, sx + 16.8, laneY - h - 4.2, 7.2, 4.2, '#bae6fd', { radius: 2, shadow: false, outline: false });
      }
      clayBox(g, sx, laneY - h, w, h, bodyCol, { radius: 4.5, shadow: false, gloss: 0.32 });
      if (isBus) {
        clayBox(g, sx + 1, laneY - 5, w - 2, 2.2, '#fffbeb', { radius: 1, shadow: false, outline: false });
        for (let bw = 0; bw < 5; bw++) {
          clayBox(g, sx + 4 + bw * 10, laneY - 13, 7.5, 6, '#bae6fd', { radius: 2, shadow: false, outline: false });
        }
      }
      clayBlob(g, sx + 8, laneY, 3.4, 3.4, '#1e293b', false);
      clayBlob(g, sx + 8, laneY, 1.3, 1.3, '#cbd5e1', false);
      clayBlob(g, sx + w - 8, laneY, 3.4, 3.4, '#1e293b', false);
      clayBlob(g, sx + w - 8, laneY, 1.3, 1.3, '#cbd5e1', false);

      if (night > 0.3 || state.weather === 'rain') {
        const headX = dir > 0 ? sx + w : sx - 12;
        const beam = g.createLinearGradient(
          dir > 0 ? headX : headX + 12,
          laneY - 5,
          dir > 0 ? headX + 14 : headX - 2,
          laneY - 5
        );
        beam.addColorStop(0, 'rgba(254, 240, 138, 0.75)');
        beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
        g.fillStyle = beam;
        g.fillRect(headX, laneY - 7, 13, 5);
      }
    }

    // 2. Interactive Hellelfenbein Cream German Taxi (stops at curb, swings rear door open, boards passengers!)
    const taxi = state.taxi;
    const tx = taxi.x - cx;
    const taxiMoving = taxi.phase === 'cruising' || taxi.phase === 'approaching' || taxi.phase === 'departing';
    const taxiBob = taxiMoving ? Math.sin(this.stopClock * 16) * 0.45 : 0;
    const ty = gy + 15 + taxiBob;
    const tw = 34;
    const th = 10.5;

    g.fillStyle = 'rgba(18, 10, 24, 0.36)';
    g.beginPath();
    g.ellipse(tx + tw / 2, ty + 1.5, tw * 0.48, 2.2, 0, 0, Math.PI * 2);
    g.fill();

    // Taxi roof + glowing yellow TAXI sign
    clayBox(g, tx + 6, ty - th - 5.5, 22, 7, '#fef3c7', { radius: 4, shadow: false, gloss: 0.34 });
    clayBox(g, tx + 13, ty - th - 8, 8, 2.8, '#facc15', { radius: 1.2, shadow: false });
    // Front & rear windows (show seated passenger inside rear window!)
    clayBox(g, tx + 18, ty - th - 4.2, 7.5, 4.2, '#bae6fd', { radius: 2, shadow: false, outline: false });
    clayBox(g, tx + 8, ty - th - 4.2, 8.2, 4.2, taxi.doorOpen > 0.2 ? '#fef08a' : '#bae6fd', {
      radius: 2,
      shadow: false,
      outline: false,
    });
    if (taxi.passengerSkin) {
      clayBlob(g, tx + 12, ty - th - 2.2, 1.9, 1.9, taxi.passengerSkin, false);
    }

    // Taxi main body
    clayBox(g, tx, ty - th, tw, th, '#fef3c7', { radius: 4.5, shadow: false, gloss: 0.32 });

    // Open rear taxi door & warm interior doorway when boarding!
    if (taxi.doorOpen > 0.05) {
      const openW = 7.5 * taxi.doorOpen;
      clayBox(g, tx + 9, ty - th + 1, 8, th - 2.5, '#451a03', { radius: 2, shadow: false, outline: false });
      clayBox(g, tx + 9 - openW * 0.7, ty - th + 0.5, Math.max(2, openW), th - 2, '#fde68a', {
        radius: 2,
        shadow: true,
      });
    }

    clayBlob(g, tx + 8.5, ty, 3.4, 3.4, '#1e293b', false);
    clayBlob(g, tx + 8.5, ty, 1.3, 1.3, '#cbd5e1', false);
    clayBlob(g, tx + tw - 8.5, ty, 3.4, 3.4, '#1e293b', false);
    clayBlob(g, tx + tw - 8.5, ty, 1.3, 1.3, '#cbd5e1', false);

    if (night > 0.3 || state.weather === 'rain') {
      const beam = g.createLinearGradient(tx + tw, ty - 5, tx + tw + 16, ty - 5);
      beam.addColorStop(0, 'rgba(254, 240, 138, 0.75)');
      beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
      g.fillStyle = beam;
      g.fillRect(tx + tw, ty - 7, 15, 5);
    }
  }

  private drawOnlineNeighborTower(
    g: CanvasRenderingContext2D,
    rx: number,
    cy: number,
    neighbor: OnlinePlayerTower,
    night: number
  ) {
    const x = Math.round(rx);
    const floors = Math.max(3, neighbor.floors);
    const h = floors * ROOM_H;
    const topY = Math.round(GROUND_Y - h - cy);

    // Sleek glass-and-steel neighboring player mall façade!
    g.fillStyle = '#0f172a';
    g.fillRect(x - 1, topY - 2, NEIGHBOR_W + 2, h + 2);
    g.fillStyle = '#1e293b';
    g.fillRect(x, topY, NEIGHBOR_W, h);

    for (let f = 0; f < floors; f++) {
      const fy = Math.round(GROUND_Y - (f + 1) * ROOM_H - cy);
      g.fillStyle = '#0f172a';
      g.fillRect(x + 2, fy + ROOM_H - 3, NEIGHBOR_W - 4, 3);

      // Show colored storefront windows matching that player's actual rooms!
      for (let s = 0; s < 3; s++) {
        const wx = x + 7 + s * 46;
        const rm = neighbor.rooms.find((r) => r.floor === f && r.slot === s);
        const def = rm && rm.kind in ROOM_CATALOG ? ROOM_CATALOG[rm.kind as RoomKind] : null;
        g.fillStyle = def ? def.wallColor : night > 0.35 ? '#334155' : '#475569';
        g.fillRect(wx, fy + 6, 40, ROOM_H - 13);
        if (def) {
          g.fillStyle = def.trimColor;
          g.fillRect(wx, fy + 6, 40, 4);
          g.fillStyle = '#0f172a';
          g.font = 'bold 6px monospace';
          g.textAlign = 'center';
          g.fillText(def.signText, wx + 20, fy + 24);
        }
        // Subtle glass sheen
        g.fillStyle = 'rgba(255,255,255,0.22)';
        g.fillRect(wx + 2, fy + 11, 6, ROOM_H - 22);
      }
    }

    // Online Player Rooftop Marquee (Name + @handle + Stars!)
    g.fillStyle = '#0f172a';
    g.fillRect(x + 4, topY - 26, NEIGHBOR_W - 8, 22);
    g.fillStyle = neighbor.accentColor || '#38bdf8';
    g.fillRect(x + 4, topY - 26, NEIGHBOR_W - 8, 2);
    g.fillRect(x + 4, topY - 6, NEIGHBOR_W - 8, 2);
    g.fillStyle = '#f8fafc';
    g.font = 'bold 7px monospace';
    g.textAlign = 'center';
    g.fillText(neighbor.towerName.slice(0, 16), x + NEIGHBOR_W / 2, topY - 16);
    g.fillStyle = '#94a3b8';
    g.font = '6px monospace';
    g.fillText(`${neighbor.handle} · ${'★'.repeat(neighbor.stars)} 👏${neighbor.applause}`, x + NEIGHBOR_W / 2, topY - 8);
  }

  private drawSubwayTrain(g: CanvasRenderingContext2D, cx: number, cy: number, state: GameState) {
    const sub = state.subway;
    if (sub.phase === 'away') return;

    const bounce = sub.phase === 'boarding' ? 0 : Math.sin(this.stopClock * 18) * 0.4;
    const tunnelY = floorBottomY(SUBWAY_FLOOR) - cy - 10 + bounce;
    const trainWorldX = TOWER_X + sub.trainX * TOWER_W;
    const tx = trainWorldX - cx - 96;

    for (let car = 0; car < 3; car++) {
      const x = tx + car * 66;
      // Iconic Berlin Yellow U-Bahn 3-Car Clay Train!
      clayBox(g, x, tunnelY - 21, 62, 21, '#facc15', { radius: 5.5, shadow: true, gloss: 0.36 });
      clayBox(g, x + 1, tunnelY - 7.5, 60, 3.6, '#1e293b', { radius: 1.5, shadow: false, outline: false });
      // Plump clay bogie wheels
      clayBlob(g, x + 9, tunnelY + 0.5, 3.2, 2.6, '#1e293b', false);
      clayBlob(g, x + 53, tunnelY + 0.5, 3.2, 2.6, '#1e293b', false);

      for (let w = 0; w < 4; w++) {
        const wx = x + 5 + w * 14;
        const isDoorSlot = w === 1 || w === 2;
        if (isDoorSlot && sub.doorOpen > 0.05) {
          // Glowing open doorway + sliding door leaves!
          clayBox(g, wx, tunnelY - 16.5, 10, 14, '#fef08a', {
            radius: 2,
            shadow: false,
            outline: true,
          });
          // Visible seated clay passengers inside the train!
          if (car < sub.ridersOnBoard) {
            clayBlob(g, wx + 5, tunnelY - 11, 2.0, 2.0, '#fbd3b0', false);
            clayBox(g, wx + 3, tunnelY - 9, 4, 4.5, car === 0 ? '#3b82f6' : '#ec4899', {
              radius: 1.5,
              shadow: false,
            });
          }
          const leafW = Math.max(0.5, (1 - sub.doorOpen) * 4.8);
          g.fillStyle = '#d97706';
          g.fillRect(wx + 0.5, tunnelY - 16, leafW, 13);
          g.fillRect(wx + 9.5 - leafW, tunnelY - 16, leafW, 13);
        } else {
          clayBox(g, wx, tunnelY - 16.5, 10, 7.5, '#38bdf8', {
            radius: 2.5,
            shadow: false,
            outline: true,
            gloss: 0.3,
          });
          // Silhouetted clay passenger riding inside the closed window
          if ((w === 0 || w === 3) && car < sub.ridersOnBoard) {
            clayBlob(g, wx + 5, tunnelY - 12.2, 1.8, 1.8, '#fef3c7', false);
          }
        }
      }
      if (car < 2) {
        clayBox(g, x + 61.5, tunnelY - 13, 5, 9, '#475569', { radius: 2, shadow: false });
      }
    }
    // Glowing clay headlight + soft beam
    clayBlob(g, tx + 195, tunnelY - 9, 2.6, 2.6, '#fef08a', false);
    const beam = g.createLinearGradient(tx + 197, tunnelY - 9, tx + 236, tunnelY - 9);
    beam.addColorStop(0, 'rgba(254, 240, 138, 0.42)');
    beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(tx + 197, tunnelY - 12);
    g.lineTo(tx + 236, tunnelY - 17);
    g.lineTo(tx + 236, tunnelY - 1);
    g.lineTo(tx + 197, tunnelY - 6);
    g.closePath();
    g.fill();
  }

  private drawSkyBridge(g: CanvasRenderingContext2D, cx: number, cy: number, night: number) {
    const bridgeY = Math.round(GROUND_Y - 4 * ROOM_H - cy) + 16;
    const x1 = Math.round(TOWER_X + TOWER_W - cx);
    const x2 = Math.round(NEIGHBOR_RIGHT_X - cx);
    const w = x2 - x1;

    g.fillStyle = '#1e293b';
    g.fillRect(x1, bridgeY + 20, w, 4);
    g.fillRect(x1, bridgeY, w, 3);
    g.fillStyle = night > 0.35 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(186, 230, 253, 0.55)';
    g.fillRect(x1, bridgeY + 3, w, 17);
    g.fillStyle = '#334155';
    for (let mx = x1 + 10; mx < x2 - 6; mx += 14) g.fillRect(mx, bridgeY + 3, 2, 17);

    for (let i = 0; i < 2; i++) {
      const t = (this.clock * (0.25 + i * 0.1) + i * 0.5) % 1;
      const px = Math.round(x1 + (i === 0 ? t : 1 - t) * (w - 6));
      g.fillStyle = i === 0 ? '#fde047' : '#f472b6';
      g.fillRect(px, bridgeY + 10, 4, 10);
    }
  }

  private drawHelicopter(g: CanvasRenderingContext2D, cx: number, cy: number, state: GameState) {
    const heli = state.helicopter;
    if (heli.phase === 'away') return;
    const roofY = Math.round(GROUND_Y - state.floorsUnlocked * ROOM_H - cy);
    const hx = Math.round(TOWER_X + TOWER_W * 0.5 + heli.x - cx);
    const hy = Math.round(roofY - 10 - heli.y);

    g.fillStyle = '#64748b';
    g.fillRect(hx - 12, hy + 3, 24, 2);
    g.fillStyle = '#1e293b';
    g.fillRect(hx + 10, hy - 8, 16, 3);
    g.fillStyle = '#ef4444';
    g.fillRect(hx + 24, hy - 13, 3, 8);
    g.fillStyle = '#0ea5e9';
    g.fillRect(hx - 14, hy - 11, 26, 11);
    g.fillStyle = '#fde047';
    g.fillRect(hx - 12, hy - 5, 22, 2);
    g.fillStyle = '#bae6fd';
    g.fillRect(hx - 12, hy - 9, 10, 5);
    g.fillStyle = '#cbd5e1';
    g.fillRect(hx - 1, hy - 15, 3, 4);
    const rotorW = Math.floor(this.clock * 28) % 2 === 0 ? 40 : 18;
    g.fillRect(hx - Math.floor(rotorW / 2), hy - 16, rotorW, 2);
  }

  private drawPlayerTower(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    state: GameState,
    night: number
  ) {
    const tx = Math.round(TOWER_X - cx);
    const aboveH = state.floorsUnlocked * ROOM_H;
    const baseH = state.basementsUnlocked * ROOM_H;
    const roofY = Math.round(GROUND_Y - aboveH - cy);
    const baseTopY = Math.round(STREET_H - cy);
    const bottomY = Math.round(STREET_H + baseH - cy);
    const gy = Math.round(GROUND_Y - cy);

    // Thick handcrafted claymation cutaway building frame!
    clayBox(g, tx - 3, roofY - 4, TOWER_W + 6, aboveH + 5, '#3b3346', { radius: 6, shadow: true, gloss: 0.16 });
    if (baseH > 0) {
      clayBox(g, tx - 3, baseTopY - 1, TOWER_W + 6, baseH + 4, '#3f342d', { radius: 6, shadow: true, gloss: 0.12 });
    }

    // Sculpted clay roof cornice
    clayBox(g, tx - 6, roofY - 7, TOWER_W + 12, 5.5, '#645873', { radius: 3, shadow: true, gloss: 0.28 });
    if (state.weather === 'snow') {
      clayBox(g, tx - 6, roofY - 9, TOWER_W + 12, 3, '#f8fafc', { radius: 2, shadow: false, outline: false });
    }

    // Floors from -basementsUnlocked to floorsUnlocked - 1
    for (let f = -state.basementsUnlocked; f < state.floorsUnlocked; f++) {
      const fy = Math.round(floorTopY(f) - cy);
      const isBasement = f < 0;

      // Sculpted clay exterior floor badge
      const badgeY = f === 0 ? fy + 4 : fy + 18;
      clayBox(g, tx - 20, badgeY, 18, 14, isBasement ? '#92400e' : '#524563', { radius: 4.5, gloss: 0.26 });
      g.fillStyle = isBasement ? '#fef08a' : '#fffbeb';
      g.font = '800 7.5px "Trebuchet MS", system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText(formatFloorLabel(f), tx - 11, badgeY + 10);

      for (let s = 0; s < ROOMS_PER_FLOOR; s++) {
        const rx = tx + WALL_T + s * ROOM_W;
        const room = state.rooms.find((r) => r.floor === f && r.slot === s);

        if (!room) {
          const isSelected = state.selectedSlot?.floor === f && state.selectedSlot?.slot === s;
          if (isBasement) {
            // Lit concrete basement bay with steel girders (no pitch-black void!)
            g.fillStyle = isSelected ? '#3c2a1e' : '#26211e';
            g.fillRect(rx + 1, fy + 1, ROOM_W - 2, ROOM_H - 3);
            g.fillStyle = '#3f3630';
            g.fillRect(rx + 1, fy + 1, ROOM_W - 2, 3);
            g.fillRect(rx + 1, fy + ROOM_H - 6, ROOM_W - 2, 4);
            // Warm overhead work-lamp dot
            g.fillStyle = '#f59e0b';
            g.fillRect(rx + ROOM_W / 2 - 4, fy + 4, 8, 2);
          } else {
            // Bright architectural glass-curtain mall corridor showing sky/city behind!
            g.fillStyle = isSelected
              ? 'rgba(51, 65, 85, 0.85)'
              : night > 0.4
              ? 'rgba(30, 41, 59, 0.65)'
              : 'rgba(186, 230, 253, 0.38)';
            g.fillRect(rx + 1, fy + 1, ROOM_W - 2, ROOM_H - 3);
            // Subtle glass mullions & diagonal window sheen
            g.fillStyle = 'rgba(255, 255, 255, 0.14)';
            g.fillRect(rx + 12, fy + 4, 8, ROOM_H - 14);
            g.fillRect(rx + ROOM_W - 28, fy + 4, 6, ROOM_H - 14);
            g.fillStyle = 'rgba(148, 163, 184, 0.32)';
            g.fillRect(rx + Math.floor(ROOM_W / 3), fy + 2, 1, ROOM_H - 8);
            g.fillRect(rx + Math.floor((ROOM_W * 2) / 3), fy + 2, 1, ROOM_H - 8);
            // Glass safety railing & tiled corridor floor
            g.fillStyle = '#64748b';
            g.fillRect(rx + 1, fy + ROOM_H - 7, ROOM_W - 2, 5);
            g.fillStyle = 'rgba(226, 232, 240, 0.45)';
            g.fillRect(rx + 1, fy + ROOM_H - 14, ROOM_W - 2, 1);
          }
          // Subtle "+" build button
          g.fillStyle = isSelected ? '#fde047' : isBasement ? '#d97706' : 'rgba(248, 250, 252, 0.6)';
          const midX = rx + ROOM_W / 2;
          const midY = fy + ROOM_H / 2 - 2;
          g.fillRect(midX - 5, midY, 11, 2);
          g.fillRect(midX, midY - 5, 2, 12);
          if (isSelected) {
            g.strokeStyle = '#fde047';
            g.lineWidth = 2;
            g.strokeRect(rx + 2, fy + 2, ROOM_W - 4, ROOM_H - 5);
          }
        } else {
          this.drawRoom(g, rx, fy, room, state, night);
        }
      }

      // Floor beam separator
      g.fillStyle = isBasement ? '#1c1917' : '#0f172a';
      g.fillRect(tx + WALL_T, fy + ROOM_H - 2, ROOM_W * ROOMS_PER_FLOOR, 2);
    }

    // Dual-Cab Elevator Shaft (split cleanly around the unobstructed boulevard road!)
    this.drawElevator(
      g,
      tx + WALL_T + ROOM_W * ROOMS_PER_FLOOR,
      roofY,
      gy,
      baseTopY,
      bottomY,
      cy,
      state
    );

    // Synergy Connectors (Gold = Bonus, Red = Noise Clash)
    for (const room of state.rooms) {
      if (room.buildProgress < 1 || room.synergies.length === 0) continue;
      const rCx = tx + WALL_T + room.slot * ROOM_W + ROOM_W / 2;
      const rCy = Math.round(floorTopY(room.floor) + ROOM_H / 2 - cy);
      for (const syn of room.synergies) {
        if (
          syn.partnerFloor < room.floor ||
          (syn.partnerFloor === room.floor && syn.partnerSlot < room.slot)
        ) {
          continue;
        }
        const pCx = tx + WALL_T + syn.partnerSlot * ROOM_W + ROOM_W / 2;
        const pCy = Math.round(floorTopY(syn.partnerFloor) + ROOM_H / 2 - cy);
        const mx = Math.round((rCx + pCx) / 2);
        const my = Math.round((rCy + pCy) / 2);
        const pulse = 0.55 + 0.45 * Math.sin(this.clock * 4 + room.floor + room.slot);
        g.fillStyle =
          syn.multiplier < 0
            ? `rgba(248, 113, 113, ${pulse.toFixed(2)})`
            : `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
        g.fillRect(mx - 4, my - 2, 9, 5);
        g.fillRect(mx - 2, my - 4, 5, 9);
        g.fillStyle = '#ffffff';
        g.fillRect(mx, my, 1, 1);
      }
    }

    // Grand Ground-Floor Glass Mall Entrance Doorway & Awning (where street pedestrians enter!)
    g.fillStyle = '#0f172a';
    g.fillRect(tx - 10, gy - 28, 16, 28);
    g.fillStyle = '#bae6fd';
    g.fillRect(tx - 8, gy - 25, 12, 24);
    g.fillStyle = '#38bdf8';
    g.fillRect(tx - 3, gy - 25, 2, 24);
    g.fillStyle = '#b45309';
    g.fillRect(tx - 12, gy - 31, 20, 4);
    g.fillStyle = '#fde047';
    g.fillRect(tx - 10, gy - 30, 16, 1);

    // Shop Staff standing behind counters in staffed rooms!
    for (const room of state.rooms) {
      if (room.buildProgress < 1 || room.staff <= 0) continue;
      const rx = tx + WALL_T + room.slot * ROOM_W;
      const py = Math.round(floorBottomY(room.floor) - 7 - cy);
      // Crisp 14px cashier/barista standing behind counter
      const sx = rx + ROOM_W - 22;
      g.fillStyle = '#0f172a';
      g.fillRect(sx - 3, py - 15, 7, 15);
      g.fillStyle = '#f8fafc'; // white apron/uniform
      g.fillRect(sx - 2, py - 9, 5, 6);
      g.fillStyle = '#fbd3b0';
      g.fillRect(sx - 2, py - 14, 5, 5);
      g.fillStyle = '#451a03';
      g.fillRect(sx - 2, py - 15, 5, 2);
      g.fillStyle = '#0f172a';
      g.fillRect(sx - 1, py - 12, 1, 1);
      g.fillRect(sx + 1, py - 12, 1, 1);
    }

    // Living People: Inside Mall & On Boulevard (Metro Concourse & Stairs drawn in drawMetroConcourseAndCommuters!)
    for (const tenant of state.tenants) {
      if (
        tenant.state === 'riding_elevator' ||
        tenant.state === 'subway_stairs_down' ||
        tenant.state === 'subway_stairs_up' ||
        tenant.state === 'buying_ticket' ||
        tenant.state === 'passing_turnstile' ||
        tenant.state === 'waiting_train' ||
        tenant.state === 'boarding_train' ||
        tenant.state === 'exiting_train'
      ) {
        continue;
      }
      if (
        tenant.state === 'street_walk' ||
        tenant.state === 'street_chore' ||
        tenant.state === 'entering_mall' ||
        tenant.state === 'hailing_taxi' ||
        tenant.state === 'boarding_taxi'
      ) {
        const sx = Math.round((tenant.streetX ?? 120) - cx);
        const sy = Math.round(GROUND_Y - cy + (tenant.state === 'boarding_taxi' ? 11 : 1));
        this.drawCharacterSprite(g, sx, sy, tenant, false);
      } else {
        this.drawTenant(g, tx + WALL_T, cy, tenant, tenant.role === 'vip');
      }
    }

    // Rooftop Clay Mall Marquee + Helipad + "+ BUILD FLOOR" Push-Button
    clayBox(g, tx + 88, roofY - 48, TOWER_W - 176, 17, '#3c3048', { radius: 6, gloss: 0.25 });
    g.fillStyle = '#fde047';
    g.font = '800 8.5px "Trebuchet MS", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`${state.towerName} · ${state.playerHandle}`, tx + TOWER_W / 2, roofY - 36.5);

    if (state.hasHelipad) {
      clayBox(g, tx + 22, roofY - 10, 54, 6, '#475569', { radius: 3 });
      clayBox(g, tx + 26, roofY - 10, 46, 1.5, '#facc15', { radius: 1, shadow: false, outline: false });
      g.fillStyle = '#fde047';
      g.font = '800 8px "Trebuchet MS", system-ui, sans-serif';
      g.fillText('H', tx + 49, roofY - 12);
    }

    // Rooftop "+ BUILD FLOOR" clay button
    const nextCost = getFloorUnlockCost(state.floorsUnlocked);
    const canAfford = state.cash >= nextCost;
    const bannerY = roofY - 26;
    clayBox(g, tx + 68, bannerY, TOWER_W - 136, 18, canAfford ? '#16a34a' : '#473c54', {
      radius: 6,
      gloss: 0.3,
    });
    g.fillStyle = canAfford ? '#fef9c3' : '#d6c7d9';
    g.font = '800 8px "Trebuchet MS", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`+ BUILD ${formatFloorLabel(state.floorsUnlocked)} (€${nextCost})`, tx + TOWER_W / 2, bannerY + 12);

    // Underground "+ DIG U#" clay button
    if (state.basementsUnlocked < MAX_BASEMENTS) {
      const digCost = getBasementUnlockCost(state.basementsUnlocked);
      const canDig = state.cash >= digCost;
      const digY = bottomY + 6;
      const nextB = state.basementsUnlocked + 1;
      clayBox(g, tx + 68, digY, TOWER_W - 136, 18, canDig ? '#d97706' : '#443832', {
        radius: 6,
        gloss: 0.3,
      });
      g.fillStyle = canDig ? '#fef9c3' : '#d6d3d1';
      g.font = '800 8px "Trebuchet MS", system-ui, sans-serif';
      g.textAlign = 'center';
      const label = nextB === 3 ? `⛏ DIG U3 U-BAHN LEVEL (€${digCost})` : `⛏ DIG BASEMENT U${nextB} (€${digCost})`;
      g.fillText(label, tx + TOWER_W / 2, digY + 12);
    }
  }

  private drawRoom(
    g: CanvasRenderingContext2D,
    rx: number,
    fy: number,
    room: RoomInstance,
    state: GameState,
    _night: number
  ) {
    const def = ROOM_CATALOG[room.kind];
    const isSelected = state.selectedSlot?.floor === room.floor && state.selectedSlot?.slot === room.slot;

    if (room.buildProgress < 1) {
      g.fillStyle = '#334155';
      g.fillRect(rx + 1, fy + 1, ROOM_W - 2, ROOM_H - 3);
      g.fillStyle = '#d97706';
      for (let x = rx + 8; x < rx + ROOM_W - 8; x += 18) g.fillRect(x, fy + 3, 3, ROOM_H - 6);
      g.fillRect(rx + 4, fy + 16, ROOM_W - 8, 3);
      g.fillRect(rx + 4, fy + 32, ROOM_W - 8, 3);
      const bw = Math.round((ROOM_W - 20) * room.buildProgress);
      g.fillStyle = '#0f172a';
      g.fillRect(rx + 10, fy + 22, ROOM_W - 20, 7);
      g.fillStyle = '#4ade80';
      g.fillRect(rx + 10, fy + 22, bw, 7);
      return;
    }

    // Draw 4x high-detail cached pixel art interior + live animations!
    drawDetailedRoom(g, rx, fy, room, this.clock, state.brownout, state.subway.phase === 'boarding');

    // Level stars (top-left)
    for (let lv = 0; lv < room.level; lv++) {
      g.fillStyle = '#fde047';
      g.fillRect(rx + 5 + lv * 5, fy + 6, 3, 3);
    }

    // Peak hour badge (top-right)
    if (isPeakHour(def, state.timeOfDay)) {
      g.fillStyle = '#fb923c';
      g.fillRect(rx + ROOM_W - 10, fy + 6, 5, 5);
    }

    // Maintenance warning badge (only when severely worn < 30%)
    if (room.condition < 30) {
      const blink = Math.floor(this.clock * 5) % 2 === 0;
      g.fillStyle = blink ? '#ef4444' : '#f97316';
      g.fillRect(rx + 4, fy + ROOM_H - 16, 7, 7);
      g.fillStyle = '#ffffff';
      g.fillRect(rx + 6, fy + ROOM_H - 15, 3, 5);
    }

    // Floating collectable coin badge
    if (room.pendingCash >= 15) {
      const bob = Math.round(Math.sin(this.clock * 5 + room.slot) * 2);
      const bx = rx + ROOM_W - 15;
      const by = fy + 14 + bob;
      g.fillStyle = '#b45309';
      g.fillRect(bx - 1, by - 1, 10, 10);
      g.fillStyle = '#fde047';
      g.fillRect(bx, by, 8, 8);
      g.fillStyle = '#fef9c3';
      g.fillRect(bx + 2, by + 2, 3, 3);
    }

    if (isSelected) {
      g.strokeStyle = '#fde047';
      g.lineWidth = 2;
      g.strokeRect(rx + 2, fy + 2, ROOM_W - 4, ROOM_H - 5);
    }
  }

  private drawElevator(
    g: CanvasRenderingContext2D,
    shaftX: number,
    roofY: number,
    gy: number,
    baseTopY: number,
    bottomY: number,
    cy: number,
    state: GameState
  ) {
    // Draw above-ground shaft & underground shaft SEPARATELY so the asphalt boulevard stays 100% unbroken!
    const aboveH = Math.max(0, gy - roofY);
    const belowH = Math.max(0, bottomY - baseTopY);

    g.fillStyle = '#0f172a';
    g.fillRect(shaftX, roofY, SHAFT_W, aboveH);
    g.fillRect(shaftX, baseTopY, SHAFT_W, belowH);
    g.fillStyle = '#334155';
    g.fillRect(shaftX + SHAFT_W / 2 - 1, roofY, 2, aboveH);
    g.fillRect(shaftX + SHAFT_W / 2 - 1, baseTopY, 2, belowH);

    // Clip elevator cabs so they pass BEHIND the boulevard road cleanly!
    g.save();
    g.beginPath();
    g.rect(shaftX, roofY, SHAFT_W, aboveH);
    g.rect(shaftX, baseTopY, SHAFT_W, belowH);
    g.clip();

    const cabs = state.elevator.cabs;
    const dual = cabs.length > 1;
    const cabW = dual ? Math.floor((SHAFT_W - 6) / 2) : SHAFT_W - 6;

    cabs.forEach((cab, idx) => {
      const cabX = dual ? shaftX + 2 + idx * (cabW + 2) : shaftX + 3;
      const cabY = Math.round(floorFloatBottomY(cab.y) - ROOM_H - cy) + 6;
      const cabH = ROOM_H - 10;

      g.fillStyle = '#64748b';
      g.fillRect(cabX + Math.floor(cabW / 2), roofY, 1, Math.max(0, cabY - roofY));

      clayBox(g, cabX, cabY, cabW, cabH, cab.express ? '#0284c7' : '#64748b', { radius: 4, shadow: false, gloss: 0.3 });
      clayBox(g, cabX + 2, cabY + 4, cabW - 4, cabH - 7, state.brownout ? '#475569' : cab.express ? '#bae6fd' : '#fef08a', {
        radius: 2.5,
        shadow: false,
        outline: false,
      });

      const riders = state.tenants.filter(
        (t) => t.state === 'riding_elevator' && t.cabId === cab.id
      );
      if (riders.length > 0) {
        const maxDraw = dual ? 2 : 3;
        for (let ri = 0; ri < Math.min(maxDraw, riders.length); ri++) {
          const rider = riders[ri];
          const rx = cabX + 5.5 + ri * 6;
          const ry = cabY + cabH - 4;
          clayBox(g, rx - 2, ry - 7.5, 4, 5.5, rider.shirtColor, { radius: 1.8, shadow: false });
          clayBlob(g, rx, ry - 10, 2.2, 2.2, rider.skinColor, false);
        }
      }

      const closedPx = (1 - cab.doorOpen) * ((cabW - 4) / 2);
      if (closedPx > 0.3) {
        g.fillStyle = 'rgba(148, 163, 184, 0.78)';
        roundedPath(g, cabX + 2, cabY + 4, closedPx, cabH - 7, 1.5);
        g.fill();
        roundedPath(g, cabX + cabW - 2 - closedPx, cabY + 4, closedPx, cabH - 7, 1.5);
        g.fill();
      }
    });

    g.restore();
  }

  private drawTenant(
    g: CanvasRenderingContext2D,
    floorStartX: number,
    cy: number,
    t: Tenant,
    isVip = false
  ) {
    const floorW = ROOM_W * ROOMS_PER_FLOOR;
    const px = Math.round(floorStartX + t.x * (floorW - 14) + 7);
    const py = Math.round(floorBottomY(t.floor) - 7 - cy);
    this.drawCharacterSprite(g, px, py, t, isVip);
  }

  // Handcrafted 2.5D Sculpted Claymation Figurine with 10-FPS Stop-Motion Hop, Rosy Cheeks & Bead Eyes!
  private drawCharacterSprite(
    g: CanvasRenderingContext2D,
    px: number,
    py: number,
    t: Tenant,
    isVip: boolean
  ) {
    const walking =
      t.state === 'walking' ||
      t.state === 'boarding_elevator' ||
      t.state === 'street_walk' ||
      t.state === 'entering_mall' ||
      t.state === 'subway_stairs_down' ||
      t.state === 'subway_stairs_up' ||
      t.state === 'boarding_train' ||
      t.state === 'exiting_train' ||
      t.state === 'boarding_taxi';
    const step = walking ? Math.floor(t.walkCycle * 1.1) % 2 : 0;
    const hop = walking && step === 1 ? -1.1 : 0;
    const sitDrop = t.state === 'sitting' ? 2.2 : 0;
    const baseY = py + sitDrop + hop;

    if (isVip) {
      const pulse = 0.25 + 0.2 * Math.sin(this.stopClock * 7);
      g.fillStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
      g.beginPath();
      g.ellipse(px, py - 9, 8.5, 10.5, 0, 0, Math.PI * 2);
      g.fill();
    }

    // Soft oval studio contact shadow
    g.fillStyle = 'rgba(26, 14, 32, 0.34)';
    g.beginPath();
    g.ellipse(px, py - 0.5, 4.6, 1.5, 0, 0, Math.PI * 2);
    g.fill();

    // Sculpted plump clay legs (2-frame stop-motion stride!)
    if (t.state === 'sitting') {
      clayBox(g, px - 2.6, py - 3.2, 5.2, 2.4, t.pantsColor, { radius: 1.2, shadow: false });
    } else if (step === 0) {
      clayBox(g, px - 2.6, baseY - 4.4, 2.2, 4.4, t.pantsColor, { radius: 1.1, shadow: false });
      clayBox(g, px + 0.5, baseY - 4.4, 2.2, 4.4, t.pantsColor, { radius: 1.1, shadow: false });
    } else {
      clayBox(g, px - 3.4, baseY - 4.4, 2.2, 4.4, t.pantsColor, { radius: 1.1, shadow: false });
      clayBox(g, px + 1.3, baseY - 4.4, 2.2, 4.4, t.pantsColor, { radius: 1.1, shadow: false });
    }

    // Plump rounded clay torso / sweater
    const torsoCol = t.role === 'janitor' ? '#0d9488' : t.shirtColor;
    clayBox(g, px - 3.1, baseY - 9.8, 6.2, 6.0, torsoCol, { radius: 2.6, shadow: false, gloss: 0.3 });
    if (t.role === 'janitor') {
      clayBox(g, px - 2.9, baseY - 7.4, 5.8, 1.4, '#facc15', { radius: 0.7, shadow: false, outline: false });
    }

    // Cute spherical clay head + sculpted hair cap
    clayBlob(g, px, baseY - 12.6, 3.3, 3.2, t.skinColor, false);
    // Hair dome
    g.beginPath();
    g.ellipse(px, baseY - 14.3, 3.3, 1.9, 0, Math.PI, Math.PI * 2);
    g.fillStyle = t.hairColor;
    g.fill();

    if (t.hatColor || t.role === 'janitor') {
      clayBox(g, px - 3.8, baseY - 16.4, 7.6, 2.2, t.role === 'janitor' ? '#f59e0b' : (t.hatColor as string), {
        radius: 1.1,
        shadow: false,
      });
    }

    // Glossy dark clay bead eyes + rosy clay cheeks!
    const eyeOff = t.facing > 0 ? 0.7 : -0.7;
    g.fillStyle = '#1e1124';
    g.beginPath();
    g.arc(px - 1.1 + eyeOff, baseY - 12.5, 0.65, 0, Math.PI * 2);
    g.arc(px + 1.1 + eyeOff, baseY - 12.5, 0.65, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(244, 114, 182, 0.48)';
    g.beginPath();
    g.arc(px - 1.9 + eyeOff, baseY - 11.6, 0.7, 0, Math.PI * 2);
    g.arc(px + 1.9 + eyeOff, baseY - 11.6, 0.7, 0, Math.PI * 2);
    g.fill();

    // Animated clay broom when janitor is doing street chores!
    if (t.role === 'janitor' && t.state === 'street_chore') {
      const sweep = Math.sin(this.stopClock * 7) * 2.8;
      clayBox(g, px + 3 + sweep, baseY - 11, 1.4, 10, '#92400e', { radius: 0.6, shadow: false, outline: false });
      clayBox(g, px + 1.6 + sweep, baseY - 2.4, 4.4, 2.4, '#fde047', { radius: 1, shadow: false });
    }

    // Plump sculpted clay shopping bag in hand!
    if (t.bagColor && !isVip && t.role !== 'janitor') {
      const bx = t.facing > 0 ? px + 2.8 : px - 6.6;
      clayBox(g, bx, baseY - 7.0, 3.8, 4.6, t.bagColor, { radius: 1.4, shadow: false, gloss: 0.34 });
    }

    if (isVip) {
      const bob = Math.sin(this.stopClock * 6) * 1.4;
      const cyCrown = baseY - 21 + bob;
      clayBox(g, px - 4.5, cyCrown, 9, 4.2, '#fde047', { radius: 1.8, shadow: true, gloss: 0.4 });
      clayBlob(g, px - 3, cyCrown - 0.8, 1.2, 1.2, '#fde047', false);
      clayBlob(g, px, cyCrown - 1.4, 1.4, 1.4, '#fde047', false);
      clayBlob(g, px + 3, cyCrown - 0.8, 1.2, 1.2, '#fde047', false);
    } else if (t.emoji) {
      this.drawEmojiBubble(g, px + 1, baseY - 18.5, t.emoji);
    }
  }

  private drawEmojiBubble(g: CanvasRenderingContext2D, x: number, y: number, mood: EmojiMood) {
    const bx = x - 6.5;
    const by = y - 10.5;
    clayBox(g, bx, by, 13, 10.5, '#fffbeb', { radius: 4.5, shadow: true, gloss: 0.35 });
    clayBlob(g, bx + 5.5, by + 11, 1.5, 1.2, '#fffbeb', false);

    switch (mood) {
      case 'bag':
        g.fillStyle = '#ec4899';
        g.fillRect(bx + 3, by + 3, 6, 5);
        g.fillStyle = '#0f172a';
        g.fillRect(bx + 4, by + 1, 4, 2);
        break;
      case 'card':
        g.fillStyle = '#0284c7';
        g.fillRect(bx + 2, by + 2, 8, 6);
        g.fillStyle = '#fde047';
        g.fillRect(bx + 3, by + 4, 3, 2);
        break;
      case 'key':
        g.fillStyle = '#eab308';
        g.fillRect(bx + 2, by + 3, 3, 3);
        g.fillRect(bx + 5, by + 4, 5, 1);
        g.fillRect(bx + 8, by + 5, 1, 2);
        break;
      case 'broom':
        g.fillStyle = '#92400e';
        g.fillRect(bx + 5, by + 1, 2, 5);
        g.fillStyle = '#facc15';
        g.fillRect(bx + 3, by + 6, 6, 2);
        break;
      case 'ticket':
        g.fillStyle = '#f97316';
        g.fillRect(bx + 2, by + 3, 8, 5);
        g.fillStyle = '#fef08a';
        g.fillRect(bx + 3, by + 4, 6, 3);
        g.fillStyle = '#0f172a';
        g.fillRect(bx + 5, by + 4, 2, 3);
        break;
      case 'taxi':
        g.fillStyle = '#facc15';
        g.fillRect(bx + 2, by + 4, 9, 4);
        g.fillRect(bx + 4, by + 2, 5, 2);
        g.fillStyle = '#1e293b';
        g.fillRect(bx + 3, by + 7, 2, 2);
        g.fillRect(bx + 8, by + 7, 2, 2);
        break;
      case 'heart':
        g.fillStyle = '#ef4444';
        g.fillRect(bx + 3, by + 2, 2, 2);
        g.fillRect(bx + 7, by + 2, 2, 2);
        g.fillRect(bx + 4, by + 4, 4, 2);
        g.fillRect(bx + 5, by + 6, 2, 2);
        break;
      case 'cash':
        g.fillStyle = '#16a34a';
        g.fillRect(bx + 3, by + 2, 6, 6);
        g.fillStyle = '#fde047';
        g.fillRect(bx + 5, by + 3, 2, 4);
        break;
      case 'coffee':
        g.fillStyle = '#92400e';
        g.fillRect(bx + 3, by + 4, 6, 4);
        g.fillStyle = '#cbd5e1';
        g.fillRect(bx + 4, by + 1, 1, 2);
        g.fillRect(bx + 7, by + 1, 1, 2);
        break;
      case 'music':
        g.fillStyle = '#ec4899';
        g.fillRect(bx + 3, by + 2, 6, 2);
        g.fillRect(bx + 3, by + 4, 2, 4);
        g.fillRect(bx + 7, by + 4, 2, 4);
        break;
      case 'wrench':
        g.fillStyle = '#f97316';
        g.fillRect(bx + 4, by + 2, 4, 2);
        g.fillRect(bx + 5, by + 4, 2, 4);
        break;
      case 'shock':
        g.fillStyle = '#ef4444';
        g.fillRect(bx + 5, by + 1, 2, 5);
        g.fillRect(bx + 5, by + 7, 2, 2);
        break;
      case 'star':
        g.fillStyle = '#eab308';
        g.fillRect(bx + 5, by + 1, 2, 8);
        g.fillRect(bx + 2, by + 4, 8, 2);
        break;
      default:
        g.fillStyle = '#facc15';
        g.fillRect(bx + 3, by + 2, 6, 6);
        g.fillStyle = '#0f172a';
        g.fillRect(bx + 3, by + 4, 6, 2);
        break;
    }
  }

  private drawWeather(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    weather: WeatherKind,
    floorsUnlocked: number
  ) {
    const w = this.viewW;
    const h = this.viewH;
    const gy = Math.min(h, Math.round(GROUND_Y - cy) + 18);
    if (gy <= 0) return;

    if (weather === 'rain') {
      g.fillStyle = 'rgba(147, 197, 253, 0.55)';
      for (let i = 0; i < 85; i++) {
        const seedX = hash2(i, 3, 41) * (w + 60);
        const seedY = hash2(i, 7, 41) * gy;
        const speed = 180 + (i % 4) * 38;
        const rx = Math.floor(((seedX - this.clock * 44) % (w + 60) + (w + 60)) % (w + 60)) - 30;
        const ry = Math.floor((seedY + this.clock * speed) % gy);
        g.fillRect(rx, ry, 1, 8);
      }
      const roofScreenY = Math.round(GROUND_Y - floorsUnlocked * ROOM_H - cy) - 5;
      const tx = Math.round(TOWER_X - cx);
      if (roofScreenY > 0 && roofScreenY < gy) {
        g.fillStyle = 'rgba(186, 230, 253, 0.75)';
        for (let i = 0; i < 10; i++) {
          const sx = tx + Math.floor(hash2(i, Math.floor(this.clock * 8), 13) * TOWER_W);
          g.fillRect(sx, roofScreenY - 2, 3, 2);
        }
      }
    } else if (weather === 'snow') {
      // Fluffy sculpted clay snowballs falling in 10-FPS stop-motion!
      for (let i = 0; i < 42; i++) {
        const seedX = hash2(i, 5, 67) * w;
        const seedY = hash2(i, 9, 67) * gy;
        const speed = 20 + (i % 3) * 7;
        const sway = Math.sin(this.stopClock * 1.8 + i * 1.3) * 9 - this.stopClock * 10;
        const sx = (((seedX + sway) % w) + w) % w;
        const sy = (seedY + this.stopClock * speed) % gy;
        const r = 1.2 + (i % 3) * 0.55;
        clayBlob(g, sx, sy, r, r, '#f8fafc', false);
      }
    } else if (weather === 'blossom') {
      for (let i = 0; i < 44; i++) {
        const seedX = hash2(i, 12, 83) * w;
        const seedY = hash2(i, 17, 83) * gy;
        const speed = 22 + (i % 3) * 9;
        const drift = this.stopClock * 18 + Math.sin(this.stopClock * 2.5 + i) * 10;
        const sx = (((seedX + drift) % w) + w) % w;
        const sy = (seedY + this.stopClock * speed) % gy;
        clayBlob(g, sx, sy, 2.0, 1.3, i % 2 === 0 ? '#f472b6' : '#fbcfe8', false);
      }
    }
  }

  private applyDynamicLighting(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    state: GameState,
    night: number,
    ambientRgb: [number, number, number]
  ) {
    if (night < 0.08 && !state.brownout) return;

    const lctx = this.lctx;
    const w = this.viewW;
    const h = this.viewH;

    const brownDim = state.brownout ? 0.65 : 1.0;
    const amb: [number, number, number] = [
      Math.round(ambientRgb[0] * brownDim),
      Math.round(ambientRgb[1] * brownDim),
      Math.round(ambientRgb[2] * brownDim),
    ];
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = rgbStr(amb);
    lctx.fillRect(0, 0, w, h);

    lctx.globalCompositeOperation = 'lighter';

    const drawPool = (x: number, y: number, r: number, col: [number, number, number], intensity: number) => {
      if (x + r < 0 || x - r > w || y + r < 0 || y - r > h) return;
      const grad = lctx.createRadialGradient(x, y, 4, x, y, r);
      const r255 = Math.round(col[0] * 255);
      const g255 = Math.round(col[1] * 255);
      const b255 = Math.round(col[2] * 255);
      grad.addColorStop(0, `rgba(${r255},${g255},${b255},${Math.min(1, intensity).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = grad;
      lctx.fillRect(x - r, y - r, r * 2, r * 2);
    };

    for (const room of state.rooms) {
      if (room.buildProgress < 1) continue;
      const def = ROOM_CATALOG[room.kind];
      const pos = this.roomCenterWorld(room.floor, room.slot);
      const sx = pos.x - cx;
      const sy = pos.y - cy;

      let intensity = def.lightIntensity * (0.45 + night * 0.75);
      let col = def.lightColor;
      if (state.brownout && def.powerDelta < 0) {
        intensity *= Math.sin(this.clock * 19 + room.floor) > 0.2 ? 0.25 : 0.08;
      } else if (def.lightPulse === 'neon') {
        const beat = 0.5 + 0.5 * Math.sin(this.clock * 5 + room.pulsePhase);
        col = beat > 0.5 ? [1.0, 0.25, 0.8] : [0.2, 0.9, 1.0];
        intensity *= 0.85 + 0.35 * beat;
      } else if (def.lightPulse === 'warm') {
        intensity *= 0.92 + 0.08 * Math.sin(this.clock * 3 + room.pulsePhase);
      }

      drawPool(sx, sy, 68, col, intensity);
    }

    if (!state.brownout) {
      for (const cab of state.elevator.cabs) {
        const ex = TOWER_X + WALL_T + ROOM_W * ROOMS_PER_FLOOR + SHAFT_W / 2 - cx;
        const ey = floorFloatBottomY(cab.y) - ROOM_H / 2 - cy;
        drawPool(ex, ey, 38, cab.express ? [0.4, 0.9, 1.0] : [1.0, 0.92, 0.55], 0.65 * (0.4 + night));
      }
    }

    g.save();
    g.globalCompositeOperation = 'multiply';
    g.drawImage(this.lightCanvas, 0, 0, this.viewW, this.viewH);
    g.restore();
  }

  private drawPopups(g: CanvasRenderingContext2D, cx: number, cy: number, state: GameState) {
    g.textAlign = 'center';
    for (const p of state.popups) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      const wx = TOWER_X + WALL_T + p.x * (ROOM_W * ROOMS_PER_FLOOR);
      const wy = floorFloatBottomY(p.y);
      const sx = wx - cx;
      const sy = wy - cy;
      const fontSize = Math.round(10.5 * p.scale);
      g.font = `800 ${fontSize}px "Trebuchet MS", system-ui, sans-serif`;
      g.globalAlpha = alpha;
      g.fillStyle = 'rgba(28, 16, 32, 0.75)';
      g.fillText(p.text, sx + 0.8, sy + 1.1);
      g.fillStyle = p.color;
      g.fillText(p.text, sx, sy);
    }
    g.globalAlpha = 1;
  }
}
