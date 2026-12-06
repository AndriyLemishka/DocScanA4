(() => {
  'use strict';

  const { detectDocumentCorners, warpPerspectiveToA4, applyScanFilter, rotateCanvas90 } = window.DocScanCV;

  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const workspace = document.getElementById('workspace');
  const statusText = document.getElementById('statusText');
  const editorCanvas = document.getElementById('editorCanvas');
  const previewCanvas = document.getElementById('previewCanvas');
  const printOnlyImg = document.getElementById('printOnlyImg');
  const strengthRange = document.getElementById('strengthRange');
  const strengthVal = document.getElementById('strengthVal');

  let srcCanvas = null;
  let warpedCanvas = null;
  let corners = []; // [{x, y}, ...] in srcCanvas pixel coordinates
  let activeMode = 'bw_print';
  let filterStrength = 50;
  let draggingIdx = -1;
  let rotationSteps = 0;

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files[0]) loadImageFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files[0];
    fileInput.value = '';
    if (f) loadImageFile(f);
  });

  document.addEventListener('paste', (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((it) => it.kind === 'file' && it.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) loadImageFile(file);
    }
  });

  function loadImageFile(file) {
    statusText.textContent = `Обробляю ${file.name}...`;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      srcCanvas = document.createElement('canvas');
      srcCanvas.width = img.naturalWidth;
      srcCanvas.height = img.naturalHeight;
      srcCanvas.getContext('2d').drawImage(img, 0, 0);

      rotationSteps = 0;
      workspace.classList.add('visible');
      runAutoDetect();
    };
    img.src = url;
  }

  function runAutoDetect() {
    if (!srcCanvas) return;
    const t0 = performance.now();
    corners = detectDocumentCorners(srcCanvas);
    drawEditorOverlay();
    rebuildPreview();
    const ms = Math.round(performance.now() - t0);
    statusText.textContent = `Готово за ${ms} мс · А4 (${previewCanvas.width}×${previewCanvas.height})`;
  }

  function drawEditorOverlay() {
    if (!srcCanvas) return;
    editorCanvas.width = srcCanvas.width;
    editorCanvas.height = srcCanvas.height;
    const ctx = editorCanvas.getContext('2d');
    ctx.drawImage(srcCanvas, 0, 0);

    if (corners.length !== 4) return;

    // Dim outside area slightly
    ctx.save();
    ctx.fillStyle = 'rgba(11, 25, 41, 0.38)';
    ctx.beginPath();
    ctx.rect(0, 0, editorCanvas.width, editorCanvas.height);
    ctx.moveTo(corners[0].x, corners[0].y);
    for (let i = 3; i >= 0; i--) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.fill('evenodd');
    ctx.restore();

    const strokeW = Math.max(4, Math.round(Math.max(editorCanvas.width, editorCanvas.height) * 0.004));
    const handleR = Math.max(14, Math.round(Math.max(editorCanvas.width, editorCanvas.height) * 0.015));

    // Polygon outline
    ctx.strokeStyle = '#e86b1a';
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.stroke();

    // Draggable corner handles
    corners.forEach((pt, idx) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, handleR, 0, Math.PI * 2);
      ctx.fillStyle = '#e86b1a';
      ctx.fill();
      ctx.lineWidth = Math.max(2, strokeW * 0.7);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    });
  }

  function rebuildPreview() {
    if (!srcCanvas || corners.length !== 4) return;
    warpedCanvas = warpPerspectiveToA4(srcCanvas, corners, 1240, 1754);
    for (let r = 0; r < rotationSteps; r++) {
      warpedCanvas = rotateCanvas90(warpedCanvas);
    }
    applyActiveFilter();
  }

  function applyActiveFilter() {
    if (!warpedCanvas) return;
    const filtered = applyScanFilter(warpedCanvas, activeMode, { strength: filterStrength });
    previewCanvas.width = filtered.width;
    previewCanvas.height = filtered.height;
    previewCanvas.getContext('2d').drawImage(filtered, 0, 0);
    statusText.textContent = `А4 готовий (${previewCanvas.width}×${previewCanvas.height}) · Режим: ${activeMode} · Фільтр: ${filterStrength}%`;
  }

  function getPointerPos(e) {
    const rect = editorCanvas.getBoundingClientRect();
    const scaleX = editorCanvas.width / rect.width;
    const scaleY = editorCanvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  editorCanvas.addEventListener('pointerdown', (e) => {
    if (corners.length !== 4) return;
    const pos = getPointerPos(e);
    const hitR = Math.max(24, Math.max(editorCanvas.width, editorCanvas.height) * 0.035);
    let bestIdx = -1;
    let bestDist = hitR;
    corners.forEach((pt, idx) => {
      const d = Math.hypot(pt.x - pos.x, pt.y - pos.y);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    if (bestIdx !== -1) {
      draggingIdx = bestIdx;
      editorCanvas.setPointerCapture(e.pointerId);
    }
  });

  editorCanvas.addEventListener('pointermove', (e) => {
    if (draggingIdx === -1) return;
    const pos = getPointerPos(e);
    corners[draggingIdx] = {
      x: Math.max(0, Math.min(srcCanvas.width, pos.x)),
      y: Math.max(0, Math.min(srcCanvas.height, pos.y)),
    };
    drawEditorOverlay();
  });

  editorCanvas.addEventListener('pointerup', () => {
    if (draggingIdx !== -1) {
      draggingIdx = -1;
      rebuildPreview();
    }
  });

  document.getElementById('autoEdgesBtn')?.addEventListener('click', runAutoDetect);
  document.getElementById('rotateBtn')?.addEventListener('click', () => {
    rotationSteps = (rotationSteps + 1) % 4;
    rebuildPreview();
  });

  document.querySelectorAll('#filterBar [data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#filterBar [data-mode]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeMode = btn.dataset.mode;
      applyActiveFilter();
    });
  });

  strengthRange?.addEventListener('input', () => {
    filterStrength = Number(strengthRange.value);
    if (strengthVal) strengthVal.textContent = `${filterStrength}%`;
    applyActiveFilter();
  });

  document.getElementById('downloadBtn')?.addEventListener('click', () => {
    if (!previewCanvas.width) return;
    const a = document.createElement('a');
    a.href = previewCanvas.toDataURL('image/png');
    a.download = `scan_A4_${Date.now()}.png`;
    a.click();
  });

  document.getElementById('printBtn')?.addEventListener('click', () => {
    if (!previewCanvas.width) return;
    printOnlyImg.src = previewCanvas.toDataURL('image/png');
    printOnlyImg.onload = () => window.print();
  });
})();
