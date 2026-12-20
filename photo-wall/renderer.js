/**
 * Dual-Resolution Canvas2D Story Slide Renderer.
 * Fast preview rendering (~540×960 at scale 0.5) and crisp full-res 1080×1920 export.
 */

import { drawWallBackground, getWallById, getGrainPattern } from './themes.js';
import { CANVAS_W, CANVAS_H, SAFE_ZONE, computeSlideSlots } from './layouts.js';

const SERIF_STACK = '"Noto Serif TC", "Songti TC", "PMingLiU", Georgia, serif';
const SANS_STACK = '"PingFang TC", "Noto Sans TC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO_STACK = '"SF Mono", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';

let _ctxFilterSupported = null;
function supportsCtxFilter(ctx) {
  if (_ctxFilterSupported !== null) return _ctxFilterSupported;
  try {
    if (typeof ctx.filter !== 'string') {
      _ctxFilterSupported = false;
      return false;
    }
    const prev = ctx.filter;
    ctx.filter = 'contrast(1.01)';
    _ctxFilterSupported = ctx.filter !== 'none' && ctx.filter !== '';
    ctx.filter = prev || 'none';
  } catch {
    _ctxFilterSupported = false;
  }
  return _ctxFilterSupported;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r || 0, Math.min(w, h) * 0.5));
  ctx.beginPath();
  if (rad <= 0.5) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function getSourceDims(img) {
  if (!img) return { sw: 0, sh: 0 };
  const sw = img.naturalWidth || img.videoWidth || img.width || 0;
  const sh = img.naturalHeight || img.videoHeight || img.height || 0;
  return { sw, sh };
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Draws an image cover-cropped into `(dx, dy, dw, dh)` respecting `photo.focus`,
 * `photo.panX`, `photo.panY`, `photo.scale`, and color mood `filterId`.
 */
function drawCoverPhoto(ctx, img, photo, dx, dy, dw, dh, radius, filterId) {
  ctx.save();
  roundRectPath(ctx, dx, dy, dw, dh, radius);
  ctx.clip();

  const { sw, sh } = getSourceDims(img);
  if (!img || sw <= 0 || sh <= 0) {
    // Subtle neutral placeholder while streaming
    ctx.fillStyle = 'rgba(128, 124, 118, 0.14)';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.restore();
    return;
  }

  const focus = photo?.focus || 'center';
  const zoom = Math.max(1, Number(photo?.scale) || (focus === 'zoom' ? 1.18 : 1));
  const baseScale = Math.max(dw / sw, dh / sh);
  const effScale = baseScale * zoom;

  const cw = Math.min(sw, dw / effScale);
  const ch = Math.min(sh, dh / effScale);

  const slackX = Math.max(0, sw - cw);
  const slackY = Math.max(0, sh - ch);

  // Focus anchor baseline
  const anchorX = 0.5;
  let anchorY = 0.5;
  if (focus === 'top') anchorY = 0.18;
  else if (focus === 'bottom') anchorY = 0.82;

  const panX = clamp(Number(photo?.panX) || 0, -1, 1);
  const panY = clamp(Number(photo?.panY) || 0, -1, 1);

  const sx = clamp(slackX * anchorX - panX * (slackX * 0.5), 0, slackX);
  const sy = clamp(slackY * anchorY - panY * (slackY * 0.5), 0, slackY);

  const hasFilter = supportsCtxFilter(ctx);
  if (hasFilter) {
    if (filterId === 'airy') {
      ctx.filter = 'brightness(1.05) contrast(0.94) saturate(0.92)';
    } else if (filterId === 'warm') {
      ctx.filter = 'contrast(1.03) saturate(1.05) sepia(0.11)';
    } else if (filterId === 'mono') {
      ctx.filter = 'grayscale(1) contrast(1.12) brightness(1.02)';
    } else {
      ctx.filter = 'none';
    }
  }

  ctx.drawImage(img, sx, sy, cw, ch, dx, dy, dw, dh);

  if (hasFilter) {
    ctx.filter = 'none';
  }

  // Color mood polish & iOS Safari fallback when ctx.filter is unavailable
  if (filterId === 'airy') {
    if (!hasFilter) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(dx, dy, dw, dh);
    }
    ctx.fillStyle = 'rgba(232, 242, 255, 0.06)';
    ctx.fillRect(dx, dy, dw, dh);
  } else if (filterId === 'warm') {
    ctx.fillStyle = hasFilter ? 'rgba(255, 212, 160, 0.07)' : 'rgba(244, 194, 134, 0.14)';
    ctx.fillRect(dx, dy, dw, dh);
    const grain = getGrainPattern(ctx, 'warmGrain');
    if (grain) {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = grain;
      ctx.fillRect(dx, dy, dw, dh);
      ctx.globalAlpha = 1;
    }
  } else if (filterId === 'mono') {
    if (!hasFilter) {
      ctx.save();
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = '#808080';
      ctx.fillRect(dx, dy, dw, dh);
      ctx.restore();
    }
    // Subtle silver halide film grain
    const grain = getGrainPattern(ctx, 'silver');
    if (grain) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = grain;
      ctx.fillRect(dx, dy, dw, dh);
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();
}

/**
 * Draws a single photo slot with the active frame style (`borderless`, `matte`,
 * `polaroid`, `film35`).
 */
function drawFramedSlot(ctx, slot, photo, img, { frame, filter, wall, isFullBleed, frameCode, showContactLabel }) {
  const cx = slot.x + slot.w * 0.5;
  const cy = slot.y + slot.h * 0.5;
  const hw = slot.w * 0.5;
  const hh = slot.h * 0.5;

  ctx.save();
  ctx.translate(cx, cy);
  if (slot.rot) ctx.rotate(slot.rot);

  const effectiveFrame = isFullBleed ? 'borderless' : frame || 'matte';

  if (effectiveFrame === 'borderless') {
    const rad = isFullBleed ? 0 : slot.radius ?? 4;
    if (!isFullBleed) {
      ctx.save();
      ctx.shadowColor = wall.isDark ? 'rgba(0, 0, 0, 0.32)' : 'rgba(28, 24, 20, 0.07)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = wall.isDark ? '#1E1E22' : '#ECEAE4';
      roundRectPath(ctx, -hw, -hh, slot.w, slot.h, rad);
      ctx.fill();
      ctx.restore();
    }
    drawCoverPhoto(ctx, img, photo, -hw, -hh, slot.w, slot.h, rad, filter);
  } else if (effectiveFrame === 'matte') {
    const pad = Math.max(8, Math.min(18, Math.round(Math.min(slot.w, slot.h) * 0.032)));
    // Soft museum gallery shadow + archival off-white card
    ctx.save();
    ctx.shadowColor = wall.isDark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(28, 24, 20, 0.08)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = wall.isDark ? '#F3F1EC' : '#FAF9F6';
    roundRectPath(ctx, -hw, -hh, slot.w, slot.h, 3);
    ctx.fill();
    ctx.restore();

    // Subtle paper edge definition
    ctx.strokeStyle = wall.isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(30, 26, 22, 0.05)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, -hw + 0.5, -hh + 0.5, slot.w - 1, slot.h - 1, 3);
    ctx.stroke();

    const ix = -hw + pad;
    const iy = -hh + pad;
    const iw = Math.max(4, slot.w - pad * 2);
    const ih = Math.max(4, slot.h - pad * 2);
    drawCoverPhoto(ctx, img, photo, ix, iy, iw, ih, 2, filter);

    // Delicate matte bevel hairline
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.05)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
  } else if (effectiveFrame === 'polaroid') {
    const pad = Math.max(8, Math.min(20, Math.round(Math.min(slot.w, slot.h) * 0.038)));
    const chin = Math.max(22, Math.min(72, Math.round(slot.h * 0.13)));

    ctx.save();
    ctx.shadowColor = wall.isDark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(30, 24, 18, 0.10)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = '#FCFBF8';
    roundRectPath(ctx, -hw, -hh, slot.w, slot.h, 3);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(30, 26, 22, 0.06)';
    ctx.lineWidth = 1;
    roundRectPath(ctx, -hw + 0.5, -hh + 0.5, slot.w - 1, slot.h - 1, 3);
    ctx.stroke();

    const ix = -hw + pad;
    const iy = -hh + pad;
    const iw = Math.max(4, slot.w - pad * 2);
    const ih = Math.max(4, slot.h - pad - chin);
    drawCoverPhoto(ctx, img, photo, ix, iy, iw, ih, 2, filter);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);

    // Restrained index stamp on chin when tall enough
    if (chin >= 32 && slot.w >= 260) {
      ctx.fillStyle = 'rgba(110, 102, 92, 0.58)';
      ctx.font = `500 ${Math.min(16, Math.max(11, Math.round(chin * 0.28)))}px ${MONO_STACK}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(frameCode, hw - pad - 2, hh - chin * 0.46);
    }
  } else if (effectiveFrame === 'film35') {
    const borderX = Math.max(6, Math.min(12, Math.round(slot.w * 0.02)));
    const stripY = Math.max(16, Math.min(30, Math.round(slot.h * 0.055)));

    ctx.save();
    ctx.shadowColor = wall.isDark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(20, 18, 16, 0.14)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#151517';
    roundRectPath(ctx, -hw, -hh, slot.w, slot.h, 2);
    ctx.fill();
    ctx.restore();

    const ix = -hw + borderX;
    const iy = -hh + stripY;
    const iw = Math.max(4, slot.w - borderX * 2);
    const ih = Math.max(4, slot.h - stripY * 2);
    drawCoverPhoto(ctx, img, photo, ix, iy, iw, ih, 1, filter);

    // Subtle film rebate markings
    const labelSize = Math.max(10, Math.min(14, Math.round(stripY * 0.52)));
    ctx.font = `600 ${labelSize}px ${MONO_STACK}`;
    ctx.fillStyle = 'rgba(236, 179, 108, 0.85)';
    ctx.textBaseline = 'middle';

    // Top-left film code
    if (slot.w >= 210) {
      ctx.textAlign = 'left';
      ctx.fillText('KODAK 400', -hw + borderX + 2, -hh + stripY * 0.52);
    }
    // Bottom-right crisp frame index (01A..30A)
    ctx.textAlign = 'right';
    ctx.fillText(frameCode, hw - borderX - 2, hh - stripY * 0.48);

    // Subtle thin dark hairline inside edge
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
  }

  // Contact-sheet external frame number above cell when not already using film35 frame
  if (showContactLabel && effectiveFrame !== 'film35' && slot.label) {
    ctx.fillStyle = wall.muted;
    ctx.font = `500 15px ${MONO_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(slot.label, -hw + 2, -hh - 8);
  }

  ctx.restore();
}

/**
 * Draws a subtle bottom scrim on full-bleed covers so safe-zone typography is crisp.
 */
function drawFullBleedScrim(ctx) {
  ctx.save();
  const scrim = ctx.createLinearGradient(0, 1180, 0, CANVAS_H);
  scrim.addColorStop(0, 'rgba(14, 13, 12, 0)');
  scrim.addColorStop(0.45, 'rgba(14, 13, 12, 0.38)');
  scrim.addColorStop(1, 'rgba(14, 13, 12, 0.64)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 1180, CANVAS_W, CANVAS_H - 1180);
  ctx.restore();
}

function drawTrackedText(ctx, text, x, y, tracking = 0, align = 'left') {
  if (!text) return;
  if (!tracking) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);

  let curX = x;
  if (align === 'center') curX = x - totalW * 0.5;
  else if (align === 'right') curX = x - totalW;

  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], curX, y);
    curX += widths[i] + tracking;
  }
}

/**
 * Draws refined editorial typography strictly inside the IG Safe Zone,
 * never colliding with photo slots.
 */
function drawSlideTypography(ctx, state, slide, slideIdx, slots, { wall, isFullBleed }) {
  if (slide.showText === false) return;
  const typo = state.typo || 'editorial';
  if (typo === 'none') return;

  const meta = state.meta || {};
  const title = (meta.title || '').trim() || '今日記實';
  const subtitle = (meta.subtitle || '').trim();
  const date = (meta.date || '').trim();
  const totalSlides = Math.max(1, state.slides?.length || 1);
  const totalPhotos = state.photos?.length || slide.photoIds.length;
  const pageTag = `${String(slideIdx + 1).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;

  const ink = isFullBleed ? '#F6F4EF' : wall.ink;
  const muted = isFullBleed ? 'rgba(246, 244, 239, 0.78)' : wall.muted;
  const filmInk = isFullBleed
    ? '#F3C78E'
    : wall.isDark
      ? '#DFA86B'
      : '#856241';

  const kickerParts = [date, subtitle].filter(Boolean);
  const kicker = kickerParts.join('  ·  ').toUpperCase();

  ctx.save();
  ctx.textBaseline = 'alphabetic';

  if (slide.template === 'hero_cover' && slots.length === 1) {
    const baseY = isFullBleed ? 1510 : 1524;
    const subY = isFullBleed ? 1564 : 1574;
    const leftX = 84;
    const rightX = CANVAS_W - 84;

    if (typo === 'editorial') {
      // Serif title + tracked uppercase mono kicker
      ctx.fillStyle = ink;
      ctx.font = `500 54px ${SERIF_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(title, CANVAS_W * 0.5, baseY, 880);

      if (kicker) {
        ctx.fillStyle = muted;
        ctx.font = `500 20px ${MONO_STACK}`;
        drawTrackedText(ctx, kicker, CANVAS_W * 0.5, subY, 3.5, 'center');
      }
    } else if (typo === 'swiss') {
      // Hairline divider + clean left-aligned sans + right-aligned date/page
      ctx.strokeStyle = isFullBleed ? 'rgba(246,244,239,0.32)' : wall.isDark ? 'rgba(242,239,233,0.22)' : 'rgba(31,30,28,0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(leftX, baseY - 56);
      ctx.lineTo(rightX, baseY - 56);
      ctx.stroke();

      ctx.fillStyle = ink;
      ctx.font = `600 46px ${SANS_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText(title, leftX, baseY + 6, 620);

      ctx.fillStyle = muted;
      ctx.font = `500 20px ${SANS_STACK}`;
      ctx.textAlign = 'right';
      ctx.fillText(kicker || pageTag, rightX, baseY + 2, 280);

      if (totalSlides > 1) {
        ctx.fillStyle = muted;
        ctx.font = `500 18px ${MONO_STACK}`;
        ctx.textAlign = 'left';
        ctx.fillText(`${totalPhotos} FRAMES · ${pageTag}`, leftX, subY - 6);
      }
    } else if (typo === 'film') {
      const rollLabel = `${date || '2026.12.20'}  ·  ROLL ${String(slideIdx + 1).padStart(2, '0')}`;
      ctx.fillStyle = filmInk;
      ctx.font = `600 24px ${MONO_STACK}`;
      drawTrackedText(ctx, rollLabel.toUpperCase(), leftX, baseY - 10, 2.2, 'left');

      ctx.fillStyle = ink;
      ctx.font = `500 38px ${MONO_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText(title, leftX, subY - 8, 860);
    }

    ctx.restore();
    return;
  }

  if (slide.template === 'single_wall') {
    // Compact editorial header sitting cleanly above the single_wall grid (y: 256..318)
    const y = 294;
    if (typo === 'editorial') {
      ctx.fillStyle = ink;
      ctx.font = `500 38px ${SERIF_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText(title, SAFE_ZONE.x, y, 560);

      ctx.fillStyle = muted;
      ctx.font = `500 18px ${MONO_STACK}`;
      drawTrackedText(ctx, kicker || `${totalPhotos} FRAMES`, SAFE_ZONE.x + SAFE_ZONE.w, y - 4, 2, 'right');
    } else if (typo === 'swiss') {
      ctx.fillStyle = ink;
      ctx.font = `600 34px ${SANS_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText(title, SAFE_ZONE.x, y - 2, 560);

      ctx.fillStyle = muted;
      ctx.font = `500 18px ${SANS_STACK}`;
      ctx.textAlign = 'right';
      ctx.fillText(kicker || `${totalPhotos} FRAMES`, SAFE_ZONE.x + SAFE_ZONE.w, y - 4, 340);

      ctx.strokeStyle = wall.isDark ? 'rgba(242,239,233,0.18)' : 'rgba(31,30,28,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(SAFE_ZONE.x, y + 18);
      ctx.lineTo(SAFE_ZONE.x + SAFE_ZONE.w, y + 18);
      ctx.stroke();
    } else if (typo === 'film') {
      ctx.fillStyle = filmInk;
      ctx.font = `600 20px ${MONO_STACK}`;
      drawTrackedText(ctx, `${date || 'STORY'} · ${totalPhotos} FRAMES`, SAFE_ZONE.x, y - 4, 2, 'left');

      ctx.fillStyle = muted;
      ctx.font = `500 18px ${MONO_STACK}`;
      ctx.textAlign = 'right';
      ctx.fillText(title, SAFE_ZONE.x + SAFE_ZONE.w, y - 4, 420);
    }

    ctx.restore();
    return;
  }

  // Middle & Closing Slides: subtle non-colliding editorial header (y: 268) & footer (y: 1592)
  const topY = 266;
  const headerLeft = subtitle ? `${title} · ${subtitle}` : title;

  if (typo === 'editorial') {
    ctx.fillStyle = muted;
    ctx.font = `500 18px ${MONO_STACK}`;
    drawTrackedText(ctx, headerLeft.toUpperCase(), SAFE_ZONE.x, topY, 1.8, 'left');
    drawTrackedText(ctx, pageTag, SAFE_ZONE.x + SAFE_ZONE.w, topY, 1.8, 'right');
  } else if (typo === 'swiss') {
    ctx.fillStyle = muted;
    ctx.font = `500 18px ${SANS_STACK}`;
    ctx.textAlign = 'left';
    ctx.fillText(headerLeft, SAFE_ZONE.x, topY, 640);
    ctx.textAlign = 'right';
    ctx.fillText(pageTag, SAFE_ZONE.x + SAFE_ZONE.w, topY);
  } else if (typo === 'film') {
    ctx.fillStyle = filmInk;
    ctx.font = `600 18px ${MONO_STACK}`;
    drawTrackedText(ctx, `${date || 'ROLL'} · #${String(slideIdx + 1).padStart(2, '0')}`, SAFE_ZONE.x, topY, 1.8, 'left');
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText(pageTag, SAFE_ZONE.x + SAFE_ZONE.w, topY);
  }

  // Editorial Duo negative-space micro-caption (variants 0 & 1 with 2 photos)
  if (slide.template === 'editorial_duo' && slots.length === 2 && (slide.variant % 3) !== 2) {
    const isMirrored = (slide.variant % 3) === 1;
    const capX = isMirrored ? SAFE_ZONE.x : SAFE_ZONE.x + SAFE_ZONE.w;
    const align = isMirrored ? 'left' : 'right';

    ctx.fillStyle = ink;
    ctx.font = typo === 'editorial' ? `500 28px ${SERIF_STACK}` : typo === 'film' ? `500 22px ${MONO_STACK}` : `600 26px ${SANS_STACK}`;
    ctx.textAlign = align;
    ctx.fillText(title, capX, 344, 260);

    if (date || subtitle) {
      ctx.fillStyle = muted;
      ctx.font = `500 17px ${MONO_STACK}`;
      ctx.fillText(date || subtitle, capX, 382, 260);
    }
  }

  // Bottom editorial footer (strictly below max slot bottom)
  const maxSlotBottom = slots.reduce((m, s) => Math.max(m, s.y + s.h), 0);
  if (maxSlotBottom <= 1565) {
    const footY = 1594;
    if (slide.template === 'mosaic_wrap') {
      const closingText = `END OF DAY  ·  ${totalPhotos} FRAMES`;
      ctx.fillStyle = typo === 'film' ? filmInk : muted;
      ctx.font = `500 18px ${MONO_STACK}`;
      drawTrackedText(ctx, closingText, SAFE_ZONE.x, footY, 2.2, 'left');
      if (date) {
        ctx.fillStyle = muted;
        drawTrackedText(ctx, date, SAFE_ZONE.x + SAFE_ZONE.w, footY, 1.8, 'right');
      }
    } else if (date) {
      ctx.fillStyle = typo === 'film' ? filmInk : muted;
      ctx.font = `500 17px ${MONO_STACK}`;
      drawTrackedText(ctx, kicker || date, CANVAS_W * 0.5, footY, 2.2, 'center');
    }
  }

  ctx.restore();
}

/**
 * Draws preview-only interactive overlays: IG Safe-Zone guides, selected slot ring,
 * and tap-to-swap source ring + badge.
 */
function drawPreviewOverlays(ctx, state, slideIdx, slots) {
  ctx.save();

  // 1. IG Story Safe-Zone Guides
  if (state.showSafeZone) {
    ctx.fillStyle = 'rgba(18, 18, 22, 0.28)';
    ctx.fillRect(0, 0, CANVAS_W, SAFE_ZONE.y);
    ctx.fillRect(0, SAFE_ZONE.y + SAFE_ZONE.h, CANVAS_W, CANVAS_H - (SAFE_ZONE.y + SAFE_ZONE.h));

    ctx.strokeStyle = 'rgba(217, 138, 108, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 10]);

    ctx.beginPath();
    ctx.moveTo(0, SAFE_ZONE.y);
    ctx.lineTo(CANVAS_W, SAFE_ZONE.y);
    ctx.moveTo(0, SAFE_ZONE.y + SAFE_ZONE.h);
    ctx.lineTo(CANVAS_W, SAFE_ZONE.y + SAFE_ZONE.h);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(217, 138, 108, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(SAFE_ZONE.x, SAFE_ZONE.y);
    ctx.lineTo(SAFE_ZONE.x, SAFE_ZONE.y + SAFE_ZONE.h);
    ctx.moveTo(SAFE_ZONE.x + SAFE_ZONE.w, SAFE_ZONE.y);
    ctx.lineTo(SAFE_ZONE.x + SAFE_ZONE.w, SAFE_ZONE.y + SAFE_ZONE.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small readable labels inside unsafe zones
    const drawGuidePill = (label, y) => {
      ctx.font = `600 22px ${SANS_STACK}`;
      const tw = ctx.measureText(label).width;
      const pw = tw + 36;
      const ph = 42;
      const px = (CANVAS_W - pw) * 0.5;
      ctx.fillStyle = 'rgba(18, 18, 22, 0.72)';
      roundRectPath(ctx, px, y - ph * 0.5, pw, ph, 21);
      ctx.fill();
      ctx.fillStyle = '#F4F1EC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, CANVAS_W * 0.5, y + 1);
    };

    drawGuidePill('IG 頂部介面區（帳號與進度條）', 125);
    drawGuidePill('IG 底部介面區（回覆與分享列）', 1770);
  }

  // 2. Selected Slot Ring
  const sel = state.selected;
  if (sel && sel.slideIdx === slideIdx) {
    const target = slots.find((s) => s.slotIdx === sel.slotIdx || s.photoId === sel.photoId);
    if (target) {
      ctx.save();
      ctx.translate(target.x + target.w * 0.5, target.y + target.h * 0.5);
      if (target.rot) ctx.rotate(target.rot);

      ctx.strokeStyle = '#D98A6C';
      ctx.lineWidth = 6;
      ctx.shadowColor = 'rgba(217, 138, 108, 0.45)';
      ctx.shadowBlur = 14;
      roundRectPath(ctx, -target.w * 0.5 - 3, -target.h * 0.5 - 3, target.w + 6, target.h + 6, (target.radius || 4) + 3);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 3. Swap Source Dashed Ring + Unmistakable Badge
  const swap = state.swapSource;
  if (swap && swap.slideIdx === slideIdx) {
    const target = slots.find((s) => s.slotIdx === swap.slotIdx || s.photoId === swap.photoId);
    if (target) {
      ctx.save();
      ctx.translate(target.x + target.w * 0.5, target.y + target.h * 0.5);
      if (target.rot) ctx.rotate(target.rot);

      ctx.strokeStyle = '#F2B880';
      ctx.lineWidth = 7;
      ctx.setLineDash([18, 12]);
      roundRectPath(ctx, -target.w * 0.5 - 4, -target.h * 0.5 - 4, target.w + 8, target.h + 8, (target.radius || 4) + 4);
      ctx.stroke();
      ctx.setLineDash([]);

      // Badge pill in top-left of the swap source slot
      const badgeText = '互換來源';
      ctx.font = `700 24px ${SANS_STACK}`;
      const tw = ctx.measureText(badgeText).width;
      const bw = tw + 34;
      const bh = 46;
      const bx = -target.w * 0.5 + 14;
      const by = -target.h * 0.5 + 14;

      ctx.fillStyle = '#D98A6C';
      roundRectPath(ctx, bx, by, bw, bh, 23);
      ctx.fill();

      ctx.fillStyle = '#121214';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + bw * 0.5, by + bh * 0.5 + 1);
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Renders slide `slideIdx` of `state` onto `canvas`.
 */
export function renderSlideToCanvas(canvas, state, slideIdx, options = {}) {
  if (!canvas || !state) return;

  const {
    scale = 1,
    isPreview = true,
    isInteracting = false,
    imageOverrides = null,
    showOverlays = true,
  } = options;

  const targetW = Math.max(1, Math.round(CANVAS_W * scale));
  const targetH = Math.max(1, Math.round(CANVAS_H * scale));

  // Avoid reallocating the backing store unless dimensions actually changed
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = isInteracting ? 'medium' : 'high';

  const wall = getWallById(state.wall);
  drawWallBackground(ctx, CANVAS_W, CANVAS_H, wall.id);

  const slide = state.slides?.[slideIdx];
  if (!slide) {
    ctx.restore();
    return;
  }

  const photos = state.photos || [];
  const photosById = new Map();
  const photoIndexById = new Map();
  for (let i = 0; i < photos.length; i++) {
    photosById.set(photos[i].id, photos[i]);
    photoIndexById.set(photos[i].id, i);
  }

  const slots = computeSlideSlots(slide, photosById);
  const isFullBleed = slide.template === 'hero_cover' && slots.length === 1 && (slide.variant % 2) === 1;
  const showContactLabel = slide.template === 'contact_sheet';

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const photo = photosById.get(slot.photoId);
    const img =
      (imageOverrides && imageOverrides.get(slot.photoId)) ||
      photo?.proxy ||
      photo?.img ||
      null;

    const globalIdx = photoIndexById.has(slot.photoId) ? photoIndexById.get(slot.photoId) : i;
    const frameCode = slot.label || `${String(globalIdx + 1).padStart(2, '0')}A`;

    drawFramedSlot(ctx, slot, photo, img, {
      frame: state.frame || 'matte',
      filter: state.filter || 'original',
      wall,
      isFullBleed,
      frameCode,
      showContactLabel,
    });
  }

  if (isFullBleed && slide.showText !== false && state.typo !== 'none') {
    drawFullBleedScrim(ctx);
  }

  drawSlideTypography(ctx, state, slide, slideIdx, slots, { wall, isFullBleed });

  if (isPreview && showOverlays) {
    drawPreviewOverlays(ctx, state, slideIdx, slots);
  }

  ctx.restore();
}
