(() => {
  'use strict';

  const CANVAS_W = 1800;
  const CANVAS_H = 2250;

  const state = {
    img: null,
    tileCanvas: null,
    trunkTileCanvas: null,
    mode: 'layered',      // 'layered' | 'grid' | 'polaroid'
    density: 'medium',    // 'sparse' | 'medium' | 'dense'
    bg: 'transparent',    // 'transparent' | 'white' | 'black'
    ornaments: true,
    seed: 20261225,
    fileName: 'tree-rep'
  };

  // DOM
  const fileInput = document.getElementById('fileInput');
  const dropZone = document.getElementById('dropZone');
  const previewStage = document.getElementById('previewStage');
  const canvasFrame = document.getElementById('canvasFrame');
  const controlDock = document.getElementById('controlDock');
  const canvas = document.getElementById('treeCanvas');
  const ctx = canvas.getContext('2d');

  const themeToggle = document.getElementById('themeToggle');
  const ornamentBtn = document.getElementById('ornamentBtn');
  const shuffleBtn = document.getElementById('shuffleBtn');
  const replaceBtn = document.getElementById('replaceBtn');
  const exportBtn = document.getElementById('exportBtn');
  const helpPopover = document.getElementById('helpPopover');

  // Seeded PRNG (Mulberry32)
  function mulberry32(a) {
    return function () {
      let t = (a += 0x6D2B79F5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 4-tier evergreen Christmas tree half-width (normalized 0..1 of CANVAS_W)
  function treeHalfWidth(ny) {
    if (ny < 0 || ny > 1) return 0;
    const tiers = [
      { s: 0.00, e: 0.27, w0: 0.00, w1: 0.165 },
      { s: 0.21, e: 0.50, w0: 0.075, w1: 0.275 },
      { s: 0.43, e: 0.76, w0: 0.145, w1: 0.375 },
      { s: 0.67, e: 1.00, w0: 0.215, w1: 0.455 }
    ];
    let maxW = 0;
    for (const t of tiers) {
      if (ny >= t.s && ny <= t.e) {
        const p = (ny - t.s) / (t.e - t.s);
        const curve = Math.pow(p, 0.9);
        const w = t.w0 + (t.w1 - t.w0) * curve;
        if (w > maxW) maxW = w;
      }
    }
    return maxW;
  }

  // Prepare square-cropped high-res tile + darkened trunk tile
  function buildTileCanvases(img) {
    const size = 280;
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;

    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const cctx = c.getContext('2d');
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = 'high';
    cctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    const tc = document.createElement('canvas');
    tc.width = size;
    tc.height = size;
    const tctx = tc.getContext('2d');
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(c, 0, 0);
    tctx.fillStyle = 'rgba(28, 18, 12, 0.42)';
    tctx.fillRect(0, 0, size, size);

    state.tileCanvas = c;
    state.trunkTileCanvas = tc;
  }

  function roundedRectPath(c, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + radius, y);
    c.arcTo(x + w, y, x + w, y + h, radius);
    c.arcTo(x + w, y + h, x, y + h, radius);
    c.arcTo(x, y + h, x, y, radius);
    c.arcTo(x, y, x + w, y, radius);
    c.closePath();
  }

  function drawStarPath(c, cx, cy, spikes, outerR, innerR) {
    let rot = -Math.PI / 2;
    const step = Math.PI / spikes;
    c.beginPath();
    c.moveTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    for (let i = 0; i < spikes; i++) {
      c.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      c.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    c.closePath();
  }

  function drawSparkle(c, x, y, r, color) {
    c.save();
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x, y - r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.quadraticCurveTo(x, y, x, y + r);
    c.quadraticCurveTo(x, y, x - r, y);
    c.quadraticCurveTo(x, y, x, y - r);
    c.closePath();
    c.fill();
    c.restore();
  }

  function drawPhotoTile(tileImg, cx, cy, size, angle, style) {
    ctx.save();
    ctx.translate(cx, cy);
    if (angle) ctx.rotate(angle);

    if (style === 'polaroid') {
      const pad = size * 0.085;
      const chin = size * 0.24;
      const cardW = size + pad * 2;
      const cardH = size + pad + chin;
      const x = -cardW / 2;
      const y = -cardH / 2;

      ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
      ctx.shadowBlur = size * 0.16;
      ctx.shadowOffsetY = size * 0.05;

      roundedRectPath(ctx, x, y, cardW, cardH, size * 0.06);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.save();
      roundedRectPath(ctx, x + pad, y + pad, size, size, size * 0.03);
      ctx.clip();
      ctx.drawImage(tileImg, x + pad, y + pad, size, size);
      ctx.restore();
    } else if (style === 'layered') {
      const half = size / 2;
      const r = size * 0.15;

      ctx.shadowColor = 'rgba(0, 0, 0, 0.20)';
      ctx.shadowBlur = size * 0.14;
      ctx.shadowOffsetY = size * 0.05;

      roundedRectPath(ctx, -half, -half, size, size, r);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.save();
      roundedRectPath(ctx, -half, -half, size, size, r);
      ctx.clip();
      ctx.drawImage(tileImg, -half, -half, size, size);
      ctx.restore();

      roundedRectPath(ctx, -half, -half, size, size, r);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = Math.max(1.5, size * 0.024);
      ctx.stroke();
    } else {
      // grid
      const half = size / 2;
      const r = size * 0.13;
      ctx.save();
      roundedRectPath(ctx, -half, -half, size, size, r);
      ctx.clip();
      ctx.drawImage(tileImg, -half, -half, size, size);
      ctx.restore();
    }

    ctx.restore();
  }

  function renderTree() {
    if (!state.tileCanvas) return;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Background fill
    if (state.bg === 'white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    } else if (state.bg === 'black') {
      ctx.fillStyle = '#0B0B0C';
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }

    const rng = mulberry32(state.seed);
    const cx = CANVAS_W / 2;
    const yTop = state.ornaments ? 285 : 210;
    const yBottom = 1865;
    const treeH = yBottom - yTop;
    const trunkTop = yBottom - 20;
    const trunkBottom = 2085;
    const trunkHalfW = 112;

    const densityMap = {
      sparse: { layered: 126, grid: 108, polaroid: 118 },
      medium: { layered: 88, grid: 76, polaroid: 84 },
      dense: { layered: 62, grid: 54, polaroid: 60 }
    };
    const baseSize = densityMap[state.density][state.mode];

    if (state.mode === 'grid') {
      const gap = Math.max(6, Math.round(baseSize * 0.11));
      const step = baseSize + gap;

      // Trunk first
      for (let y = trunkTop + step * 0.4; y <= trunkBottom - baseSize * 0.3; y += step) {
        for (let offset = -trunkHalfW; offset <= trunkHalfW; offset += step) {
          const x = cx + offset;
          if (Math.abs(x - cx) <= trunkHalfW) {
            drawPhotoTile(state.trunkTileCanvas, x, y, baseSize, 0, 'grid');
          }
        }
      }

      // Foliage grid (centered columns)
      const colsHalf = Math.ceil((CANVAS_W * 0.46) / step);
      for (let y = yTop + baseSize * 0.5; y <= yBottom; y += step) {
        const ny = (y - yTop) / treeH;
        const hw = treeHalfWidth(ny) * CANVAS_W;
        for (let c = -colsHalf; c <= colsHalf; c++) {
          const x = cx + c * step;
          if (Math.abs(x - cx) <= hw) {
            drawPhotoTile(state.tileCanvas, x, y, baseSize, 0, 'grid');
          }
        }
      }
    } else {
      // 'layered' or 'polaroid'
      const isPolaroid = state.mode === 'polaroid';
      const rowStep = baseSize * (isPolaroid ? 0.72 : 0.70);
      const colStep = baseSize * (isPolaroid ? 0.80 : 0.76);

      // 1. Trunk (drawn behind lower boughs)
      const trunkTiles = [];
      const trunkStep = baseSize * 0.72;
      for (let y = trunkBottom - baseSize * 0.45; y >= trunkTop; y -= trunkStep) {
        const count = Math.max(2, Math.round((trunkHalfW * 2) / trunkStep));
        for (let i = 0; i < count; i++) {
          const frac = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
          const x = cx + frac * (trunkHalfW - baseSize * 0.25) + (rng() - 0.5) * baseSize * 0.12;
          const angle = (rng() - 0.5) * (isPolaroid ? 0.22 : 0.12);
          const sz = baseSize * (0.86 + rng() * 0.14);
          trunkTiles.push({ x, y, sz, angle });
        }
      }
      for (const t of trunkTiles) {
        drawPhotoTile(state.trunkTileCanvas, t.x, t.y, t.sz, t.angle, state.mode);
      }

      // 2. Foliage rows (bottom-to-top so upper boughs naturally drape over lower boughs)
      const rows = [];
      for (let y = yBottom; y >= yTop; y -= rowStep) {
        const ny = Math.max(0, Math.min(1, (y - yTop) / treeH));
        const hw = treeHalfWidth(ny) * CANVAS_W;
        const rowTiles = [];

        if (hw < colStep * 0.55) {
          // Crown tip tile
          rowTiles.push({
            x: cx + (rng() - 0.5) * baseSize * 0.08,
            y: y + (rng() - 0.5) * baseSize * 0.06,
            sz: baseSize * (0.84 + ny * 0.18),
            angle: (rng() - 0.5) * (isPolaroid ? 0.34 : 0.18)
          });
        } else {
          const count = Math.max(2, Math.round((hw * 2) / colStep) + 1);
          for (let i = 0; i < count; i++) {
            const frac = (i / (count - 1)) * 2 - 1;
            const jitterX = (rng() - 0.5) * colStep * 0.26;
            const jitterY = (rng() - 0.5) * rowStep * 0.26;
            const x = cx + frac * hw + jitterX;
            const scale = (0.88 + ny * 0.16) * (0.93 + rng() * 0.14);
            const maxAngle = isPolaroid ? 0.44 : 0.24;
            const angle = (rng() - 0.5) * maxAngle + frac * 0.06;
            rowTiles.push({ x, y: y + jitterY, sz: baseSize * scale, angle });
          }
        }
        // Slight horizontal shuffle within each row for organic overlap
        for (let i = rowTiles.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [rowTiles[i], rowTiles[j]] = [rowTiles[j], rowTiles[i]];
        }
        rows.push(rowTiles);
      }

      for (const row of rows) {
        for (const t of row) {
          drawPhotoTile(state.tileCanvas, t.x, t.y, t.sz, t.angle, state.mode);
        }
      }
    }

    // 3. Top Photo Star & Minimal Sparkles
    if (state.ornaments) {
      const starY = yTop - 78;
      const outerR = 92;
      const innerR = 40;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 6;
      drawStarPath(ctx, cx, starY, 5, outerR, innerR);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawStarPath(ctx, cx, starY, 5, outerR, innerR);
      ctx.clip();
      ctx.drawImage(state.tileCanvas, cx - outerR, starY - outerR, outerR * 2, outerR * 2);
      ctx.restore();

      ctx.save();
      drawStarPath(ctx, cx, starY, 5, outerR, innerR);
      ctx.strokeStyle = state.bg === 'white' ? '#0B0B0C' : '#FFFFFF';
      ctx.lineWidth = 4.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // Subtle monochrome sparkles around silhouette
      const sparkleColor = state.bg === 'black' ? 'rgba(255,255,255,0.75)' :
                           state.bg === 'white' ? 'rgba(11,11,12,0.55)' :
                           'rgba(180,180,190,0.85)';
      const sparkles = [
        { x: cx - 220, y: yTop + 60, r: 16 },
        { x: cx + 245, y: yTop + 140, r: 12 },
        { x: cx - 390, y: yTop + 480, r: 14 },
        { x: cx + 410, y: yTop + 560, r: 18 },
        { x: cx - 540, y: yTop + 980, r: 13 },
        { x: cx + 560, y: yTop + 1040, r: 15 },
        { x: cx - 680, y: yTop + 1420, r: 16 },
        { x: cx + 695, y: yTop + 1360, r: 12 }
      ];
      for (const sp of sparkles) {
        drawSparkle(ctx, sp.x, sp.y, sp.r, sparkleColor);
      }
    }
  }

  function loadImageFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const base = (file.name || 'tree-rep').replace(/\.[^.]+$/, '');
    state.fileName = base || 'tree-rep';

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        state.img = img;
        buildTileCanvases(img);
        dropZone.classList.add('is-hidden');
        previewStage.classList.remove('is-hidden');
        controlDock.classList.remove('is-hidden');
        renderTree();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  // File input & Dropzone events
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  replaceBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) loadImageFile(file);
    fileInput.value = '';
  });

  // Global drag & drop
  ['dragenter', 'dragover'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      e.preventDefault();
      dropZone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((ev) => {
    window.addEventListener(ev, (e) => {
      e.preventDefault();
      dropZone.classList.remove('is-dragover');
    });
  });

  window.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadImageFile(file);
  });

  // Clipboard paste support
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        loadImageFile(item.getAsFile());
        break;
      }
    }
  });

  // Segmented controls
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.mode = btn.dataset.mode;
      renderTree();
    });
  });

  document.querySelectorAll('[data-density]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-density]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.density = btn.dataset.density;
      renderTree();
    });
  });

  document.querySelectorAll('[data-bg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-bg]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.bg = btn.dataset.bg;
      canvasFrame.classList.remove('bg-checker', 'bg-white', 'bg-black');
      canvasFrame.classList.add(
        state.bg === 'white' ? 'bg-white' :
        state.bg === 'black' ? 'bg-black' : 'bg-checker'
      );
      renderTree();
    });
  });

  ornamentBtn.addEventListener('click', () => {
    state.ornaments = !state.ornaments;
    ornamentBtn.classList.toggle('is-toggled', state.ornaments);
    ornamentBtn.setAttribute('aria-pressed', String(state.ornaments));
    renderTree();
  });

  shuffleBtn.addEventListener('click', () => {
    state.seed = Math.floor(Math.random() * 1e9);
    renderTree();
  });

  // One-click PNG Export
  exportBtn.addEventListener('click', () => {
    if (!state.tileCanvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${state.fileName}-tree.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  });

  // Theme Toggle
  const savedTheme = localStorage.getItem('tree-rep-theme');
  if (savedTheme === 'dark' || savedTheme === 'light') {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }
  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('tree-rep-theme', next);
  });

  // Circular Help Popover
  let activeHelpBtn = null;

  function closeHelp() {
    helpPopover.classList.add('is-hidden');
    if (activeHelpBtn) {
      activeHelpBtn.classList.remove('is-open');
      activeHelpBtn = null;
    }
  }

  document.querySelectorAll('.help-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activeHelpBtn === btn) {
        closeHelp();
        return;
      }
      closeHelp();
      activeHelpBtn = btn;
      btn.classList.add('is-open');
      helpPopover.textContent = btn.dataset.help || '';
      helpPopover.classList.remove('is-hidden');

      const rect = btn.getBoundingClientRect();
      const popRect = helpPopover.getBoundingClientRect();
      let top = rect.bottom + 8;
      if (top + popRect.height > window.innerHeight - 12) {
        top = rect.top - popRect.height - 8;
      }
      let left = rect.left + rect.width / 2 - popRect.width / 2;
      left = Math.max(12, Math.min(window.innerWidth - popRect.width - 12, left));

      helpPopover.style.top = `${top}px`;
      helpPopover.style.left = `${left}px`;
    });
  });

  document.addEventListener('click', (e) => {
    if (!helpPopover.contains(e.target)) closeHelp();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeHelp();
  });
  window.addEventListener('resize', closeHelp);
})();
