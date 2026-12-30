// Tactile 2.5D Claymation / Plasticine Procedural Sculpting Helpers

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function shadeHex(hex: string, amount: number): string {
  if (!hex.startsWith('#')) return hex;
  const [r, g, b] = parseHex(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  if (amount >= 0) {
    // Warm studio highlight tint
    return `rgb(${clamp(r + (255 - r) * amount)},${clamp(g + (250 - g) * amount)},${clamp(
      b + (238 - b) * amount
    )})`;
  }
  const f = 1 + amount;
  return `rgb(${clamp(r * f)},${clamp(g * f * 0.96)},${clamp(b * f * 0.98)})`;
}

export function roundedPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  if (typeof g.roundRect === 'function') {
    g.roundRect(x, y, w, h, rad);
  } else {
    g.moveTo(x + rad, y);
    g.lineTo(x + w - rad, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rad);
    g.lineTo(x + w, y + h - rad);
    g.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    g.lineTo(x + rad, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rad);
    g.lineTo(x, y + rad);
    g.quadraticCurveTo(x, y, x + rad, y);
    g.closePath();
  }
}

export interface ClayBoxOpts {
  radius?: number;
  shadow?: boolean;
  outline?: boolean;
  gloss?: number;
}

/**
 * Draws a plump, hand-sculpted polymer clay block with warm top-left studio lighting,
 * soft bottom-right occlusion, and subtle diorama drop shadow.
 */
export function clayBox(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  opts: ClayBoxOpts = {}
) {
  if (w <= 0 || h <= 0) return;
  const r = opts.radius ?? Math.min(3.5, w * 0.28, h * 0.28);
  const shadow = opts.shadow !== false;
  const outline = opts.outline !== false;
  const gloss = opts.gloss ?? 0.28;

  if (shadow) {
    roundedPath(g, x + 0.8, y + 1.3, w, h, r);
    g.fillStyle = 'rgba(26, 15, 32, 0.26)';
    g.fill();
  }

  roundedPath(g, x, y, w, h, r);
  if (color.startsWith('#')) {
    const grad = g.createLinearGradient(x, y, x + w * 0.35, y + h);
    grad.addColorStop(0, shadeHex(color, 0.22));
    grad.addColorStop(0.55, color);
    grad.addColorStop(1, shadeHex(color, -0.24));
    g.fillStyle = grad;
  } else {
    g.fillStyle = color;
  }
  g.fill();

  // Top-left soft matte clay highlight
  if (gloss > 0 && h >= 3 && w >= 3) {
    roundedPath(g, x + 0.8, y + 0.6, Math.max(1, w - 1.6), Math.max(1, Math.min(h * 0.34, 3.2)), r * 0.7);
    g.fillStyle = `rgba(255, 252, 240, ${gloss.toFixed(2)})`;
    g.fill();
  }

  if (outline) {
    roundedPath(g, x, y, w, h, r);
    g.strokeStyle = 'rgba(38, 22, 36, 0.42)';
    g.lineWidth = 0.65;
    g.stroke();
  }
}

/**
 * Draws a plump sculpted clay sphere/oval (heads, trees, clouds, fruits, pastries, wheels).
 */
export function clayBlob(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  shadow = true
) {
  if (rx <= 0 || ry <= 0) return;

  if (shadow) {
    g.beginPath();
    g.ellipse(cx + 0.7, cy + 1.1, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = 'rgba(26, 15, 32, 0.24)';
    g.fill();
  }

  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (color.startsWith('#')) {
    const rMax = Math.max(rx, ry);
    const grad = g.createRadialGradient(
      cx - rx * 0.32,
      cy - ry * 0.35,
      rMax * 0.12,
      cx,
      cy,
      rMax * 1.08
    );
    grad.addColorStop(0, shadeHex(color, 0.34));
    grad.addColorStop(0.55, color);
    grad.addColorStop(1, shadeHex(color, -0.28));
    g.fillStyle = grad;
  } else {
    g.fillStyle = color;
  }
  g.fill();

  g.strokeStyle = 'rgba(38, 22, 36, 0.36)';
  g.lineWidth = 0.6;
  g.stroke();

  // Tiny clay specular glint
  if (rx >= 2.2 && ry >= 2.2) {
    g.beginPath();
    g.ellipse(cx - rx * 0.28, cy - ry * 0.3, Math.max(0.7, rx * 0.24), Math.max(0.5, ry * 0.18), -0.4, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 252, 242, 0.36)';
    g.fill();
  }
}

/**
 * Draws a soft volumetric warm studio light cone.
 */
export function clayLightCone(
  g: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  height: number,
  bottomHalfW = 14,
  rgba = 'rgba(255, 241, 180, 0.18)'
) {
  const grad = g.createLinearGradient(cx, topY, cx, topY + height);
  grad.addColorStop(0, rgba);
  grad.addColorStop(1, 'rgba(255, 241, 180, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(cx - 2.5, topY);
  g.lineTo(cx + 2.5, topY);
  g.lineTo(cx + bottomHalfW, topY + height);
  g.lineTo(cx - bottomHalfW, topY + height);
  g.closePath();
  g.fill();
}

let cachedGrainCanvas: HTMLCanvasElement | null = null;

/**
 * Subtle organic polymer-clay & fingerprint grain pattern for tactile diorama depth.
 */
export function getClayGrainCanvas(): HTMLCanvasElement {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const g = c.getContext('2d')!;
  const img = g.createImageData(96, 96);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rand() > 0.5 ? 255 : 24;
    img.data[i] = v;
    img.data[i + 1] = v > 128 ? 248 : 18;
    img.data[i + 2] = v > 128 ? 236 : 30;
    img.data[i + 3] = Math.floor(rand() * 14);
  }
  g.putImageData(img, 0, 0);
  // Subtle curved fingerprint-like clay smudge arcs
  g.strokeStyle = 'rgba(255, 250, 240, 0.045)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 8; i++) {
    const x = rand() * 96;
    const y = rand() * 96;
    g.beginPath();
    g.arc(x, y, 6 + rand() * 10, rand() * Math.PI, rand() * Math.PI + 1.4);
    g.stroke();
  }
  cachedGrainCanvas = c;
  return c;
}
