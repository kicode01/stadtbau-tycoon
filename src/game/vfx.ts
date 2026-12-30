import {
  clearFrame,
  createFrame,
  createFx,
  type PixelFxFrame,
  type PixelFxInstance,
} from '@pixelfx/core/index.js';
import * as fxPoof from '@pixelfx/fx/spawn/poof.js';
import * as fxCoinCollect from '@pixelfx/fx/ui/coin-collect.js';
import * as fxCollectBurst from '@pixelfx/fx/pickups/collect-burst.js';
import * as fxPowerStar from '@pixelfx/fx/pickups/power-star.js';
import * as fxConfetti from '@pixelfx/fx/ui/confetti.js';
import * as fxFirework from '@pixelfx/fx/explosions/firework-burst.js';
import * as fxChestOpen from '@pixelfx/fx/pickups/chest-open.js';
import * as fxAchievement from '@pixelfx/fx/ui/achievement.js';

export type FxKind =
  | 'build'
  | 'coin'
  | 'upgrade'
  | 'synergy'
  | 'levelup'
  | 'fireworks'
  | 'vip'
  | 'prestige';

interface ActiveFx {
  fx: PixelFxInstance;
  worldX: number;
  worldY: number;
  age: number;
  maxAge: number;
}

const FX_SIZE = 96;

export class PixelFxManager {
  private active: ActiveFx[] = [];
  private frame: PixelFxFrame = createFrame(FX_SIZE, FX_SIZE);
  private offscreen: HTMLCanvasElement;
  private offCtx: CanvasRenderingContext2D;
  private imgData: ImageData;
  private seedCounter = 101;

  constructor() {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = FX_SIZE;
    this.offscreen.height = FX_SIZE;
    const ctx = this.offscreen.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for PixelFxManager');
    this.offCtx = ctx;
    this.imgData = ctx.createImageData(FX_SIZE, FX_SIZE);
  }

  public spawn(kind: FxKind, worldX: number, worldY: number) {
    const seed = this.seedCounter++;
    const cx = FX_SIZE / 2;
    const cy = FX_SIZE / 2;

    try {
      switch (kind) {
        case 'build':
          this.active.push({
            fx: createFx(fxPoof, { x: cx, y: cy, seed }),
            worldX,
            worldY,
            age: 0,
            maxAge: 0.9,
          });
          break;
        case 'coin':
          this.active.push({
            fx: createFx(fxCoinCollect, { x: cx, y: cy, seed }),
            worldX,
            worldY,
            age: 0,
            maxAge: 0.85,
          });
          break;
        case 'upgrade':
          this.active.push({
            fx: createFx(fxCollectBurst, {
              x: cx,
              y: cy,
              seed,
              palette: ['#0c4a6e', '#0284c7', '#38bdf8', '#bae6fd', '#ffffff'],
            }),
            worldX,
            worldY,
            age: 0,
            maxAge: 0.95,
          });
          break;
        case 'synergy':
          this.active.push({
            fx: createFx(fxPowerStar, { x: cx, y: cy, seed }),
            worldX,
            worldY,
            age: 0,
            maxAge: 1.0,
          });
          break;
        case 'vip':
          this.active.push({
            fx: createFx(fxChestOpen, { x: cx, y: cy, seed }),
            worldX,
            worldY,
            age: 0,
            maxAge: 1.35,
          });
          break;
        case 'prestige':
          this.active.push({
            fx: createFx(fxAchievement, { x: cx, y: cy, seed }),
            worldX,
            worldY,
            age: 0,
            maxAge: 1.6,
          });
          for (let i = 0; i < 3; i++) {
            this.active.push({
              fx: createFx(fxFirework, { x: cx, y: cy, seed: seed + i * 23 }),
              worldX: worldX + (i - 1) * 38,
              worldY: worldY - 16 - (i % 2) * 16,
              age: 0,
              maxAge: 1.6,
            });
          }
          break;
        case 'levelup':
          this.active.push({
            fx: createFx(fxConfetti, { x: cx, y: cy, seed }),
            worldX,
            worldY,
            age: 0,
            maxAge: 1.6,
          });
          break;
        case 'fireworks':
          for (let i = 0; i < 3; i++) {
            this.active.push({
              fx: createFx(fxFirework, { x: cx, y: cy, seed: seed + i * 19 }),
              worldX: worldX + (i - 1) * 34,
              worldY: worldY - 12 - (i % 2) * 18,
              age: 0,
              maxAge: 1.5,
            });
          }
          break;
      }
    } catch {
      // Gracefully skip if any effect throws on edge options
    }
  }

  public update(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    for (let i = this.active.length - 1; i >= 0; i--) {
      const item = this.active[i];
      item.age += safeDt;
      try {
        item.fx.update(safeDt);
      } catch {
        this.active.splice(i, 1);
        continue;
      }
      if (item.age >= item.maxAge || item.fx.done) {
        this.active.splice(i, 1);
      }
    }
  }

  public drawAll(ctx: CanvasRenderingContext2D, camX: number, camY: number) {
    if (this.active.length === 0) return;

    for (const item of this.active) {
      clearFrame(this.frame);
      try {
        item.fx.draw(this.frame, 'back');
        item.fx.draw(this.frame, 'front');
      } catch {
        continue;
      }

      // Composite transparent color + additive light directly into RGBA ImageData
      const srcCol = this.frame.color;
      const srcLight = this.frame.light;
      const out = this.imgData.data;
      const total = FX_SIZE * FX_SIZE;

      for (let i = 0; i < total; i++) {
        const ci = i * 4;
        const li = i * 3;
        const a = srcCol[ci + 3];
        const lr = srcLight[li] * 255;
        const lg = srcLight[li + 1] * 255;
        const lb = srcLight[li + 2] * 255;
        const lightAlpha = Math.min(255, Math.max(lr, lg, lb));

        if (a === 0 && lightAlpha < 4) {
          out[ci + 3] = 0;
          continue;
        }

        out[ci] = Math.min(255, srcCol[ci] + lr);
        out[ci + 1] = Math.min(255, srcCol[ci + 1] + lg);
        out[ci + 2] = Math.min(255, srcCol[ci + 2] + lb);
        out[ci + 3] = Math.max(a, lightAlpha * 0.85);
      }

      this.offCtx.putImageData(this.imgData, 0, 0);
      const sx = Math.round(item.worldX - camX - FX_SIZE / 2);
      const sy = Math.round(item.worldY - camY - FX_SIZE / 2);
      ctx.drawImage(this.offscreen, sx, sy);
    }
  }
}
