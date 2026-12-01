/* Ambiente del fondo. Escenas (según <body data-scene="...">):
   - sin atributo / "torii": niebla y pétalos de sakura
   - "rain": lluvia, ondas en el suelo mojado y bruma baja
   - "cemetery": niebla, pocos pétalos y almas flotantes (hitodama)
   Crea su propio <canvas id="atmosphere"> (el CSS lo coloca entre el fondo y el contenido). */
(() => {
  'use strict';
  if (window.__atmosphere) return;
  window.__atmosphere = true;

  // Si el sistema pide menos animación, no se apaga el efecto: se vuelve un modo calmado
  // (más lento y con menos partículas), en vez de dejarlo congelado.
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const CALM_SPEED = 0.3;   // velocidad en modo calmado
  const CALM_COUNT = 0.4;   // proporción de partículas en modo calmado
  const sceneAttr = document.body.dataset.scene;
  const scene = (sceneAttr === 'rain' || sceneAttr === 'cemetery') ? sceneAttr : 'torii';

  const cv = document.createElement('canvas');
  cv.id = 'atmosphere';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  if (!ctx) return;

  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- Sprites (se dibujan una sola vez) ---------- */
  function fogSprite(r, g, b) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, `rgba(${r},${g},${b},0.55)`);
    grad.addColorStop(0.5, `rgba(${r},${g},${b},0.18)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = grad;
    x.fillRect(0, 0, 256, 256);
    return c;
  }

  function petalSprite() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(32, 26, 2, 32, 32, 30);
    grad.addColorStop(0, '#ffe3f1');
    grad.addColorStop(0.55, '#ff7ac6');
    grad.addColorStop(1, '#c4207f');
    x.fillStyle = grad;
    x.beginPath();
    x.moveTo(32, 5);
    x.bezierCurveTo(54, 14, 55, 46, 32, 59);
    x.bezierCurveTo(9, 46, 10, 14, 32, 5);
    x.closePath();
    x.fill();
    return c;
  }

  function glowSprite(r, g, b) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.22, `rgba(${r},${g},${b},0.6)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = grad;
    x.fillRect(0, 0, 64, 64);
    return c;
  }

  const orbRed = glowSprite(255, 90, 130);
  const orbViolet = glowSprite(170, 130, 255);
  const fogViolet = fogSprite(150, 120, 255);
  const fogRose = fogSprite(255, 120, 190);
  const petal = petalSprite();

  /* ---------- Estado ---------- */
  let W = 0, H = 0, D = 1, raf = 0, last = 0, time = 0;
  let fog = [], petals = [], drops = [], orbs = [], ripples = [], rippleTimer = 0;

  function makeFog(yMin, yMax, aMin, aMax) {
    return {
      x: rand(0, W),
      y: H * rand(yMin, yMax),
      s: rand(0.55, 1.0) * Math.max(W, 700 * D),
      vx: rand(4, 14) * D,
      a: rand(aMin, aMax),
      ph: rand(0, Math.PI * 2),
      bob: rand(6, 18) * D,
      sprite: Math.random() < 0.7 ? fogViolet : fogRose
    };
  }

  function makePetal(anywhere) {
    const z = Math.random();                 // profundidad: 0 lejos, 1 cerca
    return {
      z,
      x: rand(-0.1 * W, 1.1 * W),
      y: anywhere ? rand(-0.05 * H, H) : rand(-0.12 * H, -0.02 * H),
      s: (7 + z * 12) * D,
      vy: (20 + z * 38) * D,
      sway: rand(10, 26) * D,
      swayF: rand(0.5, 1.3),
      ph: rand(0, Math.PI * 2),
      r: rand(0, Math.PI * 2),
      vr: rand(-1.2, 1.2),
      flip: rand(0, Math.PI * 2),
      vf: rand(1.2, 3.2),
      a: 0.3 + z * 0.55
    };
  }

  function makeOrb(anywhere) {
    return {
      x: rand(0.05 * W, 0.95 * W),
      y: anywhere ? rand(0.2 * H, H) : rand(0.95 * H, 1.08 * H),
      s: rand(8, 20) * D,
      vy: rand(10, 26) * D,
      sway: rand(8, 22) * D,
      swayF: rand(0.4, 1.0),
      pf: rand(0.8, 2.0),
      ph: rand(0, Math.PI * 2),
      a: rand(0.35, 0.8),
      sprite: Math.random() < 0.6 ? orbRed : orbViolet
    };
  }

  function makeDrop(anywhere) {
    const z = Math.random();
    return {
      b: z < 0.5 ? 0 : z < 0.85 ? 1 : 2,     // capa: lejos, media, cerca
      x: rand(-0.1 * W, 1.1 * W),
      y: anywhere ? rand(0, H) : rand(-0.12 * H, 0),
      len: (10 + z * 20) * D,
      v: (650 + z * 600) * D
    };
  }

  function build() {
    const small = window.innerWidth < 768;
    const k = reduce ? CALM_COUNT : 1;
    fog = []; petals = []; drops = []; orbs = []; ripples = [];
    if (scene === 'rain') {
      const nDrops = Math.round((small ? 110 : 230) * k);
      for (let i = 0; i < nDrops; i++) drops.push(makeDrop(true));
      const nFog = Math.max(2, Math.round((small ? 3 : 5) * k));
      for (let i = 0; i < nFog; i++) fog.push(makeFog(0.7, 1.0, 0.07, 0.16));
    } else if (scene === 'cemetery') {
      const nFog = Math.max(3, Math.round((small ? 4 : 7) * k));
      for (let i = 0; i < nFog; i++) fog.push(makeFog(0.55, 1.0, 0.09, 0.2));
      const nPetals = Math.round((small ? 14 : 30) * k);
      for (let i = 0; i < nPetals; i++) petals.push(makePetal(true));
      const nOrbs = Math.round((small ? 14 : 30) * k);
      for (let i = 0; i < nOrbs; i++) orbs.push(makeOrb(true));
    } else {
      const nFog = Math.max(3, Math.round((small ? 5 : 9) * k));
      for (let i = 0; i < nFog; i++) fog.push(makeFog(0.5, 0.98, 0.1, 0.24));
      const nPetals = Math.round((small ? 14 : 30) * k);
      for (let i = 0; i < nPetals; i++) petals.push(makePetal(true));
    }
  }

  function drawFog(dt) {
    for (const f of fog) {
      f.x += f.vx * dt;
      if (f.x - f.s / 2 > W) f.x = -f.s / 2;
      const y = f.y + Math.sin(time * 0.15 + f.ph) * f.bob;
      ctx.globalAlpha = f.a;
      ctx.drawImage(f.sprite, f.x - f.s / 2, y - f.s * 0.2, f.s, f.s * 0.4);
    }
  }

  function drawPetals(dt) {
    const wind = (14 + 10 * Math.sin(time * 0.18)) * D;
    for (const p of petals) {
      p.y += p.vy * dt;
      p.x += (wind * (0.4 + p.z) + Math.sin(time * p.swayF + p.ph) * p.sway) * dt;
      p.r += p.vr * dt;
      p.flip += p.vf * dt;
      if (p.y > H + 20 * D || p.x > W + 40 * D) Object.assign(p, makePetal(false));
      const c = Math.cos(p.r), s = Math.sin(p.r), f = Math.cos(p.flip);
      ctx.globalAlpha = p.a;
      ctx.setTransform(c * f, s * f, -s, c, p.x, p.y);
      ctx.drawImage(petal, -p.s / 2, -p.s / 2, p.s, p.s);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawToriiScene(dt) {
    drawFog(dt);
    drawPetals(dt);
  }

  function drawCemeteryScene(dt) {
    drawFog(dt);
    drawPetals(dt);
    // almas flotantes (hitodama): suben despacio y parpadean
    ctx.globalCompositeOperation = 'lighter';
    for (const o of orbs) {
      o.y -= o.vy * dt;
      o.x += Math.sin(time * o.swayF + o.ph) * o.sway * dt;
      if (o.y < -20 * D) Object.assign(o, makeOrb(false));
      const pulse = 0.55 + 0.45 * Math.sin(time * o.pf + o.ph);
      const edge = Math.min(1, Math.max(0, o.y) / (0.25 * H));   // se desvanecen arriba
      ctx.globalAlpha = o.a * pulse * edge;
      ctx.drawImage(o.sprite, o.x - o.s / 2, o.y - o.s / 2, o.s, o.s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawRainScene(dt) {
    drawFog(dt);

    // Lluvia inclinada, en tres capas
    const slant = 0.16;
    for (const d of drops) {
      d.y += d.v * dt;
      d.x += d.v * slant * dt;
      if (d.y > H + d.len || d.x > W + 40 * D) Object.assign(d, makeDrop(false));
    }
    const alphas = [0.14, 0.24, 0.4], widths = [1, 1.2, 1.7];
    ctx.strokeStyle = 'rgb(200, 185, 255)';
    for (let b = 0; b < 3; b++) {
      ctx.globalAlpha = alphas[b];
      ctx.lineWidth = widths[b] * D;
      ctx.beginPath();
      for (const d of drops) {
        if (d.b !== b) continue;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * slant, d.y - d.len);
      }
      ctx.stroke();
    }

    // Ondas en el suelo mojado (franja inferior)
    rippleTimer -= dt;
    if (rippleTimer <= 0 && ripples.length < 60) {
      ripples.push({
        x: rand(0.04 * W, 0.96 * W), y: rand(0.87 * H, 0.99 * H),
        t: 0, life: rand(0.8, 1.3), max: rand(12, 34) * D
      });
      rippleTimer = rand(0.04, 0.14);
    }
    ctx.strokeStyle = 'rgb(255, 150, 200)';
    ctx.lineWidth = D;
    ripples = ripples.filter(r => (r.t += dt) < r.life);
    for (const r of ripples) {
      const k = r.t / r.life;
      ctx.globalAlpha = (1 - k) * 0.5;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.max * k, r.max * k * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function draw(dt) {
    time += dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (scene === 'rain') drawRainScene(dt);
    else if (scene === 'cemetery') drawCemeteryScene(dt);
    else drawToriiScene(dt);
    ctx.globalAlpha = 1;
  }

  function loop(t) {
    const dt = Math.min((t - last) / 1000, 0.05) * (reduce ? CALM_SPEED : 1);
    last = t;
    draw(dt);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    cancelAnimationFrame(raf);
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }

  function resize() {
    D = Math.min(window.devicePixelRatio || 1, 1.5);
    W = cv.width = Math.round(window.innerWidth * D);
    H = cv.height = Math.round(window.innerHeight * D);
    build();
    start();
  }

  let timer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(resize, 150);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else start();
  });

  resize();
})();