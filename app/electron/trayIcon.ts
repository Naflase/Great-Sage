import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size: number, rows: Buffer[]): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Application icon (original design): a faceted turquoise crystal with a glyph ring on a dark rounded tile.
 * Each pixel is sampled 4 times so the edges stay smooth at 1024 px.
 */
export function sageIconPng(size = 1024): Buffer {
  const S = 2; // samples per axis
  const rows: Buffer[] = [];
  const shade = (u: number, v: number): [number, number, number, number] => {
    // u, v in [0, 1]; tile with rounded corners (macOS proportions: 10 % margin, 22 % radius)
    const m = 0.1, r = 0.18;
    const qx = Math.max(Math.abs(u - 0.5) - (0.5 - m - r), 0), qy = Math.max(Math.abs(v - 0.5) - (0.5 - m - r), 0);
    if (Math.hypot(qx, qy) > r) return [0, 0, 0, 0];
    const dx = u - 0.5, dy = v - 0.5, dist = Math.hypot(dx, dy);
    // dark night-blue background with a soft turquoise halo
    const halo = Math.max(0, 1 - dist / 0.36) ** 2;
    let col: [number, number, number] = [10 + 20 * halo, 18 + 90 * halo, 34 + 90 * halo];
    // glyph ring: thin circle with regular gaps
    const angle = Math.atan2(dy, dx);
    if (Math.abs(dist - 0.3) < 0.006 && Math.sin(angle * 24) > -0.2) col = [110, 230, 220];
    // crystal: diamond taller than wide, lit from the top left
    const d = Math.abs(dx) / 0.14 + Math.abs(dy) / 0.24;
    if (d <= 1) {
      const light = dx < 0 && dy < 0 ? 1 : dx >= 0 && dy >= 0 ? 0.5 : dx < 0 ? 0.72 : 0.85;
      const edge = d > 0.93 ? 1.15 : 1; // bright rim
      col = [Math.min(255, 90 * light * edge), Math.min(255, 235 * light * edge), Math.min(255, 225 * light * edge)];
    }
    return [col[0], col[1], col[2], 255];
  };
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const [pr, pg, pb, pa] = shade((x + (sx + 0.5) / S) / size, (y + (sy + 0.5) / S) / size);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      }
      if (a > 0) row.set([Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / (S * S))], 1 + x * 4);
    }
    rows.push(row);
  }
  return encodePng(size, rows);
}

/** A small faceted gold crystal (original design) for the menu bar once the Sage has evolved. */
export function goldCrystalPng(size = 18): Buffer {
  const c = (size - 1) / 2;
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte 0 + RGBA
    for (let x = 0; x < size; x++) {
      const d = Math.abs(x - c) / (c * 0.62) + Math.abs(y - c) / c; // diamond, taller than wide
      if (d > 1) continue;
      const light = x < c && y < c ? 1 : x >= c && y >= c ? 0.55 : 0.8; // facets
      row.set([Math.round(255 * light), Math.round(200 * light), Math.round(70 * light), 255], 1 + x * 4);
    }
    rows.push(row);
  }
  return encodePng(size, rows);
}
