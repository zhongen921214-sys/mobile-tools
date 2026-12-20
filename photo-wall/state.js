/**
 * photo-wall/state.js
 * Central reactive store for PhotoWall Story Studio.
 * Manages photos, auto-paginated slides, cross-slide swap, undo stack, and safe resource cleanup.
 */

import { planSlides, TEMPLATES } from './layouts.js';
import { disposePhoto } from './media.js';

const MAX_UNDO = 25;
const FOCUS_CYCLE = ['center', 'top', 'bottom', 'zoom'];
const ALLOWED_STYLE_KEYS = new Set(['wall', 'frame', 'filter', 'typo', 'showSafeZone']);

function formatDateYMD(ts) {
  const d = new Date(Number.isFinite(ts) ? ts : Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}.${m}.${day}`;
}

function sortPhotos(photos, sortBy) {
  const copy = photos.slice();
  if (sortBy === 'upload') {
    copy.sort((a, b) => (a.uploadIndex ?? 0) - (b.uploadIndex ?? 0));
  } else {
    copy.sort(
      (a, b) =>
        (a.ts ?? 0) - (b.ts ?? 0) ||
        (a.uploadIndex ?? 0) - (b.uploadIndex ?? 0)
    );
  }
  return copy;
}

function cloneSlides(slides) {
  return slides.map((s) => ({
    ...s,
    photoIds: Array.isArray(s.photoIds) ? s.photoIds.slice() : [],
  }));
}

function clonePhotos(photos) {
  return photos.map((p) => ({ ...p }));
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function createInitialState() {
  return {
    mode: 'deck', // 'deck' | 'wall'
    sortBy: 'exif', // 'exif' | 'upload'
    seed: 0,
    photos: [],
    slides: [],
    activeSlide: 0,
    wall: 'alabaster',
    frame: 'matte',
    filter: 'original',
    typo: 'editorial',
    meta: {
      title: '今日記實',
      subtitle: 'TAIPEI',
      date: '',
    },
    showSafeZone: false,
    selected: null, // { slideIdx, slotIdx, photoId } | null
    swapSource: null, // { slideIdx, slotIdx, photoId } | null
    importing: null, // { active: boolean, done: number, total: number } | null
    undoStack: [],
  };
}

export function createStore() {
  let state = createInitialState();
  const listeners = new Set();
  let uploadSeq = 0;

  function notify() {
    for (const fn of listeners) {
      try {
        fn(state);
      } catch (err) {
        console.error('[PhotoWall state] subscriber error:', err);
      }
    }
  }

  function getState() {
    return state;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function setState(updater) {
    const next = typeof updater === 'function' ? updater(state) : updater;
    if (!next || next === state) return;
    state = { ...state, ...next };
    notify();
  }

  function makeSnapshot(s) {
    return {
      mode: s.mode,
      sortBy: s.sortBy,
      seed: s.seed,
      photos: clonePhotos(s.photos),
      slides: cloneSlides(s.slides),
      activeSlide: s.activeSlide,
      wall: s.wall,
      frame: s.frame,
      filter: s.filter,
      typo: s.typo,
      meta: { ...s.meta },
    };
  }

  function disposeOrphanedPhotos(candidates) {
    if (!candidates || candidates.length === 0) return;
    const liveIds = new Set(state.photos.map((p) => p.id));
    for (const snap of state.undoStack) {
      for (const p of snap.photos) {
        liveIds.add(p.id);
      }
    }
    for (const p of candidates) {
      if (p && !liveIds.has(p.id)) {
        disposePhoto(p);
      }
    }
  }

  function pushUndo() {
    const snap = makeSnapshot(state);
    const nextStack = state.undoStack.concat(snap);
    let evicted = null;
    if (nextStack.length > MAX_UNDO) {
      evicted = nextStack.shift();
    }
    state = { ...state, undoStack: nextStack };
    if (evicted) {
      disposeOrphanedPhotos(evicted.photos);
    }
  }

  function canUndo() {
    return state.undoStack.length > 0;
  }

  function undo() {
    if (state.undoStack.length === 0) return false;
    const nextStack = state.undoStack.slice(0, -1);
    const snap = state.undoStack[state.undoStack.length - 1];
    const prevPhotos = state.photos;

    state = {
      ...state,
      mode: snap.mode,
      sortBy: snap.sortBy,
      seed: snap.seed,
      photos: clonePhotos(snap.photos),
      slides: cloneSlides(snap.slides),
      activeSlide: clamp(snap.activeSlide, 0, Math.max(0, snap.slides.length - 1)),
      wall: snap.wall,
      frame: snap.frame,
      filter: snap.filter,
      typo: snap.typo,
      meta: { ...snap.meta },
      selected: null,
      swapSource: null,
      undoStack: nextStack,
    };

    disposeOrphanedPhotos(prevPhotos);
    notify();
    return true;
  }

  function addPhotos(items) {
    const incoming = Array.isArray(items) ? items : items ? [items] : [];
    if (incoming.length === 0) return;

    const existingIds = new Set(state.photos.map((p) => p.id));
    const added = [];
    for (const raw of incoming) {
      if (!raw || !raw.id || existingIds.has(raw.id)) continue;
      existingIds.add(raw.id);
      uploadSeq += 1;
      added.push({
        focus: 'center',
        panX: 0,
        panY: 0,
        scale: 1,
        demoSeed: null,
        ...raw,
        uploadIndex: uploadSeq,
      });
    }
    if (added.length === 0) return;

    const merged = sortPhotos(state.photos.concat(added), state.sortBy);
    const nextMeta =
      !state.meta.date && merged.length > 0
        ? { ...state.meta, date: formatDateYMD(merged[0].ts) }
        : state.meta;

    const nextSlides = planSlides(merged, state.mode, state.seed);
    const nextActive = clamp(state.activeSlide, 0, Math.max(0, nextSlides.length - 1));

    state = {
      ...state,
      photos: merged,
      slides: nextSlides,
      activeSlide: nextActive,
      meta: nextMeta,
    };
    notify();
  }

  function removePhoto(photoId) {
    if (!photoId) return;
    const idx = state.photos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;

    pushUndo();

    const nextPhotos = state.photos.filter((p) => p.id !== photoId);
    let nextSlides;
    if (nextPhotos.length === 0) {
      nextSlides = [];
    } else {
      nextSlides = state.slides
        .map((s) => ({
          ...s,
          photoIds: s.photoIds.filter((id) => id !== photoId),
        }))
        .filter((s) => s.photoIds.length > 0);
      if (nextSlides.length === 0) {
        nextSlides = planSlides(nextPhotos, state.mode, state.seed);
      }
    }

    const nextActive = clamp(state.activeSlide, 0, Math.max(0, nextSlides.length - 1));

    state = {
      ...state,
      photos: nextPhotos,
      slides: nextSlides,
      activeSlide: nextActive,
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function resolveSlotLoc(slides, ref) {
    if (!ref) return null;
    if (
      Number.isInteger(ref.slideIdx) &&
      Number.isInteger(ref.slotIdx) &&
      slides[ref.slideIdx] &&
      slides[ref.slideIdx].photoIds[ref.slotIdx] != null
    ) {
      if (!ref.photoId || slides[ref.slideIdx].photoIds[ref.slotIdx] === ref.photoId) {
        return { slideIdx: ref.slideIdx, slotIdx: ref.slotIdx };
      }
    }
    if (ref.photoId) {
      for (let si = 0; si < slides.length; si++) {
        const idx = slides[si].photoIds.indexOf(ref.photoId);
        if (idx !== -1) return { slideIdx: si, slotIdx: idx };
      }
    }
    return null;
  }

  function swapPhotos(src, dst) {
    const locA = resolveSlotLoc(state.slides, src);
    const locB = resolveSlotLoc(state.slides, dst);
    if (!locA || !locB) {
      if (state.swapSource) {
        state = { ...state, swapSource: null };
        notify();
      }
      return;
    }
    if (locA.slideIdx === locB.slideIdx && locA.slotIdx === locB.slotIdx) {
      state = { ...state, swapSource: null };
      notify();
      return;
    }

    pushUndo();

    const nextSlides = cloneSlides(state.slides);
    const idA = nextSlides[locA.slideIdx].photoIds[locA.slotIdx];
    const idB = nextSlides[locB.slideIdx].photoIds[locB.slotIdx];
    nextSlides[locA.slideIdx].photoIds[locA.slotIdx] = idB;
    nextSlides[locB.slideIdx].photoIds[locB.slotIdx] = idA;

    state = {
      ...state,
      slides: nextSlides,
      swapSource: null,
      selected: null,
    };
    notify();
  }

  function promoteToCover(photoId) {
    if (!photoId || state.slides.length === 0) return;
    const loc = resolveSlotLoc(state.slides, { photoId });
    if (!loc) return;

    if (loc.slideIdx === 0 && loc.slotIdx === 0) {
      state = {
        ...state,
        activeSlide: 0,
        selected: null,
        swapSource: null,
      };
      notify();
      return;
    }

    pushUndo();

    const nextSlides = cloneSlides(state.slides);
    const prevCoverId = nextSlides[0].photoIds[0];
    nextSlides[0].photoIds[0] = photoId;
    if (prevCoverId != null) {
      nextSlides[loc.slideIdx].photoIds[loc.slotIdx] = prevCoverId;
    }

    state = {
      ...state,
      slides: nextSlides,
      activeSlide: 0,
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function cycleFocus(photoId) {
    if (!photoId) return;
    const idx = state.photos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;

    const prev = state.photos[idx];
    const curIdx = FOCUS_CYCLE.indexOf(prev.focus || 'center');
    const nextFocus = FOCUS_CYCLE[(curIdx + 1) % FOCUS_CYCLE.length];
    const nextScale = nextFocus === 'zoom' ? 1.18 : 1;

    const nextPhotos = state.photos.slice();
    nextPhotos[idx] = {
      ...prev,
      focus: nextFocus,
      panX: 0,
      panY: 0,
      scale: nextScale,
    };

    state = { ...state, photos: nextPhotos };
    notify();
  }

  function setPhotoPanZoom(photoId, panX, panY, scale) {
    if (!photoId) return;
    const idx = state.photos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;

    const prev = state.photos[idx];
    const nextScale = Number.isFinite(scale) ? clamp(scale, 1, 2.5) : prev.scale ?? 1;
    const nextPanX = Number.isFinite(panX) ? clamp(panX, -1, 1) : prev.panX ?? 0;
    const nextPanY = Number.isFinite(panY) ? clamp(panY, -1, 1) : prev.panY ?? 0;

    if (
      prev.panX === nextPanX &&
      prev.panY === nextPanY &&
      prev.scale === nextScale
    ) {
      return;
    }

    const nextPhotos = state.photos.slice();
    nextPhotos[idx] = {
      ...prev,
      panX: nextPanX,
      panY: nextPanY,
      scale: nextScale,
    };

    state = { ...state, photos: nextPhotos };
    notify();
  }

  function setMode(mode) {
    if (mode !== 'deck' && mode !== 'wall') return;
    if (state.mode === mode) return;

    pushUndo();
    const nextSlides = planSlides(state.photos, mode, state.seed);
    state = {
      ...state,
      mode,
      slides: nextSlides,
      activeSlide: 0,
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function setSortBy(sortBy) {
    if (sortBy !== 'exif' && sortBy !== 'upload') return;
    if (state.sortBy === sortBy) return;

    pushUndo();
    const sorted = sortPhotos(state.photos, sortBy);
    const nextSlides = planSlides(sorted, state.mode, state.seed);
    state = {
      ...state,
      sortBy,
      photos: sorted,
      slides: nextSlides,
      activeSlide: 0,
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function shuffleDeck() {
    if (state.photos.length === 0) return;

    pushUndo();
    const nextSeed = state.seed + 1;
    const nextSlides = planSlides(state.photos, state.mode, nextSeed);
    state = {
      ...state,
      seed: nextSeed,
      slides: nextSlides,
      activeSlide: clamp(state.activeSlide, 0, Math.max(0, nextSlides.length - 1)),
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function getDeckTemplateIds() {
    const ids = (Array.isArray(TEMPLATES) ? TEMPLATES : [])
      .map((t) => (typeof t === 'string' ? t : t?.id))
      .filter((id) => id && id !== 'single_wall');
    return ids.length > 0
      ? ids
      : ['hero_cover', 'editorial_duo', 'feature_details', 'polaroid_pair', 'contact_sheet', 'mosaic_wrap'];
  }

  function cycleSlideTemplate(slideIdx) {
    const si = Number.isInteger(slideIdx) ? slideIdx : state.activeSlide;
    if (!state.slides[si]) return;

    pushUndo();
    const nextSlides = cloneSlides(state.slides);
    const slide = nextSlides[si];

    if (state.mode === 'wall' || slide.template === 'single_wall') {
      slide.variant = ((slide.variant ?? 0) + 1) % 3;
    } else {
      const ids = getDeckTemplateIds();
      const curIdx = ids.indexOf(slide.template);
      slide.template = ids[(curIdx + 1) % ids.length];
      slide.variant = 0;
    }

    state = {
      ...state,
      slides: nextSlides,
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function setSlideTemplate(slideIdx, template) {
    const si = Number.isInteger(slideIdx) ? slideIdx : state.activeSlide;
    if (!state.slides[si] || !template) return;

    pushUndo();
    const nextSlides = cloneSlides(state.slides);
    const slide = nextSlides[si];
    if (slide.template === template) {
      slide.variant = ((slide.variant ?? 0) + 1) % 3;
    } else {
      slide.template = template;
      slide.variant = 0;
    }

    state = {
      ...state,
      slides: nextSlides,
      selected: null,
      swapSource: null,
    };
    notify();
  }

  function setActiveSlide(idx) {
    if (state.slides.length === 0) return;
    const clamped = clamp(Math.floor(idx), 0, state.slides.length - 1);
    if (clamped === state.activeSlide && state.selected === null) return;
    // Preserve swapSource across slide switches so cross-slide Tap-to-Swap works seamlessly
    state = {
      ...state,
      activeSlide: clamped,
      selected: null,
    };
    notify();
  }

  function toggleSlideText(slideIdx) {
    const si = Number.isInteger(slideIdx) ? slideIdx : state.activeSlide;
    if (!state.slides[si]) return;

    const nextSlides = cloneSlides(state.slides);
    const cur = nextSlides[si].showText !== false;
    nextSlides[si].showText = !cur;

    state = { ...state, slides: nextSlides };
    notify();
  }

  function updateMeta(partial) {
    if (!partial || typeof partial !== 'object') return;
    state = {
      ...state,
      meta: { ...state.meta, ...partial },
    };
    notify();
  }

  function setStyle(partial) {
    if (!partial || typeof partial !== 'object') return;
    const patch = {};
    let changed = false;
    for (const [k, v] of Object.entries(partial)) {
      if (ALLOWED_STYLE_KEYS.has(k) && state[k] !== v) {
        patch[k] = v;
        changed = true;
      }
    }
    if (!changed) return;
    state = { ...state, ...patch };
    notify();
  }

  function setSelected(sel) {
    state = { ...state, selected: sel || null };
    notify();
  }

  function setSwapSource(src) {
    state = { ...state, swapSource: src || null };
    notify();
  }

  function setImporting(info) {
    state = { ...state, importing: info || null };
    notify();
  }

  function clearAll() {
    const allPhotos = new Map();
    for (const p of state.photos) allPhotos.set(p.id, p);
    for (const snap of state.undoStack) {
      for (const p of snap.photos) allPhotos.set(p.id, p);
    }
    for (const p of allPhotos.values()) {
      disposePhoto(p);
    }

    uploadSeq = 0;
    state = {
      ...state,
      photos: [],
      slides: [],
      activeSlide: 0,
      seed: 0,
      meta: { ...state.meta, date: '' },
      selected: null,
      swapSource: null,
      importing: null,
      undoStack: [],
    };
    notify();
  }

  return {
    getState,
    subscribe,
    setState,
    pushUndo,
    undo,
    canUndo,
    addPhotos,
    removePhoto,
    swapPhotos,
    promoteToCover,
    cycleFocus,
    setPhotoPanZoom,
    setMode,
    setSortBy,
    shuffleDeck,
    cycleSlideTemplate,
    setSlideTemplate,
    setActiveSlide,
    toggleSlideText,
    updateMeta,
    setStyle,
    setSelected,
    setSwapSource,
    setImporting,
    clearAll,
  };
}
