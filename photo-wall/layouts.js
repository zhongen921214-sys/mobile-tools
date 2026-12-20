/**
 * 9:16 Instagram Story Deck & Single-Wall Layout Engine.
 * All coordinates are strictly in 1080×1920 logical canvas space.
 * IG Safe Zone: x:[64..1016] (w=952), y:[250..1620] (h=1370).
 */

export const CANVAS_W = 1080;
export const CANVAS_H = 1920;
export const SAFE_ZONE = { x: 64, y: 250, w: 952, h: 1370 };

export const TEMPLATES = [
  { id: 'hero_cover', name: '封面主視覺', desc: '單張大圖與編輯標題', minPhotos: 1, maxPhotos: 1 },
  { id: 'editorial_duo', name: '雙圖雜誌', desc: '錯落留白雙圖敘事', minPhotos: 2, maxPhotos: 2 },
  { id: 'feature_details', name: '一主多輔', desc: '主視覺搭配細節列', minPhotos: 3, maxPhotos: 4 },
  { id: 'polaroid_pair', name: '拍立得敘事', desc: '微傾美術館相紙感', minPhotos: 2, maxPhotos: 3 },
  { id: 'contact_sheet', name: '35mm 底片表', desc: '整齊格線與底片編號', minPhotos: 4, maxPhotos: 6 },
  { id: 'mosaic_wrap', name: '全組拼貼牆', desc: '均衡收尾拼貼網格', minPhotos: 6, maxPhotos: 12 },
  { id: 'single_wall', name: '單頁全覽牆', desc: '一頁納入所有照片', minPhotos: 1, maxPhotos: 36 },
];

function getPhoto(photosById, id) {
  if (!photosById || !id) return null;
  return photosById instanceof Map ? photosById.get(id) : photosById[id];
}

function getPhotoRatio(photo) {
  if (!photo) return 1;
  if (typeof photo.ratio === 'number' && photo.ratio > 0) return photo.ratio;
  if (photo.w > 0 && photo.h > 0) return photo.w / photo.h;
  return 1;
}

/**
 * Distributes `count` items into balanced row counts (no awkward single-item orphan
 * unless count === 1). `variant` shifts whether heavier rows sit at top or bottom.
 */
function computeBalancedRows(count, maxCols, variant = 0) {
  if (count <= 0) return [];
  if (count <= maxCols) return [count];

  const rows = Math.ceil(count / maxCols);
  const base = Math.floor(count / rows);
  const rem = count % rows;
  const counts = [];

  for (let r = 0; r < rows; r++) {
    counts.push(base);
  }

  // Distribute remainder across rows cleanly depending on variant
  if (rem > 0) {
    if (variant % 3 === 1) {
      // Heavier rows towards bottom
      for (let i = 0; i < rem; i++) counts[rows - 1 - i] += 1;
    } else if (variant % 3 === 2) {
      // Heavier rows in the middle
      const start = Math.floor((rows - rem) / 2);
      for (let i = 0; i < rem; i++) counts[start + i] += 1;
    } else {
      // Heavier rows at top
      for (let i = 0; i < rem; i++) counts[i] += 1;
    }
  }
  return counts;
}

/**
 * Lays out `count` cells in a balanced multi-row grid strictly inside `rect`.
 */
function layoutBalancedGrid(count, rect, { maxCols, gutterX, gutterY, radius = 4, labelPrefix = false, variant = 0 }) {
  const rowCounts = computeBalancedRows(count, maxCols, variant);
  const numRows = rowCounts.length;
  if (numRows === 0) return [];

  const cellH = (rect.h - gutterY * (numRows - 1)) / numRows;
  const raw = [];
  let idx = 0;

  for (let r = 0; r < numRows; r++) {
    const cols = rowCounts[r];
    const cellW = (rect.w - gutterX * (cols - 1)) / cols;
    const y = rect.y + r * (cellH + gutterY);

    for (let c = 0; c < cols; c++) {
      const x = rect.x + c * (cellW + gutterX);
      raw.push({
        x: Math.round(x),
        y: Math.round(y),
        w: Math.round(cellW),
        h: Math.round(cellH),
        rot: 0,
        radius,
        label: labelPrefix ? `${String(idx + 1).padStart(2, '0')}A` : '',
      });
      idx++;
    }
  }
  return raw;
}

/**
 * Computes raw slot boxes (without photoIds bound yet) for a given template, count,
 * variant, and showText flag. Guaranteed non-overlapping and strictly inside 1080×1920.
 */
function computeRawTemplateSlots(template, count, variant = 0, showText = true) {
  if (count <= 0) return [];
  const v = Math.abs(variant | 0);

  switch (template) {
    case 'hero_cover': {
      if (count === 1) {
        if (v % 2 === 1) {
          // Alternate variant: full-bleed cover with safe-zone typography scrim
          return [{ x: 0, y: 0, w: CANVAS_W, h: CANVAS_H, rot: 0, radius: 0, label: '' }];
        }
        // Framed 4:5 gallery hero + clean bottom typography block (y: 1460..1620)
        return [{ x: 84, y: 300, w: 912, h: 1140, rot: 0, radius: 4, label: '' }];
      }
      // Graceful handling if user switches a multi-photo slide to hero_cover
      const heroH = showText ? 820 : 900;
      const slots = [{ x: 84, y: 290, w: 912, h: heroH, rot: 0, radius: 4, label: '' }];
      const subY = 290 + heroH + 22;
      const subH = (showText ? 1455 : 1580) - subY;
      const rest = layoutBalancedGrid(count - 1, { x: 84, y: subY, w: 912, h: Math.max(160, subH) }, {
        maxCols: Math.min(4, count - 1),
        gutterX: 18,
        gutterY: 18,
        radius: 4,
        variant: v,
      });
      return slots.concat(rest);
    }

    case 'editorial_duo': {
      if (count === 1) {
        return [{ x: 84, y: 320, w: 912, h: 1140, rot: 0, radius: 4, label: '' }];
      }
      if (count === 2) {
        if (v % 3 === 1) {
          // Mirrored asymmetric editorial pair
          return [
            { x: 376, y: 290, w: 640, h: 540, rot: 0, radius: 4, label: '' },
            { x: 64, y: 890, w: 676, h: 680, rot: 0, radius: 4, label: '' },
          ];
        }
        if (v % 3 === 2) {
          // Tall editorial diptych
          return [
            { x: 64, y: 330, w: 464, h: 1150, rot: 0, radius: 4, label: '' },
            { x: 552, y: 330, w: 464, h: 1150, rot: 0, radius: 4, label: '' },
          ];
        }
        // Default asymmetric editorial pair (clean top-right breathing room)
        return [
          { x: 64, y: 290, w: 640, h: 540, rot: 0, radius: 4, label: '' },
          { x: 340, y: 890, w: 676, h: 680, rot: 0, radius: 4, label: '' },
        ];
      }
      // Graceful fallback for 3+ photos
      return layoutBalancedGrid(count, { x: 64, y: 300, w: 952, h: 1240 }, {
        maxCols: 2,
        gutterX: 24,
        gutterY: 24,
        radius: 4,
        variant: v,
      });
    }

    case 'feature_details': {
      if (count === 1) {
        return [{ x: 64, y: 310, w: 952, h: 1180, rot: 0, radius: 4, label: '' }];
      }
      if (count === 2) {
        return [
          { x: 64, y: 290, w: 952, h: 620, rot: 0, radius: 4, label: '' },
          { x: 64, y: 934, w: 952, h: 616, rot: 0, radius: 4, label: '' },
        ];
      }
      const gutter = 24;
      const detailCount = count - 1;
      const maxDetailCols = detailCount <= 3 ? detailCount : Math.min(3, Math.ceil(detailCount / 2));

      if (v % 2 === 1) {
        // Variant 1: detail row on top, hero on bottom
        const detailH = detailCount <= 3 ? 430 : 520;
        const details = layoutBalancedGrid(detailCount, { x: 64, y: 290, w: 952, h: detailH }, {
          maxCols: maxDetailCols,
          gutterX: gutter,
          gutterY: gutter,
          radius: 4,
          variant: v,
        });
        const heroY = 290 + detailH + gutter;
        const heroH = 1550 - heroY;
        return [
          { x: 64, y: heroY, w: 952, h: heroH, rot: 0, radius: 4, label: '' },
          ...details,
        ];
      }

      // Default: hero on top, detail row below
      const heroH = detailCount <= 3 ? 790 : 680;
      const detailY = 290 + heroH + gutter;
      const detailH = 1550 - detailY;
      const details = layoutBalancedGrid(detailCount, { x: 64, y: detailY, w: 952, h: detailH }, {
        maxCols: maxDetailCols,
        gutterX: gutter,
        gutterY: gutter,
        radius: 4,
        variant: v,
      });
      return [
        { x: 64, y: 290, w: 952, h: heroH, rot: 0, radius: 4, label: '' },
        ...details,
      ];
    }

    case 'polaroid_pair': {
      const DEG = Math.PI / 180;
      if (count === 1) {
        return [{ x: 130, y: 350, w: 820, h: 1020, rot: -0.9 * DEG, radius: 3, label: '' }];
      }
      if (count === 2) {
        if (v % 2 === 1) {
          return [
            { x: 368, y: 300, w: 620, h: 560, rot: 1.3 * DEG, radius: 3, label: '' },
            { x: 92, y: 950, w: 620, h: 560, rot: -1.4 * DEG, radius: 3, label: '' },
          ];
        }
        return [
          { x: 92, y: 300, w: 620, h: 560, rot: -1.4 * DEG, radius: 3, label: '' },
          { x: 368, y: 950, w: 620, h: 560, rot: 1.2 * DEG, radius: 3, label: '' },
        ];
      }
      if (count === 3) {
        if (v % 2 === 1) {
          return [
            { x: 240, y: 295, w: 600, h: 560, rot: 1.1 * DEG, radius: 3, label: '' },
            { x: 78, y: 930, w: 450, h: 540, rot: -1.3 * DEG, radius: 3, label: '' },
            { x: 552, y: 965, w: 450, h: 540, rot: 1.2 * DEG, radius: 3, label: '' },
          ];
        }
        return [
          { x: 78, y: 295, w: 450, h: 520, rot: -1.3 * DEG, radius: 3, label: '' },
          { x: 552, y: 345, w: 450, h: 520, rot: 1.2 * DEG, radius: 3, label: '' },
          { x: 240, y: 945, w: 600, h: 565, rot: -0.9 * DEG, radius: 3, label: '' },
        ];
      }
      // 4+ photos: clean grid with restrained micro-tilt and generous gutters so rotated boxes never collide
      const cols = count <= 6 ? 2 : 3;
      const grid = layoutBalancedGrid(count, { x: 78, y: 305, w: 924, h: 1230 }, {
        maxCols: cols,
        gutterX: 34,
        gutterY: 36,
        radius: 3,
        variant: v,
      });
      const angles = [-1.1, 0.9, 1.0, -0.8, -1.0, 1.1];
      return grid.map((s, i) => ({ ...s, rot: angles[i % angles.length] * DEG }));
    }

    case 'contact_sheet': {
      const cols = count <= 1 ? 1 : count <= 6 ? 2 : 3;
      return layoutBalancedGrid(count, { x: 64, y: 310, w: 952, h: 1230 }, {
        maxCols: cols,
        gutterX: 24,
        gutterY: 36,
        radius: 2,
        labelPrefix: true,
        variant: v,
      });
    }

    case 'mosaic_wrap': {
      const cols = count <= 2 ? count : count <= 4 ? 2 : count <= 12 ? 3 : 4;
      return layoutBalancedGrid(count, { x: 64, y: 300, w: 952, h: 1230 }, {
        maxCols: cols,
        gutterX: 18,
        gutterY: 18,
        radius: 4,
        variant: v,
      });
    }

    case 'single_wall':
    default: {
      const topY = showText ? 336 : 264;
      const bottomY = 1592;
      const gutter = 16;
      let maxCols = 3;
      if (count <= 1) maxCols = 1;
      else if (count <= 4) maxCols = 2;
      else if (count <= 12) maxCols = 3;
      else if (count <= 20) maxCols = 4;
      else if (count <= 30) maxCols = 5;
      else maxCols = 6;

      return layoutBalancedGrid(count, { x: 64, y: topY, w: 952, h: bottomY - topY }, {
        maxCols,
        gutterX: gutter,
        gutterY: gutter,
        radius: count > 16 ? 3 : 4,
        variant: v,
      });
    }
  }
}

/**
 * Greedy aspect-ratio slot matching: assigns `photos` to `rawSlots` minimizing
 * `|log(photoRatio / slotRatio)|` so portraits land in tall slots and landscapes in wide slots.
 * Returns photoIds ordered by slot index.
 */
function matchPhotosToSlots(photos, rawSlots) {
  if (photos.length <= 1 || rawSlots.length <= 1) {
    return photos.map((p) => p.id);
  }

  const slotRatios = rawSlots.map((s) => Math.max(0.2, s.w / Math.max(1, s.h)));
  const photoRatios = photos.map((p) => Math.max(0.2, getPhotoRatio(p)));

  // Process the most aspect-extreme slots first (most opinionated slots get first pick)
  const slotOrder = rawSlots
    .map((_, idx) => idx)
    .sort((a, b) => Math.abs(Math.log(slotRatios[b])) - Math.abs(Math.log(slotRatios[a])));

  const used = new Array(photos.length).fill(false);
  const assigned = new Array(photos.length).fill(null);

  for (const sIdx of slotOrder) {
    const sr = slotRatios[sIdx];
    let bestP = -1;
    let bestCost = Infinity;
    for (let pIdx = 0; pIdx < photos.length; pIdx++) {
      if (used[pIdx]) continue;
      const cost = Math.abs(Math.log(photoRatios[pIdx] / sr));
      if (cost < bestCost) {
        bestCost = cost;
        bestP = pIdx;
      }
    }
    if (bestP >= 0) {
      used[bestP] = true;
      assigned[sIdx] = photos[bestP].id;
    }
  }

  // Fill any leftover slots defensively
  let fallbackIdx = 0;
  for (let i = 0; i < assigned.length; i++) {
    if (!assigned[i]) {
      while (fallbackIdx < photos.length && used[fallbackIdx]) fallbackIdx++;
      if (fallbackIdx < photos.length) {
        used[fallbackIdx] = true;
        assigned[i] = photos[fallbackIdx].id;
      }
    }
  }

  return assigned.filter(Boolean);
}

/**
 * Picks the best Hero Cover photo index from the first 3 photos (preferring portrait/square
 * aspect ratio near 4:5 and higher resolution). When `seed > 0`, subtly rotates candidate
 * choice so shuffling feels fresh.
 */
function pickHeroIndex(photos, seed) {
  const limit = Math.min(3, photos.length);
  if (limit <= 1) return 0;

  const scored = [];
  for (let i = 0; i < limit; i++) {
    const p = photos[i];
    const r = getPhotoRatio(p);
    // Ideal framed cover ratio is 4:5 (0.8), square (1.0) is also great
    const aspectPenalty = Math.abs(Math.log(r / 0.82));
    const portraitBonus = r <= 1.15 ? 0 : 0.45;
    const area = (p.w || 1000) * (p.h || 1000);
    const resBonus = -Math.min(0.15, Math.log10(Math.max(1e4, area)) * 0.02);
    scored.push({ idx: i, score: aspectPenalty + portraitBonus + resBonus });
  }
  scored.sort((a, b) => a.score - b.score);

  if (seed === 0) return scored[0].idx;
  return scored[Math.abs(seed) % scored.length].idx;
}

/**
 * Splits `count` remaining mid-rhythm photos into tasteful chunk sizes (2..6)
 * with template assignments that alternate rhythm and vary with `seed`.
 */
function buildMidChunks(remainingCount, seed) {
  const chunks = [];
  if (remainingCount <= 0) return chunks;

  // Rhythm palettes: [chunkSize, template]
  const palettes = [
    [
      { size: 4, template: 'feature_details' },
      { size: 2, template: 'editorial_duo' },
      { size: 6, template: 'contact_sheet' },
      { size: 3, template: 'polaroid_pair' },
    ],
    [
      { size: 2, template: 'polaroid_pair' },
      { size: 4, template: 'contact_sheet' },
      { size: 3, template: 'feature_details' },
      { size: 2, template: 'editorial_duo' },
    ],
    [
      { size: 3, template: 'feature_details' },
      { size: 3, template: 'polaroid_pair' },
      { size: 4, template: 'contact_sheet' },
      { size: 2, template: 'editorial_duo' },
    ],
  ];

  const palette = palettes[Math.abs(seed) % palettes.length];
  let left = remainingCount;
  let step = 0;

  while (left > 0) {
    if (left <= 6) {
      // Pick the best template for the final mid chunk size
      let tpl = 'contact_sheet';
      if (left === 1) tpl = 'hero_cover';
      else if (left === 2) tpl = (seed + step) % 2 === 0 ? 'editorial_duo' : 'polaroid_pair';
      else if (left === 3) tpl = (seed + step) % 2 === 0 ? 'feature_details' : 'polaroid_pair';
      else if (left === 4) tpl = (seed + step) % 2 === 0 ? 'feature_details' : 'contact_sheet';
      else tpl = 'contact_sheet';
      chunks.push({ size: left, template: tpl });
      left = 0;
      break;
    }

    const pick = palette[step % palette.length];
    let take = pick.size;
    // Avoid leaving a 1-photo orphan for the next mid chunk
    if (left - take === 1) {
      take = Math.max(2, take - 1);
    }
    chunks.push({ size: take, template: pick.template });
    left -= take;
    step++;
  }

  return chunks;
}

/**
 * Plans a cohesive multi-slide 9:16 Story Deck (or Single Wall) for 1..30+ photos.
 */
export function planSlides(photos, mode = 'deck', seed = 0) {
  if (!Array.isArray(photos) || photos.length === 0) return [];

  const s = Math.abs(seed | 0);

  if (mode === 'wall') {
    return [
      {
        id: 'slide-wall',
        template: 'single_wall',
        photoIds: photos.map((p) => p.id),
        showText: true,
        variant: s % 3,
      },
    ];
  }

  const n = photos.length;
  const makeSlide = (idx, template, slice, variant) => {
    const rawSlots = computeRawTemplateSlots(template, slice.length, variant, true);
    const orderedIds = matchPhotosToSlots(slice, rawSlots);
    return {
      id: `slide-${idx + 1}`,
      template,
      photoIds: orderedIds,
      showText: true,
      variant,
    };
  };

  // N = 1..3: single cohesive slide
  if (n === 1) {
    return [makeSlide(0, 'hero_cover', photos, s % 2)];
  }
  if (n === 2) {
    const tpl = s % 2 === 0 ? 'editorial_duo' : 'polaroid_pair';
    return [makeSlide(0, tpl, photos, Math.floor(s / 2) % 3)];
  }
  if (n === 3) {
    const tpl = s % 2 === 0 ? 'feature_details' : 'polaroid_pair';
    return [makeSlide(0, tpl, photos, Math.floor(s / 2) % 2)];
  }

  // N >= 4: Narrative Story Deck — Cover + Mid Rhythm + Closing Mosaic Wrap
  const heroIdx = pickHeroIndex(photos, s);
  const heroPhoto = photos[heroIdx];
  const rest = photos.filter((_, idx) => idx !== heroIdx);
  const slides = [];

  // Slide 1: Hero Cover
  slides.push(makeSlide(0, 'hero_cover', [heroPhoto], s % 2));

  // N = 4..8: 2 slides (Cover + Contact Sheet / Mosaic Wrap / Feature Details)
  if (n <= 8) {
    let secondTpl;
    if (rest.length === 3) {
      secondTpl = s % 2 === 0 ? 'feature_details' : 'polaroid_pair';
    } else if (rest.length <= 6) {
      secondTpl = s % 2 === 0 ? 'contact_sheet' : 'mosaic_wrap';
    } else {
      secondTpl = 'mosaic_wrap';
    }
    slides.push(makeSlide(1, secondTpl, rest, (s + 1) % 3));
    return slides;
  }

  // N >= 9: Decide closing mosaic_wrap count (6..12 depending on total N)
  let wrapCount;
  if (n <= 14) {
    // 3 slides total: Cover (1) + Mid (3..5) + Wrap (5..8)
    wrapCount = Math.min(8, Math.max(5, Math.round(rest.length * 0.58)));
  } else if (n <= 22) {
    // 4..5 slides: Cover (1) + 2..3 Mid + Wrap (6..9)
    wrapCount = Math.min(9, Math.max(6, Math.round(rest.length * 0.42)));
  } else {
    // 23..30+: Cover (1) + 3..4+ Mid + Wrap (8..12)
    wrapCount = Math.min(12, Math.max(8, Math.round(rest.length * 0.36)));
  }

  const midCount = Math.max(0, rest.length - wrapCount);
  const midPhotos = rest.slice(0, midCount);
  const wrapPhotos = rest.slice(midCount);

  const midChunks = buildMidChunks(midPhotos.length, s);
  let cursor = 0;
  for (let i = 0; i < midChunks.length; i++) {
    const chunk = midChunks[i];
    const slice = midPhotos.slice(cursor, cursor + chunk.size);
    cursor += chunk.size;
    if (slice.length > 0) {
      slides.push(makeSlide(slides.length, chunk.template, slice, (s + i) % 3));
    }
  }

  if (wrapPhotos.length > 0) {
    slides.push(makeSlide(slides.length, 'mosaic_wrap', wrapPhotos, (s + slides.length) % 3));
  }

  return slides;
}

/**
 * Computes concrete slot rectangles for a given slide in 1080×1920 coordinates.
 * Respects `slide.photoIds` ordering strictly so manual swaps stay intact.
 */
export function computeSlideSlots(slide, photosById) {
  if (!slide || !Array.isArray(slide.photoIds) || slide.photoIds.length === 0) {
    return [];
  }

  const rawSlots = computeRawTemplateSlots(
    slide.template || 'mosaic_wrap',
    slide.photoIds.length,
    slide.variant || 0,
    slide.showText !== false
  );

  return slide.photoIds.map((photoId, slotIdx) => {
    const box = rawSlots[slotIdx] || rawSlots[rawSlots.length - 1];
    // Touch photosById safely in case callers pass it for future aspect tweaks
    getPhoto(photosById, photoId);
    return {
      slotIdx,
      photoId,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      rot: box.rot || 0,
      radius: box.radius ?? 4,
      label: box.label || '',
    };
  });
}

/**
 * Accurate hit-testing in 1080×1920 canvas coordinates, supporting rotated slots
 * via inverse rotation around each slot's center.
 */
export function hitTestSlot(slots, canvasX, canvasY) {
  if (!Array.isArray(slots) || slots.length === 0) return null;

  for (let i = slots.length - 1; i >= 0; i--) {
    const s = slots[i];
    const cx = s.x + s.w * 0.5;
    const cy = s.y + s.h * 0.5;
    let dx = canvasX - cx;
    let dy = canvasY - cy;

    if (s.rot) {
      const cos = Math.cos(-s.rot);
      const sin = Math.sin(-s.rot);
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      dx = rx;
      dy = ry;
    }

    if (Math.abs(dx) <= s.w * 0.5 && Math.abs(dy) <= s.h * 0.5) {
      return s;
    }
  }
  return null;
}
