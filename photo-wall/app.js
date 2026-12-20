// PhotoWall Story Deck Studio — Main UI Controller
import { createStore } from './state.js';
import { importFilesStreaming, createDemoPhotos } from './media.js';
import {
  exportSlideBlob,
  exportAllSlides,
  buildStoreZip,
  canWebShareFiles,
  shareFiles,
  downloadBlob,
} from './export.js';
import { WALLS, FRAMES, FILTERS, TYPOS } from './themes.js';
import { TEMPLATES, computeSlideSlots } from './layouts.js';
import { renderSlideToCanvas } from './renderer.js';
import { attachStageGestures } from './gestures.js';

const FOCUS_LABELS = {
  center: '焦點·置中',
  top: '焦點·偏上',
  bottom: '焦點·偏下',
  zoom: '焦點·拉近',
};

const TYPO_SAMPLES = {
  editorial: 'Serif · DEC 20',
  swiss: 'Sans · 極簡線條',
  film: '2026.12.20 · ROLL 04',
  none: '純淨畫面無字',
};

const $ = (id) => document.getElementById(id);

const els = {
  fileInput: $('fileInput'),
  landingView: $('landingView'),
  studioView: $('studioView'),
  btnPickPhotos: $('btnPickPhotos'),
  btnTryDemo: $('btnTryDemo'),

  // Top bar & swap banner
  btnAddMore: $('btnAddMore'),
  btnModeDeck: $('btnModeDeck'),
  btnModeWall: $('btnModeWall'),
  btnUndo: $('btnUndo'),
  btnTopExport: $('btnTopExport'),
  swapBanner: $('swapBanner'),
  btnCancelSwap: $('btnCancelSwap'),

  // Stage
  stageFrame: $('stageFrame'),
  stageCanvas: $('stageCanvas'),
  slideBadge: $('slideBadge'),
  btnSafeZone: $('btnSafeZone'),
  importPill: $('importPill'),
  importPillText: $('importPillText'),
  btnPrevSlide: $('btnPrevSlide'),
  btnNextSlide: $('btnNextSlide'),

  // Photo action bar
  photoActionBar: $('photoActionBar'),
  btnPhotoSwap: $('btnPhotoSwap'),
  btnPhotoFocus: $('btnPhotoFocus'),
  photoFocusLabel: $('photoFocusLabel'),
  btnPhotoCover: $('btnPhotoCover'),
  btnPhotoRemove: $('btnPhotoRemove'),
  btnPhotoDone: $('btnPhotoDone'),

  // Filmstrip & dock
  filmstripWrap: $('filmstripWrap'),
  filmstrip: $('filmstrip'),
  dockBtns: Array.from(document.querySelectorAll('.dock-btn')),

  // Sheets
  sheetBackdrop: $('sheetBackdrop'),
  sheets: {
    layout: $('sheet-layout'),
    style: $('sheet-style'),
    text: $('sheet-text'),
    export: $('sheet-export'),
  },

  // Layout sheet
  btnShuffleDeck: $('btnShuffleDeck'),
  templateGrid: $('templateGrid'),
  btnSortExif: $('btnSortExif'),
  btnSortUpload: $('btnSortUpload'),
  btnClearAll: $('btnClearAll'),

  // Style sheet
  wallGrid: $('wallGrid'),
  framePills: $('framePills'),
  filterPills: $('filterPills'),

  // Text sheet
  btnToggleSlideText: $('btnToggleSlideText'),
  inputTitle: $('inputTitle'),
  inputSubtitle: $('inputSubtitle'),
  inputDate: $('inputDate'),
  typoGrid: $('typoGrid'),

  // Export sheet
  exportSummaryTitle: $('exportSummaryTitle'),
  btnFmtJpg: $('btnFmtJpg'),
  btnFmtPng: $('btnFmtPng'),
  exportProgress: $('exportProgress'),
  exportProgressBar: $('exportProgressBar'),
  exportProgressText: $('exportProgressText'),
  btnExportAll: $('btnExportAll'),
  btnExportCurrent: $('btnExportCurrent'),
  perSlideSection: $('perSlideSection'),
  perSlideGrid: $('perSlideGrid'),

  // Toast
  toast: $('toast'),
  toastText: $('toastText'),
  toastAction: $('toastAction'),
};

const store = createStore();

let activeSheet = null;
let exportFormat = 'jpeg'; // 'jpeg' | 'png'
let isExporting = false;
let isInteracting = false;
let rafId = 0;
let lastFilmstripKey = '';
let clearArmedTimer = 0;
let toastTimer = 0;
let toastOnAction = null;

function getPhotosById(state) {
  const map = new Map();
  for (const p of state.photos) {
    map.set(p.id, p);
  }
  return map;
}

function getTemplateName(templateId) {
  const found = TEMPLATES.find((t) => t.id === templateId);
  return found ? found.name : templateId;
}

function getSafeSlideIdx(state) {
  if (!state.slides.length) return 0;
  return Math.max(0, Math.min(state.activeSlide, state.slides.length - 1));
}

/* ==================== TOAST ==================== */

function showToast(text, { actionLabel = null, onAction = null, duration = 2600 } = {}) {
  clearTimeout(toastTimer);
  els.toastText.textContent = text;
  if (actionLabel && onAction) {
    els.toastAction.textContent = actionLabel;
    els.toastAction.hidden = false;
    toastOnAction = onAction;
  } else {
    els.toastAction.hidden = true;
    toastOnAction = null;
  }
  els.toast.hidden = false;
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
    toastOnAction = null;
  }, duration);
}

els.toastAction.addEventListener('click', () => {
  const fn = toastOnAction;
  clearTimeout(toastTimer);
  els.toast.hidden = true;
  toastOnAction = null;
  fn?.();
});

/* ==================== SHEETS ==================== */

function openSheet(name) {
  if (activeSheet === name) {
    closeSheet();
    return;
  }
  activeSheet = name;
  // Clear photo selection when opening a tool sheet for a clean canvas
  if (store.getState().selected) {
    store.setSelected(null);
  }
  els.sheetBackdrop.hidden = false;
  for (const [key, sheetEl] of Object.entries(els.sheets)) {
    sheetEl.hidden = key !== name;
  }
  for (const btn of els.dockBtns) {
    btn.classList.toggle('is-open', btn.dataset.sheet === name && !btn.classList.contains('is-accent'));
  }
  if (name === 'export') {
    syncExportSheet(store.getState());
  }
  disarmClearButton();
}

function closeSheet() {
  if (!activeSheet) return;
  activeSheet = null;
  els.sheetBackdrop.hidden = true;
  for (const sheetEl of Object.values(els.sheets)) {
    sheetEl.hidden = true;
  }
  for (const btn of els.dockBtns) {
    btn.classList.remove('is-open');
  }
  disarmClearButton();
}

els.sheetBackdrop.addEventListener('click', closeSheet);
document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
  btn.addEventListener('click', closeSheet);
});

for (const btn of els.dockBtns) {
  btn.addEventListener('click', () => {
    const name = btn.dataset.sheet;
    if (name) openSheet(name);
  });
}

/* ==================== BUILD STATIC SHEET OPTIONS ==================== */

function buildStyleSheetOptions() {
  // 10 Visual Wall Swatches (64x64px)
  els.wallGrid.innerHTML = '';
  for (const wall of WALLS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wall-item';
    btn.dataset.wallId = wall.id;
    btn.setAttribute('aria-label', wall.name);

    const swatch = document.createElement('span');
    swatch.className = 'wall-swatch';
    swatch.style.background = wall.swatchCss || wall.base;

    const label = document.createElement('span');
    label.className = 'wall-name';
    label.textContent = wall.name;

    btn.append(swatch, label);
    btn.addEventListener('click', () => {
      store.setStyle({ wall: wall.id });
    });
    els.wallGrid.appendChild(btn);
  }

  // 4 Frame pills
  els.framePills.innerHTML = '';
  for (const frame of FRAMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-pill';
    btn.dataset.frameId = frame.id;
    btn.textContent = frame.name;
    btn.addEventListener('click', () => {
      store.setStyle({ frame: frame.id });
    });
    els.framePills.appendChild(btn);
  }

  // 4 Color Mood pills
  els.filterPills.innerHTML = '';
  for (const filter of FILTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice-pill';
    btn.dataset.filterId = filter.id;
    btn.textContent = filter.name;
    btn.addEventListener('click', () => {
      store.setStyle({ filter: filter.id });
    });
    els.filterPills.appendChild(btn);
  }

  // 4 Typography cards
  els.typoGrid.innerHTML = '';
  for (const typo of TYPOS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'typo-card';
    btn.dataset.typoId = typo.id;

    const nameEl = document.createElement('span');
    nameEl.className = 'typo-card-name';
    nameEl.textContent = typo.name;

    const sampleEl = document.createElement('span');
    sampleEl.className = 'typo-card-sample';
    sampleEl.textContent = TYPO_SAMPLES[typo.id] || '';

    btn.append(nameEl, sampleEl);
    btn.addEventListener('click', () => {
      store.setStyle({ typo: typo.id });
    });
    els.typoGrid.appendChild(btn);
  }
}

/* ==================== RENDERING (rAF STAGE + FILMSTRIP) ==================== */

function scheduleStageRender() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    const state = store.getState();
    if (!state.slides.length) return;
    const slideIdx = getSafeSlideIdx(state);
    renderSlideToCanvas(els.stageCanvas, state, slideIdx, {
      scale: 0.5,
      isPreview: true,
      isInteracting,
      showOverlays: true,
    });
  });
}

function computeFilmstripKey(state) {
  const slideSig = state.slides
    .map((s) => `${s.id}:${s.template}:${s.showText ? 1 : 0}:${s.photoIds.join(',')}`)
    .join('|');
  const photoSig = state.photos
    .map((p) => `${p.id}:${p.focus}:${Math.round((p.panX || 0) * 10)}:${Math.round((p.panY || 0) * 10)}`)
    .join(',');
  return [
    state.wall,
    state.frame,
    state.filter,
    state.typo,
    state.meta?.title || '',
    state.meta?.subtitle || '',
    state.meta?.date || '',
    slideSig,
    photoSig,
  ].join('##');
}

function syncFilmstrip(state) {
  const slideCount = state.slides.length;
  els.filmstripWrap.hidden = slideCount <= 1;
  if (slideCount <= 1) {
    lastFilmstripKey = '';
    return;
  }

  const activeIdx = getSafeSlideIdx(state);
  const key = computeFilmstripKey(state);
  const needsRebuild = key !== lastFilmstripKey || els.filmstrip.children.length !== slideCount;

  if (needsRebuild) {
    lastFilmstripKey = key;
    els.filmstrip.innerHTML = '';

    for (let i = 0; i < slideCount; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = 'film-item';
      btn.dataset.slideIdx = String(i);
      btn.setAttribute('aria-label', `第 ${i + 1} 頁`);

      const mini = document.createElement('canvas');
      mini.className = 'film-canvas';
      renderSlideToCanvas(mini, state, i, {
        scale: 0.08,
        isPreview: true,
        isInteracting: false,
        showOverlays: false,
      });

      const lbl = document.createElement('span');
      lbl.className = 'film-label';
      lbl.textContent = `P${i + 1}`;

      btn.append(mini, lbl);
      btn.addEventListener('click', () => {
        store.setActiveSlide(i);
      });
      els.filmstrip.appendChild(btn);
    }
  }

  Array.from(els.filmstrip.children).forEach((child, idx) => {
    const isActive = idx === activeIdx;
    child.classList.toggle('is-active', isActive);
    child.setAttribute('aria-selected', String(isActive));
    if (isActive) {
      child.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  });
}

/* ==================== UI SYNC FROM STATE ==================== */

function syncTemplateGrid(state) {
  const slideIdx = getSafeSlideIdx(state);
  const currentSlide = state.slides[slideIdx];
  const currentTpl = currentSlide?.template;
  const list = state.mode === 'wall'
    ? TEMPLATES.filter((t) => t.id === 'single_wall')
    : TEMPLATES.filter((t) => t.id !== 'single_wall');

  els.templateGrid.innerHTML = '';
  for (const tpl of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tpl-card' + (tpl.id === currentTpl ? ' is-active' : '');

    const nameEl = document.createElement('span');
    nameEl.className = 'tpl-name';
    nameEl.textContent = tpl.name;

    const metaEl = document.createElement('span');
    metaEl.className = 'tpl-meta';
    metaEl.textContent = tpl.desc || (tpl.id === 'single_wall' ? '全部照片單頁總覽' : '套用至目前頁面');

    btn.append(nameEl, metaEl);
    btn.addEventListener('click', () => {
      store.setSlideTemplate(slideIdx, tpl.id);
    });
    els.templateGrid.appendChild(btn);
  }
}

function syncExportSheet(state) {
  const count = state.slides.length;
  const activeIdx = getSafeSlideIdx(state);

  els.exportSummaryTitle.textContent = `已備妥 ${count} 張高畫質限動`;
  els.btnExportAll.querySelector('span').textContent =
    count === 1
      ? '一鍵分享 / 存入相簿（1 張）'
      : `一鍵分享 / 存入相簿（全部 ${count} 張）`;
  els.btnExportCurrent.querySelector('span').textContent = `只存目前這頁（第 ${activeIdx + 1} 頁）`;
  els.btnExportCurrent.hidden = count <= 1;

  els.btnFmtJpg.classList.toggle('is-active', exportFormat === 'jpeg');
  els.btnFmtPng.classList.toggle('is-active', exportFormat === 'png');

  els.perSlideSection.hidden = count <= 1;
  els.perSlideGrid.innerHTML = '';
  if (count > 1) {
    for (let i = 0; i < count; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'per-slide-btn';
      btn.textContent = `第 ${i + 1} 頁`;
      btn.disabled = isExporting;
      btn.addEventListener('click', () => handleExportSingle(i));
      els.perSlideGrid.appendChild(btn);
    }
  }
}

function syncUI(state) {
  const hasPhotos = state.photos.length > 0;
  els.landingView.hidden = hasPhotos;
  els.studioView.hidden = !hasPhotos;

  if (!hasPhotos) {
    closeSheet();
    return;
  }

  const slideCount = state.slides.length;
  const activeIdx = getSafeSlideIdx(state);
  const currentSlide = state.slides[activeIdx];

  // Top bar mode pills
  els.btnModeDeck.classList.toggle('is-active', state.mode === 'deck');
  els.btnModeDeck.setAttribute('aria-selected', String(state.mode === 'deck'));
  els.btnModeDeck.textContent = state.mode === 'deck' && slideCount > 0 ? `連續限動 (${slideCount})` : '連續限動';

  els.btnModeWall.classList.toggle('is-active', state.mode === 'wall');
  els.btnModeWall.setAttribute('aria-selected', String(state.mode === 'wall'));

  // Undo button
  els.btnUndo.disabled = !store.canUndo();

  // Swap banner
  els.swapBanner.hidden = !state.swapSource;

  // Stage overlays & nav
  els.slideBadge.textContent = currentSlide
    ? `${activeIdx + 1} / ${slideCount} · ${getTemplateName(currentSlide.template)}`
    : '';
  els.btnSafeZone.classList.toggle('is-active', Boolean(state.showSafeZone));
  els.btnSafeZone.setAttribute('aria-pressed', String(Boolean(state.showSafeZone)));

  els.btnPrevSlide.hidden = slideCount <= 1;
  els.btnNextSlide.hidden = slideCount <= 1;
  els.btnPrevSlide.disabled = activeIdx <= 0;
  els.btnNextSlide.disabled = activeIdx >= slideCount - 1;

  // Importing pill
  const imp = state.importing;
  if (imp && (imp.total > 0 || imp.active)) {
    els.importPill.hidden = false;
    els.importPillText.textContent = `正在匯入 ${imp.done ?? 0} / ${imp.total ?? '?'} 張…`;
  } else {
    els.importPill.hidden = true;
  }

  // Photo Action Bar
  const sel = state.selected;
  const showPhotoBar = Boolean(sel && !state.swapSource);
  els.photoActionBar.hidden = !showPhotoBar;
  if (showPhotoBar) {
    const photo = state.photos.find((p) => p.id === sel.photoId);
    const focusKey = photo?.focus || 'center';
    els.photoFocusLabel.textContent = FOCUS_LABELS[focusKey] || '焦點微調';
  }

  // Style sheet active indicators
  els.wallGrid.querySelectorAll('.wall-item').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.wallId === state.wall);
  });
  els.framePills.querySelectorAll('.choice-pill').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.frameId === state.frame);
  });
  els.filterPills.querySelectorAll('.choice-pill').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.filterId === state.filter);
  });
  els.typoGrid.querySelectorAll('.typo-card').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.typoId === state.typo);
  });

  // Sort buttons
  els.btnSortExif.classList.toggle('is-active', state.sortBy === 'exif');
  els.btnSortUpload.classList.toggle('is-active', state.sortBy === 'upload');

  // Layout sheet template cards
  syncTemplateGrid(state);

  // Text sheet values (avoid clobbering focused input)
  const showText = currentSlide ? currentSlide.showText !== false : true;
  els.btnToggleSlideText.classList.toggle('is-on', showText);
  els.btnToggleSlideText.setAttribute('aria-checked', String(showText));

  if (document.activeElement !== els.inputTitle) {
    els.inputTitle.value = state.meta?.title ?? '';
  }
  if (document.activeElement !== els.inputSubtitle) {
    els.inputSubtitle.value = state.meta?.subtitle ?? '';
  }
  if (document.activeElement !== els.inputDate) {
    els.inputDate.value = state.meta?.date ?? '';
  }

  // Export sheet if open
  if (activeSheet === 'export') {
    syncExportSheet(state);
  }

  // Schedule live canvas & filmstrip
  scheduleStageRender();
  syncFilmstrip(state);
}

/* ==================== IMPORT & DEMO ==================== */

async function handleFilesSelected(fileList) {
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name));
  if (!files.length) return;

  store.setImporting({ done: 0, total: files.length });
  try {
    await importFilesStreaming(files, {
      concurrency: 4,
      onItem: (item) => {
        if (item) store.addPhotos([item]);
      },
      onProgress: (done, total) => {
        store.setImporting({ done, total });
      },
    });
    showToast(`已載入 ${files.length} 張照片`);
  } catch (err) {
    console.error('Import failed:', err);
    showToast('部分照片載入失敗，請重試');
  } finally {
    store.setImporting(null);
    els.fileInput.value = '';
  }
}

async function handleLoadDemo() {
  els.btnTryDemo.disabled = true;
  const label = els.btnTryDemo.querySelector('span');
  const prev = label.textContent;
  label.textContent = '正在產生 16 張示範組…';
  try {
    const items = await createDemoPhotos(16);
    store.addPhotos(items);
    showToast('已載入 16 張示範照片，左右滑動預覽');
  } catch (err) {
    console.error('Demo generation failed:', err);
    showToast('示範組載入失敗');
  } finally {
    els.btnTryDemo.disabled = false;
    label.textContent = prev;
  }
}

els.btnPickPhotos.addEventListener('click', () => els.fileInput.click());
els.btnAddMore.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', (e) => handleFilesSelected(e.target.files));
els.btnTryDemo.addEventListener('click', handleLoadDemo);

/* ==================== TOP BAR & STUDIO ACTIONS ==================== */

els.btnModeDeck.addEventListener('click', () => store.setMode('deck'));
els.btnModeWall.addEventListener('click', () => store.setMode('wall'));
els.btnUndo.addEventListener('click', () => {
  if (store.canUndo()) {
    store.undo();
    showToast('已復原上一步');
  }
});
els.btnTopExport.addEventListener('click', () => openSheet('export'));

els.btnSafeZone.addEventListener('click', () => {
  const s = store.getState();
  store.setStyle({ showSafeZone: !s.showSafeZone });
});

els.btnCancelSwap.addEventListener('click', () => {
  store.setSwapSource(null);
});

els.btnPrevSlide.addEventListener('click', () => {
  const s = store.getState();
  if (s.activeSlide > 0) store.setActiveSlide(s.activeSlide - 1);
});

els.btnNextSlide.addEventListener('click', () => {
  const s = store.getState();
  if (s.activeSlide < s.slides.length - 1) store.setActiveSlide(s.activeSlide + 1);
});

/* ==================== PHOTO ACTION BAR ==================== */

els.btnPhotoSwap.addEventListener('click', () => {
  const s = store.getState();
  if (!s.selected) return;
  store.setSwapSource({ ...s.selected });
  store.setSelected(null);
});

els.btnPhotoFocus.addEventListener('click', () => {
  const s = store.getState();
  if (!s.selected) return;
  store.cycleFocus(s.selected.photoId);
});

els.btnPhotoCover.addEventListener('click', () => {
  const s = store.getState();
  if (!s.selected) return;
  store.promoteToCover(s.selected.photoId);
  store.setSelected(null);
  showToast('已設為第 1 頁封面');
});

els.btnPhotoRemove.addEventListener('click', () => {
  const s = store.getState();
  if (!s.selected) return;
  const photoId = s.selected.photoId;
  store.setSelected(null);
  store.removePhoto(photoId);
  showToast('已移除照片', {
    actionLabel: '復原',
    onAction: () => store.undo(),
    duration: 3600,
  });
});

els.btnPhotoDone.addEventListener('click', () => {
  store.setSelected(null);
});

/* ==================== LAYOUT SHEET ACTIONS ==================== */

els.btnShuffleDeck.addEventListener('click', () => {
  store.shuffleDeck();
  showToast('已重新編排整組節奏');
});

els.btnSortExif.addEventListener('click', () => store.setSortBy('exif'));
els.btnSortUpload.addEventListener('click', () => store.setSortBy('upload'));

function disarmClearButton() {
  clearTimeout(clearArmedTimer);
  els.btnClearAll.classList.remove('is-armed');
  els.btnClearAll.textContent = '清空重來';
}

els.btnClearAll.addEventListener('click', () => {
  if (!els.btnClearAll.classList.contains('is-armed')) {
    els.btnClearAll.classList.add('is-armed');
    els.btnClearAll.textContent = '再按一次確認清空所有照片';
    clearArmedTimer = setTimeout(disarmClearButton, 3500);
    return;
  }
  disarmClearButton();
  closeSheet();
  store.clearAll();
});

/* ==================== TEXT SHEET ACTIONS ==================== */

els.btnToggleSlideText.addEventListener('click', () => {
  const s = store.getState();
  store.toggleSlideText(getSafeSlideIdx(s));
});

els.inputTitle.addEventListener('input', (e) => {
  store.updateMeta({ title: e.target.value });
});
els.inputSubtitle.addEventListener('input', (e) => {
  store.updateMeta({ subtitle: e.target.value });
});
els.inputDate.addEventListener('input', (e) => {
  store.updateMeta({ date: e.target.value });
});

/* ==================== EXPORT SHEET ACTIONS ==================== */

els.btnFmtJpg.addEventListener('click', () => {
  exportFormat = 'jpeg';
  syncExportSheet(store.getState());
});

els.btnFmtPng.addEventListener('click', () => {
  exportFormat = 'png';
  syncExportSheet(store.getState());
});

function setExportBusy(busy, progress = 0, text = '') {
  isExporting = busy;
  els.btnExportAll.disabled = busy;
  els.btnExportCurrent.disabled = busy;
  els.perSlideGrid.querySelectorAll('button').forEach((b) => {
    b.disabled = busy;
  });
  els.exportProgress.hidden = !busy;
  els.exportProgressBar.style.width = `${Math.round(progress * 100)}%`;
  els.exportProgressText.textContent = text;
}

async function handleExportSingle(slideIdx) {
  if (isExporting) return;
  const state = store.getState();
  if (!state.slides[slideIdx]) return;

  setExportBusy(true, 0.35, `正在高畫質渲染第 ${slideIdx + 1} 頁 (1080×1920)…`);
  try {
    const res = await exportSlideBlob(state, slideIdx, {
      format: exportFormat,
      quality: 0.92,
    });
    setExportBusy(true, 0.9, '準備儲存…');
    const file = new File([res.blob], res.filename, { type: res.blob.type });
    if (canWebShareFiles([file])) {
      const shared = await shareFiles([file], `PhotoWall 第 ${slideIdx + 1} 頁`);
      if (!shared) {
        downloadBlob(res.blob, res.filename);
      }
    } else {
      downloadBlob(res.blob, res.filename);
    }
    showToast(`已輸出第 ${slideIdx + 1} 頁`);
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.error('Export single failed:', err);
      showToast('匯出失敗，請重試');
    }
  } finally {
    setExportBusy(false);
  }
}

async function handleExportAll() {
  if (isExporting) return;
  const state = store.getState();
  const total = state.slides.length;
  if (!total) return;

  if (total === 1) {
    return handleExportSingle(0);
  }

  setExportBusy(true, 0.05, `正在高畫質渲染 0 / ${total} 張…`);
  try {
    const results = await exportAllSlides(state, {
      format: exportFormat,
      quality: 0.92,
      onProgress: (done, count) => {
        setExportBusy(true, done / count, `正在高畫質渲染第 ${done} / ${count} 張…`);
      },
    });

    const files = results.map((r) => new File([r.blob], r.filename, { type: r.blob.type }));

    if (canWebShareFiles(files)) {
      setExportBusy(true, 1, '正在開啟系統分享…');
      const shared = await shareFiles(files, state.meta?.title || 'PhotoWall 連續限動');
      if (shared) {
        showToast(`已分享全部 ${total} 張限動`);
        return;
      }
    }

    // Fallback: Zero-dependency STORE ZIP download
    setExportBusy(true, 1, '正在打包 ZIP…');
    const zipEntries = await Promise.all(
      results.map(async (r) => ({
        filename: r.filename,
        blob: r.blob,
        data: new Uint8Array(await r.blob.arrayBuffer()),
      }))
    );
    const zipBlob = buildStoreZip(zipEntries);
    const dateStamp = (state.meta?.date || 'story').replace(/[^0-9A-Za-z_-]/g, '');
    downloadBlob(zipBlob, `photowall-${dateStamp || 'deck'}-${total}p.zip`);
    showToast(`已下載 ${total} 張高畫質限動 ZIP`);
  } catch (err) {
    if (err?.name !== 'AbortError') {
      console.error('Export all failed:', err);
      showToast('匯出失敗，請試著單頁儲存');
    }
  } finally {
    setExportBusy(false);
  }
}

els.btnExportAll.addEventListener('click', handleExportAll);
els.btnExportCurrent.addEventListener('click', () => {
  handleExportSingle(getSafeSlideIdx(store.getState()));
});

/* ==================== STAGE GESTURES ==================== */

attachStageGestures(els.stageCanvas, {
  getState: () => store.getState(),
  getSlots: () => {
    const state = store.getState();
    const slide = state.slides[getSafeSlideIdx(state)];
    if (!slide) return [];
    return computeSlideSlots(slide, getPhotosById(state));
  },
  onTap: (slot) => {
    const state = store.getState();
    const slideIdx = getSafeSlideIdx(state);

    if (!slot) {
      if (state.selected) store.setSelected(null);
      return;
    }

    if (state.swapSource) {
      if (state.swapSource.photoId === slot.photoId) {
        store.setSwapSource(null);
        return;
      }
      store.swapPhotos(state.swapSource, {
        slideIdx,
        slotIdx: slot.slotIdx,
        photoId: slot.photoId,
      });
      store.setSwapSource(null);
      store.setSelected(null);
      showToast('已互換照片位置');
      return;
    }

    if (state.selected && state.selected.photoId === slot.photoId) {
      store.setSelected(null);
    } else {
      closeSheet();
      store.setSelected({
        slideIdx,
        slotIdx: slot.slotIdx,
        photoId: slot.photoId,
      });
    }
  },
  onSwipeSlide: (delta) => {
    const state = store.getState();
    const next = getSafeSlideIdx(state) + delta;
    if (next >= 0 && next < state.slides.length) {
      store.setActiveSlide(next);
    }
  },
  onSwipePreview: (offsetX, dragging) => {
    els.stageFrame.classList.toggle('is-dragging', dragging);
    els.stageFrame.style.transform = offsetX ? `translate3d(${offsetX}px, 0, 0)` : '';
  },
  onPanChange: (photoId, panX, panY, interacting) => {
    isInteracting = interacting;
    const state = store.getState();
    const photo = state.photos.find((p) => p.id === photoId);
    const scale = photo ? (photo.scale ?? 1) : 1;
    store.setPhotoPanZoom(photoId, panX, panY, scale);
  },
});

/* ==================== KEYBOARD SHORTCUTS (DESKTOP) ==================== */

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const state = store.getState();
  if (!state.photos.length) return;

  if (e.key === 'ArrowLeft') {
    if (state.activeSlide > 0) store.setActiveSlide(state.activeSlide - 1);
  } else if (e.key === 'ArrowRight') {
    if (state.activeSlide < state.slides.length - 1) store.setActiveSlide(state.activeSlide + 1);
  } else if (e.key === 'Escape') {
    if (activeSheet) closeSheet();
    else if (state.swapSource) store.setSwapSource(null);
    else if (state.selected) store.setSelected(null);
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    if (store.canUndo()) {
      e.preventDefault();
      store.undo();
      showToast('已復原上一步');
    }
  }
});

/* ==================== INIT ==================== */

buildStyleSheetOptions();
store.subscribe(syncUI);
syncUI(store.getState());
