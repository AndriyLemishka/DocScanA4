(() => {
  'use strict';

  if (!window.DocScanCV) return;
  const { detectDocumentCorners, warpPerspectiveToA4, applyScanFilter, rotateCanvas90 } = window.DocScanCV;

  function loadImgToCanvas(imgEl) {
    const c = document.createElement('canvas');
    c.width = imgEl.naturalWidth;
    c.height = imgEl.naturalHeight;
    c.getContext('2d').drawImage(imgEl, 0, 0);
    return c;
  }

  function extractTripSheetMeta() {
    const meta = {
      number: '',
      user: '—',
      phone: '—',
      submittedAt: '—',
      period: '—',
      logoSrc: '',
    };

    const m = location.pathname.match(/trip-sheets\/(\d+)/);
    if (m) meta.number = m[1];
    if (!meta.number) {
      const h1 = document.querySelector('h1');
      const hm = h1?.textContent.match(/№\s*(\d+)/);
      if (hm) meta.number = hm[1];
    }

    document.querySelectorAll('.info-grid__item').forEach((item) => {
      const dt = item.querySelector('dt')?.textContent.trim().toLowerCase() || '';
      const dd = item.querySelector('dd')?.textContent.replace(/\s+/g, ' ').trim() || '—';
      if (dt.includes('користувач') || dt.includes('хто здав')) meta.user = dd;
      else if (dt.includes('телефон')) meta.phone = dd;
      else if (dt.includes('період')) meta.period = dd;
      else if (dt.includes('коли здав') || dt.includes('здано') || dt.includes('дата')) meta.submittedAt = dd;
    });

    if (meta.submittedAt === '—') {
      const bodyText = document.querySelector('.page-head, main')?.textContent || '';
      const sm = bodyText.match(/Подано\s+(\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2})?)/i);
      if (sm) meta.submittedAt = sm[1];
    }

    const logo = document.querySelector('img[src*="logo"]');
    if (logo) meta.logoSrc = logo.src;
    else meta.logoSrc = `${location.origin}/assets/img/logo.png`;

    return meta;
  }

  function getTripSheetKey() {
    const m = location.pathname.match(/trip-sheets\/(\d+)/)
      || document.querySelector('form[action*="trip-sheets/"]')?.getAttribute('action')?.match(/trip-sheets\/(\d+)/);
    return m ? `docscan_ts_${m[1]}` : null;
  }

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function loadSavedState() {
    const key = getTripSheetKey();
    if (!key) return null;
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function saveState(state) {
    const key = getTripSheetKey();
    if (!key) return;
    try { localStorage.setItem(key, JSON.stringify(state)); } catch {}
  }

  function formatNow() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function buildOrUpdatePrintSheet(dataUrl, meta) {
    let sheet = document.getElementById('docscan-print-sheet');
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.id = 'docscan-print-sheet';
      document.body.appendChild(sheet);
    }

    const titleNum = meta.number ? `№${escHtml(meta.number)}` : '';
    sheet.innerHTML = `
      <header class="ds-head">
        <div class="ds-brand">
          <img src="${escHtml(meta.logoSrc)}" alt="TU" onerror="this.style.display='none'" />
          <div>
            <strong>TermoUnion</strong>
            <span>ПОМІЧНИК ВОДІЯ</span>
          </div>
        </div>
        <div class="ds-title">
          <h1>Подорожній лист ${titleNum}</h1>
          <small>Надруковано ${formatNow()}</small>
        </div>
      </header>
      <dl class="ds-meta">
        <div><dt>ХТО ЗДАВ</dt><dd>${escHtml(meta.user)}</dd></div>
        <div><dt>ТЕЛЕФОН</dt><dd>${escHtml(meta.phone)}</dd></div>
        <div><dt>КОЛИ ЗДАВ</dt><dd>${escHtml(meta.submittedAt)}</dd></div>
        <div><dt>ПЕРІОД</dt><dd>${escHtml(meta.period)}</dd></div>
      </dl>
      <figure class="ds-photo-box">
        <img id="docscan-print-img" alt="Скан подорожнього листа" />
      </figure>
      <footer class="ds-foot">
        <span>driver.tun.com.ua</span>
        <span>TermoUnion — помічник водія</span>
      </footer>
    `;
    const img = sheet.querySelector('#docscan-print-img');
    img.src = dataUrl;
    return img;
  }

  function initPrintPageMode() {
    const printPhotoImg = document.querySelector('.print-photo img');
    const printPage = document.querySelector('.print-page');
    if (!printPhotoImg || !printPage) return;

    const origSrc = printPhotoImg.src;
    let scannedDataUrl = null;
    let usingScan = true;

    const bar = document.createElement('div');
    bar.className = 'docscan-print-toolbar docscan-no-print';
    bar.innerHTML = `
      <span style="font-size:13px;font-weight:600;color:#0f172a;">📄 DocScan A4: автовирівнювання та Ч/Б фільтр</span>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="docscan-btn active" data-act="scan">✨ Ч/Б скан А4</button>
        <button type="button" class="docscan-btn" data-act="orig">🖼️ Оригінал</button>
        <button type="button" class="docscan-btn docscan-btn--print" data-act="print">🖨️ Друкувати</button>
      </div>
    `;
    printPage.insertBefore(bar, printPage.querySelector('.print-photo'));

    const run = () => {
      try {
        const srcCanvas = loadImgToCanvas(printPhotoImg);
        const saved = loadSavedState();
        const corners = (saved?.corners?.length === 4 && saved.srcW === srcCanvas.width && saved.srcH === srcCanvas.height)
          ? saved.corners
          : detectDocumentCorners(srcCanvas);
        let warped = warpPerspectiveToA4(srcCanvas, corners, 1240, 1754);
        const rot = saved?.rotationSteps || 0;
        for (let r = 0; r < rot; r++) warped = rotateCanvas90(warped);
        const mode = saved?.activeMode || 'bw_print';
        const strength = saved?.filterStrength ?? 50;
        const filtered = applyScanFilter(warped, mode, { strength });
        scannedDataUrl = filtered.toDataURL('image/png');
        if (usingScan) printPhotoImg.src = scannedDataUrl;
      } catch (e) {
        console.warn('DocScan A4 print-page error:', e);
      }
    };

    if (printPhotoImg.complete && printPhotoImg.naturalWidth > 0) run();
    else printPhotoImg.addEventListener('load', run, { once: true });

    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'scan' && scannedDataUrl) {
        usingScan = true;
        printPhotoImg.src = scannedDataUrl;
        bar.querySelector('[data-act="scan"]').classList.add('active');
        bar.querySelector('[data-act="orig"]').classList.remove('active');
      } else if (act === 'orig') {
        usingScan = false;
        printPhotoImg.src = origSrc;
        bar.querySelector('[data-act="orig"]').classList.add('active');
        bar.querySelector('[data-act="scan"]').classList.remove('active');
      } else if (act === 'print') {
        window.print();
      }
    });
  }

  function initDetailPageMode() {
    const cards = Array.from(document.querySelectorAll('.card'));
    const photoCard = cards.find((c) => c.querySelector('h2')?.textContent.includes('Фото подорожнього листа'));
    if (!photoCard) return;

    const origImg = photoCard.querySelector('img');
    if (!origImg) return;

    const layout = document.querySelector('.detail-layout');
    let side = document.querySelector('.detail-side');
    if (!side && layout) {
      side = document.createElement('aside');
      side.className = 'detail-side';
      layout.appendChild(side);
    }
    if (!side) return;

    // Add Auto-edges button to existing .row-actions in photoCard
    const rowActions = photoCard.querySelector('.row-actions') || photoCard.querySelector('.card__head');
    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.className = 'docscan-btn';
    autoBtn.textContent = '🔍 Авто-краї';
    if (rowActions) rowActions.prepend(autoBtn);

    // Replace static image view with interactive 4-corner canvas
    const editorWrap = document.createElement('div');
    editorWrap.className = 'docscan-editor-wrap';
    const editorCanvas = document.createElement('canvas');
    editorCanvas.className = 'docscan-editor-canvas';
    editorWrap.appendChild(editorCanvas);

    origImg.style.display = 'none';
    origImg.parentElement.insertBefore(editorWrap, origImg.nextSibling);

    // Inject right-side scan & update-status card in .detail-side
    const localVersion = (typeof chrome !== 'undefined' && chrome.runtime?.getManifest)
      ? chrome.runtime.getManifest().version
      : '1.0.1';

    const sideCard = document.createElement('section');
    sideCard.className = 'card docscan-side-card';
    sideCard.innerHTML = `
      <div class="card__head">
        <h2>Готовий скан А4</h2>
        <button type="button" class="docscan-info-pill" id="dsUpdateBadge" title="Перевірити актуальність версії">
          <span class="docscan-info-icon"><span>i</span></span>
          <span id="dsUpdateText">v${localVersion}</span>
        </button>
        <div class="docscan-info-popover" id="dsUpdatePopover">
          <div id="dsUpdateDetails" style="margin-bottom:8px;">Перевірка оновлень...</div>
          <button type="button" class="docscan-btn" id="dsRecheckBtn" style="width:100%;justify-content:center;">↻ Перевірити зараз</button>
        </div>
      </div>
      <div class="docscan-actions" id="dsFilterBar">
        <button type="button" class="docscan-btn active" data-mode="bw_print">🖨️ Ч/Б для друку</button>
        <button type="button" class="docscan-btn" data-mode="gray_clean">📄 Сірий</button>
        <button type="button" class="docscan-btn" data-mode="color_scan">🔵 Колір</button>
        <button type="button" class="docscan-btn" data-mode="original">🖼️ Оригінал</button>
      </div>
      <label class="docscan-slider-row" title="Менше = зберігає бліду ручку, більше = біліший фон">
        <span>Фільтр шуму:</span>
        <input type="range" id="dsStrengthRange" min="0" max="100" step="5" value="50" />
        <span class="docscan-slider-val" id="dsStrengthVal">50%</span>
      </label>
      <div class="docscan-preview-wrap">
        <button type="button" class="docscan-zoom-btn" id="dsZoomBtn" title="Відкрити на весь екран">🔍 На весь екран</button>
        <canvas class="docscan-preview-canvas" id="dsPreviewCanvas"></canvas>
      </div>
      <div class="docscan-meta-status" id="dsStatus">Обробка фото...</div>
    `;
    side.appendChild(sideCard);

    const previewCanvas = sideCard.querySelector('#dsPreviewCanvas');
    const statusEl = sideCard.querySelector('#dsStatus');
    const strengthRange = sideCard.querySelector('#dsStrengthRange');
    const strengthVal = sideCard.querySelector('#dsStrengthVal');

    let srcCanvas = null;
    let warpedCanvas = null;
    let corners = [];
    let activeMode = 'bw_print';
    let filterStrength = 50;
    let rotationSteps = 0;
    let draggingIdx = -1;

    function drawOverlay() {
      if (!srcCanvas) return;
      editorCanvas.width = srcCanvas.width;
      editorCanvas.height = srcCanvas.height;
      const ctx = editorCanvas.getContext('2d');
      ctx.drawImage(srcCanvas, 0, 0);
      if (corners.length !== 4) return;

      ctx.save();
      ctx.fillStyle = 'rgba(11, 25, 41, 0.36)';
      ctx.beginPath();
      ctx.rect(0, 0, editorCanvas.width, editorCanvas.height);
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let i = 3; i >= 0; i--) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath();
      ctx.fill('evenodd');
      ctx.restore();

      const strokeW = Math.max(4, Math.round(Math.max(editorCanvas.width, editorCanvas.height) * 0.004));
      const handleR = Math.max(14, Math.round(Math.max(editorCanvas.width, editorCanvas.height) * 0.016));

      ctx.strokeStyle = '#e86b1a';
      ctx.lineWidth = strokeW;
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
      ctx.closePath();
      ctx.stroke();

      corners.forEach((pt) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, handleR, 0, Math.PI * 2);
        ctx.fillStyle = '#e86b1a';
        ctx.fill();
        ctx.lineWidth = Math.max(2, strokeW * 0.7);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      });
    }

    function persist() {
      if (!srcCanvas || corners.length !== 4) return;
      saveState({
        srcW: srcCanvas.width,
        srcH: srcCanvas.height,
        corners,
        rotationSteps,
        activeMode,
        filterStrength,
      });
    }

    function applyFilter() {
      if (!warpedCanvas) return;
      const filtered = applyScanFilter(warpedCanvas, activeMode, { strength: filterStrength });
      previewCanvas.width = filtered.width;
      previewCanvas.height = filtered.height;
      previewCanvas.getContext('2d').drawImage(filtered, 0, 0);
      statusEl.textContent = `А4 готовий (${previewCanvas.width}×${previewCanvas.height}) · Фільтр ${filterStrength}%`;
      persist();
    }

    function rebuild() {
      if (!srcCanvas || corners.length !== 4) return;
      warpedCanvas = warpPerspectiveToA4(srcCanvas, corners, 1240, 1754);
      for (let r = 0; r < rotationSteps; r++) warpedCanvas = rotateCanvas90(warpedCanvas);
      applyFilter();
    }

    function runAuto() {
      if (!srcCanvas) return;
      const t0 = performance.now();
      corners = detectDocumentCorners(srcCanvas);
      drawOverlay();
      rebuild();
      statusEl.textContent = `Готово за ${Math.round(performance.now() - t0)} мс · А4 (${previewCanvas.width}×${previewCanvas.height})`;
    }

    function startFromImg() {
      try {
        srcCanvas = loadImgToCanvas(origImg);
        const saved = loadSavedState();
        if (saved?.corners?.length === 4 && saved.srcW === srcCanvas.width && saved.srcH === srcCanvas.height) {
          corners = saved.corners;
          rotationSteps = saved.rotationSteps || 0;
          activeMode = saved.activeMode || 'bw_print';
          filterStrength = saved.filterStrength ?? 50;
          strengthRange.value = String(filterStrength);
          strengthVal.textContent = `${filterStrength}%`;
          sideCard.querySelectorAll('#dsFilterBar [data-mode]').forEach((b) => {
            b.classList.toggle('active', b.dataset.mode === activeMode);
          });
          drawOverlay();
          rebuild();
        } else {
          runAuto();
        }
      } catch (e) {
        statusEl.textContent = `Помилка читання фото: ${e.message}`;
      }
    }

    if (origImg.complete && origImg.naturalWidth > 0) startFromImg();
    else origImg.addEventListener('load', startFromImg, { once: true });

    const getPos = (e) => {
      const rect = editorCanvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (editorCanvas.width / rect.width),
        y: (e.clientY - rect.top) * (editorCanvas.height / rect.height),
      };
    };

    editorCanvas.addEventListener('pointerdown', (e) => {
      if (corners.length !== 4) return;
      const pos = getPos(e);
      const hitR = Math.max(24, Math.max(editorCanvas.width, editorCanvas.height) * 0.04);
      let bestIdx = -1;
      let bestDist = hitR;
      corners.forEach((pt, idx) => {
        const d = Math.hypot(pt.x - pos.x, pt.y - pos.y);
        if (d < bestDist) { bestDist = d; bestIdx = idx; }
      });
      if (bestIdx !== -1) {
        draggingIdx = bestIdx;
        editorCanvas.setPointerCapture(e.pointerId);
      }
    });

    editorCanvas.addEventListener('pointermove', (e) => {
      if (draggingIdx === -1) return;
      const pos = getPos(e);
      corners[draggingIdx] = {
        x: Math.max(0, Math.min(srcCanvas.width, pos.x)),
        y: Math.max(0, Math.min(srcCanvas.height, pos.y)),
      };
      drawOverlay();
    });

    editorCanvas.addEventListener('pointerup', () => {
      if (draggingIdx !== -1) {
        draggingIdx = -1;
        rebuild();
      }
    });

    autoBtn.addEventListener('click', runAuto);

    // Update status checker via GitHub manifest
    const updateBadge = sideCard.querySelector('#dsUpdateBadge');
    const updateText = sideCard.querySelector('#dsUpdateText');
    const updatePopover = sideCard.querySelector('#dsUpdatePopover');
    const updateDetails = sideCard.querySelector('#dsUpdateDetails');

    function cmpSemver(a, b) {
      const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
      const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff;
      }
      return 0;
    }

    async function checkExtensionUpdate() {
      updateBadge.classList.remove('is-ok', 'is-update');
      updateText.textContent = `v${localVersion} · ...`;
      try {
        const res = await fetch('https://raw.githubusercontent.com/AndriyLemishka/DocScanA4/main/extension/manifest.json', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const remote = await res.json();
        const remoteVer = remote.version || localVersion;
        if (cmpSemver(remoteVer, localVersion) > 0) {
          updateBadge.classList.add('is-update');
          updateText.textContent = `Оновлення v${remoteVer}`;
          updateDetails.innerHTML = `<strong>Доступна нова версія v${escHtml(remoteVer)}</strong> (поточна v${escHtml(localVersion)}).<br>Запусти <code>Оновити_DocScanA4.cmd</code> і натисни ↻ у <code>chrome://extensions</code>.`;
        } else {
          updateBadge.classList.add('is-ok');
          updateText.textContent = `v${localVersion} · Актуальна`;
          updateDetails.innerHTML = `<strong>Версія актуальна (v${escHtml(localVersion)})</strong>.<br>Збіг із GitHub підтверджено.`;
        }
      } catch {
        updateText.textContent = `v${localVersion}`;
        updateDetails.innerHTML = `Поточна версія: <strong>v${escHtml(localVersion)}</strong>.<br>Не вдалося перевірити GitHub (офлайн або обмеження мережі).`;
      }
    }

    updateBadge.addEventListener('click', (e) => {
      e.stopPropagation();
      updatePopover.classList.toggle('open');
    });
    sideCard.querySelector('#dsRecheckBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      checkExtensionUpdate();
    });
    document.addEventListener('click', (e) => {
      if (!updatePopover.contains(e.target) && e.target !== updateBadge) {
        updatePopover.classList.remove('open');
      }
    });
    checkExtensionUpdate();

    sideCard.querySelector('#dsFilterBar').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mode]');
      if (!btn) return;
      sideCard.querySelectorAll('#dsFilterBar [data-mode]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeMode = btn.dataset.mode;
      applyFilter();
    });

    strengthRange.addEventListener('input', () => {
      filterStrength = Number(strengthRange.value);
      strengthVal.textContent = `${filterStrength}%`;
      applyFilter();
    });

    function printCurrentScan() {
      if (!previewCanvas.width) return;
      const meta = extractTripSheetMeta();
      const img = buildOrUpdatePrintSheet(previewCanvas.toDataURL('image/png'), meta);
      const triggerPrint = () => {
        document.body.classList.add('docscan-printing');
        window.print();
      };
      if (img.complete && img.naturalWidth > 0) triggerPrint();
      else img.onload = triggerPrint;
    }

    window.addEventListener('afterprint', () => {
      document.body.classList.remove('docscan-printing');
    });

    // Fullscreen zoom lightbox
    const lightbox = document.createElement('div');
    lightbox.className = 'docscan-lightbox docscan-no-print';
    lightbox.innerHTML = `
      <div class="docscan-lightbox__bar">
        <strong style="font-size:14px;">Скан подорожнього листа — перегляд</strong>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="docscan-btn" data-zoom="out">➖</button>
          <span id="dsZoomPct" style="font-size:13px;min-width:44px;text-align:center;">100%</span>
          <button type="button" class="docscan-btn" data-zoom="in">➕</button>
          <button type="button" class="docscan-btn" data-zoom="reset">1:1</button>
          <button type="button" class="docscan-btn docscan-btn--print" data-zoom="print">🖨️ Друк</button>
          <button type="button" class="docscan-btn" data-zoom="close">✕ Закрити</button>
        </div>
      </div>
      <div class="docscan-lightbox__body">
        <img class="docscan-lightbox__img" id="dsLightboxImg" alt="Повноекранний скан" />
      </div>
    `;
    document.body.appendChild(lightbox);

    const lbImg = lightbox.querySelector('#dsLightboxImg');
    const lbPct = lightbox.querySelector('#dsZoomPct');
    let zoomScale = 1;

    function setZoom(val) {
      zoomScale = Math.max(0.5, Math.min(3.5, val));
      lbImg.style.transform = `scale(${zoomScale})`;
      lbPct.textContent = `${Math.round(zoomScale * 100)}%`;
    }

    function openLightbox() {
      if (!previewCanvas.width) return;
      lbImg.src = previewCanvas.toDataURL('image/png');
      setZoom(1);
      lightbox.classList.add('open');
    }

    sideCard.querySelector('#dsZoomBtn').addEventListener('click', openLightbox);
    previewCanvas.addEventListener('click', openLightbox);

    lightbox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-zoom]');
      if (btn) {
        const act = btn.dataset.zoom;
        if (act === 'in') setZoom(zoomScale + 0.25);
        else if (act === 'out') setZoom(zoomScale - 0.25);
        else if (act === 'reset') setZoom(1);
        else if (act === 'close') lightbox.classList.remove('open');
        else if (act === 'print') {
          lightbox.classList.remove('open');
          printCurrentScan();
        }
        return;
      }
      if (e.target === lightbox || e.target.classList.contains('docscan-lightbox__body')) {
        lightbox.classList.remove('open');
      }
    });

    lightbox.querySelector('.docscan-lightbox__body').addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        setZoom(zoomScale + (e.deltaY < 0 ? 0.15 : -0.15));
      }
    }, { passive: false });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && lightbox.classList.contains('open')) {
        lightbox.classList.remove('open');
      }
    });
  }

  if (/\/print\/?$/.test(location.pathname)) {
    initPrintPageMode();
  } else {
    initDetailPageMode();
  }
})();
