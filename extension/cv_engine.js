(() => {
  'use strict';

  function otsuThreshold(values) {
    const hist = new Int32Array(256);
    for (let i = 0; i < values.length; i++) {
      hist[values[i]]++;
    }
    const total = values.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];

    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let threshold = 128;

    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const betweenVar = wB * wF * (mB - mF) * (mB - mF);
      if (betweenVar > maxVar) {
        maxVar = betweenVar;
        threshold = t;
      }
    }
    return threshold;
  }

  function dilate(mask, w, h) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        let hit = 0;
        for (let yy = y0; yy <= y1 && !hit; yy++) {
          const row = yy * w;
          for (let xx = x0; xx <= x1; xx++) {
            if (mask[row + xx]) { hit = 1; break; }
          }
        }
        out[y * w + x] = hit;
      }
    }
    return out;
  }

  function erode(mask, w, h) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        let all = 1;
        for (let yy = y0; yy <= y1 && all; yy++) {
          const row = yy * w;
          for (let xx = x0; xx <= x1; xx++) {
            if (!mask[row + xx]) { all = 0; break; }
          }
        }
        out[y * w + x] = all;
      }
    }
    return out;
  }

  function convexHull(points) {
    if (points.length <= 3) return points.slice();
    const pts = points.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }

    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  function simplifyHullToQuad(hull) {
    const pts = hull.slice();
    const triArea = (a, b, c) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * 0.5;
    while (pts.length > 4) {
      let minIdx = 0;
      let minArea = Infinity;
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[(i - 1 + n) % n];
        const b = pts[i];
        const c = pts[(i + 1) % n];
        const area = triArea(a, b, c);
        if (area < minArea) {
          minArea = area;
          minIdx = i;
        }
      }
      pts.splice(minIdx, 1);
    }
    return pts;
  }

  function orderQuadClockwise(pts) {
    let cx = 0;
    let cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= pts.length;
    cy /= pts.length;

    const sorted = pts.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    let tlIdx = 0;
    let bestSum = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const s = sorted[i].x + sorted[i].y;
      if (s < bestSum) {
        bestSum = s;
        tlIdx = i;
      }
    }
    return [
      sorted[tlIdx],
      sorted[(tlIdx + 1) % 4],
      sorted[(tlIdx + 2) % 4],
      sorted[(tlIdx + 3) % 4],
    ];
  }

  function bimodalShadowThreshold(values, satArr) {
    const t1 = otsuThreshold(values);

    // Case A: Very dark region (e.g. black clothes/floor) pulled t1 down, merging gray desk with white paper
    if (t1 < 145) {
      const upper = [];
      for (let i = 0; i < values.length; i++) {
        if (values[i] >= t1) upper.push(values[i]);
      }
      if (upper.length >= values.length * 0.25) {
        const tu = otsuThreshold(upper);
        let sumB = 0, cntB = 0, sumF = 0, cntF = 0;
        for (let i = 0; i < upper.length; i++) {
          if (upper[i] < tu) { sumB += upper[i]; cntB++; }
          else { sumF += upper[i]; cntF++; }
        }
        if (cntB > values.length * 0.08 && cntF > values.length * 0.18) {
          const mB = sumB / cntB;
          const mF = sumF / cntF;
          if (mF >= 198 && (mF - mB) >= 42) {
            return tu;
          }
        }
      }
    }

    if (t1 <= 75) return t1;

    // Case B: Cast shadow split white paper into bright + shadowed halves
    const sub = [];
    const subSat = [];
    for (let i = 0; i < values.length; i++) {
      if (values[i] < t1) {
        sub.push(values[i]);
        subSat.push(satArr[i]);
      }
    }
    if (sub.length < values.length * 0.15) return t1;

    const t2 = otsuThreshold(sub);
    let sumB = 0, cntB = 0, sumF = 0, cntF = 0, sumSatF = 0;
    for (let i = 0; i < sub.length; i++) {
      if (sub[i] < t2) { sumB += sub[i]; cntB++; }
      else { sumF += sub[i]; sumSatF += subSat[i]; cntF++; }
    }
    if (cntB === 0 || cntF === 0) return t1;
    const mB = sumB / cntB;
    const mF = sumF / cntF;
    const meanSatF = sumSatF / cntF;

    // Only adopt lower threshold when sub-foreground is neutral-colored paper (low sat) and well-separated from desk
    if (mF >= 45 && (mF - mB) >= 35 && meanSatF < 24) {
      return t2;
    }
    return t1;
  }

  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      a += p1.x * p2.y - p2.x * p1.y;
    }
    return Math.abs(a) * 0.5;
  }

  function fitDominantQuadFromBoundary(boundary, w, h, compArea) {
    if (boundary.length < 40) return null;
    const minSpan = Math.max(w, h) * 0.15;
    let remaining = boundary.slice();
    const lines = [];

    // Deterministic pseudo-random index stepping for reproducible RANSAC
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let k = 0; k < 4; k++) {
      if (remaining.length < 15) return null;
      let bestInliers = [];
      const trials = 90;

      for (let t = 0; t < trials; t++) {
        const p1 = remaining[Math.floor(nextRand() * remaining.length)];
        const p2 = remaining[Math.floor(nextRand() * remaining.length)];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len < minSpan) continue;

        const nx = -dy / len;
        const ny = dx / len;
        const c = nx * p1.x + ny * p1.y;

        const inliers = [];
        for (let i = 0; i < remaining.length; i++) {
          const p = remaining[i];
          if (Math.abs(nx * p.x + ny * p.y - c) <= 3.2) {
            inliers.push(p);
          }
        }
        if (inliers.length > bestInliers.length) {
          bestInliers = inliers;
        }
      }

      if (bestInliers.length < 12) return null;

      // Refine line via PCA / covariance on inliers
      let mx = 0, my = 0;
      for (const p of bestInliers) { mx += p.x; my += p.y; }
      mx /= bestInliers.length;
      my /= bestInliers.length;
      let sxx = 0, syy = 0, sxy = 0;
      for (const p of bestInliers) {
        const ux = p.x - mx;
        const uy = p.y - my;
        sxx += ux * ux;
        syy += uy * uy;
        sxy += ux * uy;
      }
      const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      const nx = -Math.sin(angle);
      const ny = Math.cos(angle);
      const c = nx * mx + ny * my;
      const theta = ((angle % Math.PI) + Math.PI) % Math.PI;
      lines.push({ nx, ny, c, theta });

      remaining = remaining.filter((p) => Math.abs(nx * p.x + ny * p.y - c) > 5.0);
    }

    // Pair up 4 lines into two opposite-side groups (minimum angular difference sum)
    const angDiff = (a, b) => {
      const d = Math.abs(a - b);
      return Math.min(d, Math.PI - d);
    };
    const pairings = [
      [[0, 1], [2, 3]],
      [[0, 2], [1, 3]],
      [[0, 3], [1, 2]],
    ];
    let bestPairing = pairings[0];
    let bestScore = Infinity;
    for (const pr of pairings) {
      const s = angDiff(lines[pr[0][0]].theta, lines[pr[0][1]].theta)
        + angDiff(lines[pr[1][0]].theta, lines[pr[1][1]].theta);
      if (s < bestScore) { bestScore = s; bestPairing = pr; }
    }

    const intersect = (L1, L2) => {
      const det = L1.nx * L2.ny - L2.nx * L1.ny;
      if (Math.abs(det) < 1e-6) return null;
      return {
        x: (L1.c * L2.ny - L2.c * L1.ny) / det,
        y: (L1.nx * L2.c - L2.nx * L1.c) / det,
      };
    };

    const [gA, gB] = bestPairing;
    const pts = [
      intersect(lines[gA[0]], lines[gB[0]]),
      intersect(lines[gA[0]], lines[gB[1]]),
      intersect(lines[gA[1]], lines[gB[1]]),
      intersect(lines[gA[1]], lines[gB[0]]),
    ];
    if (pts.some((p) => !p || p.x < -w * 0.15 || p.x > w * 1.15 || p.y < -h * 0.15 || p.y > h * 1.15)) {
      return null;
    }
    const area = polyArea(pts);
    if (area < compArea * 0.65) return null;
    return pts;
  }

  function detectDocumentCorners(srcCanvas) {
    const origW = srcCanvas.width;
    const origH = srcCanvas.height;
    const maxSide = 380;
    const scale = Math.min(1, maxSide / Math.max(origW, origH));
    const w = Math.max(32, Math.round(origW * scale));
    const h = Math.max(32, Math.round(origH * scale));

    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(srcCanvas, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;

    // Paper-likeness score: high luminance, low saturation
    const score = new Uint8Array(w * h);
    const satArr = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      satArr[p] = sat;
      const val = Math.round(lum - 1.15 * sat);
      score[p] = val < 0 ? 0 : (val > 255 ? 255 : val);
    }

    const thresh = bimodalShadowThreshold(score, satArr);
    let mask = new Uint8Array(w * h);
    for (let i = 0; i < score.length; i++) {
      mask[i] = score[i] >= thresh ? 1 : 0;
    }

    // Morphological closing (fill text/graphics inside paper) + opening (remove specks)
    mask = dilate(mask, w, h);
    mask = dilate(mask, w, h);
    mask = erode(mask, w, h);
    mask = erode(mask, w, h);
    mask = erode(mask, w, h);
    mask = dilate(mask, w, h);

    // Connected components BFS to find largest paper region
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let bestPixels = null;
    let bestCount = 0;

    for (let i = 0; i < w * h; i++) {
      if (!mask[i] || visited[i]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;

      while (head < tail) {
        const cur = queue[head++];
        const x = cur % w;
        const y = (cur - x) / w;
        if (x > 0 && mask[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; queue[tail++] = cur - 1; }
        if (x + 1 < w && mask[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; queue[tail++] = cur + 1; }
        if (y > 0 && mask[cur - w] && !visited[cur - w]) { visited[cur - w] = 1; queue[tail++] = cur - w; }
        if (y + 1 < h && mask[cur + w] && !visited[cur + w]) { visited[cur + w] = 1; queue[tail++] = cur + w; }
      }

      if (tail > bestCount) {
        bestCount = tail;
        bestPixels = queue.slice(0, tail);
      }
    }

    const totalArea = w * h;
    if (!bestPixels || bestCount < totalArea * 0.06) {
      // Fallback: 5% inset rectangle
      return [
        { x: origW * 0.05, y: origH * 0.05 },
        { x: origW * 0.95, y: origH * 0.05 },
        { x: origW * 0.95, y: origH * 0.95 },
        { x: origW * 0.05, y: origH * 0.95 },
      ];
    }

    const compMask = new Uint8Array(w * h);
    for (let i = 0; i < bestPixels.length; i++) compMask[bestPixels[i]] = 1;

    const boundary = [];
    for (let i = 0; i < bestPixels.length; i++) {
      const idx = bestPixels[i];
      const x = idx % w;
      const y = (idx - x) / w;
      if (
        x === 0 || x === w - 1 || y === 0 || y === h - 1 ||
        !compMask[idx - 1] || !compMask[idx + 1] || !compMask[idx - w] || !compMask[idx + w]
      ) {
        boundary.push({ x, y });
      }
    }

    const hull = convexHull(boundary);
    let quad = simplifyHullToQuad(hull);
    if (quad.length === 4) {
      const solidity = bestCount / Math.max(1, polyArea(quad));
      if (solidity < 0.945) {
        const fitted = fitDominantQuadFromBoundary(boundary, w, h, bestCount);
        if (fitted) quad = fitted;
      }
    }
    if (quad.length !== 4) {
      return [
        { x: origW * 0.05, y: origH * 0.05 },
        { x: origW * 0.95, y: origH * 0.05 },
        { x: origW * 0.95, y: origH * 0.95 },
        { x: origW * 0.05, y: origH * 0.95 },
      ];
    }

    const ordered = orderQuadClockwise(quad);
    return ordered.map((pt) => ({
      x: Math.max(0, Math.min(origW, pt.x / scale)),
      y: Math.max(0, Math.min(origH, pt.y / scale)),
    }));
  }

  function solveHomography(srcPts, dstPts) {
    // Solves 8x8 linear system mapping dst (u,v) -> src (x,y)
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const u = dstPts[i].x;
      const v = dstPts[i].y;
      const x = srcPts[i].x;
      const y = srcPts[i].y;
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
      b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
      b.push(y);
    }

    const n = 8;
    for (let col = 0; col < n; col++) {
      let maxRow = col;
      for (let row = col + 1; row < n; row++) {
        if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) maxRow = row;
      }
      [A[col], A[maxRow]] = [A[maxRow], A[col]];
      [b[col], b[maxRow]] = [b[maxRow], b[col]];

      const pivot = A[col][col] || 1e-12;
      for (let row = col + 1; row < n; row++) {
        const factor = A[row][col] / pivot;
        for (let k = col; k < n; k++) A[row][k] -= factor * A[col][k];
        b[row] -= factor * b[col];
      }
    }

    const h = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let sum = b[i];
      for (let k = i + 1; k < n; k++) sum -= A[i][k] * h[k];
      h[i] = sum / (A[i][i] || 1e-12);
    }
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }

  function warpPerspectiveToA4(srcCanvas, corners, outW = 1240, outH = 1754) {
    // Auto-orient A4 (portrait vs landscape) based on detected quad proportions
    const topW = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
    const botW = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y);
    const leftH = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
    const rightH = Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y);
    const avgW = (topW + botW) * 0.5;
    const avgH = (leftH + rightH) * 0.5;

    let targetW = outW;
    let targetH = outH;
    if (avgW > avgH * 1.08 && targetW < targetH) {
      [targetW, targetH] = [targetH, targetW];
    }

    const dstPts = [
      { x: 0, y: 0 },
      { x: targetW - 1, y: 0 },
      { x: targetW - 1, y: targetH - 1 },
      { x: 0, y: targetH - 1 },
    ];
    const H = solveHomography(corners, dstPts);

    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = targetW;
    outCanvas.height = targetH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    const outImg = outCtx.createImageData(targetW, targetH);
    const dst = outImg.data;

    const h0 = H[0], h1 = H[1], h2 = H[2];
    const h3 = H[3], h4 = H[4], h5 = H[5];
    const h6 = H[6], h7 = H[7];

    for (let y = 0; y < targetH; y++) {
      const rowOffset = y * targetW * 4;
      for (let x = 0; x < targetW; x++) {
        const denom = h6 * x + h7 * y + 1;
        const sx = (h0 * x + h1 * y + h2) / denom;
        const sy = (h3 * x + h4 * y + h5) / denom;

        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const dstIdx = rowOffset + x * 4;

        if (x0 >= 0 && x0 + 1 < srcW && y0 >= 0 && y0 + 1 < srcH) {
          const fx = sx - x0;
          const fy = sy - y0;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;

          const i00 = (y0 * srcW + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + srcW * 4;
          const i11 = i01 + 4;

          dst[dstIdx]     = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
          dst[dstIdx + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
          dst[dstIdx + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
          dst[dstIdx + 3] = 255;
        } else {
          dst[dstIdx] = 255;
          dst[dstIdx + 1] = 255;
          dst[dstIdx + 2] = 255;
          dst[dstIdx + 3] = 255;
        }
      }
    }

    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  function buildIntegral(arr, w, h) {
    const stride = w + 1;
    const sat = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const srcRow = y * w;
      const satRow = (y + 1) * stride;
      const prevRow = y * stride;
      for (let x = 0; x < w; x++) {
        rowSum += arr[srcRow + x];
        sat[satRow + x + 1] = sat[prevRow + x + 1] + rowSum;
      }
    }
    return sat;
  }

  function boxMean(sat, w, h, x, y, r) {
    const stride = w + 1;
    const x0 = Math.max(0, x - r);
    const y0 = Math.max(0, y - r);
    const x1 = Math.min(w - 1, x + r);
    const y1 = Math.min(h - 1, y + r);
    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    const sum = sat[(y1 + 1) * stride + (x1 + 1)]
      - sat[y0 * stride + (x1 + 1)]
      - sat[(y1 + 1) * stride + x0]
      + sat[y0 * stride + x0];
    return sum / area;
  }

  function applyScanFilter(srcCanvas, mode = 'bw_print', options = {}) {
    const strength = Math.max(0, Math.min(100, Number(options.strength ?? 50)));
    const st = strength / 100; // 0 = preserve faint pen, 1 = aggressive white cleanup
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const outCtx = out.getContext('2d');

    if (mode === 'original') {
      outCtx.drawImage(srcCanvas, 0, 0);
      return out;
    }

    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const srcImg = srcCtx.getImageData(0, 0, w, h);
    const data = srcImg.data;
    const outImg = outCtx.createImageData(w, h);
    const dst = outImg.data;
    const radius = Math.max(18, Math.round(Math.min(w, h) * 0.025));

    if (mode === 'color_scan') {
      const rArr = new Uint8Array(w * h);
      const gArr = new Uint8Array(w * h);
      const bArr = new Uint8Array(w * h);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        rArr[p] = data[i];
        gArr[p] = data[i + 1];
        bArr[p] = data[i + 2];
      }
      const satR = buildIntegral(rArr, w, h);
      const satG = buildIntegral(gArr, w, h);
      const satB = buildIntegral(bArr, w, h);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          const idx = p * 4;
          const bgR = Math.max(25, boxMean(satR, w, h, x, y, radius));
          const bgG = Math.max(25, boxMean(satG, w, h, x, y, radius));
          const bgB = Math.max(25, boxMean(satB, w, h, x, y, radius));

          let nr = (rArr[p] / bgR) * 246;
          let ng = (gArr[p] / bgG) * 246;
          let nb = (bArr[p] / bgB) * 246;
          const colorWhite = 238 - st * 26;
          if (nr > colorWhite && ng > colorWhite && nb > colorWhite) { nr = ng = nb = 255; }
          dst[idx] = nr > 255 ? 255 : nr;
          dst[idx + 1] = ng > 255 ? 255 : ng;
          dst[idx + 2] = nb > 255 ? 255 : nb;
          dst[idx + 3] = 255;
        }
      }
      outCtx.putImageData(outImg, 0, 0);
      return out;
    }

    // Luminance-based background normalization for bw_print & gray_clean
    const lum = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      lum[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }
    const satLum = buildIntegral(lum, w, h);

    const bwWhite = 242 - st * 30;
    const bwBlack = 175 - st * 45;
    const bwBoost = 1.45 - st * 0.75;
    const grayWhite = 240 - st * 24;
    const grayBoost = 0.75 - st * 0.45;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const idx = p * 4;
        const bg = Math.max(25, boxMean(satLum, w, h, x, y, radius));
        const norm = Math.min(255, (lum[p] / bg) * 246);
        const drop = bg - lum[p]; // positive where ink/pencil is darker than local paper

        let val;
        if (mode === 'bw_print') {
          // Preserve faint pen/pencil strokes via local drop boost while keeping paper pure white
          const boosted = norm - Math.max(0, drop - 8) * bwBoost;
          if (boosted >= bwWhite) {
            val = 255;
          } else if (boosted <= bwBlack) {
            val = Math.max(0, Math.round((boosted / bwBlack) * 28));
          } else {
            const t = (boosted - bwBlack) / (bwWhite - bwBlack);
            val = Math.round(28 + t * t * (255 - 28));
          }
        } else {
          // gray_clean: smooth levels stretch preserving subtle stamps & handwriting
          const boosted = norm - Math.max(0, drop - 6) * grayBoost;
          val = Math.round(((boosted - 48) / (grayWhite - 48)) * 255);
          val = val < 0 ? 0 : (val > 255 ? 255 : val);
        }

        dst[idx] = val;
        dst[idx + 1] = val;
        dst[idx + 2] = val;
        dst[idx + 3] = 255;
      }
    }

    if (mode === 'bw_print' && strength >= 35) {
      // Remove isolated 1px sensor noise speckles without touching connected text strokes
      const copy = new Uint8ClampedArray(dst);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = (y * w + x) * 4;
          if (copy[idx] >= 220) continue;
          let whiteNeighbors = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              if (copy[((y + dy) * w + (x + dx)) * 4] >= 245) whiteNeighbors++;
            }
          }
          if (whiteNeighbors >= 7) {
            dst[idx] = 255;
            dst[idx + 1] = 255;
            dst[idx + 2] = 255;
          }
        }
      }
    }

    outCtx.putImageData(outImg, 0, 0);
    return out;
  }

  function rotateCanvas90(srcCanvas) {
    const out = document.createElement('canvas');
    out.width = srcCanvas.height;
    out.height = srcCanvas.width;
    const ctx = out.getContext('2d');
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    return out;
  }

  window.DocScanCV = {
    detectDocumentCorners,
    warpPerspectiveToA4,
    applyScanFilter,
    rotateCanvas90,
  };
})();
