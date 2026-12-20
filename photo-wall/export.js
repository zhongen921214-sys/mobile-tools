/**
 * photo-wall/export.js
 * Low-RAM 1080x1920 slide export pipeline, zero-dependency STORE-mode ZIP builder,
 * Web Share API (navigator.share) integration, and reliable blob downloads.
 */

import { renderSlideToCanvas } from './renderer.js';
import { decodeForExport } from './media.js';

const blobBytesCache = new WeakMap();
const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function encodeUtf8(str) {
  if (utf8Encoder) return utf8Encoder.encode(str);
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    bytes.push(c < 128 ? c : 0x3f);
  }
  return new Uint8Array(bytes);
}

function makeDateSlug(metaDate) {
  if (typeof metaDate === 'string' && metaDate.trim()) {
    const cleaned = metaDate.trim().replace(/[^0-9A-Za-z_-]+/g, '-').replace(/^-+|-+$/g, '');
    if (cleaned) return cleaned;
  }
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function makeSlideFilename(state, slideIdx, format) {
  const ext = format === 'png' ? 'png' : 'jpg';
  const slug = makeDateSlug(state?.meta?.date);
  const page = String(slideIdx + 1).padStart(2, '0');
  return `photowall-${slug}-p${page}.${ext}`;
}

/**
 * Choose an optimal decode cap per photo based on how many photos are on the slide.
 * Ensures every slot is ~2x oversampled at 1080x1920 while keeping peak RAM < 60MB.
 */
function pickDecodeMaxDim(photoCount) {
  if (photoCount <= 1) return 2160;
  if (photoCount <= 4) return 1600;
  if (photoCount <= 9) return 1080;
  return 720;
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      try {
        const dataUrl = canvas.toDataURL(mime, quality);
        const parts = dataUrl.split(',');
        const bin = atob(parts[1]);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(new Blob([arr], { type: mime }));
      } catch (err) {
        reject(err);
      }
      return;
    }

    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode slide canvas to Blob'));
      },
      mime,
      mime === 'image/png' ? undefined : quality
    );
  });
}

async function renderSlideToBlobInternal(state, slideIdx, { format = 'jpeg', quality = 0.92 } = {}) {
  const slide = state?.slides?.[slideIdx];
  if (!slide) {
    throw new Error(`Invalid slide index: ${slideIdx}`);
  }

  const photosById = new Map();
  for (const p of state.photos || []) {
    photosById.set(p.id, p);
  }

  const uniqueIds = Array.from(new Set(slide.photoIds || []));
  const maxDim = pickDecodeMaxDim(uniqueIds.length);
  const imageOverrides = new Map();
  const closers = [];

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;

  try {
    // Decode sequentially for this slide only to keep memory flat
    for (const id of uniqueIds) {
      const item = photosById.get(id);
      if (!item) continue;
      const decoded = await decodeForExport(item, maxDim);
      if (decoded?.bmp) {
        imageOverrides.set(id, decoded.bmp);
      }
      if (typeof decoded?.close === 'function') {
        closers.push(decoded.close);
      }
    }

    renderSlideToCanvas(canvas, state, slideIdx, {
      scale: 1,
      isPreview: false,
      isInteracting: false,
      imageOverrides,
      showOverlays: false,
    });

    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const blob = await canvasToBlob(canvas, mime, quality);

    // Cache bytes for synchronous STORE-mode ZIP creation if needed later
    try {
      const ab = await blob.arrayBuffer();
      blobBytesCache.set(blob, new Uint8Array(ab));
    } catch {
      // ignore if arrayBuffer unsupported
    }

    const filename = makeSlideFilename(state, slideIdx, format);
    return { blob, filename };
  } finally {
    for (const close of closers) {
      try {
        close();
      } catch {
        // ignore
      }
    }
    imageOverrides.clear();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Render and export a single slide at full 1080x1920 resolution.
 *
 * @param {object} state
 * @param {number} slideIdx
 * @param {{ format?: 'jpeg'|'png', quality?: number }} [options]
 * @returns {Promise<{ blob: Blob, filename: string, url: string }>}
 */
export async function exportSlideBlob(state, slideIdx, options = {}) {
  const { blob, filename } = await renderSlideToBlobInternal(state, slideIdx, options);
  const url = URL.createObjectURL(blob);
  return { blob, filename, url };
}

/**
 * Export all slides sequentially (keeping peak RAM < 60MB).
 *
 * @param {object} state
 * @param {{ format?: 'jpeg'|'png', quality?: number, onProgress?: (done: number, total: number) => void }} [options]
 * @returns {Promise<Array<{ blob: Blob, filename: string, slideIdx: number }>>}
 */
export async function exportAllSlides(state, options = {}) {
  const { format = 'jpeg', quality = 0.92, onProgress } = options || {};
  const total = state?.slides?.length || 0;
  const results = [];

  onProgress?.(0, total);
  for (let i = 0; i < total; i++) {
    const { blob, filename } = await renderSlideToBlobInternal(state, i, { format, quality });
    results.push({ blob, filename, slideIdx: i });
    onProgress?.(i + 1, total);
    // Yield to browser paint loop so mobile progress UI stays responsive
    await new Promise((r) => setTimeout(r, 0));
  }
  return results;
}

/* ============================================================================
 * Zero-Dependency STORE-Mode ZIP Archive Builder (CRC32 + LFH + CD + EOCD)
 * ========================================================================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function resolveEntryBytes(entry) {
  if (!entry) return new Uint8Array(0);
  if (entry.data instanceof Uint8Array) return entry.data;
  if (entry.data instanceof ArrayBuffer) return new Uint8Array(entry.data);
  if (ArrayBuffer.isView(entry.data)) {
    return new Uint8Array(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
  }
  if (entry.bytes instanceof Uint8Array) return entry.bytes;
  if (entry.blob && blobBytesCache.has(entry.blob)) {
    return blobBytesCache.get(entry.blob);
  }
  if (entry instanceof Uint8Array) return entry;
  return new Uint8Array(0);
}

/**
 * Build a valid zero-dependency ZIP archive in STORE mode (no compression).
 * Accepts items shaped as `{ filename|name, data|bytes|blob }`.
 *
 * @param {Array<object>} files
 * @returns {Blob}
 */
export function buildStoreZip(files) {
  const list = Array.isArray(files) ? files : [];
  const { dosTime, dosDate } = getDosDateTime();

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    const nameStr = entry?.filename || entry?.name || `slide-${String(i + 1).padStart(2, '0')}.jpg`;
    const nameBytes = encodeUtf8(nameStr);
    const dataBytes = resolveEntryBytes(entry);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true); // General purpose bit flag (UTF-8)
    lv.setUint16(8, 0, true); // Compression method: 0 (STORE)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true); // Compressed size
    lv.setUint32(22, size, true); // Uncompressed size
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra field length
    lfh.set(nameBytes, 30);

    localParts.push(lfh, dataBytes);

    // Central Directory File Header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central file header signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // Extra field length
    cv.setUint16(32, 0, true); // File comment length
    cv.setUint16(34, 0, true); // Disk number start
    cv.setUint16(36, 0, true); // Internal file attributes
    cv.setUint32(38, 0, true); // External file attributes
    cv.setUint32(42, offset, true); // Relative offset of local header
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.length + size;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // EOCD signature
  ev.setUint16(4, 0, true); // Number of this disk
  ev.setUint16(6, 0, true); // Disk where central directory starts
  ev.setUint16(8, list.length, true); // Entries on this disk
  ev.setUint16(10, list.length, true); // Total entries
  ev.setUint32(12, centralSize, true); // Size of central directory
  ev.setUint32(16, offset, true); // Offset of start of central directory
  ev.setUint16(20, 0, true); // Comment length

  return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
}

/* ============================================================================
 * Web Share API & Blob Download Helpers
 * ========================================================================== */

function normalizeShareFiles(files) {
  const list = Array.isArray(files) ? files : files ? [files] : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (!f) continue;
    if (typeof File !== 'undefined' && f instanceof File) {
      out.push(f);
    } else if (f.blob instanceof Blob && typeof File !== 'undefined') {
      const name = f.filename || f.name || `story-${i + 1}.jpg`;
      out.push(new File([f.blob], name, { type: f.blob.type || 'image/jpeg' }));
    } else if (f instanceof Blob && typeof File !== 'undefined') {
      out.push(new File([f], `story-${i + 1}.jpg`, { type: f.type || 'image/jpeg' }));
    }
  }
  return out;
}

/**
 * Check whether the current browser supports Web Share API with files.
 * @param {Array<File|{ blob: Blob, filename?: string }>} files
 * @returns {boolean}
 */
export function canWebShareFiles(files) {
  try {
    if (typeof navigator === 'undefined') return false;
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
      return false;
    }
    const fileArr = normalizeShareFiles(files);
    if (fileArr.length === 0) return false;
    return Boolean(navigator.canShare({ files: fileArr }));
  } catch {
    return false;
  }
}

/**
 * Share files via Web Share API (1-tap Save to Photos / IG Story on mobile).
 * Returns true if shared, false if unsupported or canceled.
 *
 * @param {Array<File|{ blob: Blob, filename?: string }>} files
 * @param {string} [title='PhotoWall Stories']
 * @returns {Promise<boolean>}
 */
export async function shareFiles(files, title = 'PhotoWall Stories') {
  try {
    const fileArr = normalizeShareFiles(files);
    if (!canWebShareFiles(fileArr)) return false;
    await navigator.share({
      files: fileArr,
      title: title || 'PhotoWall Stories',
    });
    return true;
  } catch (err) {
    if (err && err.name === 'AbortError') return false;
    return false;
  }
}

/**
 * Trigger a browser file download for a Blob.
 * @param {Blob} blob
 * @param {string} filename
 */
export function downloadBlob(blob, filename) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'photowall-story.jpg';
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, 10000);
}
