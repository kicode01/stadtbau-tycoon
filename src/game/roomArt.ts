import { ROOM_CATALOG } from './catalog';
import { clayBlob, clayBox, clayLightCone, getClayGrainCanvas, roundedPath, shadeHex } from './clay';
import type { GraphicStyle } from './settings';
import type { RoomInstance, RoomKind } from './types';

export const ART_ROOM_W = 108;
export const ART_ROOM_H = 50;
const ROOM_DPI = 4; // Crisp 4x Hi-DPI claymation diorama offscreen baking (432x200)

let activeArtStyle: GraphicStyle = 'claymation';
export function setArtStyle(style: GraphicStyle) {
  if (activeArtStyle !== style) {
    activeArtStyle = style;
    staticCache.clear();
  }
}

const staticCache = new Map<string, HTMLCanvasElement>();
const ILLUSTRATED_ROOMS: Partial<Record<RoomKind, string>> = {
  subway: '/art/rooms/clay_subway.jpg',
};

const roomImages = new Map<RoomKind, HTMLImageElement>();
const roomImageReady = new Set<RoomKind>();

if (typeof window !== 'undefined') {
  for (const [kind, url] of Object.entries(ILLUSTRATED_ROOMS)) {
    const img = new Image();
    img.onload = () => {
      roomImages.set(kind as RoomKind, img);
      roomImageReady.add(kind as RoomKind);
      // Invalidate static cache for this room so the new studio art renders immediately!
      for (const k of Array.from(staticCache.keys())) {
        if (k.startsWith(`${kind}_`)) staticCache.delete(k);
      }
    };
    img.src = url;
  }
}

function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col: string) {
  if (w <= 0 || h <= 0) return;
  if (col.startsWith('rgba')) {
    g.fillStyle = col;
    roundedPath(g, x, y, w, h, Math.min(1.8, w * 0.25, h * 0.25));
    g.fill();
    return;
  }
  const r = Math.min(2.4, w * 0.3, h * 0.3);
  roundedPath(g, x, y, w, h, r);
  if (col.startsWith('#') && w >= 4 && h >= 4) {
    const grad = g.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, shadeHex(col, 0.14));
    grad.addColorStop(1, shadeHex(col, -0.14));
    g.fillStyle = grad;
  } else {
    g.fillStyle = col;
  }
  g.fill();
}

// Hand-sculpted 2.5D polymer clay prop box with warm studio light & soft diorama shadow!
function shadedBox(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  _hi: string,
  _sh: string,
  _outline = '#2a1829'
) {
  clayBox(g, x, y, w, h, fill, {
    radius: Math.min(3.0, w * 0.28, h * 0.28),
    shadow: true,
    outline: true,
    gloss: 0.26,
  });
}

// Soft volumetric warm studio spotlight cone from hanging clay pendant lamps
function lampCone(
  g: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  height: number,
  col = 'rgba(255, 243, 185, 0.20)'
) {
  clayLightCone(g, cx, topY, height, 15, col);
}

// Sculpted scalloped clay shop awning with soft drop shadow
function drawAwning(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  c1: string,
  c2: string
) {
  const stripe = 7;
  // Soft diorama shadow beneath awning
  roundedPath(g, x + 0.5, y + 1.5, w, h + 1.5, 3);
  g.fillStyle = 'rgba(28, 16, 30, 0.26)';
  g.fill();
  for (let i = 0; i < w; i += stripe) {
    const sw = Math.min(stripe, w - i);
    const col = Math.floor(i / stripe) % 2 === 0 ? c1 : c2;
    clayBox(g, x + i, y, sw + 0.4, h, col, { radius: 2.2, shadow: false, outline: false, gloss: 0.3 });
    // Scalloped rounded bottom lobe
    clayBlob(g, x + i + sw / 2, y + h, sw * 0.48, 2.0, col, false);
  }
}

// Plump sculpted clay potted plant
function drawPlant(g: CanvasRenderingContext2D, x: number, floorY: number) {
  clayBox(g, x, floorY - 6, 7, 6, '#c2591a', { radius: 2.2, gloss: 0.25 });
  clayBlob(g, x + 1.2, floorY - 9, 3.6, 3.4, '#15803d');
  clayBlob(g, x + 5.8, floorY - 9, 3.6, 3.4, '#16a34a');
  clayBlob(g, x + 3.5, floorY - 12.2, 4.0, 3.8, '#22c55e');
}

// Hand-molded clay plaque sign with soft rounded bevel
function drawSign(g: CanvasRenderingContext2D, text: string, bg: string, fg: string, border: string) {
  const sw = Math.max(36, text.length * 4.8 + 12);
  const sx = (ART_ROOM_W - sw) / 2;
  clayBox(g, sx - 1.2, 3.2, sw + 2.4, 11.4, border, { radius: 4.5, shadow: true, gloss: 0.24 });
  clayBox(g, sx, 4.2, sw, 9.4, bg, { radius: 3.6, shadow: false, outline: false, gloss: 0.16 });
  g.fillStyle = fg;
  g.font = '800 5.8px "Trebuchet MS", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, ART_ROOM_W / 2, 9.1);
  g.textBaseline = 'alphabetic';
}

function bakeRoomBackdrop(kind: RoomKind, level: number): HTMLCanvasElement {
  const isPixel = activeArtStyle === 'pixel';
  const hasImg = !isPixel && roomImageReady.has(kind);
  const key = `${activeArtStyle}_${kind}_${level >= 3 ? 'lux' : 'std'}_${hasImg ? 'img' : 'proc'}`;
  const cached = staticCache.get(key);
  if (cached) return cached;

  const dpi = isPixel ? 1 : ROOM_DPI;
  const canvas = document.createElement('canvas');
  canvas.width = ART_ROOM_W * dpi;
  canvas.height = ART_ROOM_H * dpi;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = !isPixel;
  if (!isPixel) g.imageSmoothingQuality = 'high';
  g.scale(dpi, dpi);

  const def = ROOM_CATALOG[kind];
  const W = ART_ROOM_W;
  const H = ART_ROOM_H;

  // If a generated 2.5D claymation diorama photo is loaded (e.g. subway), use it!
  const img = roomImages.get(kind);
  if (hasImg && img) {
    roundedPath(g, 1, 1, W - 2, H - 3, 3.5);
    g.save();
    g.clip();
    g.drawImage(img, 1, 1, W - 2, H - 3);
    // Warm recessed diorama inner shadow
    const topGrad = g.createLinearGradient(0, 1, 0, 10);
    topGrad.addColorStop(0, 'rgba(28, 16, 30, 0.34)');
    topGrad.addColorStop(1, 'rgba(28, 16, 30, 0)');
    g.fillStyle = topGrad;
    g.fillRect(1, 1, W - 2, 9);
    g.restore();
    clayBox(g, 1, 1, W - 2, 2.5, level >= 3 ? '#eab308' : def.trimColor, {
      radius: 1.5,
      shadow: false,
      outline: false,
    });
    staticCache.set(key, canvas);
    return canvas;
  }

  const floorY = H - 7;

  // Clip interior to a softly rounded miniature diorama box
  g.save();
  roundedPath(g, 1, 1, W - 2, H - 3, 3.2);
  g.clip();

  // 1. Soft studio-lit clay back wall gradient
  const wallGrad = g.createLinearGradient(0, 1, 0, floorY);
  wallGrad.addColorStop(0, shadeHex(def.wallColor, 0.12));
  wallGrad.addColorStop(0.65, def.wallColor);
  wallGrad.addColorStop(1, shadeHex(def.wallColor, -0.14));
  g.fillStyle = wallGrad;
  g.fillRect(1, 1, W - 2, floorY - 1);

  // Subtle sculpted polymer clay floor slab
  const floorGrad = g.createLinearGradient(0, floorY, 0, H - 1);
  floorGrad.addColorStop(0, shadeHex(def.floorColor, 0.14));
  floorGrad.addColorStop(1, shadeHex(def.floorColor, -0.18));
  g.fillStyle = floorGrad;
  g.fillRect(1, floorY, W - 2, 6);
  // Warm floor tile seams
  g.fillStyle = 'rgba(38, 22, 36, 0.14)';
  for (let fx = 8; fx < W - 2; fx += 10) {
    g.fillRect(fx, floorY, 0.8, 6);
  }
  // Molding trim at ceiling
  clayBox(g, 1, 1, W - 2, 3.2, level >= 3 ? '#eab308' : def.trimColor, {
    radius: 1.5,
    shadow: true,
    outline: false,
    gloss: 0.28,
  });

  // Recessed diorama box ambient occlusion (gives genuine 2.5D tabletop depth!)
  const leftAO = g.createLinearGradient(1, 0, 9, 0);
  leftAO.addColorStop(0, 'rgba(30, 18, 34, 0.24)');
  leftAO.addColorStop(1, 'rgba(30, 18, 34, 0)');
  g.fillStyle = leftAO;
  g.fillRect(1, 1, 8, H - 3);

  const rightAO = g.createLinearGradient(W - 9, 0, W - 1, 0);
  rightAO.addColorStop(0, 'rgba(30, 18, 34, 0)');
  rightAO.addColorStop(1, 'rgba(30, 18, 34, 0.22)');
  g.fillStyle = rightAO;
  g.fillRect(W - 9, 1, 8, H - 3);

  // 2. Handcrafted high-detail interior per shop/room!
  switch (kind) {
    case 'bakery': {
      for (let x = 4; x < W - 4; x += 8) rect(g, x, 5, 2, floorY - 6, 'rgba(217,119,6,0.1)');
      drawAwning(g, 4, 4, W - 8, 6, '#dc2626', '#fffbeb');
      // Warm hanging lamp cones
      lampCone(g, 28, 12, 24);
      lampCone(g, 64, 12, 24);
      // Shaded Brick Bread Oven
      shadedBox(g, 6, floorY - 22, 24, 22, '#9a3412', '#c2410c', '#7c2d12');
      for (let by = floorY - 20; by < floorY - 2; by += 4) {
        rect(g, 7, by, 22, 1, 'rgba(0,0,0,0.2)');
      }
      shadedBox(g, 11, floorY - 14, 14, 11, '#451a03', '#292524', '#1c1917');
      rect(g, 13, floorY - 10, 10, 6, '#f97316');
      rect(g, 15, floorY - 8, 6, 4, '#fde047');
      // Shaded Glass Pastry Display Case
      shadedBox(g, 35, floorY - 15, 42, 15, '#78350f', '#b45309', '#451a03');
      rect(g, 36, floorY - 14, 40, 9, '#e0f2fe');
      rect(g, 36, floorY - 10, 40, 1, '#94a3b8');
      const pastries = ['#f59e0b', '#fbbf24', '#f472b6', '#fde047', '#d97706', '#fb7185'];
      for (let i = 0; i < 6; i++) {
        rect(g, 38 + i * 6, floorY - 13, 4, 3, pastries[i]);
        rect(g, 38 + i * 6, floorY - 9, 4, 3, pastries[(i + 2) % 6]);
      }
      rect(g, 38, floorY - 13, 10, 1, '#ffffff');
      // Shaded Wooden Bread Rack
      shadedBox(g, 82, floorY - 24, 18, 24, '#78350f', '#b45309', '#451a03');
      for (let sy = 0; sy < 3; sy++) {
        rect(g, 84, floorY - 20 + sy * 7, 14, 2, '#d97706');
        rect(g, 85, floorY - 22 + sy * 7, 5, 2, '#f59e0b');
        rect(g, 92, floorY - 22 + sy * 7, 5, 2, '#fbbf24');
      }
      drawSign(g, def.signText, '#78350f', '#fef08a', '#f59e0b');
      break;
    }

    case 'market': {
      for (let x = 2; x < W - 2; x += 6) {
        rect(g, x, floorY, 3, 3, '#e7e5e4');
        rect(g, x + 3, floorY + 3, 3, 3, '#e7e5e4');
      }
      drawAwning(g, 4, 4, W - 8, 6, '#16a34a', '#f0fdf4');
      lampCone(g, 26, 12, 24, 'rgba(255,255,255,0.12)');
      lampCone(g, 74, 12, 24, 'rgba(255,255,255,0.12)');
      const produceCols = [
        ['#ef4444', '#dc2626', '#f87171'],
        ['#f97316', '#facc15', '#fb923c'],
        ['#22c55e', '#16a34a', '#86efac'],
      ];
      for (let i = 0; i < 3; i++) {
        const sx = 7 + i * 24;
        shadedBox(g, sx, floorY - 14, 20, 14, '#92400e', '#d97706', '#451a03');
        rect(g, sx + 1, floorY - 13, 18, 4, '#b45309');
        for (let p = 0; p < 5; p++) {
          rect(g, sx + 2 + p * 3, floorY - 16, 3, 3, produceCols[i][p % 3]);
          rect(g, sx + 2 + p * 3, floorY - 10, 3, 3, produceCols[(i + 1) % 3][p % 3]);
        }
      }
      shadedBox(g, 80, floorY - 13, 20, 13, '#475569', '#94a3b8', '#1e293b');
      shadedBox(g, 83, floorY - 19, 8, 6, '#1e293b', '#475569', '#0f172a');
      rect(g, 84, floorY - 18, 6, 3, '#4ade80');
      drawPlant(g, 94, floorY - 13);
      drawSign(g, def.signText, '#14532d', '#bbf7d0', '#22c55e');
      break;
    }

    case 'boutique': {
      lampCone(g, 53, 12, 26, 'rgba(244, 114, 182, 0.14)');
      shadedBox(g, 42, 16, 22, 22, '#e0f2fe', '#ffffff', '#7dd3fc', '#db2777');
      rect(g, 44, 18, 4, 14, 'rgba(255,255,255,0.75)');
      rect(g, 7, floorY - 22, 28, 2, '#0f172a');
      rect(g, 7, floorY - 22, 2, 22, '#475569');
      rect(g, 33, floorY - 22, 2, 22, '#475569');
      const clothes = ['#ec4899', '#a855f7', '#38bdf8', '#facc15', '#fb7185', '#10b981'];
      for (let i = 0; i < 6; i++) {
        shadedBox(g, 10 + i * 4, floorY - 19, 3, 11, clothes[i], '#ffffff', '#0f172a');
      }
      shadedBox(g, 70, 15, 30, 22, '#1e293b', '#334155', '#0f172a');
      for (let row = 0; row < 3; row++) {
        rect(g, 72, 20 + row * 7, 26, 1, '#f472b6');
        for (let col = 0; col < 4; col++) {
          rect(g, 73 + col * 6, 17 + row * 7, 4, 3, clothes[(row + col) % 6]);
        }
      }
      shadedBox(g, 49, floorY - 4, 8, 4, '#cbd5e1', '#f8fafc', '#64748b');
      rect(g, 52, floorY - 12, 2, 8, '#475569');
      shadedBox(g, 50, floorY - 20, 6, 8, '#ec4899', '#f9a8d4', '#9d174d');
      shadedBox(g, 51, floorY - 24, 4, 4, '#fef3c7', '#ffffff', '#d97706');
      drawSign(g, def.signText, '#831843', '#fbcfe8', '#ec4899');
      break;
    }

    case 'bookstore': {
      // Floor-to-ceiling walnut bookshelves packed with colorful spines!
      const spineCols = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#f59e0b'];
      for (let shelf = 0; shelf < 2; shelf++) {
        const bx = 6 + shelf * 36;
        rect(g, bx, 14, 32, floorY - 14, '#451a03');
        for (let r = 0; r < 4; r++) {
          const ry = 17 + r * 6;
          rect(g, bx + 2, ry + 4, 28, 1, '#78350f');
          for (let b = 0; b < 9; b++) {
            const bh = 3 + ((b + r) % 2);
            rect(g, bx + 3 + b * 3, ry + 4 - bh, 2, bh, spineCols[(b + r * 2 + shelf) % spineCols.length]);
          }
        }
      }
      // Rolling wooden library ladder
      rect(g, 24, 15, 1, floorY - 15, '#d97706');
      rect(g, 29, 15, 1, floorY - 15, '#d97706');
      for (let ly = 18; ly < floorY - 2; ly += 4) rect(g, 24, ly, 6, 1, '#f59e0b');
      // Cozy reading armchair & vinyl record bin on right
      rect(g, 80, floorY - 12, 16, 12, '#991b1b');
      rect(g, 82, floorY - 16, 12, 5, '#b91c1c');
      rect(g, 97, floorY - 18, 2, 18, '#78350f');
      rect(g, 95, floorY - 22, 6, 4, '#fde047'); // lamp
      drawSign(g, def.signText, '#451a03', '#fef08a', '#d97706');
      break;
    }

    case 'techstore': {
      // Bright modern Apple/flagship store with giant LED wall & oak demo tables
      rect(g, 26, 15, 56, 16, '#0f172a');
      rect(g, 28, 17, 52, 12, '#0284c7');
      rect(g, 32, 19, 18, 8, '#38bdf8');
      rect(g, 54, 19, 22, 8, '#818cf8');
      // Two sleek oak display tables with glowing phones/laptops
      for (let t = 0; t < 2; t++) {
        const tx = 10 + t * 50;
        rect(g, tx, floorY - 10, 38, 3, '#d97706');
        rect(g, tx + 3, floorY - 7, 2, 7, '#64748b');
        rect(g, tx + 33, floorY - 7, 2, 7, '#64748b');
        // Laptops / devices on table
        rect(g, tx + 5, floorY - 15, 8, 5, '#1e293b');
        rect(g, tx + 6, floorY - 14, 6, 3, '#38bdf8');
        rect(g, tx + 18, floorY - 14, 6, 4, '#1e293b');
        rect(g, tx + 19, floorY - 13, 4, 2, '#f472b6');
        rect(g, tx + 28, floorY - 15, 6, 5, '#1e293b');
        rect(g, tx + 29, floorY - 14, 4, 3, '#4ade80');
      }
      drawPlant(g, 3, floorY);
      drawPlant(g, W - 10, floorY);
      drawSign(g, def.signText, '#0f172a', '#38bdf8', '#0284c7');
      break;
    }

    case 'cafe': {
      // Exposed brick accent wall + chalkboard menu + brass espresso bar
      for (let y = 12; y < floorY - 12; y += 4) {
        for (let x = 6; x < 44; x += 8) {
          rect(g, x + ((y / 4) % 2) * 3, y, 6, 3, 'rgba(180,83,9,0.16)');
        }
      }
      // Chalkboard menu (shaded with wood frame)
      shadedBox(g, 8, 15, 28, 14, '#1e293b', '#334155', '#0f172a', '#78350f');
      rect(g, 11, 18, 14, 1, '#f8fafc');
      rect(g, 11, 21, 20, 1, '#fde047');
      rect(g, 11, 24, 12, 1, '#cbd5e1');
      // Hanging warm pendant lamps + volumetric glow cones!
      for (const lx of [20, 54, 86]) {
        lampCone(g, lx, 14, 24, 'rgba(254, 240, 138, 0.14)');
        rect(g, lx, 4, 1, 6, '#451a03');
        shadedBox(g, lx - 3, 10, 7, 3, '#f59e0b', '#fde047', '#b45309');
      }
      // Espresso bar counter (shaded wood)
      shadedBox(g, 6, floorY - 13, 46, 13, '#78350f', '#d97706', '#451a03');
      // Brass espresso machine
      shadedBox(g, 14, floorY - 22, 12, 8, '#cbd5e1', '#ffffff', '#64748b');
      rect(g, 16, floorY - 20, 8, 4, '#334155');
      shadedBox(g, 34, floorY - 19, 10, 5, '#bae6fd', '#ffffff', '#7dd3fc');
      // Bistro tables & chairs on right
      for (const tx of [62, 84]) {
        shadedBox(g, tx, floorY - 10, 14, 2, '#b45309', '#f59e0b', '#78350f');
        rect(g, tx + 6, floorY - 8, 2, 8, '#451a03');
        shadedBox(g, tx - 3, floorY - 7, 3, 7, '#b45309', '#d97706', '#451a03');
        shadedBox(g, tx + 14, floorY - 7, 3, 7, '#b45309', '#d97706', '#451a03');
      }
      drawSign(g, def.signText, '#451a03', '#fde68a', '#b45309');
      break;
    }

    case 'ramen': {
      // Japanese wood slat wall + hanging red noren curtains + glowing lanterns!
      for (let x = 4; x < W - 4; x += 6) rect(g, x, 5, 2, floorY - 6, 'rgba(120,53,15,0.12)');
      // Red noren banners
      for (let i = 0; i < 4; i++) {
        rect(g, 8 + i * 24, 5, 18, 9, '#b91c1c');
        rect(g, 14 + i * 24, 8, 6, 3, '#fef3c7');
      }
      // Glowing paper lanterns
      for (const lx of [16, 42, 68, 92]) {
        rect(g, lx - 3, 15, 7, 8, '#ef4444');
        rect(g, lx - 2, 17, 5, 4, '#fde047');
      }
      // Long wooden ramen bar + stools
      rect(g, 6, floorY - 13, W - 12, 13, '#78350f');
      rect(g, 6, floorY - 14, W - 12, 2, '#d97706');
      for (let s = 0; s < 5; s++) {
        rect(g, 12 + s * 18, floorY - 7, 8, 2, '#dc2626');
        rect(g, 15 + s * 18, floorY - 5, 2, 5, '#451a03');
        // Ramen bowls on counter!
        rect(g, 13 + s * 18, floorY - 17, 6, 3, '#f8fafc');
        rect(g, 14 + s * 18, floorY - 18, 4, 1, '#f59e0b');
      }
      drawSign(g, def.signText, '#7f1d1d', '#fef08a', '#ef4444');
      break;
    }

    case 'arcade': {
      // Neon checkered carpet
      for (let x = 2; x < W - 2; x += 6) {
        rect(g, x, floorY, 3, 3, '#312e81');
        rect(g, x + 3, floorY + 3, 3, 3, '#4c1d95');
      }
      // 4 detailed arcade cabinets + claw machine!
      const cabCols = ['#7e22ce', '#1d4ed8', '#be185d', '#0f766e'];
      for (let c = 0; c < 4; c++) {
        const cx = 8 + c * 20;
        rect(g, cx, floorY - 26, 15, 26, cabCols[c]);
        rect(g, cx + 2, floorY - 24, 11, 3, '#fde047'); // marquee
        rect(g, cx + 2, floorY - 19, 11, 9, '#0f172a'); // CRT bezel
        rect(g, cx + 1, floorY - 9, 13, 2, '#1e293b'); // joystick deck
        rect(g, cx + 4, floorY - 11, 1, 2, '#ef4444');
      }
      // Claw machine on far right!
      rect(g, 88, floorY - 27, 15, 27, '#ec4899');
      rect(g, 90, floorY - 23, 11, 13, '#bae6fd');
      rect(g, 91, floorY - 13, 3, 3, '#fde047');
      rect(g, 95, floorY - 13, 3, 3, '#4ade80');
      rect(g, 98, floorY - 13, 3, 3, '#f472b6');
      drawSign(g, def.signText, '#3b0764', '#22d3ee', '#ec4899');
      break;
    }

    case 'cinema': {
      // Deep crimson acoustic panels + giant movie screen + tiered velvet seats + popcorn kiosk
      for (let x = 4; x < W - 4; x += 12) rect(g, x, 5, 4, floorY - 6, 'rgba(0,0,0,0.2)');
      // Movie screen
      rect(g, 26, 14, 58, 22, '#0f172a');
      rect(g, 28, 16, 54, 18, '#1e293b');
      // Red curtains framing screen
      rect(g, 22, 13, 5, 24, '#b91c1c');
      rect(g, 83, 13, 5, 24, '#b91c1c');
      // Plush red theater seats
      for (let s = 0; s < 6; s++) {
        rect(g, 26 + s * 10, floorY - 8, 8, 8, '#dc2626');
        rect(g, 27 + s * 10, floorY - 10, 6, 3, '#ef4444');
      }
      // Popcorn stand on left
      rect(g, 6, floorY - 16, 13, 16, '#b45309');
      rect(g, 7, floorY - 22, 11, 7, '#fef08a');
      drawSign(g, def.signText, '#7f1d1d', '#fde047', '#f59e0b');
      break;
    }

    case 'startup': {
      // Glass whiteboard with colorful sticky notes + dual-monitor desks
      rect(g, 32, 15, 42, 15, '#ffffff');
      rect(g, 31, 14, 44, 1, '#94a3b8');
      rect(g, 35, 18, 5, 4, '#fde047');
      rect(g, 42, 18, 5, 4, '#f472b6');
      rect(g, 49, 18, 5, 4, '#4ade80');
      rect(g, 56, 18, 14, 2, '#3b82f6');
      rect(g, 56, 22, 10, 2, '#94a3b8');
      // 2 creative workstations
      for (const dx of [10, 64]) {
        rect(g, dx, floorY - 10, 30, 3, '#475569');
        rect(g, dx + 2, floorY - 7, 2, 7, '#334155');
        rect(g, dx + 26, floorY - 7, 2, 7, '#334155');
        rect(g, dx + 5, floorY - 18, 10, 7, '#0f172a');
        rect(g, dx + 6, floorY - 17, 8, 5, '#38bdf8');
        rect(g, dx + 17, floorY - 18, 9, 7, '#0f172a');
        rect(g, dx + 18, floorY - 17, 7, 5, '#818cf8');
      }
      drawPlant(g, 47, floorY);
      drawSign(g, def.signText, '#1e3a8a', '#bae6fd', '#3b82f6');
      break;
    }

    case 'loft': {
      // Panoramic apartment window + cozy rug + sofa + framed painting + bookshelf
      rect(g, 60, 14, 34, 20, '#334155');
      rect(g, 62, 16, 30, 16, '#7dd3fc');
      rect(g, 76, 16, 2, 16, '#334155'); // mullion
      // Framed art
      rect(g, 16, 16, 18, 12, '#78350f');
      rect(g, 18, 18, 14, 8, '#fb923c');
      rect(g, 20, 20, 6, 4, '#fde047');
      // Plush sofa
      rect(g, 10, floorY - 11, 34, 11, '#b45309');
      rect(g, 12, floorY - 15, 30, 5, '#d97706');
      rect(g, 14, floorY - 14, 6, 4, '#f472b6'); // pillow
      rect(g, 34, floorY - 14, 6, 4, '#38bdf8'); // pillow
      // Floor lamp
      rect(g, 49, floorY - 22, 2, 22, '#78350f');
      rect(g, 46, floorY - 26, 8, 5, '#fde047');
      drawPlant(g, 96, floorY);
      drawSign(g, def.signText, '#78350f', '#fef3c7', '#f59e0b');
      break;
    }

    case 'gym': {
      // Panoramic mirror + treadmills + weight rack
      rect(g, 12, 14, 84, 18, '#a7f3d0');
      rect(g, 14, 16, 10, 14, 'rgba(255,255,255,0.45)');
      rect(g, 56, 16, 10, 14, 'rgba(255,255,255,0.45)');
      for (const tx of [12, 42]) {
        rect(g, tx, floorY - 6, 24, 6, '#1e293b');
        rect(g, tx + 2, floorY - 18, 3, 12, '#475569');
        rect(g, tx + 1, floorY - 20, 8, 4, '#10b981');
      }
      // Dumbbell rack on right
      rect(g, 74, floorY - 14, 24, 14, '#334155');
      for (let i = 0; i < 4; i++) {
        rect(g, 76 + i * 5, floorY - 12, 4, 3, '#0f172a');
        rect(g, 76 + i * 5, floorY - 7, 4, 3, '#0f172a');
      }
      drawSign(g, def.signText, '#065f46', '#a7f3d0', '#10b981');
      break;
    }

    case 'zen': {
      // Glass conservatory arches + lush layered trees + stone koi pond + wooden bench
      for (let x = 14; x < W - 10; x += 22) rect(g, x, 4, 2, floorY - 4, 'rgba(22,163,74,0.2)');
      // Center botanical tree
      rect(g, 50, floorY - 18, 6, 18, '#78350f');
      rect(g, 38, floorY - 32, 30, 16, '#15803d');
      rect(g, 42, floorY - 36, 22, 10, '#22c55e');
      rect(g, 46, floorY - 34, 12, 5, '#4ade80');
      // Stone koi pond on left
      rect(g, 8, floorY - 6, 30, 6, '#64748b');
      rect(g, 10, floorY - 5, 26, 4, '#38bdf8');
      // Wooden bench on right
      rect(g, 74, floorY - 8, 22, 3, '#b45309');
      rect(g, 76, floorY - 5, 2, 5, '#78350f');
      rect(g, 92, floorY - 5, 2, 5, '#78350f');
      drawSign(g, def.signText, '#14532d', '#bbf7d0', '#22c55e');
      break;
    }

    case 'trading': {
      // Wall-to-wall stock ticker + Bloomberg desks
      rect(g, 6, 14, W - 12, 9, '#020617');
      rect(g, 6, floorY - 12, W - 12, 12, '#334155');
      for (let m = 0; m < 4; m++) {
        rect(g, 10 + m * 23, floorY - 21, 18, 9, '#0f172a');
        rect(g, 12 + m * 23, floorY - 19, 14, 5, m % 2 === 0 ? '#22c55e' : '#38bdf8');
      }
      drawSign(g, def.signText, '#020617', '#4ade80', '#22c55e');
      break;
    }

    case 'nightclub': {
      // Disco ball, DJ booth, velvet lounge, neon columns
      rect(g, 52, 4, 1, 7, '#cbd5e1');
      rect(g, 49, 11, 7, 7, '#e2e8f0');
      rect(g, 50, 12, 2, 2, '#ffffff');
      rect(g, 36, floorY - 16, 36, 16, '#1e1b4b');
      rect(g, 38, floorY - 18, 32, 3, '#ec4899');
      rect(g, 8, floorY - 12, 20, 12, '#581c87');
      rect(g, 80, floorY - 12, 20, 12, '#581c87');
      drawSign(g, def.signText, '#4c1d95', '#f472b6', '#ec4899');
      break;
    }

    case 'penthouse': {
      // Crystal chandelier, grand piano, marble fireplace, skyline glass
      rect(g, 42, 4, 24, 4, '#eab308');
      rect(g, 46, 8, 16, 4, '#fde047');
      rect(g, 50, 12, 8, 3, '#fef9c3');
      // Grand piano
      rect(g, 10, floorY - 15, 24, 9, '#0f172a');
      rect(g, 12, floorY - 6, 2, 6, '#0f172a');
      rect(g, 30, floorY - 6, 2, 6, '#0f172a');
      rect(g, 14, floorY - 10, 14, 2, '#f8fafc');
      // Luxury velvet sofa & fireplace
      rect(g, 44, floorY - 11, 28, 11, '#7c2d12');
      rect(g, 46, floorY - 14, 24, 4, '#b45309');
      rect(g, 80, floorY - 22, 20, 22, '#e2e8f0');
      rect(g, 84, floorY - 10, 12, 10, '#1e293b');
      rect(g, 86, floorY - 6, 8, 6, '#f97316');
      drawSign(g, def.signText, '#78350f', '#fef08a', '#facc15');
      break;
    }

    // ===== UNDERGROUND / BASEMENT ROOMS =====
    case 'parking': {
      // Concrete columns + yellow stripes + 3 detailed parked cars!
      rect(g, 5, 4, 5, floorY - 4, '#475569');
      rect(g, W - 10, 4, 5, floorY - 4, '#475569');
      rect(g, 5, floorY - 10, 5, 4, '#eab308');
      rect(g, W - 10, floorY - 10, 5, 4, '#eab308');
      const carCols = ['#ef4444', '#38bdf8', '#facc15'];
      for (let i = 0; i < 3; i++) {
        const cx = 14 + i * 28;
        rect(g, cx, floorY - 10, 22, 8, carCols[i]);
        rect(g, cx + 4, floorY - 14, 14, 4, '#bae6fd');
        rect(g, cx + 3, floorY - 3, 4, 3, '#0f172a');
        rect(g, cx + 15, floorY - 3, 4, 3, '#0f172a');
        rect(g, cx + 21, floorY - 8, 1, 3, '#fef08a');
      }
      drawSign(g, def.signText, '#1d4ed8', '#ffffff', '#facc15');
      break;
    }

    case 'subway': {
      // Ceramic tiled metro concourse + orange metro line stripe + turnstiles + ticket kiosk!
      for (let y = 6; y < floorY - 4; y += 6) {
        rect(g, 2, y, W - 4, 1, 'rgba(255,255,255,0.08)');
      }
      rect(g, 1, 16, W - 2, 5, '#f97316'); // bold metro line stripe
      // Digital arrival board
      rect(g, 34, 6, 40, 8, '#020617');
      // Ticket vending machine on left
      rect(g, 8, floorY - 20, 14, 20, '#334155');
      rect(g, 10, floorY - 17, 10, 7, '#38bdf8');
      // Chrome turnstiles
      for (let t = 0; t < 3; t++) {
        rect(g, 30 + t * 18, floorY - 12, 6, 12, '#94a3b8');
        rect(g, 36 + t * 18, floorY - 9, 8, 2, '#ef4444');
      }
      // Yellow platform safety edge
      rect(g, 1, floorY - 2, W - 2, 2, '#facc15');
      break;
    }

    case 'geothermal': {
      rect(g, 10, 6, 10, floorY - 6, '#7c2d12');
      rect(g, W - 20, 6, 10, floorY - 6, '#7c2d12');
      rect(g, 28, floorY - 26, 52, 26, '#44403c');
      rect(g, 36, floorY - 20, 36, 12, '#f97316');
      rect(g, 42, floorY - 17, 24, 6, '#fde047');
      drawSign(g, def.signText, '#7c2d12', '#fde047', '#f97316');
      break;
    }

    case 'maintenance': {
      rect(g, 8, 15, 44, 18, '#0f172a');
      rect(g, 11, 18, 18, 12, '#22c55e');
      rect(g, 31, 18, 18, 12, '#38bdf8');
      rect(g, 62, floorY - 24, 34, 24, '#475569');
      rect(g, 66, floorY - 20, 26, 16, '#0f172a');
      drawSign(g, def.signText, '#0f172a', '#38bdf8', '#0284c7');
      break;
    }

    case 'vault': {
      rect(g, 10, floorY - 28, 28, 28, '#475569');
      rect(g, 13, floorY - 25, 22, 22, '#94a3b8');
      rect(g, 20, floorY - 18, 8, 8, '#facc15');
      // Stacked gold bullion!
      rect(g, 48, floorY - 8, 48, 8, '#ca8a04');
      rect(g, 52, floorY - 15, 40, 7, '#eab308');
      rect(g, 58, floorY - 21, 28, 6, '#fde047');
      drawSign(g, def.signText, '#1e293b', '#fde047', '#facc15');
      break;
    }

    case 'speakeasy': {
      for (const lx of [18, 54, 90]) {
        rect(g, lx - 3, 14, 6, 5, '#f59e0b');
        rect(g, lx - 2, 16, 4, 2, '#fef08a');
      }
      rect(g, 8, floorY - 14, 46, 14, '#78350f');
      rect(g, 8, floorY - 15, 46, 2, '#d97706');
      for (let b = 0; b < 6; b++) {
        rect(g, 12 + b * 6, floorY - 21, 3, 6, b % 2 === 0 ? '#38bdf8' : '#f472b6');
      }
      rect(g, 66, floorY - 16, 28, 16, '#0f172a');
      rect(g, 70, floorY - 10, 20, 2, '#f8fafc');
      drawSign(g, def.signText, '#3b0764', '#fde047', '#f59e0b');
      break;
    }

    case 'generator':
    default: {
      rect(g, 10, floorY - 24, 38, 24, '#4b5563');
      rect(g, 56, floorY - 20, 38, 20, '#374151');
      rect(g, 16, floorY - 18, 26, 9, '#facc15');
      rect(g, 62, floorY - 14, 26, 6, '#38bdf8');
      drawSign(g, def.signText, '#1f2937', '#fde047', '#f59e0b');
      break;
    }
  }

  // Subtle organic polymer-clay grain texture across the room interior
  const grain = g.createPattern(getClayGrainCanvas(), 'repeat');
  if (grain) {
    g.fillStyle = grain;
    g.fillRect(1, 1, W - 2, H - 3);
  }
  g.restore();

  staticCache.set(key, canvas);
  return canvas;
}

export function drawDetailedRoom(
  g: CanvasRenderingContext2D,
  rx: number,
  fy: number,
  room: RoomInstance,
  clock: number,
  brownout: boolean,
  subwayBoarding: boolean
) {
  const backdrop = bakeRoomBackdrop(room.kind, room.level);
  g.drawImage(backdrop, rx, fy, ART_ROOM_W, ART_ROOM_H);

  // Stop-motion stepped clock (~10 FPS) for handcrafted claymation animation!
  const stopClock = Math.floor(clock * 10) / 10;
  const floorY = fy + ART_ROOM_H - 7;

  // Live animated clay foreground details on top of the cached interior!
  switch (room.kind) {
    case 'cafe':
    case 'bakery': {
      const st = (stopClock * 4) % 4;
      clayBlob(g, rx + 19, floorY - 25 - st, 2.0, 1.8, 'rgba(255, 250, 240, 0.72)', false);
      clayBlob(g, rx + 23, floorY - 26 - ((st + 2) % 4), 1.6, 1.5, 'rgba(255, 250, 240, 0.65)', false);
      break;
    }
    case 'ramen': {
      const st = (stopClock * 4) % 4;
      for (let i = 0; i < 3; i++) {
        clayBlob(g, rx + 17 + i * 32, floorY - 20 - ((st + i) % 4), 1.8, 1.6, 'rgba(255, 250, 240, 0.7)', false);
      }
      break;
    }
    case 'arcade': {
      for (let c = 0; c < 4; c++) {
        const cx = rx + 10 + c * 20;
        const col = (Math.floor(stopClock * 5) + c) % 2 === 0 ? '#22d3ee' : '#f472b6';
        clayBox(g, cx + 1, floorY - 18, 9, 7, col, { radius: 2, shadow: false, outline: false });
      }
      break;
    }
    case 'cinema': {
      const frame = Math.floor(stopClock * 2.5) % 3;
      const col = frame === 0 ? '#38bdf8' : frame === 1 ? '#f472b6' : '#fde047';
      clayBox(g, rx + 32, fy + 18, 46, 14, col, { radius: 2.5, shadow: false, outline: false });
      break;
    }
    case 'trading': {
      const tick = Math.floor(stopClock * 10) % 18;
      clayBox(g, rx + 10 + tick, fy + 17, 16, 2.2, '#22c55e', { radius: 1, shadow: false, outline: false });
      clayBox(g, rx + 50 + (tick % 12), fy + 17, 22, 2.2, '#22c55e', { radius: 1, shadow: false, outline: false });
      clayBox(g, rx + 32 + (tick % 10), fy + 20, 12, 1.8, '#ef4444', { radius: 1, shadow: false, outline: false });
      break;
    }
    case 'nightclub': {
      const beat = Math.floor(stopClock * 5) % 2;
      const sweep = Math.sin(stopClock * 4) * 18;
      g.fillStyle = beat === 0 ? 'rgba(236, 72, 153, 0.28)' : 'rgba(34, 211, 238, 0.28)';
      roundedPath(g, rx + 49 + sweep, fy + 12, 6, ART_ROOM_H - 19, 3);
      g.fill();
      clayBox(g, rx + 32, floorY - 2.5, 44, 2.5, beat === 0 ? '#ec4899' : '#22d3ee', {
        radius: 1.2,
        shadow: false,
        outline: false,
      });
      break;
    }
    case 'zen': {
      const koiX = rx + 13 + (Math.sin(stopClock * 2) * 0.5 + 0.5) * 18;
      clayBlob(g, koiX, floorY - 3, 2.2, 1.3, '#fb923c', false);
      break;
    }
    case 'subway': {
      clayBox(g, rx + 38, fy + 9, 32, 2.5, subwayBoarding ? '#4ade80' : '#facc15', {
        radius: 1.2,
        shadow: false,
        outline: false,
      });
      break;
    }
    case 'maintenance': {
      const rot = Math.floor(stopClock * 8) % 2 === 0;
      clayBlob(g, rx + 79, floorY - 12, rot ? 5.5 : 4.8, rot ? 5.5 : 4.8, '#94a3b8');
      clayBlob(g, rx + 79, floorY - 12, 2.2, 2.2, '#334155', false);
      break;
    }
    case 'generator': {
      const col = brownout ? '#ef4444' : '#38bdf8';
      clayBlob(g, rx + 22 + (Math.floor(stopClock * 8) % 14), floorY - 13.5, 2.6, 2.6, col, false);
      break;
    }
  }
}
