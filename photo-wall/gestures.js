// Stage pointer/touch gesture controller (tap-to-select/swap, swipe slides, gentle pan inside zoomed/cropped slot)
import { CANVAS_W, CANVAS_H, hitTestSlot } from './layouts.js';

const TAP_SLOP_PX = 10;
const SWIPE_MIN_PX = 46;
const FLICK_MIN_PX = 24;
const FLICK_MAX_MS = 260;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Attach unified pointer gestures to the live 9:16 stage canvas.
 * Never moves or resizes photo frames; only taps slots, swipes slides, or pans crop inside a selected photo.
 */
export function attachStageGestures(canvas, callbacks) {
  const {
    getState,
    getSlots,
    onTap,
    onSwipeSlide,
    onPanChange,
    onSwipePreview,
  } = callbacks;

  let active = null;

  function clientToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0, rect };
    return {
      x: ((clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((clientY - rect.top) / rect.height) * CANVAS_H,
      rect,
    };
  }

  function onPointerDown(e) {
    if (e.button != null && e.button !== 0) return;
    if (active) return;

    const state = getState();
    const slots = getSlots();
    const pt = clientToCanvas(e.clientX, e.clientY);
    const hit = hitTestSlot(slots, pt.x, pt.y);

    let panPhoto = null;
    if (hit && state.selected && !state.swapSource && state.selected.photoId === hit.photoId) {
      const photo = state.photos.find((p) => p.id === hit.photoId);
      if (photo && ((photo.scale ?? 1) > 1.01 || photo.focus === 'zoom' || photo.focus === 'top' || photo.focus === 'bottom')) {
        panPhoto = photo;
      }
    }

    active = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      rect: pt.rect,
      canvasX: pt.x,
      canvasY: pt.y,
      hit,
      panPhoto,
      startPanX: panPhoto ? (panPhoto.panX ?? 0) : 0,
      startPanY: panPhoto ? (panPhoto.panY ?? 0) : 0,
      lastPanX: panPhoto ? (panPhoto.panX ?? 0) : 0,
      lastPanY: panPhoto ? (panPhoto.panY ?? 0) : 0,
      mode: 'pending', // 'pending' | 'pan' | 'swipe'
    };

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture support
    }
  }

  function onPointerMove(e) {
    if (!active || e.pointerId !== active.pointerId) return;

    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;
    const dist = Math.hypot(dx, dy);

    if (active.mode === 'pending') {
      if (dist < TAP_SLOP_PX) return;

      if (active.panPhoto) {
        active.mode = 'pan';
      } else {
        const state = getState();
        if (Math.abs(dx) > Math.abs(dy) * 1.05 && state.slides.length > 1) {
          active.mode = 'swipe';
        } else {
          // Vertical scroll-like drag on stage — ignore
          active.mode = 'ignore';
          return;
        }
      }
    }

    if (active.mode === 'pan' && active.panPhoto && active.hit) {
      const slotWpx = (active.hit.w / CANVAS_W) * (active.rect.width || 300);
      const slotHpx = (active.hit.h / CANVAS_H) * (active.rect.height || 533);
      const scaleX = Math.max(80, slotWpx * 0.55);
      const scaleY = Math.max(80, slotHpx * 0.55);
      const nextPanX = clamp(active.startPanX + dx / scaleX, -1, 1);
      const nextPanY = clamp(active.startPanY + dy / scaleY, -1, 1);
      active.lastPanX = nextPanX;
      active.lastPanY = nextPanY;
      onPanChange?.(active.panPhoto.id, nextPanX, nextPanY, true);
    } else if (active.mode === 'swipe') {
      const damped = clamp(dx * 0.34, -84, 84);
      onSwipePreview?.(damped, true);
    }
  }

  function finishPointer(e, cancelled) {
    if (!active || e.pointerId !== active.pointerId) return;
    const cur = active;
    active = null;

    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (cur.mode === 'pan' && cur.panPhoto) {
      onPanChange?.(cur.panPhoto.id, cur.lastPanX, cur.lastPanY, false);
      return;
    }

    if (cur.mode === 'swipe') {
      onSwipePreview?.(0, false);
      if (cancelled) return;
      const dx = e.clientX - cur.startX;
      const dt = performance.now() - cur.startTime;
      if (Math.abs(dx) >= SWIPE_MIN_PX || (Math.abs(dx) >= FLICK_MIN_PX && dt <= FLICK_MAX_MS)) {
        onSwipeSlide?.(dx < 0 ? 1 : -1);
      }
      return;
    }

    if (cur.mode === 'pending' && !cancelled) {
      onTap?.(cur.hit, cur.canvasX, cur.canvasY);
    }
  }

  function onPointerUp(e) {
    finishPointer(e, false);
  }

  function onPointerCancel(e) {
    finishPointer(e, true);
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);

  return function detach() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
  };
}
