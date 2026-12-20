/**
 * photo-wall/media.js
 * Proxy-first streaming media pipeline, fast 64KB EXIF parser,
 * on-demand high-res export decoder, and 16-photo minimalist editorial demo generator.
 */

let uidSeq = 0;

function nextPhotoId(prefix = 'p') {
  uidSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidSeq.toString(36)}`;
}

function classifyOrientation(ratio) {
  if (ratio < 0.88) return 'portrait';
  if (ratio > 1.15) return 'landscape';
  return 'square';
}

function isImageFile(file) {
  if (!file) return false;
  if (typeof file.type === 'string' && file.type.startsWith('image/')) return true;
  if (typeof file.name === 'string') {
    return /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i.test(file.name);
  }
  return false;
}

/**
 * Parse JPEG EXIF DateTimeOriginal (0x9003), DateTimeDigitized (0x9004),
 * or IFD0 DateTime (0x0132) from only the first 64KB of a File/Blob.
 * @param {File|Blob} file
 * @returns {Promise<number|null>} ms timestamp or null
 */
export async function parseExifDate(file) {
  try {
    if (!file || typeof file.slice !== 'function') return null;
    const head = file.slice(0, 65536);
    const buf = await head.arrayBuffer();
    if (buf.byteLength < 12) return null;

    const view = new DataView(buf);
    // JPEG SOI marker 0xFFD8
    if (view.getUint16(0, false) !== 0xffd8) return null;

    let offset = 2;
    const len = view.byteLength;

    while (offset + 4 <= len) {
      if (view.getUint8(offset) !== 0xff) break;
      const marker = view.getUint8(offset + 1);

      // Start of Scan or End of Image -> stop
      if (marker === 0xda || marker === 0xd9) break;
      // Standalone markers without length
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }

      const segLen = view.getUint16(offset + 2, false);
      if (segLen < 2 || offset + 2 + segLen > len) break;

      // APP1 (0xE1)
      if (marker === 0xe1 && segLen >= 16) {
        const exifOffset = offset + 4;
        // Check "Exif\0\0"
        if (
          view.getUint32(exifOffset, false) === 0x45786966 &&
          view.getUint16(exifOffset + 4, false) === 0x0000
        ) {
          const tiffStart = exifOffset + 6;
          const ts = parseTiffExifDate(view, tiffStart, offset + 2 + segLen);
          if (ts != null) return ts;
        }
      }

      offset += 2 + segLen;
    }
    return null;
  } catch {
    return null;
  }
}

function parseTiffExifDate(view, tiffStart, segEnd) {
  if (tiffStart + 8 > segEnd) return null;
  const endian = view.getUint16(tiffStart, false);
  let littleEndian;
  if (endian === 0x4949) littleEndian = true; // II
  else if (endian === 0x4d4d) littleEndian = false; // MM
  else return null;

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Pos = tiffStart + ifd0Offset;
  if (ifd0Pos + 2 > segEnd) return null;

  const ifd0Count = view.getUint16(ifd0Pos, littleEndian);
  let exifSubIfdOffset = null;
  let fallbackDateStr = null;

  for (let i = 0; i < ifd0Count; i++) {
    const entryPos = ifd0Pos + 2 + i * 12;
    if (entryPos + 12 > segEnd) break;
    const tag = view.getUint16(entryPos, littleEndian);
    if (tag === 0x8769) {
      exifSubIfdOffset = view.getUint32(entryPos + 8, littleEndian);
    } else if (tag === 0x0132) {
      fallbackDateStr = readAsciiEntry(view, entryPos, tiffStart, segEnd, littleEndian);
    }
  }

  if (exifSubIfdOffset != null) {
    const subPos = tiffStart + exifSubIfdOffset;
    if (subPos + 2 <= segEnd) {
      const subCount = view.getUint16(subPos, littleEndian);
      let digitizedStr = null;
      for (let i = 0; i < subCount; i++) {
        const entryPos = subPos + 2 + i * 12;
        if (entryPos + 12 > segEnd) break;
        const tag = view.getUint16(entryPos, littleEndian);
        if (tag === 0x9003) {
          const origStr = readAsciiEntry(view, entryPos, tiffStart, segEnd, littleEndian);
          const ts = parseExifDateString(origStr);
          if (ts != null) return ts;
        } else if (tag === 0x9004) {
          digitizedStr = readAsciiEntry(view, entryPos, tiffStart, segEnd, littleEndian);
        }
      }
      if (digitizedStr) {
        const ts = parseExifDateString(digitizedStr);
        if (ts != null) return ts;
      }
    }
  }

  if (fallbackDateStr) {
    return parseExifDateString(fallbackDateStr);
  }
  return null;
}

function readAsciiEntry(view, entryPos, tiffStart, segEnd, littleEndian) {
  const type = view.getUint16(entryPos + 2, littleEndian);
  const count = view.getUint32(entryPos + 4, littleEndian);
  if (type !== 2 || count < 10 || count > 64) return null;

  const dataPos = count <= 4 ? entryPos + 8 : tiffStart + view.getUint32(entryPos + 8, littleEndian);
  if (dataPos < tiffStart || dataPos + count > segEnd) return null;

  let out = '';
  for (let i = 0; i < count; i++) {
    const code = view.getUint8(dataPos + i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function parseExifDateString(str) {
  if (!str) return null;
  const m = str.trim().match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Number(m[4]);
  const mm = Number(m[5]);
  const ss = Number(m[6]);
  if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ts = new Date(y, mo - 1, d, hh, mm, ss).getTime();
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Decode a File/Blob into a temporary ImageBitmap or HTMLImageElement.
 */
async function decodeRawSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return {
        source: bmp,
        w: bmp.width,
        h: bmp.height,
        close: () => {
          try {
            bmp.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall through to HTMLImageElement fallback
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        source: img,
        w: img.naturalWidth || img.width,
        h: img.naturalHeight || img.height,
        close: () => {},
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to decode image: ${file.name || 'unknown'}`));
    };
    img.src = url;
  });
}

function computeTargetDims(w, h, maxDim) {
  const longest = Math.max(w, h);
  if (longest <= maxDim) return { tw: w, th: h };
  const s = maxDim / longest;
  return {
    tw: Math.max(1, Math.round(w * s)),
    th: Math.max(1, Math.round(h * s)),
  };
}

function drawResizedCanvas(source, tw, th, quality = 'medium') {
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    try {
      ctx.imageSmoothingQuality = quality;
    } catch {
      // ignore unsupported quality
    }
    ctx.drawImage(source, 0, 0, tw, th);
  }
  return canvas;
}

async function createScaledBitmap(source, w, h, maxDim, quality = 'medium') {
  const { tw, th } = computeTargetDims(w, h, maxDim);
  const canvas = drawResizedCanvas(source, tw, th, quality);
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(canvas);
      canvas.width = 0;
      canvas.height = 0;
      return bmp;
    } catch {
      // Fallback to canvas itself (ctx.drawImage accepts HTMLCanvasElement)
    }
  }
  return canvas;
}

async function createThumbUrlFromSource(source, w, h, maxDim = 120) {
  const { tw, th } = computeTargetDims(w, h, maxDim);
  const canvas = drawResizedCanvas(source, tw, th, 'medium');
  try {
    if (typeof canvas.toBlob === 'function') {
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.72));
      if (blob) {
        return URL.createObjectURL(blob);
      }
    }
    return canvas.toDataURL('image/jpeg', 0.72);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Import image files concurrently (default concurrency 4), producing 480px proxies
 * and 120px thumbs while keeping only File references (never full-res bitmaps).
 * Streams each finished item via onItem and updates progress via onProgress.
 *
 * @param {FileList|File[]} fileList
 * @param {{ concurrency?: number, onItem?: (item: object) => void, onProgress?: (done: number, total: number) => void }} [options]
 * @returns {Promise<Array<object>>}
 */
export async function importFilesStreaming(fileList, options = {}) {
  const { concurrency = 4, onItem, onProgress } = options || {};
  const files = Array.from(fileList || []).filter(isImageFile);
  const total = files.length;

  if (total === 0) {
    onProgress?.(0, 0);
    return [];
  }

  const results = new Array(total);
  let nextIdx = 0;
  let doneCount = 0;

  onProgress?.(0, total);

  async function processOne(idx) {
    const file = files[idx];
    let raw = null;
    try {
      const [exifTs, decoded] = await Promise.all([
        parseExifDate(file),
        decodeRawSource(file),
      ]);
      raw = decoded;
      const w = Math.max(1, raw.w);
      const h = Math.max(1, raw.h);
      const ratio = w / h;
      const ts = exifTs ?? (Number.isFinite(file.lastModified) && file.lastModified > 0 ? file.lastModified : Date.now());

      const proxy = await createScaledBitmap(raw.source, w, h, 480, 'medium');
      // Immediately release full-res bitmap before thumb encoding
      raw.close();
      raw = null;

      const thumbUrl = await createThumbUrlFromSource(proxy, proxy.width || w, proxy.height || h, 120);

      const item = {
        id: nextPhotoId('p'),
        file,
        proxy,
        thumbUrl,
        w,
        h,
        ratio,
        orientation: classifyOrientation(ratio),
        ts,
        uploadIndex: idx,
        focus: 'center',
        panX: 0,
        panY: 0,
        scale: 1,
        demoSeed: null,
      };

      results[idx] = item;
      onItem?.(item);
    } catch {
      // Skip corrupted/unreadable file without aborting the batch
      results[idx] = null;
    } finally {
      if (raw) {
        raw.close();
        raw = null;
      }
      doneCount += 1;
      onProgress?.(doneCount, total);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, total));
  const workers = [];
  for (let w = 0; w < workerCount; w++) {
    workers.push(
      (async () => {
        while (nextIdx < total) {
          const idx = nextIdx;
          nextIdx += 1;
          await processOne(idx);
        }
      })()
    );
  }

  await Promise.all(workers);
  return results.filter(Boolean);
}

/**
 * Decode a single PhotoItem on-demand for crisp 1080x1920 export.
 * Caller MUST invoke close() immediately after drawing to keep peak RAM < 60MB.
 *
 * @param {object} photoItem
 * @param {number} [maxDim=2160]
 * @returns {Promise<{ bmp: ImageBitmap|HTMLCanvasElement|HTMLImageElement|null, close: () => void }>}
 */
export async function decodeForExport(photoItem, maxDim = 2160) {
  if (!photoItem) {
    return { bmp: null, close: () => {} };
  }

  if (photoItem.file) {
    const raw = await decodeRawSource(photoItem.file);
    try {
      const longest = Math.max(raw.w, raw.h);
      if (longest <= maxDim) {
        return { bmp: raw.source, close: raw.close };
      }
      const scaled = await createScaledBitmap(raw.source, raw.w, raw.h, maxDim, 'high');
      raw.close();
      return {
        bmp: scaled,
        close: () => {
          try {
            if (typeof scaled.close === 'function') {
              scaled.close();
            } else if ('width' in scaled && 'height' in scaled) {
              scaled.width = 0;
              scaled.height = 0;
            }
          } catch {
            // ignore
          }
        },
      };
    } catch (err) {
      raw.close();
      throw err;
    }
  }

  if (photoItem.demoSeed != null) {
    const cap = Math.min(maxDim, 1200);
    const { tw, th } = computeTargetDims(photoItem.w || 1200, photoItem.h || 1600, cap);
    const canvas = renderEditorialDemoCanvas(photoItem.demoSeed, tw, th);
    return {
      bmp: canvas,
      close: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  return { bmp: photoItem.proxy || null, close: () => {} };
}

/**
 * Release proxy bitmap and thumb object URL for a PhotoItem.
 * @param {object} photoItem
 */
export function disposePhoto(photoItem) {
  if (!photoItem) return;
  try {
    if (photoItem.proxy && typeof photoItem.proxy.close === 'function') {
      photoItem.proxy.close();
    } else if (photoItem.proxy && 'width' in photoItem.proxy && 'height' in photoItem.proxy) {
      photoItem.proxy.width = 0;
      photoItem.proxy.height = 0;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof photoItem.thumbUrl === 'string' && photoItem.thumbUrl.startsWith('blob:')) {
      URL.revokeObjectURL(photoItem.thumbUrl);
    }
  } catch {
    // ignore
  }
}

/* ============================================================================
 * Minimalist Editorial Procedural Demo Photos (16 Curated Scenes, Zero Network)
 * ========================================================================== */

const DEMO_SCENES = [
  // 0: Portrait hero — sunlit gallery arch
  { w: 1200, h: 1500, kind: 'arch', bg: ['#EFEAE0', '#D9CFC1'], accent: '#C69C72', ink: '#4A3F35', light: '#FFF9EE' },
  // 1: Landscape — misty mountain horizon
  { w: 1600, h: 1200, kind: 'horizon', bg: ['#DDE3E6', '#F2EDE6'], accent: '#7A8C92', ink: '#46545B', light: '#FAF8F4' },
  // 2: Portrait — warm coffee table & ceramic cup
  { w: 1200, h: 1600, kind: 'coffee', bg: ['#E9DFD2', '#D4C3AF'], accent: '#8A6247', ink: '#3B2C22', light: '#FFF6E8' },
  // 3: Square — botanical leaf shadow on plaster
  { w: 1200, h: 1200, kind: 'botanical', bg: ['#E8ECE5', '#D2D9CE'], accent: '#627260', ink: '#2F3A2F', light: '#F8FAF6' },
  // 4: Portrait — architectural window light beam
  { w: 1200, h: 1500, kind: 'window', bg: ['#ECE7DF', '#D6CEC2'], accent: '#B89E82', ink: '#4B433B', light: '#FFFDF7' },
  // 5: Landscape — coastal morning light
  { w: 1600, h: 1120, kind: 'coast', bg: ['#D9E4EA', '#EFEAE2'], accent: '#8FA7B2', ink: '#455963', light: '#FFFFFF' },
  // 6: Square — minimalist ceramic vase still life
  { w: 1200, h: 1200, kind: 'vase', bg: ['#EDE5DA', '#D9CBB9'], accent: '#B87C5C', ink: '#4F372B', light: '#FFF8F0' },
  // 7: Portrait — quiet museum staircase geometry
  { w: 1200, h: 1600, kind: 'stairs', bg: ['#E4E6E8', '#C9CDD2'], accent: '#7D848D', ink: '#2D3138', light: '#F6F7F9' },
  // 8: Landscape — golden hour dune & sky
  { w: 1600, h: 1200, kind: 'dunes', bg: ['#F2DEC8', '#DFB895'], accent: '#BA7E58', ink: '#573927', light: '#FFF3DF' },
  // 9: Portrait — evening dusk window & warm lamp
  { w: 1200, h: 1500, kind: 'dusk', bg: ['#2A303A', '#1B1F27'], accent: '#E3B078', ink: '#12151B', light: '#FFE4B8' },
  // 10: Square — monochrome linen & paper folds
  { w: 1200, h: 1200, kind: 'folds', bg: ['#E6E5E2', '#CFCDC8'], accent: '#8A8780', ink: '#33312E', light: '#FBFBF9' },
  // 11: Landscape — serene twilight lake reflection
  { w: 1600, h: 1120, kind: 'lake', bg: ['#C9D4DC', '#E6DDD4'], accent: '#6B7E8C', ink: '#32404A', light: '#F7F3EE' },
  // 12: Portrait — terracotta courtyard sunlight
  { w: 1200, h: 1600, kind: 'arch', bg: ['#E6D0C0', '#CCA891'], accent: '#A86649', ink: '#4B2A1E', light: '#FFF1E4' },
  // 13: Square — sunlit table & book silhouette
  { w: 1200, h: 1200, kind: 'coffee', bg: ['#EFECE6', '#DBD5CA'], accent: '#7B7266', ink: '#322E29', light: '#FFFFFF' },
  // 14: Landscape — misty pine ridge
  { w: 1600, h: 1200, kind: 'horizon', bg: ['#D4DDD7', '#E8EDE9'], accent: '#5D7267', ink: '#2B3A33', light: '#F4F8F5' },
  // 15: Portrait — night gallery warm spotlight
  { w: 1200, h: 1500, kind: 'dusk', bg: ['#262321', '#161413'], accent: '#D69F72', ink: '#0E0D0C', light: '#FCE3C8' },
];

function seededRand(seed) {
  let s = (seed + 1) * 2654435761;
  return () => {
    s = (s ^ (s >>> 13)) * 1274126177;
    s = s ^ (s >>> 16);
    return (s >>> 0) / 4294967296;
  };
}

function renderEditorialDemoCanvas(seedIndex, w, h) {
  const scene = DEMO_SCENES[((seedIndex % DEMO_SCENES.length) + DEMO_SCENES.length) % DEMO_SCENES.length];
  const rand = seededRand(seedIndex * 31 + 7);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Base ambient gradient
  const bgGrad = ctx.createLinearGradient(0, 0, w * 0.35, h);
  bgGrad.addColorStop(0, scene.bg[0]);
  bgGrad.addColorStop(1, scene.bg[1]);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft directional light wash
  const glow = ctx.createRadialGradient(w * 0.25, h * 0.18, w * 0.04, w * 0.3, h * 0.22, Math.max(w, h) * 0.85);
  glow.addColorStop(0, scene.light);
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save();
  ctx.globalAlpha = scene.kind === 'dusk' ? 0.18 : 0.42;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  switch (scene.kind) {
    case 'arch': {
      // Architectural recessed arch with warm shadow
      const ax = w * 0.5;
      const aw = w * 0.54;
      const topY = h * 0.22;
      const archR = aw / 2;

      ctx.save();
      ctx.beginPath();
      ctx.arc(ax, topY + archR, archR, Math.PI, 0, false);
      ctx.lineTo(ax + archR, h);
      ctx.lineTo(ax - archR, h);
      ctx.closePath();
      const recess = ctx.createLinearGradient(ax - archR, topY, ax + archR, h);
      recess.addColorStop(0, scene.accent);
      recess.addColorStop(1, scene.ink);
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = recess;
      ctx.fill();

      // Inner sunlit slice inside arch
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(ax - archR * 0.15, topY);
      ctx.lineTo(ax + archR, topY + h * 0.12);
      ctx.lineTo(ax + archR, h);
      ctx.lineTo(ax - archR * 0.55, h);
      ctx.closePath();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = scene.light;
      ctx.fill();
      ctx.restore();

      // Subtle floor horizon line
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.12;
      ctx.fillRect(0, h * 0.84, w, h * 0.16);
      ctx.globalAlpha = 1;
      break;
    }

    case 'horizon': {
      // Layered misty mountain ridges
      const layers = [
        { y: 0.56, amp: 0.08, alpha: 0.22 },
        { y: 0.66, amp: 0.06, alpha: 0.36 },
        { y: 0.77, amp: 0.045, alpha: 0.55 },
      ];
      layers.forEach((layer, idx) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(8, Math.round(w / 40))) {
          const t = x / w;
          const ridge =
            Math.sin(t * Math.PI * (1.8 + idx * 0.6) + seedIndex + idx) * h * layer.amp +
            Math.cos(t * Math.PI * (3.2 + idx) + seedIndex) * h * layer.amp * 0.35;
          ctx.lineTo(x, h * layer.y + ridge);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = idx === 2 ? scene.ink : scene.accent;
        ctx.globalAlpha = layer.alpha;
        ctx.fill();
        ctx.restore();
      });

      // Soft sun disc
      ctx.save();
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.28, Math.min(w, h) * 0.085, 0, Math.PI * 2);
      ctx.fillStyle = scene.light;
      ctx.globalAlpha = 0.78;
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'coffee': {
      // Overhead sunlit table, linen coaster, ceramic cup & long shadow
      ctx.save();
      // Diagonal window light beam
      ctx.beginPath();
      ctx.moveTo(0, h * 0.1);
      ctx.lineTo(w * 0.75, 0);
      ctx.lineTo(w, h * 0.45);
      ctx.lineTo(w * 0.15, h * 0.78);
      ctx.closePath();
      ctx.fillStyle = scene.light;
      ctx.globalAlpha = 0.32;
      ctx.fill();

      // Linen napkin rectangle
      ctx.translate(w * 0.52, h * 0.56);
      ctx.rotate(-0.08);
      ctx.fillStyle = scene.light;
      ctx.globalAlpha = 0.68;
      ctx.fillRect(-w * 0.26, -w * 0.22, w * 0.52, w * 0.44);

      // Soft shadow of cup
      ctx.beginPath();
      ctx.ellipse(w * 0.07, w * 0.06, w * 0.15, w * 0.12, 0.35, 0, Math.PI * 2);
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.16;
      ctx.fill();

      // Saucer
      ctx.beginPath();
      ctx.arc(0, 0, w * 0.145, 0, Math.PI * 2);
      ctx.fillStyle = '#F7F3EC';
      ctx.globalAlpha = 0.95;
      ctx.fill();

      // Cup rim & coffee surface
      ctx.beginPath();
      ctx.arc(0, 0, w * 0.095, 0, Math.PI * 2);
      ctx.fillStyle = scene.accent;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, w * 0.078, 0, Math.PI * 2);
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.72;
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'botanical': {
      // Soft plaster wall + organic botanical stem & shadow
      ctx.save();
      for (const pass of [
        { dx: w * 0.05, dy: h * 0.04, alpha: 0.14, color: scene.ink },
        { dx: 0, dy: 0, alpha: 0.58, color: scene.accent },
      ]) {
        ctx.save();
        ctx.translate(pass.dx, pass.dy);
        ctx.strokeStyle = pass.color;
        ctx.fillStyle = pass.color;
        ctx.globalAlpha = pass.alpha;
        ctx.lineWidth = Math.max(2, w * 0.006);
        ctx.beginPath();
        ctx.moveTo(w * 0.28, h * 0.95);
        ctx.quadraticCurveTo(w * 0.46, h * 0.55, w * 0.72, h * 0.18);
        ctx.stroke();

        const leaves = [
          { x: 0.39, y: 0.72, rx: 0.11, ry: 0.042, rot: -0.6 },
          { x: 0.47, y: 0.62, rx: 0.12, ry: 0.045, rot: 0.45 },
          { x: 0.53, y: 0.48, rx: 0.11, ry: 0.04, rot: -0.75 },
          { x: 0.61, y: 0.36, rx: 0.1, ry: 0.036, rot: 0.35 },
          { x: 0.67, y: 0.24, rx: 0.08, ry: 0.03, rot: -0.45 },
        ];
        for (const lf of leaves) {
          ctx.save();
          ctx.translate(w * lf.x, h * lf.y);
          ctx.rotate(lf.rot);
          ctx.beginPath();
          ctx.ellipse(w * lf.rx * 0.6, 0, w * lf.rx, w * lf.ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }
      ctx.restore();
      break;
    }

    case 'window': {
      // Sunlit gallery wall with crisp architectural window pane shadows
      ctx.save();
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(0, 0, w, h);

      ctx.globalAlpha = 0.62;
      ctx.fillStyle = scene.light;
      const cols = 2;
      const rows = 2;
      const startX = w * 0.16;
      const startY = h * 0.18;
      const pw = w * 0.29;
      const ph = h * 0.24;
      const gap = w * 0.04;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = startX + c * (pw + gap) + r * w * 0.04;
          const y = startY + r * (ph + gap);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + pw, y + h * 0.025);
          ctx.lineTo(x + pw + w * 0.05, y + ph + h * 0.025);
          ctx.lineTo(x + w * 0.05, y + ph);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    case 'coast':
    case 'lake': {
      // Calm sky, soft horizon, water bands & shimmer
      const hy = h * 0.54;
      const waterGrad = ctx.createLinearGradient(0, hy, 0, h);
      waterGrad.addColorStop(0, scene.accent);
      waterGrad.addColorStop(1, scene.ink);
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = waterGrad;
      ctx.fillRect(0, hy, w, h - hy);

      // Sun & water shimmer
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = scene.light;
      ctx.beginPath();
      ctx.arc(w * 0.5, hy - h * 0.14, Math.min(w, h) * 0.075, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 16; i++) {
        const ry = hy + (i + 0.5) * ((h - hy) / 17);
        const rw = w * (0.28 - i * 0.012) * (0.7 + rand() * 0.5);
        ctx.globalAlpha = 0.35 - i * 0.016;
        ctx.fillRect(w * 0.5 - rw / 2, ry, rw, Math.max(2, h * 0.004));
      }
      ctx.restore();
      break;
    }

    case 'vase': {
      // Gallery plinth + sculptural ceramic vessel
      ctx.save();
      // Plinth
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.1;
      ctx.fillRect(0, h * 0.72, w, h * 0.28);

      // Soft cast shadow
      ctx.beginPath();
      ctx.ellipse(w * 0.58, h * 0.74, w * 0.22, h * 0.035, 0, 0, Math.PI * 2);
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.16;
      ctx.fill();

      // Vessel silhouette
      ctx.globalAlpha = 0.88;
      const vGrad = ctx.createLinearGradient(w * 0.34, h * 0.3, w * 0.66, h * 0.74);
      vGrad.addColorStop(0, scene.light);
      vGrad.addColorStop(0.5, scene.accent);
      vGrad.addColorStop(1, scene.ink);
      ctx.fillStyle = vGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.44, h * 0.32);
      ctx.bezierCurveTo(w * 0.44, h * 0.42, w * 0.33, h * 0.48, w * 0.35, h * 0.64);
      ctx.bezierCurveTo(w * 0.36, h * 0.72, w * 0.42, h * 0.74, w * 0.5, h * 0.74);
      ctx.bezierCurveTo(w * 0.58, h * 0.74, w * 0.64, h * 0.72, w * 0.65, h * 0.64);
      ctx.bezierCurveTo(w * 0.67, h * 0.48, w * 0.56, h * 0.42, w * 0.56, h * 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'stairs': {
      // Minimalist geometric museum steps
      ctx.save();
      const steps = 7;
      for (let i = 0; i < steps; i++) {
        const x = w * (0.12 + i * 0.11);
        const y = h * (0.78 - i * 0.085);
        ctx.fillStyle = scene.ink;
        ctx.globalAlpha = 0.08 + i * 0.035;
        ctx.fillRect(x, y, w - x, h - y);

        ctx.fillStyle = scene.light;
        ctx.globalAlpha = 0.42;
        ctx.fillRect(x, y, w - x, Math.max(3, h * 0.008));
      }
      ctx.restore();
      break;
    }

    case 'dunes': {
      // Sculptural warm sand dunes
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, h * 0.58);
      ctx.quadraticCurveTo(w * 0.35, h * 0.42, w * 0.68, h * 0.56);
      ctx.quadraticCurveTo(w * 0.85, h * 0.62, w, h * 0.52);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = scene.accent;
      ctx.globalAlpha = 0.48;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, h * 0.76);
      ctx.quadraticCurveTo(w * 0.42, h * 0.64, w, h * 0.8);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = scene.ink;
      ctx.globalAlpha = 0.32;
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'dusk': {
      // Moody twilight gallery / warm amber orb & architectural silhouette
      ctx.save();
      const orb = ctx.createRadialGradient(w * 0.5, h * 0.38, w * 0.02, w * 0.5, h * 0.38, w * 0.48);
      orb.addColorStop(0, scene.light);
      orb.addColorStop(0.32, scene.accent);
      orb.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = orb;
      ctx.fillRect(0, 0, w, h);

      ctx.globalAlpha = 0.92;
      ctx.fillStyle = scene.light;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.38, Math.min(w, h) * 0.065, 0, Math.PI * 2);
      ctx.fill();

      // Subtle architectural frame
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = scene.light;
      ctx.lineWidth = Math.max(2, w * 0.003);
      ctx.strokeRect(w * 0.14, h * 0.14, w * 0.72, h * 0.72);
      ctx.restore();
      break;
    }

    case 'folds':
    default: {
      // Soft diagonal paper/linen light study
      ctx.save();
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(w * (i * 0.25), 0);
        ctx.lineTo(w * (i * 0.25 + 0.32), 0);
        ctx.lineTo(w * (i * 0.25 + 0.14), h);
        ctx.lineTo(w * (i * 0.25 - 0.12), h);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? scene.light : scene.ink;
        ctx.globalAlpha = i % 2 === 0 ? 0.32 : 0.08;
        ctx.fill();
      }
      ctx.restore();
      break;
    }
  }

  // Fine editorial film grain overlay (fast sparse speckles)
  ctx.save();
  const speckles = Math.min(2600, Math.round((w * h) / 420));
  for (let i = 0; i < speckles; i++) {
    const gx = rand() * w;
    const gy = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }
  ctx.restore();

  return canvas;
}

/**
 * Generate N curated, aesthetic minimalist editorial synthetic photos
 * with varied portrait/square/landscape ratios and sequential timestamps from today.
 * Zero network requests.
 *
 * @param {number} [count=16]
 * @returns {Promise<Array<object>>}
 */
export async function createDemoPhotos(count = 16) {
  const n = Math.max(1, Math.min(30, Math.floor(count)));
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 15, 0).getTime();

  const items = [];
  for (let i = 0; i < n; i++) {
    const scene = DEMO_SCENES[i % DEMO_SCENES.length];
    const w = scene.w;
    const h = scene.h;
    const ratio = w / h;
    const { tw, th } = computeTargetDims(w, h, 480);

    const proxyCanvas = renderEditorialDemoCanvas(i, tw, th);
    let proxy = proxyCanvas;
    if (typeof createImageBitmap === 'function') {
      try {
        proxy = await createImageBitmap(proxyCanvas);
        proxyCanvas.width = 0;
        proxyCanvas.height = 0;
      } catch {
        proxy = proxyCanvas;
      }
    }

    const thumbUrl = await createThumbUrlFromSource(proxy, tw, th, 120);

    items.push({
      id: nextPhotoId('demo'),
      file: null,
      proxy,
      thumbUrl,
      w,
      h,
      ratio,
      orientation: classifyOrientation(ratio),
      ts: startOfDay + i * 32 * 60 * 1000,
      uploadIndex: i,
      focus: 'center',
      panX: 0,
      panY: 0,
      scale: 1,
      demoSeed: i,
    });
  }

  return items;
}
