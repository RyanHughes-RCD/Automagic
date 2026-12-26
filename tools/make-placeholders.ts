/** Draws every asset still marked "placeholder" in assets/manifest.json. Never touches final art. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { ArtEntry, ArtManifest } from '../src/render/manifest';

const root = resolve(import.meta.dirname, '../assets');
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as ArtManifest;

type Rgb = [number, number, number];
const hex = (c: string): Rgb => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb;
const shade = (c: Rgb, by: number): Rgb => c.map((v) => Math.max(0, Math.min(255, Math.round(v * by)))) as Rgb;
const INK: Rgb = [18, 20, 26], WHITE: Rgb = [255, 255, 255], MAGENTA: Rgb = [255, 0, 255];

/** 3 x 5 capitals, one digit (three bits) per row. */
const FONT: Record<string, string> = {
  A: '25755', B: '65656', C: '34443', D: '65556', E: '74647', F: '74644', G: '34553', H: '55755', I: '72227',
  J: '11152', K: '55655', L: '44447', M: '57755', N: '65555', O: '25552', P: '65644', Q: '25573', R: '65655',
  S: '34216', T: '72222', U: '55557', V: '55552', W: '55775', X: '55255', Y: '55222', Z: '71247',
};

class Sheet {
  readonly data: Uint8Array;
  constructor(readonly w: number, readonly h: number) { this.data = new Uint8Array(w * h * 4); }
  set(x: number, y: number, [r, g, b]: Rgb) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.data.set([r, g, b, 255], (y * this.w + x) * 4);
  }
  rect(x: number, y: number, w: number, h: number, c: Rgb) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  text(x: number, y: number, label: string, scale: number, c: Rgb) {
    [...label].forEach((ch, n) => [...(FONT[ch] ?? '00000')].forEach((bits, row) => {
      for (let col = 0; col < 3; col++) {
        if (Number(bits) & (4 >> col)) this.rect(x + (n * 4 + col) * scale, y + row * scale, scale, scale, c);
      }
    }));
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.w * 4 + 1) * this.h);
    for (let y = 0; y < this.h; y++) raw.set(this.data.subarray(y * this.w * 4, (y + 1) * this.w * 4), y * (this.w * 4 + 1) + 1);
    const chunk = (type: string, body: Buffer) => {
      const out = Buffer.alloc(body.length + 12);
      out.writeUInt32BE(body.length, 0);
      out.write(type, 4, 'latin1');
      body.copy(out, 8);
      let crc = 0xffffffff;
      for (const byte of out.subarray(4, body.length + 8)) {
        crc ^= byte;
        for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 8);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.w, 0); head.writeUInt32BE(this.h, 4); head.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  }
}

/** Whether a point is inside the shape. x and y run from -1 to 1. */
function inside(shape: string, x: number, y: number): boolean {
  switch (shape) {
    case 'circle': return x * x + y * y <= 1;
    case 'spiky': return Math.hypot(x, y) <= 0.72 + 0.28 * Math.abs(Math.cos(Math.atan2(y, x) * 4));
    case 'hat': return y < 0.05 ? Math.abs(x) <= (y + 1) * 0.55 : y < 0.25 ? Math.abs(x) <= 1 : Math.abs(x) <= 0.62;
    default: return Math.abs(x) <= 0.86 && Math.abs(y) <= 0.86;
  }
}

function drawFrame(sheet: Sheet, ox: number, oy: number, e: ArtEntry, frame: number, direction: string | null) {
  const { frameWidth: w, frameHeight: h, placeholder: p } = e;
  const color = hex(p.color);
  const corner = Math.max(3, Math.round(w / 10));
  if (p.shape === 'tile') {
    sheet.rect(ox, oy, w, h, color);
    for (let i = 0; i < 14; i++) sheet.rect(ox + ((i * 29 + frame * 17) % (w - 3)), oy + ((i * 19 + frame * 23) % (h - 2)), 3, 2, shade(color, i % 2 ? 1.18 : 0.85));
    sheet.text(ox + 3, oy + h - 8, p.label, 1, shade(color, 1.4));
    sheet.rect(ox + w - 3, oy, 3, 3, MAGENTA);
    return;
  }
  if (p.shape === 'spikes') {
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      const height = [2, 5, 11][frame], left = ox + 6 + x * 14, base = oy + 15 + y * 13;
      sheet.rect(left, base, 8, 2, INK);
      for (let k = 0; k < height; k++) sheet.rect(left + 1 + Math.floor((k * 3) / height), base - k, Math.max(1, 6 - Math.floor((k * 6) / height)), 1, frame === 1 ? [255, 140, 90] : color);
    }
    sheet.text(ox + 12, oy + h - 6, p.label, 1, color);
    sheet.rect(ox, oy, corner, corner, MAGENTA);
    return;
  }
  if (p.shape === 'burst') {
    const reach = (w / 2 - 3) * ((frame + 2) / (e.frames + 1));
    for (let a = 0; a < 12; a++) for (let r = reach * 0.45; r <= reach; r++) {
      const size = frame === e.frames - 1 ? 1 : 2;
      sheet.rect(Math.round(ox + w / 2 + Math.cos((a * Math.PI) / 6) * r), Math.round(oy + h / 2 + Math.sin((a * Math.PI) / 6) * r), size, size, a % 2 ? color : shade(color, 0.7));
    }
    sheet.text(ox + Math.floor((w - p.label.length * 4 + 1) / 2), oy + h - 6, p.label, 1, color);
    sheet.rect(ox, oy, corner, corner, MAGENTA);
    return;
  }
  if (e.type === 'app-icon') sheet.rect(ox, oy, w, h, [24, 36, 38]);
  const animated = e.type === 'character-animation';
  const attack = animated && e.id.endsWith('.attack');
  const facing = { south: [0, 1], east: [1, 0], north: [0, -1], west: [-1, 0] }[direction ?? 'south']!;
  const lunge = attack ? [0, 3, 5, 2][frame % 4] : 0;
  const cx = ox + w / 2 + facing[0] * lunge;
  const cy = oy + h / 2 - (animated ? 3 : 0) + facing[1] * lunge + (animated && !attack && frame % 2 ? -2 : 0);
  const radius = animated ? w * 0.33 : e.type === 'app-icon' ? w * 0.34 : w / 2 - 1;
  const edge = (radius - Math.max(1, w / 48)) / radius;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (ox + x + 0.5 - cx) / radius, dy = (oy + y + 0.5 - cy) / radius;
    if (inside(p.shape, dx, dy)) sheet.set(ox + x, oy + y, inside(p.shape, dx / edge, dy / edge) ? (dx + dy < -0.35 ? shade(color, 1.15) : color) : INK);
  }
  if (animated) {
    // Eyes point the way the unit faces. The back view has none.
    const ex = Math.round(cx + facing[0] * 6), ey = Math.round(cy + 3);
    if (direction !== 'north') for (const side of facing[0] ? [0] : [-5, 3]) { sheet.rect(ex + side, ey, 3, 4, WHITE); sheet.rect(ex + side + 1, ey + 1, 2, 2, INK); }
    for (const side of [-6, 3]) sheet.rect(Math.round(ox + w / 2 + side), oy + 36 - (attack ? 0 : (frame % 2 === 0) === (side < 0) ? 0 : 2), 4, 3, INK);
  }
  if (p.label) {
    const scale = Math.max(1, Math.floor(w / 100));
    const width = (p.label.length * 4 - 1) * scale;
    const lx = ox + Math.floor((w - width) / 2), ly = oy + h - 7 * scale - (e.type === 'app-icon' ? h * 0.05 | 0 : 1);
    sheet.rect(lx - scale, ly - scale, width + 2 * scale, 7 * scale, INK);
    sheet.text(lx, ly, p.label, scale, WHITE);
  }
  sheet.rect(ox, oy, corner, corner, MAGENTA);
}

let drawn = 0;
for (const entry of manifest.assets) {
  if (entry.status !== 'placeholder') continue;
  const directions = entry.directions ?? [null];
  const sheet = new Sheet(entry.frameWidth * entry.frames, entry.frameHeight * directions.length);
  directions.forEach((direction, row) => {
    for (let f = 0; f < entry.frames; f++) drawFrame(sheet, f * entry.frameWidth, row * entry.frameHeight, entry, f, direction);
  });
  const file = resolve(root, entry.file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, sheet.png());
  drawn++;
}
console.log(`Drew ${drawn} placeholders. Left ${manifest.assets.length - drawn} final assets alone.`);
