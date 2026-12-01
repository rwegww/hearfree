import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
}

function blendPixel(buf, idx, r, g, b, alpha) {
  if (alpha <= 0) return;
  const a = Math.min(1, alpha);
  const inv = 1 - a;
  buf[idx] = clampByte(buf[idx] * inv + r * a);
  buf[idx + 1] = clampByte(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = clampByte(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = 255;
}

/**
 * Renders a bright, airy music note icon / cover PNG at the requested square size.
 */
function renderIconPng(size, isCover = false) {
  const rgba = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const idx = (y * size + x) * 4;

      if (isCover) {
        // Airy pastel blush-lavender gradient for default cover
        const d1 = Math.hypot(nx - 0.25, ny - 0.22);
        const d2 = Math.hypot(nx - 0.80, ny - 0.82);
        const g1 = Math.max(0, 1 - d1 * 1.15);
        const g2 = Math.max(0, 1 - d2 * 1.15);

        const r = 247 + g1 * 8 - g2 * 18;
        const g = 243 - g1 * 18 - g2 * 10;
        const b = 250 - g1 * 14 + g2 * 5;

        rgba[idx] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
        rgba[idx + 3] = 255;
      } else {
        // Luminous coral-pink to warm peach gradient for app icon
        const t = Math.max(0, Math.min(1, nx * 0.45 + ny * 0.55));
        const glow = Math.max(0, 1 - Math.hypot(nx - 0.22, ny - 0.20) * 1.4);

        const r = 255;
        const g = 45 + t * 88 + glow * 28;
        const b = 85 + (1 - t) * 28 + t * 25;

        rgba[idx] = clampByte(r);
        rgba[idx + 1] = clampByte(g);
        rgba[idx + 2] = clampByte(b);
        rgba[idx + 3] = 255;
      }
    }
  }

  // Subtle concentric vinyl/pulse ring
  const cx = size * 0.5;
  const cy = size * 0.5;
  const ringR = size * 0.36;
  const ringThickness = Math.max(1.5, size * 0.012);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy);
      const ringDist = Math.abs(d - ringR);
      if (ringDist < ringThickness + 1.5) {
        const alpha = (1 - smoothstep(ringThickness * 0.4, ringThickness + 1.5, ringDist)) * (isCover ? 0.16 : 0.24);
        const rc = isCover ? 255 : 255;
        const gc = isCover ? 45 : 255;
        const bc = isCover ? 85 : 255;
        blendPixel(rgba, (y * size + x) * 4, rc, gc, bc, alpha);
      }
    }
  }

  // Draw beamed eighth notes
  const noteColor = isCover ? [255, 45, 85] : [255, 255, 255];
  const headRx = size * 0.088;
  const headRy = size * 0.068;
  const stemW = Math.max(2, size * 0.032);
  const beamW = Math.max(3, size * 0.055);

  const leftHead = { x: size * 0.37, y: size * 0.66 };
  const rightHead = { x: size * 0.61, y: size * 0.60 };
  const leftTop = { x: leftHead.x + headRx * 0.68, y: size * 0.30 };
  const rightTop = { x: rightHead.x + headRx * 0.68, y: size * 0.24 };
  const leftStemBottom = { x: leftTop.x, y: leftHead.y - headRy * 0.1 };
  const rightStemBottom = { x: rightTop.x, y: rightHead.y - headRy * 0.1 };

  const aa = 1.6;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Elliptical note heads (slightly tilted -20 deg)
      const cosA = 0.94;
      const sinA = -0.34;

      const lx = (x - leftHead.x) * cosA - (y - leftHead.y) * sinA;
      const ly = (x - leftHead.x) * sinA + (y - leftHead.y) * cosA;
      const dl = (Math.hypot(lx / headRx, ly / headRy) - 1) * Math.min(headRx, headRy);

      const rx = (x - rightHead.x) * cosA - (y - rightHead.y) * sinA;
      const ry = (x - rightHead.x) * sinA + (y - rightHead.y) * cosA;
      const dr = (Math.hypot(rx / headRx, ry / headRy) - 1) * Math.min(headRx, headRy);

      const ds1 = distSegment(x, y, leftTop.x, leftTop.y, leftStemBottom.x, leftStemBottom.y) - stemW * 0.5;
      const ds2 = distSegment(x, y, rightTop.x, rightTop.y, rightStemBottom.x, rightStemBottom.y) - stemW * 0.5;
      const db = distSegment(x, y, leftTop.x, leftTop.y + beamW * 0.25, rightTop.x, rightTop.y + beamW * 0.25) - beamW * 0.5;

      const minDist = Math.min(dl, dr, ds1, ds2, db);
      if (minDist < aa) {
        const alpha = 1 - smoothstep(-aa * 0.4, aa, minDist);
        blendPixel(rgba, (y * size + x) * 4, noteColor[0], noteColor[1], noteColor[2], alpha);
      }
    }
  }

  return encodePng(size, size, rgba);
}

const iconCache = new Map();

/**
 * Returns cached PNG buffers for requested icon names.
 */
export function getIconPng(name) {
  if (iconCache.has(name)) {
    return iconCache.get(name);
  }
  let buf = null;
  if (name === 'apple-touch-icon.png') {
    buf = renderIconPng(180, false);
  } else if (name === 'icon-192.png') {
    buf = renderIconPng(192, false);
  } else if (name === 'icon-512.png') {
    buf = renderIconPng(512, false);
  } else if (name === 'default-cover.png') {
    buf = renderIconPng(512, true);
  }
  if (buf) {
    iconCache.set(name, buf);
  }
  return buf;
}

