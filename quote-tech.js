/* quote-tech.js — vanilla canvas port of the TechText effect for the quote section.
   Dashed outline letters that assemble from scattered positions, drifting specks,
   cursor repulsion, click kick, draggable + selectable letters, sweep, hover labels. */
(function () {
  const host = document.getElementById('quoteTech');
  if (!host) return;

  // ---- settings (mirrors your TechText props) ----
  const cfg = {
    dashLength: 2, dashGap: 2, strokeWidth: 1,
    specks: 32,              // specks per line
    introDuration: 2.2,
    reach: 200, softness: 0.7, bounce: 0.4,
    accent: '#6366f1',
    ink: '240,237,232',   // refreshed from --white on theme change
    clickKick: true, selection: true, labels: true, draggable: true, sweep: true
  };

  function readInk() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--white').trim().replace('#', '');
    const h = v.length === 3 ? v.replace(/./g, '$&$&') : v;
    if (!/^[0-9a-f]{6}$/i.test(h)) return '240,237,232';
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(',');
  }
  cfg.ink = readInk();
  new MutationObserver(() => { cfg.ink = readInk(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const LINES = [
    { t: 'jack of', k: 0 },
    { t: 'all trades,', k: 0 },
    { t: 'master of none —', k: 0 },
    { t: 'STILL BETTER THAN', k: 1 },
    { t: 'MASTER OF ONE.', k: 1 }
  ];
  const FONT = '"Bebas Neue", sans-serif';
  const MONO = '"DM Mono", monospace';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, dpr = 1;
  let letters = [], specks = [], lineBoxes = [];
  let visible = false, started = false, t0 = 0, raf = 0, ready = false;
  const mouse = { x: -9999, y: -9999 };
  let hover = null, selected = null, drag = null;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

  function build() {
    W = host.clientWidth;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    const s0 = clamp(W * 0.08, 40, 120);
    const s1 = clamp(W * 0.11, 52, 160);
    const sizes = [s0, s1];
    const ls = 0.02;

    letters = []; lineBoxes = [];
    let y = 12;
    LINES.forEach((ln, li) => {
      let size = sizes[ln.k];
      ctx.font = `${size}px ${FONT}`;
      const adv = c => ctx.measureText(c).width + size * ls;
      let total = [...ln.t].reduce((a, c) => a + adv(c), 0) - size * ls;
      if (total > W * 0.96) { size *= (W * 0.96) / total; ctx.font = `${size}px ${FONT}`; total = [...ln.t].reduce((a, c) => a + adv(c), 0) - size * ls; }
      const base = y + size * 0.8;
      let x = 0;
      [...ln.t].forEach(ch => {
        const w = ctx.measureText(ch).width;
        if (ch !== ' ') {
          const a = Math.random() * Math.PI * 2, d = 80 + Math.random() * 220;
          letters.push({
            ch, x, y: base, w, size, k: ln.k, line: li,
            ox: 0, oy: 0, vx: 0, vy: 0,
            sx: Math.cos(a) * d, sy: Math.sin(a) * d,
            order: letters.length
          });
        }
        x += w + size * ls;
      });
      lineBoxes.push({ y, size });
      y += size * (ln.k ? 0.98 : 0.95) + (li === 2 ? 14 : 2);
    });
    H = Math.ceil(y + 8);

    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    letters.forEach(l => l.order /= Math.max(1, letters.length - 1));

    buildSpecks();
  }

  function buildSpecks() {
    // sample points inside the glyphs from an offscreen mask
    const m = document.createElement('canvas'); m.width = W; m.height = H;
    const mc = m.getContext('2d');
    mc.fillStyle = '#fff';
    letters.forEach(l => { mc.font = `${l.size}px ${FONT}`; mc.fillText(l.ch, l.x, l.y); });
    const data = mc.getImageData(0, 0, W, H).data;
    const pts = [];
    for (let py = 0; py < H; py += 3) for (let px = 0; px < W; px += 3) {
      if (data[(py * W + px) * 4 + 3] > 128) pts.push([px, py]);
    }
    const n = cfg.specks * LINES.length;
    specks = [];
    for (let i = 0; i < n && pts.length; i++) {
      const p = pts[(Math.random() * pts.length) | 0];
      specks.push({
        tx: p[0], ty: p[1],
        x: Math.random() * W, y: Math.random() * H,
        vx: 0, vy: 0, ph: Math.random() * 6.28, r: 0.8 + Math.random() * 1.1
      });
    }
  }

  function kick(px, py, power) {
    const R = cfg.reach * 1.2;
    letters.forEach(l => {
      const cx = l.x + l.w / 2 + l.ox, cy = l.y - l.size * 0.36 + l.oy;
      const dx = cx - px, dy = cy - py, d = Math.hypot(dx, dy) || 1;
      if (d < R) { const f = Math.pow(1 - d / R, 1.3) * power; l.vx += (dx / d) * f; l.vy += (dy / d) * f; }
    });
    specks.forEach(s => {
      const dx = s.x - px, dy = s.y - py, d = Math.hypot(dx, dy) || 1;
      if (d < R) { const f = Math.pow(1 - d / R, 1.3) * power * 1.4; s.vx += (dx / d) * f; s.vy += (dy / d) * f; }
    });
  }

  function hit(px, py) {
    for (let i = letters.length - 1; i >= 0; i--) {
      const l = letters[i];
      const x = l.x + l.ox, y = l.y + l.oy;
      if (px >= x - 2 && px <= x + l.w + 2 && py >= y - l.size * 0.74 && py <= y + 2) return l;
    }
    return null;
  }

  function step(time, intro) {
    const damp = 0.6 + cfg.bounce * 0.3;
    const spring = 0.06;
    const expo = 1 + (1 - cfg.softness) * 1.5;
    letters.forEach(l => {
      if (l === drag) return;
      const cx = l.x + l.w / 2 + l.ox, cy = l.y - l.size * 0.36 + l.oy;
      const dx = cx - mouse.x, dy = cy - mouse.y, d = Math.hypot(dx, dy) || 1;
      if (d < cfg.reach) {
        const f = Math.pow(1 - d / cfg.reach, expo) * 1.6;
        l.vx += (dx / d) * f; l.vy += (dy / d) * f;
      }
      l.vx += -l.ox * spring; l.vy += -l.oy * spring;
      l.vx *= damp; l.vy *= damp;
      l.ox += l.vx; l.oy += l.vy;
    });
    const sk = 0.01 + 0.07 * ease(intro);
    specks.forEach(s => {
      const tx = s.tx + Math.sin(time * 0.8 + s.ph) * 3, ty = s.ty + Math.cos(time * 0.7 + s.ph) * 3;
      const dx = s.x - mouse.x, dy = s.y - mouse.y, d = Math.hypot(dx, dy) || 1;
      if (d < cfg.reach) { const f = Math.pow(1 - d / cfg.reach, expo) * 2.2; s.vx += (dx / d) * f; s.vy += (dy / d) * f; }
      s.vx += (tx - s.x) * sk; s.vy += (ty - s.y) * sk;
      s.vx *= 0.82; s.vy *= 0.82;
      s.x += s.vx; s.y += s.vy;
    });
  }

  function drawLetter(l, p, time, stroke, alpha) {
    const e = ease(p);
    const x = l.x + l.ox + l.sx * (1 - e), y = l.y + l.oy + l.sy * (1 - e);
    ctx.font = `${l.size}px ${FONT}`;
    ctx.globalAlpha = alpha * (0.15 + 0.85 * e);
    ctx.setLineDash([cfg.dashLength, cfg.dashGap]);
    ctx.lineDashOffset = -time * 6;
    ctx.lineWidth = cfg.strokeWidth;
    ctx.strokeStyle = stroke;
    ctx.strokeText(l.ch, x, y);
    return { x, y, e };
  }

  function frame(now) {
    raf = visible ? requestAnimationFrame(frame) : 0;
    const time = (now - t0) / 1000;
    const intro = reduced ? 1 : clamp(time / cfg.introDuration, 0, 1);
    step(time, intro);

    ctx.clearRect(0, 0, W, H);
    ctx.save();

    // letters
    const stagger = 0.55;
    const sweepX = cfg.sweep ? ((time * 0.28) % 1.5 - 0.25) * W : -9999;
    hover = drag || hit(mouse.x, mouse.y);

    letters.forEach(l => {
      const p = clamp(intro * (1 + stagger) - l.order * stagger, 0, 1);
      const col = l.k ? `rgba(${cfg.ink},0.95)` : `rgba(${cfg.ink},0.72)`;
      const pos = drawLetter(l, p, time, col, 1);
      // filled punch lines fade in once assembled
      if (l.k) {
        ctx.setLineDash([]);
        ctx.globalAlpha = Math.pow(p, 3) * 0.95;
        ctx.fillStyle = `rgb(${cfg.ink})`;
        ctx.fillText(l.ch, pos.x, pos.y);
      }
      // sweep highlight
      const dd = Math.abs(l.x + l.w / 2 - sweepX);
      if (dd < 90 && p > 0.9) {
        drawLetter(l, p, time, cfg.accent, 1 - dd / 90);
      }
      if (l === hover || l === selected) drawLetter(l, p, time, cfg.accent, 1);
    });
    ctx.setLineDash([]);

    // specks
    specks.forEach(s => {
      const near = Math.hypot(s.x - mouse.x, s.y - mouse.y) < cfg.reach * 0.6;
      ctx.globalAlpha = near ? 0.95 : 0.5 * (0.3 + 0.7 * ease(intro));
      ctx.fillStyle = near ? cfg.accent : `rgb(${cfg.ink})`;
      ctx.fillRect(s.x - s.r / 2, s.y - s.r / 2, s.r, s.r);
    });

    // selection box + labels
    const boxes = [];
    if (cfg.selection && selected) boxes.push([selected, 'selected']);
    if (cfg.labels && hover && hover !== selected && intro >= 1) boxes.push([hover, null]);
    boxes.forEach(([l, tag]) => {
      const x = l.x + l.ox, y = l.y + l.oy - l.size * 0.74, w = l.w, h = l.size * 0.76;
      ctx.globalAlpha = 1; ctx.strokeStyle = cfg.accent; ctx.lineWidth = 1;
      ctx.setLineDash(tag ? [3, 3] : []);
      if (tag) ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
      else {
        const c = 6; ctx.beginPath();
        [[x - 4, y - 4, 1, 1], [x + w + 4, y - 4, -1, 1], [x - 4, y + h + 4, 1, -1], [x + w + 4, y + h + 4, -1, -1]].forEach(([cx, cy, sx, sy]) => {
          ctx.moveTo(cx + c * sx, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + c * sy);
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (cfg.labels) {
        ctx.font = `9px ${MONO}`; ctx.fillStyle = cfg.accent;
        const label = `${l.ch}  ${Math.round(l.x + l.ox)}, ${Math.round(l.y + l.oy)}${tag ? '  · ' + tag : ''}`;
        ctx.fillText(label, x - 4, Math.max(10, y - 10));
      }
    });

    ctx.restore();
    ctx.globalAlpha = 1;
    canvas.style.cursor = 'none';
  }

  // ---- input ----
  function pos(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  window.addEventListener('pointermove', e => {
    const [x, y] = pos(e);
    if (x < -cfg.reach || y < -cfg.reach || x > W + cfg.reach || y > H + cfg.reach) { mouse.x = mouse.y = -9999; }
    else { mouse.x = x; mouse.y = y; }
    if (drag) { drag.ox = x - drag.gx - drag.x; drag.oy = y - drag.gy - drag.y; drag.vx = drag.vy = 0; }
  }, { passive: true });
  canvas.addEventListener('pointerleave', () => { if (!drag) mouse.x = mouse.y = -9999; });
  canvas.addEventListener('pointerdown', e => {
    const [x, y] = pos(e);
    const l = hit(x, y);
    if (l && cfg.draggable) {
      drag = l; l.gx = x - l.x - l.ox; l.gy = y - l.y - l.oy;
      if (cfg.selection) selected = l;
      canvas.setPointerCapture(e.pointerId);
    } else {
      selected = null;
      if (cfg.clickKick) kick(x, y, 14);
    }
  });
  const release = () => { drag = null; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // ---- lifecycle ----
  function start() {
    if (!ready) return;
    if (!started) { started = true; t0 = performance.now(); }
    if (!raf) raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(es => {
    visible = es[0].isIntersecting;
    if (visible) start();
  }, { threshold: 0.25 }).observe(host);

  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const prog = started ? (performance.now() - t0) / 1000 : 0;
      build();
      if (prog >= cfg.introDuration * 1.6) letters.forEach(l => { l.sx = l.sy = 0; });
    }, 150);
  });

  Promise.all([
    document.fonts.load(`100px ${FONT}`),
    document.fonts.load(`10px ${MONO}`)
  ]).catch(() => {}).then(() => { build(); ready = true; if (visible) start(); });
})();
