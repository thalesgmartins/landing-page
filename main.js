(() => {
  'use strict';

  /* =========================================================================
     1. Live Clock (America/Sao_Paulo - BRT)
     ========================================================================= */
  const clockEl = document.getElementById('live-clock');
  const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  function updateClock() {
    if (!clockEl) return;
    const now = new Date();
    const formatted = timeFormatter.format(now);
    clockEl.textContent = `${formatted} BRT`;
    clockEl.setAttribute('datetime', now.toISOString());
  }

  updateClock();
  setInterval(updateClock, 500);

  /* =========================================================================
     2. Text Scramble Effect (180ms)
     ========================================================================= */
  const SCRAMBLE_GLYPHS = '0123456789ABCDEF/:_-+*#';
  const activeScrambles = new WeakMap();

  function scrambleText(el, targetText, duration = 180) {
    const prevRaf = activeScrambles.get(el);
    if (prevRaf) cancelAnimationFrame(prevRaf);

    const startTime = performance.now();
    const length = targetText.length;

    function step(now) {
      const progress = Math.min((now - startTime) / duration, 1);
      const revealedCount = Math.floor(progress * length);
      let output = '';

      for (let i = 0; i < length; i++) {
        const ch = targetText[i];
        if (ch === ' ' || ch === '[' || ch === ']' || i < revealedCount) {
          output += ch;
        } else {
          const randIdx = Math.floor(Math.random() * SCRAMBLE_GLYPHS.length);
          output += SCRAMBLE_GLYPHS[randIdx];
        }
      }

      el.textContent = output;

      if (progress < 1) {
        activeScrambles.set(el, requestAnimationFrame(step));
      } else {
        el.textContent = targetText;
        activeScrambles.delete(el);
      }
    }

    activeScrambles.set(el, requestAnimationFrame(step));
  }

  /* =========================================================================
     3. Navigation Links & Email Copy-to-Clipboard
     ========================================================================= */
  const navLinks = document.querySelectorAll('.nav-link');
  const emailBtn = document.getElementById('email-link');
  let emailCopied = false;
  let emailResetTimer = null;

  navLinks.forEach((link) => {
    const label = link.dataset.scramble || link.textContent.trim();

    const triggerScramble = () => {
      if (link === emailBtn && emailCopied) return;
      scrambleText(link, label, 180);
    };

    link.addEventListener('mouseenter', triggerScramble);
    link.addEventListener('focus', triggerScramble);
  });

  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    document.execCommand('copy');
    document.body.removeChild(helper);
  }

  if (emailBtn) {
    emailBtn.addEventListener('click', async () => {
      const email = emailBtn.dataset.email;
      const originalLabel = emailBtn.dataset.scramble || '[03] EMAIL';

      try {
        await copyToClipboard(email);
      } catch (_) {
        // Fallback silently if clipboard access is blocked
      }

      emailCopied = true;
      emailBtn.classList.add('is-copied');
      scrambleText(emailBtn, '[COPIADO]', 140);

      if (emailResetTimer) clearTimeout(emailResetTimer);
      emailResetTimer = setTimeout(() => {
        emailCopied = false;
        emailBtn.classList.remove('is-copied');
        scrambleText(emailBtn, originalLabel, 180);
      }, 2000);
    });
  }

  /* =========================================================================
     4. 3D Armillary Sphere + Ambient ASCII Constellations
     ========================================================================= */
  const canvas = document.getElementById('armillary-canvas');
  const stage = document.getElementById('stage');
  const modeIndicator = document.getElementById('mode-indicator');
  if (!canvas || !stage) return;

  const ctx = canvas.getContext('2d', { alpha: false });
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;
  reducedMotionQuery.addEventListener('change', (e) => {
    reducedMotion = e.matches;
  });

  // Rendering constants
  const BG_COLOR = '#050505';
  const ASCII_RAMP = ' .:-=+*#%@';
  const RAMP_LEN = ASCII_RAMP.length;
  const STAR_GLYPHS = ['·', '.', '+', '·', '.', '×', '·'];

  // 4x4 Bayer matrix normalized [0, 1) for ordered halftone dithering
  const BAYER_4X4 = [
    0 / 16, 8 / 16, 2 / 16, 10 / 16,
    12 / 16, 4 / 16, 14 / 16, 6 / 16,
    3 / 16, 11 / 16, 1 / 16, 9 / 16,
    15 / 16, 7 / 16, 13 / 16, 5 / 16,
  ];

  // Pre-computed grayscale palette (32 shades from #242424 to #F5F5F5)
  const PALETTE_SIZE = 32;
  const PALETTE = new Array(PALETTE_SIZE);
  for (let i = 0; i < PALETTE_SIZE; i++) {
    const t = i / (PALETTE_SIZE - 1);
    const v = Math.round(36 + t * (245 - 36));
    PALETTE[i] = `rgb(${v},${v},${v})`;
  }

  // Directional lighting vectors (normalized)
  const LIGHT_KEY = normalize3(-0.46, -0.52, 0.72);
  const LIGHT_RIM = normalize3(0.62, 0.44, -0.65);

  function normalize3(x, y, z) {
    const len = Math.hypot(x, y, z) || 1;
    return [x / len, y / len, z / len];
  }

  // Deterministic PRNG (Mulberry32) for stable constellation layout
  function createRng(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Geometry builders
  function buildTorusRing(majorR, minorR, uSteps, vSteps) {
    const pts = [];
    for (let iu = 0; iu < uSteps; iu++) {
      const u = (iu / uSteps) * Math.PI * 2;
      const cosU = Math.cos(u);
      const sinU = Math.sin(u);

      // Subtle degree graduation ticks every 15 degrees
      const isTick = iu % 15 === 0;
      const rScale = isTick ? 1.15 : 1.0;

      for (let iv = 0; iv < vSteps; iv++) {
        const v = (iv / vSteps) * Math.PI * 2;
        const cosV = Math.cos(v);
        const sinV = Math.sin(v);

        const radial = majorR + minorR * rScale * cosV;
        const x = radial * cosU;
        const y = minorR * rScale * sinV;
        const z = radial * sinU;

        const nx = cosV * cosU;
        const ny = sinV;
        const nz = cosV * sinU;

        pts.push(x, y, z, nx, ny, nz);
      }
    }
    return new Float32Array(pts);
  }

  function buildFibonacciSphere(radius, count) {
    const pts = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;

      const nx = Math.cos(theta) * rAtY;
      const ny = y;
      const nz = Math.sin(theta) * rAtY;

      pts.push(nx * radius, ny * radius, nz * radius, nx, ny, nz);
    }
    return new Float32Array(pts);
  }

  function buildPolarAxis(halfLen, steps) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = -halfLen + t * halfLen * 2;
      pts.push(0, y, 0, -0.35, 0, 0.93);
    }
    return new Float32Array(pts);
  }

  // Armillary Sphere components — denser sampling & calmer orbital motion for crisp legibility
  const RINGS = [
    {
      // Outer Meridian Ring
      data: buildTorusRing(1.0, 0.036, 220, 10),
      tiltX: 0.24,
      tiltZ: 0.14,
      speedX: 0.02,
      speedY: 0.14,
      speedZ: 0.01,
      phase: 0.0,
      brightness: 1.04,
    },
    {
      // Ecliptic Ring (~23.5 deg obliquity)
      data: buildTorusRing(0.86, 0.04, 200, 10),
      tiltX: 0.42,
      tiltZ: -0.38,
      speedX: -0.05,
      speedY: 0.19,
      speedZ: 0.03,
      phase: 1.1,
      brightness: 0.98,
    },
    {
      // Equatorial Ring
      data: buildTorusRing(0.73, 0.032, 180, 10),
      tiltX: 1.18,
      tiltZ: 0.26,
      speedX: 0.04,
      speedY: -0.15,
      speedZ: -0.05,
      phase: 2.4,
      brightness: 0.9,
    },
    {
      // Inner Colure Ring
      data: buildTorusRing(0.59, 0.028, 156, 8),
      tiltX: -0.78,
      tiltZ: 1.12,
      speedX: 0.09,
      speedY: 0.11,
      speedZ: 0.06,
      phase: 3.9,
      brightness: 0.84,
    },
  ];

  const CORE_SPHERE = buildFibonacciSphere(0.34, 300);
  const POLAR_AXIS = buildPolarAxis(1.03, 52);

  // Constellation field (HA onboarding-inspired subtle connected nodes)
  let constellationNodes = [];
  let constellationEdges = [];

  function buildConstellations(w, h) {
    const isMobile = window.innerWidth < 768;
    const rng = createRng(42071);
    const targetCount = isMobile ? 12 : 26;
    const padX = isMobile ? 28 : 52;
    const padY = isMobile ? 28 : 42;

    const halfW = w * 0.5;
    const halfH = h * 0.5;
    // Keep a generous clear halo around the central armillary sphere
    const clearRadius = Math.min(w, h) * (isMobile ? 0.43 : 0.41);
    const clearR2 = clearRadius * clearRadius;
    const minDist = isMobile ? 54 : 74;
    const minDist2 = minDist * minDist;

    const nodes = [];
    let attempts = 0;

    while (nodes.length < targetCount && attempts < targetCount * 28) {
      attempts++;
      const x = padX + rng() * Math.max(1, w - padX * 2);
      const y = padY + rng() * Math.max(1, h - padY * 2);

      // Exclude center sphere zone
      const dcx = x - halfW;
      const dcy = y - halfH;
      if (dcx * dcx + dcy * dcy < clearR2) continue;

      // Avoid clumping
      let tooClose = false;
      for (let i = 0; i < nodes.length; i++) {
        const dx = x - nodes[i].bx;
        const dy = y - nodes[i].by;
        if (dx * dx + dy * dy < minDist2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      nodes.push({
        bx: x,
        by: y,
        x,
        y,
        depth: 0.35 + rng() * 0.55,
        phase: rng() * Math.PI * 2,
        driftSpeed: 0.22 + rng() * 0.3,
        driftAmp: 2.0 + rng() * 3.0,
        glyph: STAR_GLYPHS[Math.floor(rng() * STAR_GLYPHS.length)],
        isHub: rng() > 0.78,
      });
    }

    // Connect only very close neighbors into small, sparse micro-constellations
    const maxEdgeDist = isMobile ? 76 : 108;
    const maxEdgeDist2 = maxEdgeDist * maxEdgeDist;
    const maxEdges = isMobile ? 4 : 9;
    const edges = [];
    const degree = new Int8Array(nodes.length);

    for (let i = 0; i < nodes.length && edges.length < maxEdges; i++) {
      for (let j = i + 1; j < nodes.length && edges.length < maxEdges; j++) {
        if (degree[i] >= 2 || degree[j] >= 1) continue;
        const dx = nodes[i].bx - nodes[j].bx;
        const dy = nodes[i].by - nodes[j].by;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxEdgeDist2) continue;

        // Avoid edges cutting across the central sphere
        const mx = (nodes[i].bx + nodes[j].bx) * 0.5 - halfW;
        const my = (nodes[i].by + nodes[j].by) * 0.5 - halfH;
        if (mx * mx + my * my < clearR2 * 0.9) continue;

        edges.push([i, j, Math.sqrt(d2) / maxEdgeDist]);
        degree[i]++;
        degree[j]++;
      }
    }

    constellationNodes = nodes;
    constellationEdges = edges;
  }

  // Viewport & grid state
  let width = 0;
  let height = 0;
  let dpr = 1;
  let cellW = 8.5;
  let cellH = 13.5;
  let fontSize = 12;
  let cols = 0;
  let rows = 0;
  let zBuf = new Float32Array(0);
  let lumBuf = new Float32Array(0);
  let focusBuf = new Float32Array(0);

  // Interaction state
  let renderMode = 'ASCII'; // 'ASCII' | 'DITHER'
  let pointerActive = false;
  let targetTiltX = 0;
  let targetTiltY = 0;
  let currentTiltX = 0;
  let currentTiltY = 0;
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let currentParallaxX = 0;
  let currentParallaxY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let smoothPointerX = 0;
  let smoothPointerY = 0;
  let pointerEnergy = 0;

  let modeFlashTimer = null;

  function resize() {
    const rect = stage.getBoundingClientRect();
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isMobile = window.innerWidth < 768;
    if (isMobile) {
      cellW = 7.5;
      cellH = 11.5;
      fontSize = 10.5;
    } else {
      cellW = 8.5;
      cellH = 13.5;
      fontSize = 12;
    }

    cols = Math.max(1, Math.floor(width / cellW));
    rows = Math.max(1, Math.floor(height / cellH));

    const total = cols * rows;
    zBuf = new Float32Array(total);
    lumBuf = new Float32Array(total);
    focusBuf = new Float32Array(total);

    buildConstellations(width, height);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  resize();

  // Pointer tracking (gentle parallax tilt + local spotlight focus)
  function updatePointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    if (!pointerActive) {
      smoothPointerX = x;
      smoothPointerY = y;
    }
    pointerX = x;
    pointerY = y;

    const nx = (x / rect.width) * 2 - 1;
    const ny = (y / rect.height) * 2 - 1;

    // Subtle, controlled tilt so the sphere always stays crisp and readable
    targetTiltY = nx * 0.16;
    targetTiltX = -ny * 0.12;
    targetParallaxX = -nx * 10;
    targetParallaxY = -ny * 8;
    pointerActive = true;
  }

  canvas.addEventListener('pointermove', (e) => {
    updatePointer(e.clientX, e.clientY);
  });

  function clearPointer() {
    pointerActive = false;
    targetTiltX = 0;
    targetTiltY = 0;
    targetParallaxX = 0;
    targetParallaxY = 0;
  }

  canvas.addEventListener('pointerleave', clearPointer);
  canvas.addEventListener('pointercancel', clearPointer);

  // Mode toggle on click or keyboard activation
  function toggleRenderMode() {
    renderMode = renderMode === 'ASCII' ? 'DITHER' : 'ASCII';
    if (modeIndicator) {
      const label = `MODE: ${renderMode}`;
      modeIndicator.classList.add('is-flashing');
      scrambleText(modeIndicator, label, 180);
      if (modeFlashTimer) clearTimeout(modeFlashTimer);
      modeFlashTimer = setTimeout(() => {
        modeIndicator.classList.remove('is-flashing');
      }, 360);
    }
  }

  canvas.addEventListener('click', toggleRenderMode);
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleRenderMode();
    }
  });

  // Rotation helper: applies Rx -> Ry -> Rz
  function computeTrig(rx, ry, rz) {
    return {
      cx: Math.cos(rx),
      sx: Math.sin(rx),
      cy: Math.cos(ry),
      sy: Math.sin(ry),
      cz: Math.cos(rz),
      sz: Math.sin(rz),
    };
  }

  function renderConstellations(time) {
    if (!constellationNodes.length) return;

    const hoverRadius = 125;
    const hoverR2 = hoverRadius * hoverRadius;
    const hasPointer = pointerEnergy > 0.01;

    // Update animated node positions
    for (let i = 0; i < constellationNodes.length; i++) {
      const n = constellationNodes[i];
      const driftX = Math.cos(time * n.driftSpeed + n.phase) * n.driftAmp;
      const driftY = Math.sin(time * n.driftSpeed * 0.85 + n.phase) * n.driftAmp;
      n.x = n.bx + driftX + currentParallaxX * n.depth;
      n.y = n.by + driftY + currentParallaxY * n.depth;
    }

    // 1. Draw delicate constellation connecting lines
    ctx.lineWidth = 1;
    for (let i = 0; i < constellationEdges.length; i++) {
      const [aIdx, bIdx, distNorm] = constellationEdges[i];
      const a = constellationNodes[aIdx];
      const b = constellationNodes[bIdx];

      let alpha = (1 - distNorm * 0.5) * 0.045;

      if (hasPointer) {
        const mx = (a.x + b.x) * 0.5 - smoothPointerX;
        const my = (a.y + b.y) * 0.5 - smoothPointerY;
        const d2 = mx * mx + my * my;
        if (d2 < hoverR2) {
          const proximity = 1 - Math.sqrt(d2) / hoverRadius;
          alpha += proximity * 0.075 * pointerEnergy;
        }
      }

      ctx.strokeStyle = `rgba(245, 245, 245, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // 2. Draw constellation ASCII glyphs / dither dots
    if (renderMode === 'ASCII') {
      ctx.font = `400 9px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < constellationNodes.length; i++) {
        const n = constellationNodes[i];
        const twinkle = 0.74 + 0.26 * Math.sin(time * 1.0 + n.phase * 2.1);
        let alpha = (n.isHub ? 0.25 : 0.14) * twinkle;

        if (hasPointer) {
          const dx = n.x - smoothPointerX;
          const dy = n.y - smoothPointerY;
          const d2 = dx * dx + dy * dy;
          if (d2 < hoverR2) {
            const proximity = 1 - Math.sqrt(d2) / hoverRadius;
            alpha = Math.min(0.6, alpha + proximity * 0.28 * pointerEnergy);
          }
        }

        ctx.fillStyle = `rgba(245, 245, 245, ${alpha.toFixed(3)})`;
        ctx.fillText(n.glyph, n.x, n.y);
      }
    } else {
      for (let i = 0; i < constellationNodes.length; i++) {
        const n = constellationNodes[i];
        const twinkle = 0.76 + 0.24 * Math.sin(time * 1.0 + n.phase * 2.1);
        let alpha = (n.isHub ? 0.24 : 0.14) * twinkle;
        let r = n.isHub ? 1.2 : 0.85;

        if (hasPointer) {
          const dx = n.x - smoothPointerX;
          const dy = n.y - smoothPointerY;
          const d2 = dx * dx + dy * dy;
          if (d2 < hoverR2) {
            const proximity = 1 - Math.sqrt(d2) / hoverRadius;
            alpha = Math.min(0.6, alpha + proximity * 0.28 * pointerEnergy);
            r += proximity * 0.45 * pointerEnergy;
          }
        }

        ctx.fillStyle = `rgba(245, 245, 245, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function projectAndPlot(
    data,
    localTrig,
    globalTrig,
    brightnessScale,
    halfW,
    halfH,
    sphereScale,
    focusRadius,
    pushStrength,
    gridOffsetX,
    gridOffsetY
  ) {
    const { cx: lcx, sx: lsx, cy: lcy, sy: lsy, cz: lcz, sz: lsz } = localTrig;
    const { cx: gcx, sx: gsx, cy: gcy, sy: gsy } = globalTrig;

    const camDist = 3.35;
    const focusR2 = focusRadius * focusRadius;
    const hasPointer = pointerEnergy > 0.01;

    for (let i = 0; i < data.length; i += 6) {
      const px = data[i];
      const py = data[i + 1];
      const pz = data[i + 2];
      const pnx = data[i + 3];
      const pny = data[i + 4];
      const pnz = data[i + 5];

      // Local rotation: X -> Y -> Z
      const y1 = py * lcx - pz * lsx;
      const z1 = py * lsx + pz * lcx;
      const x2 = px * lcy + z1 * lsy;
      const z2 = -px * lsy + z1 * lcy;
      const x3 = x2 * lcz - y1 * lsz;
      const y3 = x2 * lsz + y1 * lcz;
      const z3 = z2;

      // Global subtle mouse tilt + base inclination: Y -> X
      const gx = x3 * gcy + z3 * gsy;
      const gz1 = -x3 * gsy + z3 * gcy;
      const gy = y3 * gcx - gz1 * gsx;
      const gz = y3 * gsx + gz1 * gcx;

      // Perspective projection
      const denom = camDist - gz;
      if (denom <= 0.2) continue;
      const proj = camDist / denom;

      let sx = halfW + gx * sphereScale * proj;
      let sy = halfH + gy * sphereScale * proj;
      let focus = 0;

      // Subtle local spotlight + micro-displacement (keeps silhouette crisp)
      if (hasPointer) {
        const dx = sx - smoothPointerX;
        const dy = sy - smoothPointerY;
        const d2 = dx * dx + dy * dy;
        if (d2 < focusR2 && d2 > 0.001) {
          const dist = Math.sqrt(d2);
          const falloff = 1 - dist / focusRadius;
          const push = falloff * falloff * pushStrength * pointerEnergy;
          sx += (dx / dist) * push;
          sy += (dy / dist) * push;
          focus = falloff * pointerEnergy;
        }
      }

      const col = Math.floor((sx - gridOffsetX) / cellW);
      const row = Math.floor((sy - gridOffsetY) / cellH);

      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;

      const idx = row * cols + col;
      if (gz <= zBuf[idx]) continue;

      // Rotate normal only if point passes Z-buffer
      const ny1 = pny * lcx - pnz * lsx;
      const nz1 = pny * lsx + pnz * lcx;
      const nx2 = pnx * lcy + nz1 * lsy;
      const nz2 = -pnx * lsy + nz1 * lcy;
      const nx3 = nx2 * lcz - ny1 * lsz;
      const ny3 = nx2 * lsz + ny1 * lcz;
      const nz3 = nz2;

      const gnx = nx3 * gcy + nz3 * gsy;
      const gnz1 = -nx3 * gsy + nz3 * gcy;
      const gny = ny3 * gcx - gnz1 * gsx;
      const gnz = ny3 * gsx + gnz1 * gcx;

      // Crisp Digital Chiaroscuro lighting
      const keyDot = Math.max(
        0,
        gnx * LIGHT_KEY[0] + gny * LIGHT_KEY[1] + gnz * LIGHT_KEY[2]
      );
      const rimDot = Math.max(
        0,
        gnx * LIGHT_RIM[0] + gny * LIGHT_RIM[1] + gnz * LIGHT_RIM[2]
      );

      // Clear front-to-back depth contrast
      const depthNorm = Math.max(0.14, Math.min(1.0, (gz + 1.15) / 2.2));
      const spec = Math.pow(keyDot, 5) * 0.32;
      let lum = (0.12 + keyDot * 0.78 + rimDot * 0.14 + spec) * depthNorm * brightnessScale;

      if (focus > 0) {
        lum = Math.min(1.0, lum + focus * 0.24);
      }

      zBuf[idx] = gz;
      lumBuf[idx] = Math.max(0.06, Math.min(1.0, lum));
      focusBuf[idx] = focus;
    }
  }

  let simTime = 0;
  let lastFrameTime = performance.now();
  let rafId = null;

  function renderFrame(now) {
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    // Advance simulation time smoothly
    const speedMult = reducedMotion ? 0.08 : 1.0;
    simTime += dt * speedMult;

    // Smooth, composed mouse lerp
    const tiltLerp = 1 - Math.exp(-dt * 4.2);
    currentTiltX += (targetTiltX - currentTiltX) * tiltLerp;
    currentTiltY += (targetTiltY - currentTiltY) * tiltLerp;
    currentParallaxX += (targetParallaxX - currentParallaxX) * tiltLerp;
    currentParallaxY += (targetParallaxY - currentParallaxY) * tiltLerp;

    const targetEnergy = pointerActive ? 1 : 0;
    pointerEnergy += (targetEnergy - pointerEnergy) * (1 - Math.exp(-dt * 7.5));
    if (pointerActive) {
      const ptrLerp = 1 - Math.exp(-dt * 16.0);
      smoothPointerX += (pointerX - smoothPointerX) * ptrLerp;
      smoothPointerY += (pointerY - smoothPointerY) * ptrLerp;
    }

    // Paint background + ambient constellations first
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, width, height);
    renderConstellations(simTime);

    // Clear 3D buffers
    zBuf.fill(-999);
    lumBuf.fill(0);
    focusBuf.fill(0);

    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const minDim = Math.min(width, height);
    const isMobile = window.innerWidth < 768;
    const sphereScale = minDim * (isMobile ? 0.36 : 0.34);
    const focusRadius = isMobile ? 44 : 60;
    const pushStrength = isMobile ? 4 : 5.5;

    const gridOffsetX = (width - cols * cellW) * 0.5;
    const gridOffsetY = (height - rows * cellH) * 0.5;

    // Global camera / subtle mouse tilt
    const globalTrig = computeTrig(
      0.26 + currentTiltX,
      simTime * 0.11 + currentTiltY,
      0
    );

    // 1. Plot the 4 concentric armillary rings
    for (let r = 0; r < RINGS.length; r++) {
      const ring = RINGS[r];
      const localTrig = computeTrig(
        ring.tiltX + simTime * ring.speedX + ring.phase,
        simTime * ring.speedY + ring.phase * 0.7,
        ring.tiltZ + simTime * ring.speedZ
      );
      projectAndPlot(
        ring.data,
        localTrig,
        globalTrig,
        ring.brightness,
        halfW,
        halfH,
        sphereScale,
        focusRadius,
        pushStrength,
        gridOffsetX,
        gridOffsetY
      );
    }

    // 2. Plot polar axis spindle
    const axisTrig = computeTrig(0.24, simTime * 0.14, 0.14);
    projectAndPlot(
      POLAR_AXIS,
      axisTrig,
      globalTrig,
      0.58,
      halfW,
      halfH,
      sphereScale,
      focusRadius,
      pushStrength,
      gridOffsetX,
      gridOffsetY
    );

    // 3. Plot inner dotted core sphere
    const coreTrig = computeTrig(
      0.32 + simTime * 0.08,
      -simTime * 0.24,
      0.18
    );
    projectAndPlot(
      CORE_SPHERE,
      coreTrig,
      globalTrig,
      0.98,
      halfW,
      halfH,
      sphereScale,
      focusRadius,
      pushStrength,
      gridOffsetX,
      gridOffsetY
    );

    // Render 3D Armillary Sphere on top of constellations
    if (renderMode === 'ASCII') {
      ctx.font = `400 ${fontSize}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      let lastColorIdx = -1;

      for (let row = 0; row < rows; row++) {
        const py = gridOffsetY + (row + 0.5) * cellH;
        const rowOffset = row * cols;

        for (let col = 0; col < cols; col++) {
          const idx = rowOffset + col;
          const lum = lumBuf[idx];
          if (lum <= 0) continue;

          const rampIdx = Math.min(
            RAMP_LEN - 1,
            Math.max(1, Math.floor(lum * (RAMP_LEN - 1) + 0.5))
          );
          const ch = ASCII_RAMP[rampIdx];

          const colorIdx = Math.min(
            PALETTE_SIZE - 1,
            Math.max(0, Math.floor(lum * (PALETTE_SIZE - 1)))
          );
          if (colorIdx !== lastColorIdx) {
            ctx.fillStyle = PALETTE[colorIdx];
            lastColorIdx = colorIdx;
          }

          const px = gridOffsetX + (col + 0.5) * cellW;
          ctx.fillText(ch, px, py);
        }
      }
    } else {
      // DITHER mode: variable-size circular halftone dots
      const maxDotR = Math.min(cellW, cellH) * 0.42;
      let lastColorIdx = -1;

      for (let row = 0; row < rows; row++) {
        const py = gridOffsetY + (row + 0.5) * cellH;
        const rowOffset = row * cols;
        const bayerRow = (row & 3) * 4;

        for (let col = 0; col < cols; col++) {
          const idx = rowOffset + col;
          const lum = lumBuf[idx];
          if (lum <= 0) continue;

          const threshold = BAYER_4X4[bayerRow + (col & 3)];
          const ditheredLum = lum + (threshold - 0.5) * 0.14;
          if (ditheredLum < 0.08) continue;

          const radius = Math.max(0.75, Math.min(maxDotR, ditheredLum * maxDotR));
          const colorIdx = Math.min(
            PALETTE_SIZE - 1,
            Math.max(0, Math.floor(lum * (PALETTE_SIZE - 1)))
          );
          if (colorIdx !== lastColorIdx) {
            ctx.fillStyle = PALETTE[colorIdx];
            lastColorIdx = colorIdx;
          }

          const px = gridOffsetX + (col + 0.5) * cellW;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    rafId = requestAnimationFrame(renderFrame);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (rafId === null) {
      lastFrameTime = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    }
  });

  rafId = requestAnimationFrame(renderFrame);
})();
