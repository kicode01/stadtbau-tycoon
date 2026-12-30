/// <reference types="vite/client" />

declare module '@pixelfx/core/index.js' {
  export interface PixelFxFrame {
    w: number;
    h: number;
    ox: number;
    oy: number;
    color: Uint8ClampedArray;
    light: Float32Array;
  }
  export interface PixelFxInstance {
    update(dt: number): void;
    draw(frame: PixelFxFrame, layer?: 'back' | 'front'): void;
    done?: boolean;
    t?: number;
  }
  export function createFrame(w: number, h: number): PixelFxFrame;
  export function clearFrame(frame: PixelFxFrame): void;
  export function createFx(
    mod: unknown,
    opts?: {
      x?: number;
      y?: number;
      flip?: boolean;
      angle?: number;
      seed?: number;
      palette?: string[];
      light?: number;
      loop?: boolean;
    }
  ): PixelFxInstance;
  export function composite(
    frame: PixelFxFrame,
    out: Uint8ClampedArray,
    bg?: [number, number, number]
  ): void;
}

declare module '@pixelfx/fx/*' {
  const mod: unknown;
  export default mod;
  export const draw: unknown;
  export const create: unknown;
  export const duration: number | undefined;
}

declare module '@pixelcore/core/rng.js' {
  export interface SeededRng {
    (): number;
    range(lo: number, hi: number): number;
    int(lo: number, hi: number): number;
    chance(p: number): boolean;
    pick<T>(arr: readonly T[]): T;
    signed(): number;
    fork(salt?: number): SeededRng;
  }
  export function makeRng(seed: number): SeededRng;
  export function hash2(x: number, y: number, seed?: number): number;
  export function hash1(x: number, seed?: number): number;
  export function hashString(str: string): number;
}
