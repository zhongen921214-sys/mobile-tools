/**
 * Curated minimalist ("素雅") procedural wall backgrounds, frames, filters,
 * and typography presets for PhotoWall Story Studio.
 * Zero external image dependencies — all textures are procedurally synthesized
 * and cached on small 128×128 offscreen tiles for <5ms redraws.
 */

export const WALLS = [
  {
    id: 'alabaster',
    name: '暖白美術館',
    base: '#F6F4EF',
    ink: '#1F1E1C',
    muted: '#7A756D',
    swatchCss: 'linear-gradient(160deg, #FFFFFF 0%, #F6F4EF 52%, #ECE8DF 100%)',
    isDark: false,
  },
  {
    id: 'washi',
    name: '和紙米白',
    base: '#F2EDE4',
    ink: '#2B2621',
    muted: '#857C71',
    swatchCss: 'radial-gradient(circle at 30% 25%, #F7F3EC 0%, #F2EDE4 58%, #E5DDD0 100%)',
    isDark: false,
  },
  {
    id: 'linen',
    name: '燕麥亞麻',
    base: '#EAE3D7',
    ink: '#2A2520',
    muted: '#7C7368',
    swatchCss: 'linear-gradient(145deg, #EFE9DF 0%, #EAE3D7 55%, #DFD6C7 100%)',
    isDark: false,
  },
  {
    id: 'sunlight',
    name: '晨光微影',
    base: '#F5F1EA',
    ink: '#23201C',
    muted: '#7A736A',
    swatchCss: 'linear-gradient(125deg, #EAE2D6 0%, #FFF9EC 42%, #F5F1EA 68%, #DFD6C8 100%)',
    isDark: false,
  },
  {
    id: 'fog',
    name: '霧灰展牆',
    base: '#E8E9EB',
    ink: '#1C1E22',
    muted: '#6E737B',
    swatchCss: 'linear-gradient(180deg, #EFF0F2 0%, #E8E9EB 50%, #DFE1E5 100%)',
    isDark: false,
  },
  {
    id: 'sage',
    name: '莫蘭迪灰綠',
    base: '#DFE4DE',
    ink: '#222923',
    muted: '#657066',
    swatchCss: 'linear-gradient(170deg, #E8ECE7 0%, #DFE4DE 50%, #D3DBD2 100%)',
    isDark: false,
  },
  {
    id: 'clay',
    name: '陶土暖沙',
    base: '#E6DAD0',
    ink: '#2D241E',
    muted: '#7F6E63',
    swatchCss: 'linear-gradient(170deg, #EFE5DC 0%, #E6DAD0 50%, #DBCBC0 100%)',
    isDark: false,
  },
  {
    id: 'slate',
    name: '煙燻藍灰',
    base: '#DCE2E8',
    ink: '#1D242C',
    muted: '#63707E',
    swatchCss: 'linear-gradient(170deg, #E5EAF0 0%, #DCE2E8 50%, #D1D9E2 100%)',
    isDark: false,
  },
  {
    id: 'darkroom',
    name: '暗房炭黑',
    base: '#161618',
    ink: '#F2EFE9',
    muted: '#928E88',
    swatchCss: 'radial-gradient(circle at 50% 35%, #232328 0%, #161618 65%, #0E0E10 100%)',
    isDark: true,
  },
  {
    id: 'pine',
    name: '深墨松綠',
    base: '#1B2320',
    ink: '#EFECE6',
    muted: '#8E9B94',
    swatchCss: 'linear-gradient(170deg, #24302B 0%, #1B2320 55%, #131A17 100%)',
    isDark: true,
  },
];

export const FRAMES = [
  { id: 'borderless', name: '無邊滿版' },
  { id: 'matte', name: '美術館白邊' },
  { id: 'polaroid', name: '極簡拍立得' },
  { id: 'film35', name: '35mm 底片' },
];

export const FILTERS = [
  { id: 'original', name: '原生' },
  { id: 'airy', name: '日系通透' },
  { id: 'warm', name: '底片暖調' },
  { id: 'mono', name: '黑白紀實' },
];

export const TYPOS = [
  { id: 'editorial', name: '雜誌編輯' },
  { id: 'swiss', name: '極簡無襯線' },
  { id: 'film', name: '底片紀實' },
  { id: 'none', name: '純淨無字' },
];

const WALL_MAP = new Map(WALLS.map((w) => [w.id, w]));

export function getWallById(id) {
  return WALL_MAP.get(id) || WALLS[0];
}

// Deterministic PRNG (Mulberry32) so procedural textures stay crisp and stable.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeOffscreenCanvas(size) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(size, size);
  }
  return null;
}

const TILE_CACHE = new Map();

function getTileCanvas(kind) {
  if (TILE_CACHE.has(kind)) return TILE_CACHE.get(kind);

  const size = 128;
  const tile = makeOffscreenCanvas(size);
  if (!tile) return null;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  if (kind === 'mineral' || kind === 'silver' || kind === 'warmGrain') {
    const imgData = tctx.createImageData(size, size);
    const data = imgData.data;
    const rand = mulberry32(kind === 'mineral' ? 104729 : kind === 'silver' ? 224737 : 350377);
    const isLight = kind === 'silver';
    for (let i = 0; i < data.length; i += 4) {
      const r = rand();
      if (isLight) {
        // Fine silver halide grain for dark surfaces and mono film.
        const v = r > 0.5 ? 235 : 40;
        const a = Math.floor(Math.abs(r - 0.5) * 2 * 20);
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v - 4;
        data[i + 3] = a;
      } else if (kind === 'warmGrain') {
        const v = r > 0.5 ? 248 : 88;
        const a = Math.floor(Math.abs(r - 0.5) * 2 * 16);
        data[i] = v;
        data[i + 1] = Math.max(0, v - 8);
        data[i + 2] = Math.max(0, v - 18);
        data[i + 3] = a;
      } else {
        // Subtle mineral plaster micro-grain.
        const v = r > 0.5 ? 255 : 42;
        const a = Math.floor(Math.abs(r - 0.5) * 2 * 13);
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = a;
      }
    }
    tctx.putImageData(imgData, 0, 0);
  } else if (kind === 'washi') {
    const rand = mulberry32(481516);
    // Soft organic base speckles
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 0.4 + rand() * 0.9;
      tctx.fillStyle = rand() > 0.45 ? 'rgba(122, 106, 86, 0.055)' : 'rgba(255, 252, 245, 0.08)';
      tctx.beginPath();
      tctx.arc(x, y, rad, 0, Math.PI * 2);
      tctx.fill();
    }
    // Delicate short plant fibers
    tctx.lineCap = 'round';
    for (let i = 0; i < 55; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 4 + rand() * 11;
      const ang = rand() * Math.PI * 2;
      const cx = x + Math.cos(ang + 0.4) * (len * 0.5);
      const cy = y + Math.sin(ang + 0.4) * (len * 0.5);
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      tctx.strokeStyle = rand() > 0.4 ? 'rgba(130, 114, 94, 0.065)' : 'rgba(255, 253, 248, 0.09)';
      tctx.lineWidth = 0.6 + rand() * 0.5;
      tctx.beginPath();
      tctx.moveTo(x, y);
      tctx.quadraticCurveTo(cx, cy, ex, ey);
      tctx.stroke();
    }
  } else if (kind === 'linen') {
    const rand = mulberry32(918273);
    // Fine woven cross-hatch (warp & weft)
    for (let y = 0; y < size; y += 3) {
      const a = 0.018 + rand() * 0.018;
      tctx.fillStyle = y % 6 === 0 ? `rgba(92, 78, 62, ${a})` : `rgba(255, 250, 242, ${a * 1.15})`;
      tctx.fillRect(0, y, size, 1);
    }
    for (let x = 0; x < size; x += 3) {
      const a = 0.016 + rand() * 0.016;
      tctx.fillStyle = x % 6 === 0 ? `rgba(88, 74, 58, ${a})` : `rgba(255, 250, 242, ${a * 1.1})`;
      tctx.fillRect(x, 0, 1, size);
    }
    // Tiny organic slub threads
    for (let i = 0; i < 36; i++) {
      const x = Math.floor(rand() * size);
      const y = Math.floor(rand() * size);
      const len = 6 + rand() * 14;
      tctx.fillStyle = 'rgba(104, 88, 70, 0.035)';
      if (rand() > 0.5) {
        tctx.fillRect(x, y, len, 1);
      } else {
        tctx.fillRect(x, y, 1, len);
      }
    }
  }

  TILE_CACHE.set(kind, tile);
  return tile;
}

/**
 * Returns a reusable CanvasPattern for micro-grain overlays (used by both
 * wall backgrounds and film color moods).
 */
export function getGrainPattern(ctx, kind = 'mineral') {
  const tile = getTileCanvas(kind);
  if (!tile) return null;
  return ctx.createPattern(tile, 'repeat');
}

function fillTileOverlay(ctx, w, h, kind, alpha = 1) {
  const pattern = getGrainPattern(ctx, kind);
  if (!pattern) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * Renders the curated minimalist wall procedurally onto `ctx` in <5ms.
 */
export function drawWallBackground(ctx, w, h, wallId) {
  const wall = getWallById(wallId);
  ctx.save();

  switch (wall.id) {
    case 'alabaster': {
      ctx.fillStyle = '#F6F4EF';
      ctx.fillRect(0, 0, w, h);
      // Soft top gallery ceiling glow
      const glow = ctx.createRadialGradient(w * 0.5, h * 0.04, 20, w * 0.5, h * 0.14, Math.max(w, h) * 0.72);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      glow.addColorStop(0.5, 'rgba(255, 255, 255, 0.12)');
      glow.addColorStop(1, 'rgba(232, 226, 215, 0.14)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'mineral', 0.55);
      break;
    }

    case 'washi': {
      ctx.fillStyle = '#F2EDE4';
      ctx.fillRect(0, 0, w, h);
      // Soft warm edge vignette
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.22, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(255, 252, 246, 0.25)');
      vig.addColorStop(0.7, 'rgba(242, 237, 228, 0)');
      vig.addColorStop(1, 'rgba(182, 166, 144, 0.16)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'washi', 0.9);
      fillTileOverlay(ctx, w, h, 'mineral', 0.35);
      break;
    }

    case 'linen': {
      const grad = ctx.createLinearGradient(0, 0, w * 0.4, h);
      grad.addColorStop(0, '#EFE9DF');
      grad.addColorStop(0.55, '#EAE3D7');
      grad.addColorStop(1, '#E2D9CB');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'linen', 0.95);
      fillTileOverlay(ctx, w, h, 'mineral', 0.25);
      break;
    }

    case 'sunlight': {
      ctx.fillStyle = '#F5F1EA';
      ctx.fillRect(0, 0, w, h);

      // Soft ambient shadow cast across the wall
      const baseShadow = ctx.createLinearGradient(0, 0, w, h);
      baseShadow.addColorStop(0, 'rgba(216, 207, 194, 0.26)');
      baseShadow.addColorStop(0.45, 'rgba(245, 241, 234, 0.04)');
      baseShadow.addColorStop(1, 'rgba(206, 195, 180, 0.28)');
      ctx.fillStyle = baseShadow;
      ctx.fillRect(0, 0, w, h);

      // Refined diagonal architectural window light beams (two soft panes)
      ctx.save();
      ctx.translate(w * 0.5, h * 0.45);
      ctx.rotate(-0.46);

      const beam1 = ctx.createLinearGradient(-w * 0.55, -h * 0.3, w * 0.55, h * 0.3);
      beam1.addColorStop(0, 'rgba(255, 249, 236, 0)');
      beam1.addColorStop(0.22, 'rgba(255, 250, 240, 0.36)');
      beam1.addColorStop(0.44, 'rgba(255, 249, 236, 0.48)');
      beam1.addColorStop(0.52, 'rgba(216, 207, 194, 0.14)');
      beam1.addColorStop(0.58, 'rgba(255, 249, 236, 0.34)');
      beam1.addColorStop(0.76, 'rgba(255, 248, 234, 0.18)');
      beam1.addColorStop(1, 'rgba(216, 207, 194, 0)');
      ctx.fillStyle = beam1;
      ctx.fillRect(-w * 0.9, -h * 0.75, w * 1.8, h * 1.5);

      // Soft mullion shadow divider
      const mullion = ctx.createLinearGradient(0, -h * 0.2, 0, h * 0.25);
      mullion.addColorStop(0, 'rgba(192, 180, 165, 0)');
      mullion.addColorStop(0.48, 'rgba(192, 180, 165, 0.12)');
      mullion.addColorStop(0.52, 'rgba(192, 180, 165, 0.12)');
      mullion.addColorStop(1, 'rgba(192, 180, 165, 0)');
      ctx.fillStyle = mullion;
      ctx.fillRect(-w * 0.9, -h * 0.08, w * 1.8, h * 0.16);
      ctx.restore();

      fillTileOverlay(ctx, w, h, 'mineral', 0.45);
      break;
    }

    case 'fog': {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#EFF0F2');
      grad.addColorStop(0.52, '#E8E9EB');
      grad.addColorStop(1, '#DFE1E5');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'mineral', 0.6);
      break;
    }

    case 'sage': {
      const grad = ctx.createLinearGradient(0, 0, w * 0.25, h);
      grad.addColorStop(0, '#E8ECE7');
      grad.addColorStop(0.5, '#DFE4DE');
      grad.addColorStop(1, '#D3DBD2');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'mineral', 0.45);
      break;
    }

    case 'clay': {
      const grad = ctx.createLinearGradient(0, 0, w * 0.2, h);
      grad.addColorStop(0, '#EFE5DC');
      grad.addColorStop(0.52, '#E6DAD0');
      grad.addColorStop(1, '#DBCBC0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'mineral', 0.68);
      break;
    }

    case 'slate': {
      const grad = ctx.createLinearGradient(0, 0, w * 0.2, h);
      grad.addColorStop(0, '#E5EAF0');
      grad.addColorStop(0.5, '#DCE2E8');
      grad.addColorStop(1, '#D1D9E2');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'mineral', 0.48);
      break;
    }

    case 'darkroom': {
      ctx.fillStyle = '#161618';
      ctx.fillRect(0, 0, w, h);
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.36, 40, w * 0.5, h * 0.48, Math.max(w, h) * 0.72);
      vig.addColorStop(0, '#222226');
      vig.addColorStop(0.55, '#161618');
      vig.addColorStop(1, '#0E0E10');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'silver', 0.85);
      break;
    }

    case 'pine': {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#222D29');
      grad.addColorStop(0.5, '#1B2320');
      grad.addColorStop(1, '#141B18');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.38, 60, w * 0.5, h * 0.5, Math.max(w, h) * 0.74);
      vig.addColorStop(0, 'rgba(180, 205, 194, 0.05)');
      vig.addColorStop(1, 'rgba(6, 10, 8, 0.28)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
      fillTileOverlay(ctx, w, h, 'silver', 0.65);
      break;
    }

    default: {
      ctx.fillStyle = wall.base;
      ctx.fillRect(0, 0, w, h);
    }
  }

  ctx.restore();
}
