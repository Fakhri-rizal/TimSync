import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size: number, maskable: boolean): Buffer {
  const width = size;
  const height = size;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  // Navy #1E3A5F (30, 58, 95) background, Ivory #FAFAF8 (250, 250, 248) inner mark
  const bgR = 30;
  const bgG = 58;
  const bgB = 95;
  const fgR = 250;
  const fgG = 250;
  const fgB = 248;
  const accentR = 96;
  const accentG = 165;
  const accentB = 250;

  const pad = maskable ? Math.round(size * 0.22) : Math.round(size * 0.16);
  const innerSize = size - pad * 2;
  const radius = Math.round(size * 0.18);

  function inRoundedRect(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    r: number
  ): boolean {
    if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return false;
    const cx = x < rx + r ? rx + r : x >= rx + rw - r ? rx + rw - r - 1 : x;
    const cy = y < ry + r ? ry + r : y >= ry + rh - r ? ry + rh - r - 1 : y;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= r * r;
  }

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      const inOuter = maskable
        ? true
        : inRoundedRect(x, y, 0, 0, width, height, radius);

      if (!inOuter) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      let r = bgR;
      let g = bgG;
      let b = bgB;

      // Gambar 3 batang tugas minimalis di tengah ikon
      const barW1 = Math.round(innerSize * 0.85);
      const barW2 = Math.round(innerSize * 0.62);
      const barW3 = Math.round(innerSize * 0.74);
      const barH = Math.max(4, Math.round(innerSize * 0.16));
      const gap = Math.round(innerSize * 0.12);
      const startY = pad + Math.round((innerSize - (barH * 3 + gap * 2)) / 2);
      const barR = Math.max(2, Math.round(barH / 2));

      if (
        inRoundedRect(x, y, pad, startY, barW1, barH, barR) ||
        inRoundedRect(x, y, pad, startY + (barH + gap) * 2, barW3, barH, barR)
      ) {
        r = fgR;
        g = fgG;
        b = fgB;
      } else if (inRoundedRect(x, y, pad, startY + barH + gap, barW2, barH, barR)) {
        r = accentR;
        g = accentG;
        b = accentB;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve(process.cwd(), 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

fs.writeFileSync(path.join(outDir, 'icon-192.png'), createIconPng(192, false));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), createIconPng(512, false));
fs.writeFileSync(
  path.join(outDir, 'icon-maskable-512.png'),
  createIconPng(512, true)
);
fs.writeFileSync(
  path.join(outDir, 'apple-touch-icon.png'),
  createIconPng(180, true)
);

console.log('Ikon PWA berhasil dibuat di public/icons/');
