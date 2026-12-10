/* Wool background for hanns.ai.
   A close, photograph-like swatch of graphite herringbone wool, rendered live in WebGL2 with no libraries:
   fine 2/2 herringbone with felting, a few surface fibres and depth of field, lying in soft folds that are drawn
   fresh on each visit. It is almost still: a slow light drift. Hovering rests a fingertip on the cloth and it
   eases back; pressing and dragging flattens folds, rucks the cloth ahead of the hand, and most of that stays.
   Without WebGL2 nothing happens and the page keeps its own background. With reduced motion it draws one
   still frame and does not respond to the cursor. */
(() => {
  'use strict';

  const cvGL = document.querySelector('.wool-bg');
  if (!cvGL) return;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- palette, read from the page's CSS variables ----------
  const rs = getComputedStyle(document.documentElement);
  const rgb = (name) => {
    const n = parseInt(rs.getPropertyValue(name).trim().slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const P = { peat: rgb('--peat-black'), flint: rgb('--flint-grey'), plum: rgb('--russet-plum') };
  const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));

  // ---------- viewport and pointer ----------
  // the canvas's own size: on a phone it is the screen with the browser bars hidden (100lvh), so the cloth
  // runs on behind Safari's toolbar rather than stopping at the visible window
  // iPhone and iPad Safari (iOS 26 on) never draws anything pinned to the screen under its status bar or its
  // toolbar: it paints them a flat colour. It shows the page through them only where the document itself runs
  // on under them. So on iOS the home page (data-tint-page) gets a runway: the page is RUNWAY px taller above
  // and below the screen, the cloth covers all of it, and the page is scrolled down by RUNWAY on load, so there
  // is cloth under both bars. Dragging doesn't move the page (pinch-zoom still works); see html.runway in the
  // page's CSS. ?runway forces it, for testing on a desktop. iOS is told by the device, not by a CSS feature
  // (Safari on a Mac can pass those): an iPhone or iPod, or an iPad, which calls itself a Mac but has a touch screen.
  const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const RUNWAY = cvGL.hasAttribute('data-tint-page') && (IOS || new URLSearchParams(location.search).has('runway')) ? 120 : 0;
  const toRunway = () => { if (RUNWAY) scrollTo(0, RUNWAY); };
  if (RUNWAY) {
    document.documentElement.classList.add('runway');
    document.documentElement.style.setProperty('--rw', RUNWAY + 'px');
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    toRunway(); addEventListener('load', toRunway);
    // the page is always exactly the screen: whatever moves it (a flick, Safari restoring a position) it settles
    // straight back. Two exceptions: while the page is pinch-zoomed in, it is left alone so the reader can look
    // around it, and it settles once they zoom back out; and while the email field is being typed in, Safari may
    // move it to keep the field above the keyboard, and it goes back when the field is left.
    const vv = window.visualViewport;
    const zoomed = () => !!vv && vv.scale > 1.02;
    const typing = () => document.activeElement && document.activeElement.matches('input, textarea, select');
    const free = () => zoomed() || typing();
    let settle = 0;
    const settleSoon = (ms) => { clearTimeout(settle); settle = setTimeout(() => { if (!free()) toRunway(); }, ms); };
    addEventListener('scroll', () => { if (!free() && scrollY !== RUNWAY) settleSoon(60); }, { passive: true });
    if (vv) vv.addEventListener('resize', () => { if (!zoomed()) settleSoon(250); });   // zoomed back out
    document.addEventListener('focusout', () => settleSoon(300));
    // at normal size the page never scrolls under a finger: a one-finger drag is for the cloth, wherever it
    // starts (on the words, a link, the button). The page is only scrollable at all so that Safari shows the
    // cloth behind its bars. This used to be CSS (touch-action: pinch-zoom), but that also stopped Safari moving
    // around a zoomed-in page, which pinned the view to the top left. A pinch (two fingers), any drag once
    // zoomed in, and a drag inside the email field while it's being typed in (moving the caret) all pass.
    document.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 1 || zoomed()) return;
      if (e.target === document.activeElement && e.target.matches('input, textarea')) return;
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    addEventListener('orientationchange', () => settleSoon(300));
  }
  const size = () => [cvGL.clientWidth || innerWidth, cvGL.clientHeight || innerHeight];
  let [W, H] = size(), small = W < 768;
  const ptr = { x: -1e4, y: -1e4, t: -1e4, down: false };
  const onCloth = (e) => { const r = cvGL.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.t = performance.now(); };
  addEventListener('pointermove', onCloth, { passive: true });
  // a press counts only when it starts on the cloth, not on the form or a link
  addEventListener('pointerdown', (e) => {
    if (e.target.closest && e.target.closest('a, button, input, label, form, select, textarea')) return;
    ptr.down = true; onCloth(e);
  }, { passive: true });
  const lift = () => { ptr.down = false; };
  addEventListener('pointerup', lift, { passive: true }); addEventListener('pointercancel', lift, { passive: true }); addEventListener('blur', lift);
  const pointerActive = () => ptr.down || performance.now() - ptr.t < 1200;

  // ---------- shared GL pieces ----------
  const T_VS = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aTan;
  layout(location=3) in vec3 aBit; layout(location=4) in vec2 aUv; layout(location=5) in float aAo; layout(location=6) in float aSh;
  uniform mat4 uVP; uniform float uShell;
  out vec3 vP; out vec3 vN; out vec3 vT; out vec3 vB; out vec2 vUv; out float vAo; out float vSh;
  void main() {
    vec3 p = aPos + aNor * uShell;
    vP = p; vN = aNor; vT = aTan; vB = aBit; vUv = aUv; vAo = aAo; vSh = aSh;
    gl_Position = uVP * vec4(p, 1.0);
  }`;

  // 4x4 helpers, column-major
  const m4persp = (fovy, asp, n, f) => { const t = 1 / Math.tan(fovy / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]; };
  const m4look = (e, c, up) => {
    let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; let l = Math.hypot(...z); z = z.map((v) => v / l);
    let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]; l = Math.hypot(...x); x = x.map((v) => v / l);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const d = (a) => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1];
  };
  const m4mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };


  let FGL = null;
  // graphite: the palette's darks with their warmth taken out, a breath cooler. The others are dyed from the
  // palette's colours, each toned to graphite's depth (warp about 26, weft about 66 in luminance) so the page
  // reads the same over any of them.
  const L709 = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const toned = (c, t) => c.map((v) => (v * t) / L709(c));
  const dyed = (warp, weft) => () => ({ warp: toned(warp, 26), weft: toned(weft, 66), avgLift: 1.15, grey: false });
  const COLOURWAYS = {
    graphite: () => {
      const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], g = (v, k) => [v * 0.97, v * 0.99, v * 1.03].map((x) => x * k);
      return { warp: g(lum(P.peat), 0.52), weft: g(lum(mix(P.peat, P.flint, 0.45)), 0.9), avgLift: 1.15, grey: true };
    },
    peat: dyed(P.peat, mix(P.peat, P.flint, 0.6)),                                   // undyed dark fleece
    bracken: dyed(P.peat, rgb('--bracken-brown')),                                   // estate tweed brown
    lichen: dyed(mix(P.peat, rgb('--lichen-green'), 0.3), rgb('--lichen-green')),    // moorland green
    overcast: dyed(mix([20, 26, 40], rgb('--overcast-blue'), 0.15), mix([38, 52, 78], rgb('--overcast-blue'), 0.35)), // suiting navy
    russet: dyed(P.peat, P.plum),                                                    // oxblood
  };
  // the page's picker asks for another colourway with a 'wool' event on the canvas; ?wool= opens on one
  let WOOL = ((k) => (k in COLOURWAYS ? k : 'graphite'))(new URLSearchParams(location.search).get('wool'));
  // everything the colourway sets: the yarns, and the light and surround (greyscale colourways get neutral
  // light, grey flecks and a neutral surround; the others keep their warmth)
  const lookOf = (name) => {
    const cw = COLOURWAYS[name](), lumP = (0.3 * P.peat[0] + 0.59 * P.peat[1] + 0.11 * P.peat[2]) / 255;
    return {
      warp: cw.warp, weft: cw.weft, avgLift: cw.avgLift,
      fleck: cw.grey ? [0.62, 0.62, 0.63] : P.plum.map((v) => v / 255),
      key: cw.grey ? [1.0, 0.99, 0.98] : [1.0, 0.93, 0.84], fill: cw.grey ? [0.68, 0.69, 0.71] : [0.62, 0.68, 0.78],
      bg: cw.grey ? [lumP, lumP, lumP] : P.peat.map((v) => v / 255),
    };
  };
  const look = lookOf(WOOL);
  // every load draws a fresh lay of the cloth; ?lay= fixes the type and ?seed= reproduces one exactly
  const LAYS = ['drape', 'gathered', 'relaxed', 'spiral', 'roll', 'classic-drape', 'classic-gathered', 'classic-relaxed', 'classic-spiral'];
  const layQ = new URLSearchParams(location.search).get('lay'), seedQ = parseInt(new URLSearchParams(location.search).get('seed'), 10);
  const LAY_FORCED = LAYS.includes(layQ) ? layQ : null;
  let LAY = LAY_FORCED || 'drape';
  const SEED = seedQ > 0 ? seedQ : 1 + Math.floor(Math.random() * 99999);

  function milledTextures(gl) {
    const T = 16, NT = 32, S = T * NT;
    const hash = (a, b) => {
      let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    let seed = 24680;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
    const yarnP = (f) => { const d = Math.abs(f - 0.5) / 0.52; return d >= 1 ? 0 : Math.pow(1 - d * d, 0.4); };
    const hgt = new Float32Array(S * S), alb = new Uint8Array(S * S * 4), warpAt = new Uint8Array(S * S), shade = new Float32Array(S * S);
    // 2/2 herringbone: the twill turns every 8 ends with a clean break, not a pointed chevron. At each turn
    // the end is the opposite of its neighbour on every pick, which draws the crisp cut line of a real
    // herringbone. warpUp[cj][ci]: end ci is over pick cj.
    const md = (a, n) => ((a % n) + n) % n;
    const warpUp = [];
    for (let cj = 0; cj < NT; cj++) {
      warpUp.push([]);
      for (let ci = 0; ci < NT; ci++) warpUp[cj].push(md((ci >> 3) & 1 ? cj - ci + 1 : cj + ci, 4) < 2);
    }
    // where a float sits within its run (a run is one to three threads long; most are two), so each float arches once
    const run = (isWarp, ci, cj) => {
      const at = (k) => (isWarp ? warpUp[md(k, NT)][ci] : !warpUp[cj][md(k, NT)]);
      const i = isWarp ? cj : ci; let a = i, b = i;
      while (a > i - 4 && at(a - 1)) a--;
      while (b < i + 4 && at(b + 1)) b++;
      return [i - a, b - a + 1];
    };
    const arch = (pos, len, f) => 0.55 + 0.45 * Math.pow(Math.sin((Math.PI * (pos + f)) / len), 0.6);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const ci = Math.floor(x / T), cj = Math.floor(y / T);
      const fx = ((x % T) + 0.5) / T, fy = ((y % T) + 0.5) / T;
      let aw, af;
      if (warpUp[cj][ci]) { const [p, l] = run(true, ci, cj); aw = arch(p, l, fy); af = 0.3; }
      else { const [p, l] = run(false, ci, cj); af = arch(p, l, fx); aw = 0.3; }
      const hw = aw * yarnP(fx), hf = af * yarnP(fy);
      const isWarp = hw >= hf, h = Math.max(hw, hf), o = y * S + x;
      hgt[o] = h;
      const yi = isWarp ? ci : cj, across = isWarp ? fx : fy, along = (isWarp ? y : x) / T;
      const m = (0.88 + 0.24 * hash(yi, isWarp ? 3 : 5)) * (0.86 + 0.28 * hash(yi * 13 + ((across * 4) | 0), Math.floor(along * 5))) * (0.72 + 0.28 * Math.min(1, h * 1.4));
      warpAt[o] = isWarp ? 1 : 0; shade[o] = m;
    }
    // each texel keeps its yarn (warp or weft) and its shading, so the cloth can be re-dyed without rebuilding it
    const dye = (warp, weft) => {
      for (let o = 0; o < S * S; o++) {
        const base = warpAt[o] ? warp : weft, m = shade[o];
        alb[o * 4] = Math.min(255, base[0] * m); alb[o * 4 + 1] = Math.min(255, base[1] * m); alb[o * 4 + 2] = Math.min(255, base[2] * m); alb[o * 4 + 3] = 255;
      }
    };
    dye(look.warp, look.weft);
    const nh = new Uint8Array(S * S * 4), K = 3.2;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const o = y * S + x;
      const dx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x - 1 + S) % S)];
      const dy = hgt[((y + 1) % S) * S + x] - hgt[((y - 1 + S) % S) * S + x];
      let a = -dx * K, b = -dy * K, c = 1; const l = Math.hypot(a, b, c); a /= l; b /= l; c /= l;
      nh[o * 4] = (a * 0.5 + 0.5) * 255; nh[o * 4 + 1] = (b * 0.5 + 0.5) * 255; nh[o * 4 + 2] = (c * 0.5 + 0.5) * 255; nh[o * 4 + 3] = hgt[o] * 255;
    }
    // fuzz fibres for the shells: value = how far each fibre stands off the cloth
    const FS_ = 512, fib = new Uint8Array(FS_ * FS_);
    for (let i = 0; i < fib.length; i++) fib[i] = rnd() * 25;
    for (let f = 0; f < 3200; f++) {
      let px = rnd() * FS_, py = rnd() * FS_, ang = rnd() * Math.PI * 2;
      const len = 6 + rnd() * 20, v = 80 + rnd() * 175, bend = (rnd() - 0.5) * 0.3;
      for (let st = 0; st < len; st++) {
        const o = (((Math.round(py) % FS_) + FS_) % FS_) * FS_ + (((Math.round(px) % FS_) + FS_) % FS_);
        fib[o] = Math.max(fib[o], v * (1 - (st / len) * 0.4));
        px += Math.cos(ang); py += Math.sin(ang); ang += bend;
      }
    }
    // stray hairs and flecks lying on the surface: R hair cover, G hair tone, B warm fleck
    const HS = 1024, hair = new Uint8Array(HS * HS * 4);
    const plot = (x, y, ch, v) => {
      const ix = ((Math.round(x) % HS) + HS) % HS, iy = ((Math.round(y) % HS) + HS) % HS, o = (iy * HS + ix) * 4;
      if (ch === 0) { if (v > hair[o]) { hair[o] = v; } } else hair[o + ch] = Math.max(hair[o + ch], v);
    };
    // a well-finished cloth: a few short fibres lying on the surface, not loose threads
    for (let f = 0; f < 160; f++) { // crimped wool fibres: a fine wave along a gently bending line, never a loop
      let px = rnd() * HS, py = rnd() * HS, dir = rnd() * Math.PI * 2;
      const len = 6 + rnd() * 24, tone = rnd() < 0.85 ? 150 + rnd() * 105 : 60, cov = 100 + rnd() * 155;
      const crimpF = 0.35 + rnd() * 0.35, crimpA = 0.35 + rnd() * 0.4, ph = rnd() * 6.28, drift = (rnd() - 0.5) * 0.012;
      for (let st = 0; st < len; st += 0.5) {
        const ix = ((Math.round(px) % HS) + HS) % HS, iy = ((Math.round(py) % HS) + HS) % HS, o = (iy * HS + ix) * 4;
        const fade = Math.min(1, st / 6, (len - st) / 6);
        if (cov * fade > hair[o]) { hair[o] = cov * fade; hair[o + 1] = tone; }
        const ang = dir + crimpA * Math.sin(st * crimpF + ph);
        px += Math.cos(ang) * 0.5; py += Math.sin(ang) * 0.5; dir += drift;
      }
    }
    for (let f = 0; f < 18; f++) {   // the odd fleck, not a scatter of lint
      const px = rnd() * HS, py = rnd() * HS, r = 0.8 + rnd() * 1.2, warm = rnd() < 0.6;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const d = Math.hypot(dx, dy); if (d > r) continue;
        if (warm) plot(px + dx, py + dy, 2, 255 * (1 - d / (r + 0.5)));
        else { const ix = ((Math.round(px + dx) % HS) + HS) % HS, iy = ((Math.round(py + dy) % HS) + HS) % HS, o = (iy * HS + ix) * 4; hair[o] = Math.max(hair[o], 200 * (1 - d / (r + 0.5))); hair[o + 1] = 235; }
      }
    }
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const tex = (data, size, ifmt, fmt) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, size, size, 0, fmt, gl.UNSIGNED_BYTE, data);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return t;
    };
    const albT = tex(alb, S, gl.RGBA8, gl.RGBA);
    return {
      alb: albT, nh: tex(nh, S, gl.RGBA8, gl.RGBA),
      fib: tex(fib, FS_, gl.R8, gl.RED), hair: tex(hair, HS, gl.RGBA8, gl.RGBA),
      redye(warp, weft) {
        dye(warp, weft);
        gl.bindTexture(gl.TEXTURE_2D, albT); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, alb);
        gl.generateMipmap(gl.TEXTURE_2D);
      },
    };
  }

  const F_NOISE = `
  float hash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
  `;
  const F_HEAD = `#version 300 es
  precision highp float;
  in vec3 vP; in vec3 vN; in vec3 vT; in vec3 vB; in vec2 vUv; in float vAo; in float vSh;
  uniform vec3 uEye; uniform vec3 uL; uniform vec3 uKeyCol; uniform vec3 uFill; uniform float uFocus; uniform float uFocusRange; uniform float uFarCap;
  uniform sampler2D uAlb; uniform float uAvgLift;
  out vec4 outColor;
  float coc() {                                 // wide sharp band, a touch soft up close, falling away quickly into the distance
    float dd = length(uEye - vP) - uFocus;
    return dd > 0.0 ? min(uFarCap, smoothstep(10.0, 10.0 + uFocusRange, dd)) : 0.6 * smoothstep(10.0, 30.0, -dd);
  }
  ` + F_NOISE + `
  vec3 heather(vec3 c) {                       // tonal blotches and fibre-scale speckle, as in dyed wool
    float mott = fbm(vUv / 70.0), mid = fbm(vUv / 14.0 + 3.7), speck = vnoise(vUv * 2.3 + 5.1);
    return c * (0.7 + 0.6 * mott) * (0.86 + 0.28 * mid) * (0.78 + 0.44 * speck);
  }
  vec3 avgAlb() { return pow(textureLod(uAlb, vec2(0.5), 9.0).rgb, vec3(2.2)) * uAvgLift; }
  vec3 tone(vec3 c) { c = c / (1.0 + c); return pow(c, vec3(1.0 / 2.2)); }
  `;
  const F_FS = F_HEAD + `
  uniform sampler2D uNH; uniform sampler2D uHair; uniform vec3 uFleck; uniform sampler2D uFib;
  void main() {
    vec3 V = normalize(uEye - vP), N = normalize(vN);
    vec3 T = normalize(vT - N * dot(vT, N));
    vec3 B = normalize(vB - N * dot(vB, N) - T * dot(vB, T));
    // hairy yarns: jitter the weave lookup at fibre scale so chevron edges are ragged, not ruled
    vec2 jit = vec2(vnoise(vUv * 3.1), vnoise(vUv * 3.1 + 7.3)) - 0.5;
    jit += (vec2(vnoise(vUv * 0.9 + 2.0), vnoise(vUv * 0.9 + 11.0)) - 0.5) * 0.8;
    // real twill lines wander a little: the cloth was woven and finished, not ruled
    vec2 wander = (vec2(fbm(vUv / 90.0), fbm(vUv / 90.0 + 5.2)) - 0.5) * 2.2;
    vec2 uv = (vUv + wander + jit * 0.45) / 32.0;
    float felt = mix(0.55, 0.95, smoothstep(0.3, 0.7, fbm(vUv / 26.0 + 9.1)));
    // surface fibres crossing the yarns: they blur the edges of the chevrons
    float fa = texture(uFib, vUv / 34.0 + vec2(0.13, 0.57)).r, fb = texture(uFib, vUv / 21.0 + vec2(0.71, 0.29)).r;
    float fibre = max(fa, fb);  // where milling has matted the weave
    vec4 nh = texture(uNH, uv);
    vec3 tn = nh.xyz * 2.0 - 1.0; tn.xy *= 1.0 - felt;
    tn.xy += (vec2(fa, fb) - 0.25) * 0.5;
    vec3 n = normalize(T * tn.x + B * tn.y + N * tn.z);
    vec3 alb = pow(texture(uAlb, uv).rgb, vec3(2.2));
    alb = heather(mix(alb, avgAlb(), felt * 0.68));
    // uneven yarns: each end and pick a shade apart, with thicker and thinner stretches along it
    vec2 yarn = floor(vUv + wander);
    float slubW = vnoise(vec2(yarn.x * 0.61, vUv.y / 23.0)), slubF = vnoise(vec2(vUv.x / 23.0, yarn.y * 0.61 + 3.0));
    alb *= (0.9 + 0.2 * slubW) * (0.9 + 0.2 * slubF);
    alb *= 0.8 + 0.75 * fibre;
    vec4 h1 = texture(uHair, vUv / 250.0), h2 = texture(uHair, vUv / 343.0 + vec2(0.37, 0.71));
    vec4 hr = h1.r > h2.r ? h1 : h2;
    alb = mix(alb, avgAlb() * mix(0.75, 1.6, hr.g), hr.r * 0.45);   // surface fibres close to the cloth's own tone
    alb = mix(alb, pow(uFleck, vec3(2.2)), max(h1.b, h2.b) * 0.3);
    float sh = vSh;
    float key = max(0.0, (dot(n, uL) + 0.45) / 1.45);              // wrapped: light soaks into a felted surface
    float sky = 0.55 + 0.45 * dot(n, vec3(0.0, 1.0, 0.0));
    // in shadow the weave all but disappears into one tone, as it does in a photograph
    alb = mix(heather(avgAlb()), alb, 0.45 + 0.55 * smoothstep(0.05, 0.6, key * sh));
    float NoV = clamp(dot(N, V), 0.0, 1.0);
    float sheen = pow(1.0 - NoV, 3.0) * (0.35 + 0.65 * max(0.0, dot(N, uL))) * sh;
    float cav = mix(0.7, 1.0, smoothstep(0.1, 0.7, nh.a) * (1.0 - felt) + felt);
    vec3 c = alb * (uKeyCol * key * sh * 2.1 + uFill * sky * 0.3) * vAo * cav;
    c += alb * uKeyCol * sheen * 1.5;
    outColor = vec4(tone(c), coc());
  }`;
  const F_FUZZ = F_HEAD + `
  uniform sampler2D uFib; uniform float uLayerT; uniform vec2 uBend;
  void main() {
    vec3 N = normalize(vN), V = normalize(uEye - vP);
    float NoV = clamp(dot(N, V), 0.0, 1.0);
    vec2 fu = (vUv + uBend * uLayerT) / 128.0;
    float f = texture(uFib, fu).r;
    // the light sits behind the folds, so loose fibres along a fold's edge catch it as a soft halo
    float rim = pow(1.0 - NoV, 3.0) * (0.35 + 0.65 * max(0.0, -dot(V, uL)));
    float a = smoothstep(uLayerT, uLayerT + 0.18, f) * (1.0 - uLayerT) * (0.12 + 0.55 * pow(1.0 - NoV, 2.0) + 0.6 * rim);
    if (a < 0.008) discard;
    vec3 alb = heather(avgAlb()) * 1.35;
    float key = max(0.0, (dot(N, uL) + 0.5) / 1.5) * vSh;
    vec3 c = alb * (uKeyCol * key * 2.2 + uFill * 0.3) * vAo + alb * uKeyCol * (pow(1.0 - NoV, 2.0) * 1.2 + rim * 2.4) * vSh;
    outColor = vec4(tone(c), a);
  }`;
  const F_POST_VS = `#version 300 es
  void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const F_POST = `#version 300 es
  precision highp float;
  uniform sampler2D uScene; uniform vec2 uRes; uniform float uMaxR; uniform vec3 uBg; uniform float uSeed;
  uniform vec4 uQuiet; uniform float uQuietK; uniform float uEdgeK;
  out vec4 o;
  float h(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec4 c0 = texture(uScene, uv);
    float r0 = c0.a * uMaxR;
    vec3 acc = c0.rgb; float ws = 1.0;
    if (r0 > 0.5) {                                 // depth of field: gather over a disc sized by the blur
      // each tap reads a softened level matched to the gap between taps, and the pattern turns per pixel,
      // so stripes blur smoothly instead of leaving ghosted copies
      float lod = log2(max(1.0, r0 * 0.28)), a0 = 6.2832 * fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
      for (int i = 1; i <= 40; i++) {
        float fi = float(i), r = sqrt(fi / 40.0) * r0;
        vec2 off = vec2(cos(fi * 2.39996 + a0), sin(fi * 2.39996 + a0)) * r;
        vec4 s = textureLod(uScene, uv + off / uRes, lod);
        float w = clamp(s.a * uMaxR - r + 1.0, 0.0, 1.0);
        acc += s.rgb * w; ws += w;
      }
    }
    vec3 c = acc / ws;
    vec2 q = uv - 0.5;
    c *= 1.0 - 0.42 * smoothstep(0.55, 0.0, length(q * vec2(1.0, 1.7)));   // quiet behind the headline
    c *= 1.0 - uQuietK * smoothstep(1.0, 0.0, length((uv - uQuiet.xy) / uQuiet.zw));  // and behind the material readout
    c *= 1.0 - mix(0.3, 0.55, uEdgeK) * smoothstep(0.35, 0.85, length(q * vec2(1.1, 1.0)));  // lens vignette, lighter under Safari's bars
    c = mix(c, uBg, uEdgeK * smoothstep(0.62, 0.95, length(q * vec2(0.95, 1.1))));  // edges into the page
    c += (h(gl_FragCoord.xy + uSeed) - 0.5) * 0.028;                        // film grain
    o = vec4(c, 1.0);
  }`;

  function initMilled(gl) {
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = (vs, fs, names) => {
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      names.forEach((n) => { u[n] = gl.getUniformLocation(p, n); });
      return { p, u };
    };
    const shared = ['uVP', 'uShell', 'uEye', 'uL', 'uKeyCol', 'uFill', 'uFocus', 'uFocusRange', 'uFarCap', 'uAlb', 'uAvgLift'];
    const t0 = performance.now();
    const tex = milledTextures(gl);
    return {
      cloth: prog(T_VS, F_FS, shared.concat(['uNH', 'uHair', 'uFleck', 'uFib'])),
      fuzz: prog(T_VS, F_FUZZ, shared.concat(['uFib', 'uLayerT', 'uBend'])),
      post: prog(F_POST_VS, F_POST, ['uScene', 'uRes', 'uMaxR', 'uBg', 'uSeed', 'uQuiet', 'uQuietK', 'uEdgeK']),
      tex, texMs: Math.round(performance.now() - t0), bufs: [], vao: null, fbo: null, fboTex: null, fboDepth: null, emptyVao: gl.createVertexArray(),
    };
  }

  function makeMilled() {
    const gl = cvGL.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) return null;
    if (!FGL) { try { FGL = initMilled(gl); } catch (e) { return null; } }
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const CW = (cvGL.width = Math.round(W * dpr)), CH = (cvGL.height = Math.round(H * dpr));

    // offscreen target for the depth-of-field pass; alpha carries the blur amount
    if (FGL.fbo) { gl.deleteFramebuffer(FGL.fbo); gl.deleteTexture(FGL.fboTex); gl.deleteRenderbuffer(FGL.fboDepth); }
    FGL.fboTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, FGL.fboTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(CW, CH))), gl.RGBA8, CW, CH);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    FGL.fboDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, FGL.fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, CW, CH);
    FGL.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, FGL.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, FGL.fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, FGL.fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // ---- the folds: screen right is world -x, screen up is world +z ----
    const smax = (hs, k) => { let s = 0; for (const h of hs) s += Math.exp(k * h); return Math.log(s) / k; };
    // natural lays, generated: each load draws a lay type and its settings from a seed, inside ranges that read well
    let rs_ = SEED >>> 0;
    const rng = () => { rs_ = (rs_ + 0x6d2b79f5) | 0; let q = Math.imul(rs_ ^ (rs_ >>> 15), 1 | rs_); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
    const RR_ = (a, b) => a + (b - a) * rng(), sgn = () => (rng() < 0.5 ? -1 : 1);
    const WEIGHTS = { drape: 3, relaxed: 3, gathered: 2, roll: 2, spiral: 1, 'classic-drape': 1, 'classic-gathered': 1, 'classic-relaxed': 1, 'classic-spiral': 1 }; // the most natural lays come up most
    if (LAY_FORCED) LAY = LAY_FORCED;
    else { let w = rng() * Object.values(WEIGHTS).reduce((a, b) => a + b, 0); LAY = LAYS.find((n) => (w -= WEIGHTS[n]) < 0) || 'drape'; }
    const SOX = RR_(0, 400), SOZ = RR_(0, 400), SALT = Math.floor(RR_(0, 1e5));
    const nh_ = (i, j) => { let h = (Math.imul(i + SALT, 374761393) + Math.imul(j, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const vn = (x, z) => {
      const i = Math.floor(x), j = Math.floor(z); let fx = x - i, fz = z - j;
      fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
      return (nh_(i, j) * (1 - fx) + nh_(i + 1, j) * fx) * (1 - fz) + (nh_(i, j + 1) * (1 - fx) + nh_(i + 1, j + 1) * fx) * fz;
    };
    const fbm2 = (x, z) => { x += SOX; z += SOZ; return (vn(x, z) * 0.5 + vn(x * 2.03 + 5.2, z * 2.03 + 1.3) * 0.25 + vn(x * 4.1 + 9.7, z * 4.1 + 3.1) * 0.125) / 0.875; };
    const bump = (u, p) => { const f = u - Math.floor(u); return Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * f), p); }; // rounded crest, wide valley
    const ss = (a, b, v) => { const q = Math.max(0, Math.min(1, (v - a) / (b - a))); return q * q * (3 - 2 * q); };
    const base = (x, z) => 0.35 + 0.5 * (fbm2(x / 34 + 11, z / 34 + 4) - 0.5);
    const spread = small ? 0.22 : 1; // phones see a narrow strip: keep centres near the middle
    // long parallel folds that wander and fade, as cloth slid across a table
    const drapeOf = (ang, sp, warp, wsc, a0, av, p, salt) => {
      const cx = Math.cos(ang), cz = Math.sin(ang);
      return (x, z) => {
        const wx = x + warp * (fbm2(x / wsc + salt, z / wsc) - 0.5), wz = z + warp * (fbm2(x / wsc + 7, z / wsc + 3 + salt) - 0.5);
        const u = (wx * cx + wz * cz) / sp, k = Math.floor(u);
        return (a0 + av * fbm2(x / 46 + 2 + salt, z / 46 + 9)) * (0.7 + 0.6 * nh_(k, 3 + salt)) * bump(u, p);
      };
    };
    const RECIPES = {
      drape: () => {
        const f = drapeOf(RR_(0.15, 0.95) * sgn(), RR_(13, 19), RR_(6, 12), RR_(24, 36), RR_(2.8, 3.6), RR_(4, 5.5), RR_(1.4, 1.8), 0);
        return (x, z) => base(x, z) + f(x, z);
      },
      // pulled from a point beyond the top edge: folds fan out and soften as they spread
      gathered: () => {
        const gx = RR_(-28, 28) * spread, gz = RR_(80, 100), asp = RR_(0.09, 0.13), wob = RR_(0.1, 0.25), A = RR_(7, 9.5), lean = RR_(-0.25, 0.25);
        return (x, z) => {
          const dx = x - gx, dz = z - gz, r = Math.hypot(dx, dz), th = Math.atan2(dx, -dz) - lean;
          const u = (th + wob * (fbm2(x / 26, z / 26) - 0.5)) / asp + 0.5 * Math.sin(r * 0.045 + 3 * fbm2(x / 40, z / 40)), k = Math.floor(u);
          let amp = A * Math.max(0.18, Math.min(1, 1 - (r - 35) / 120)) * (0.35 + 0.9 * nh_(k, 7)) * (0.6 + 0.6 * fbm2(x / 30 + 3, z / 30));
          amp = Math.min(amp, 0.42 * r * asp);
          return base(x, z) + amp * bump(u, 1.4);
        };
      },
      // a throw let fall: two families of folds take over from each other, so the folds turn
      relaxed: () => {
        const a1 = RR_(0.15, 0.9) * sgn(), a2 = -Math.sign(a1) * RR_(0.2, 1.0), msc = RR_(34, 50);
        const f1 = drapeOf(a1, RR_(12, 17), RR_(8, 12), RR_(22, 30), RR_(1.2, 1.8), RR_(4, 5), 1.6, 0), f2 = drapeOf(a2, RR_(10, 15), RR_(8, 12), RR_(20, 28), RR_(1, 1.6), RR_(3, 4), 1.6, 13);
        return (x, z) => { const m = ss(0.45, 0.55, fbm2(x / msc + 20, z / msc + 5)); return base(x, z) + f1(x, z) * m + f2(x, z) * (1 - m); };
      },
      // a spiral twist with a quiet centre, like cloth turned under a hand
      spiral: () => {
        const cx = RR_(-24, 24) * spread, cz = RR_(-2, 14), pitch = RR_(10, 14), hand = sgn(), A = RR_(6.5, 8.5), dec = RR_(45, 65);
        return (x, z) => {
          const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz), th = Math.atan2(dz, dx) * hand;
          const u = (r + 9 * (fbm2(x / 22, z / 22) - 0.5)) / pitch - th / (2 * Math.PI) + 0.12 * Math.sin(th * 2 + r * 0.05), k = Math.floor(u);
          const amp = A * Math.exp(-r / dec) * ss(2, 9, r) * (0.45 + 0.9 * fbm2(x / 26 + 5, z / 26)) * (0.6 + 0.6 * nh_(k, 5)) * (0.35 + 0.65 * ss(0.28, 0.6, fbm2(x / 18 + 41, z / 18 + 7)));
          return base(x, z) + amp * bump(u, 1.5);
        };
      },
      // one big soft roll where the cloth folds over, away from the headline, with small folds around it
      roll: () => {
        const phi = RR_(0.45, 1.1) * sgn(), cph = Math.cos(phi), sph = Math.sin(phi);           // diagonal, so the light rakes it
        const x0 = sgn() * RR_(12, 24) * spread, zc = RR_(0, 18), w = RR_(6, 9), A = RR_(7.5, 9.5), wig = RR_(4, 8);
        const small_ = drapeOf(phi + RR_(-0.25, 0.25), RR_(11, 16), RR_(6, 10), RR_(24, 32), RR_(1.4, 2), RR_(2.5, 3.5), 1.6, 5);
        return (x, z) => {
          const along = (x - x0) * cph + (z - zc) * sph;
          const d = -(x - x0) * sph + (z - zc) * cph - wig * (fbm2(along / 40 + 3, 0.5) - 0.5) * 2;
          const lift = A * (0.75 + 0.5 * fbm2(along / 30, 8)) * Math.exp(-(d * d) / (w * w));
          return smax([base(x, z) + small_(x, z), lift], 1.0);
        };
      },
    };
    // the four fixed lays from the comparison sheet, exactly as they were: their own unshifted noise
    const CLASSIC = (() => {
      const nh_ = (i, j) => { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
      const vn = (x, z) => {
        const i = Math.floor(x), j = Math.floor(z); let fx = x - i, fz = z - j;
        fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
        return (nh_(i, j) * (1 - fx) + nh_(i + 1, j) * fx) * (1 - fz) + (nh_(i, j + 1) * (1 - fx) + nh_(i + 1, j + 1) * fx) * fz;
      };
      const fbm2 = (x, z) => (vn(x, z) * 0.5 + vn(x * 2.03 + 5.2, z * 2.03 + 1.3) * 0.25 + vn(x * 4.1 + 9.7, z * 4.1 + 3.1) * 0.125) / 0.875;
      const base = (x, z) => 0.35 + 0.5 * (fbm2(x / 34 + 11, z / 34 + 4) - 0.5);
      return {
      // long parallel folds running on the diagonal, wandering and fading, as cloth slid across a table
      drape: (x, z) => {
        const wx = x + 9 * (fbm2(x / 30, z / 30) - 0.5), wz = z + 9 * (fbm2(x / 30 + 7, z / 30 + 3) - 0.5);
        const u = (wx * 0.8 + wz * 0.6) / 16, k = Math.floor(u);
        const amp = (2.2 + 5.5 * fbm2(x / 46 + 2, z / 46 + 9)) * (0.75 + 0.5 * nh_(k, 3));
        return base(x, z) + amp * bump(u, 1.7);
      },
      // pulled from a point just beyond the top edge: folds fan out and soften as they spread
      gathered: (x, z) => {
        const dx = x + (small ? 2 : 8), dz = z - 88, r = Math.hypot(dx, dz), th = Math.atan2(dx, -dz);
        const u = (th + 0.2 * (fbm2(x / 26, z / 26) - 0.5)) / 0.105 + 0.5 * Math.sin(r * 0.045 + 3 * fbm2(x / 40, z / 40)), k = Math.floor(u);
        let amp = 8.5 * Math.max(0.18, Math.min(1, 1 - (r - 35) / 120)) * (0.35 + 0.9 * nh_(k, 7)) * (0.6 + 0.6 * fbm2(x / 30 + 3, z / 30));
        amp = Math.min(amp, 0.42 * r * 0.105);
        return base(x, z) + amp * bump(u, 1.4);
      },
      // a throw let fall: two families of folds take over from each other across the cloth, so the folds turn
      relaxed: (x, z) => {
        const fam = (cx, cz, sp, sc, seed, a0) => {
          const wx = x + 10 * (fbm2(x / sc + seed, z / sc) - 0.5), wz = z + 10 * (fbm2(x / sc, z / sc + seed) - 0.5);
          const u = (wx * cx + wz * cz) / sp, k = Math.floor(u);
          return a0 * (0.45 + 0.75 * nh_(k, seed | 0)) * bump(u, 1.6);
        };
        const m = ss(0.38, 0.62, fbm2(x / 42 + 20, z / 42 + 5));
        return base(x, z) + fam(0.62, 0.78, 15, 26, 3, 6.5) * m + fam(0.88, -0.48, 12.5, 22, 9, 5) * (1 - m);
      },
      // a true spiral twist with a quiet centre, like cloth turned under a hand
      spiral: (x, z) => {
        const cx = small ? -2 : -16, cz = small ? 6 : 6, dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz), th = Math.atan2(dz, dx);
        const u = (r + 9 * (fbm2(x / 22, z / 22) - 0.5)) / 12 - th / (2 * Math.PI) + 0.12 * Math.sin(th * 2 + r * 0.05), k = Math.floor(u);
        const amp = 7.5 * Math.exp(-r / 55) * ss(2, 9, r) * (0.45 + 0.9 * fbm2(x / 26 + 5, z / 26)) * (0.6 + 0.6 * nh_(k, 5));
        return base(x, z) + amp * bump(u, 1.5);
      },
      };
    })();
    const fold = LAY.startsWith('classic-') ? CLASSIC[LAY.slice(8)] : RECIPES[LAY]();
    cvGL.dataset.lay = LAY; cvGL.dataset.seed = SEED; // to pin a favourite: ?lay=...&seed=...

    const st = small ? 1.4 : 1.0, X0 = -66, X1 = 66, Z0 = -32, Z1 = 62;
    const nx = Math.round((X1 - X0) / st) + 1, nz = Math.round((Z1 - Z0) / st) + 1, N = nx * nz;
    const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);
    const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), tan = new Float32Array(N * 3), bit = new Float32Array(N * 3);
    const uv = new Float32Array(N * 2), ao = new Float32Array(N), shd = new Float32Array(N).fill(1);
    const e = 0.35, gxB = new Float32Array(N), gzB = new Float32Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = X0 + i * st, z = Z0 + j * st, y = fold(x, z);
      px[k] = x; py[k] = y; pz[k] = z;
      const gx = (fold(x + e, z) - fold(x - e, z)) / (2 * e), gz = (fold(x, z + e) - fold(x, z - e)) / (2 * e);
      gxB[k] = gx; gzB[k] = gz;
      let n0 = -gx, n1 = 1, n2 = -gz; const nl = Math.hypot(n0, n1, n2);
      const tl = Math.hypot(1, gx), bl = Math.hypot(1, gz);
      pos.set([x, y, z], k * 3); nor.set([n0 / nl, n1 / nl, n2 / nl], k * 3);
      tan.set([1 / tl, gx / tl, 0], k * 3); bit.set([0, gz / bl, 1 / bl], k * 3);
    }
    // weave coordinates by arc length (no stretching over folds), in threads, turned on the bias
    const ic = Math.floor(nx / 2), jc = Math.floor(nz / 2);
    const seg = (a, b) => Math.hypot(px[b] - px[a], py[b] - py[a], pz[b] - pz[a]);
    const U = new Float32Array(N), Vv = new Float32Array(N);
    for (let j = 0; j < nz; j++) {
      const row = j * nx; U[row + ic] = px[row + ic];
      for (let i = ic + 1; i < nx; i++) U[row + i] = U[row + i - 1] + seg(row + i - 1, row + i);
      for (let i = ic - 1; i >= 0; i--) U[row + i] = U[row + i + 1] - seg(row + i, row + i + 1);
    }
    for (let i = 0; i < nx; i++) {
      Vv[jc * nx + i] = pz[jc * nx + i];
      for (let j = jc + 1; j < nz; j++) Vv[j * nx + i] = Vv[(j - 1) * nx + i] + seg((j - 1) * nx + i, j * nx + i);
      for (let j = jc - 1; j >= 0; j--) Vv[j * nx + i] = Vv[(j + 1) * nx + i] - seg(j * nx + i, (j + 1) * nx + i);
    }
    const TS = 7, rot = 0.42, cr = Math.cos(rot), sr = Math.sin(rot);
    for (let k = 0; k < N; k++) { uv[k * 2] = (U[k] * cr - Vv[k] * sr) * TS; uv[k * 2 + 1] = (U[k] * sr + Vv[k] * cr) * TS; }
    // the tangent frame must follow the same turn
    for (let k = 0; k < N; k++) {
      const t0 = tan.subarray(k * 3, k * 3 + 3), b0 = bit.subarray(k * 3, k * 3 + 3);
      const tx = t0[0] * cr - b0[0] * sr, ty = t0[1] * cr - b0[1] * sr, tz = t0[2] * cr - b0[2] * sr;
      const bx = t0[0] * sr + b0[0] * cr, by = t0[1] * sr + b0[1] * cr, bz = t0[2] * sr + b0[2] * cr;
      t0[0] = tx; t0[1] = ty; t0[2] = tz; b0[0] = bx; b0[1] = by; b0[2] = bz;
    }
    // occlusion: valleys between tall folds see less of the sky
    const sm = Float32Array.from(py), tmp = new Float32Array(N), R = 3;
    for (let pass = 0; pass < 5; pass++) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        let s = 0, c = 0;
        for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
          const ii = i + di, jj = j + dj;
          if (ii >= 0 && ii < nx && jj >= 0 && jj < nz) { s += sm[jj * nx + ii]; c++; }
        }
        tmp[j * nx + i] = s / c;
      }
      sm.set(tmp);
    }
    for (let k = 0; k < N; k++) ao[k] = Math.max(0.35, Math.min(1, 1 - Math.max(0, sm[k] - py[k]) * 0.16));
    const sampleY = (x, z) => {
      const gx_ = (x - X0) / st, gz = (z - Z0) / st;
      if (gx_ < 0 || gz < 0 || gx_ >= nx - 1 || gz >= nz - 1) return -1e9;
      const i = Math.floor(gx_), j = Math.floor(gz), fx = gx_ - i, fz = gz - j, k = j * nx + i;
      return (yT[k] * (1 - fx) + yT[k + 1] * fx) * (1 - fz) + (yT[k + nx] * (1 - fx) + yT[k + nx + 1] * fx) * fz;
    };
    function foldShadows(L) { // soft: a large light gives wide penumbrae
      for (let k = 0; k < N; k++) {
        let s = 1, t = 0.6;
        for (let n = 0; n < 24 && s > 0; n++) {
          t += 0.8 + t * 0.08;
          const x = px[k] + L[0] * t, y = yT[k] + L[1] * t, z = pz[k] + L[2] * t;
          const ys = sampleY(x, z);
          if (ys < -1e8 || y > 14) break;
          s = Math.min(s, (3.2 * (y - ys)) / t);
        }
        s = Math.max(0, Math.min(1, s));
        shd[k] = 0.25 + 0.75 * s * s * (3 - 2 * s);
      }
    }

    // ---- live layer: a light, low-friction touch rides on top of the settled folds ----
    // oy: dent or lift, ox/oz: the weave dragged sideways. Each springs back to rest and spreads to its neighbours.
    const oy = new Float32Array(N), vy = new Float32Array(N), ox = new Float32Array(N), vx = new Float32Array(N);
    const oz = new Float32Array(N), vz = new Float32Array(N), yT = Float32Array.from(py), aoD = Float32Array.from(ao);
    // where the cloth now lies after being handled: the live layer springs back to this, not to the first lay.
    // Wool recovers a little of a deformation and keeps the rest, as cloth on a table stays where it is pushed.
    const ryR = new Float32Array(N), rxR = new Float32Array(N), rzR = new Float32Array(N);
    // flatness: the cloth's footprint over its true surface area (1 is a sheet lying perfectly flat).
    // Reported to the page as a 'cloth' event on the canvas, with the lay and seed.
    let flatSum = 0, report = false;
    function rebuild() {
      flatSum = 0;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, l = i > 0 ? k - 1 : k, r = i < nx - 1 ? k + 1 : k, u = j > 0 ? k - nx : k, d = j < nz - 1 ? k + nx : k;
        const gx = gxB[k] + (oy[r] - oy[l]) / ((r - l) * st), gz = gzB[k] + (oy[d] - oy[u]) / (((d - u) / nx) * st);
        const nl = Math.hypot(gx, 1, gz), tl = Math.hypot(1, gx), bl = Math.hypot(1, gz);
        yT[k] = py[k] + oy[k];
        pos[k * 3] = px[k] + ox[k]; pos[k * 3 + 1] = yT[k]; pos[k * 3 + 2] = pz[k] + oz[k];
        nor[k * 3] = -gx / nl; nor[k * 3 + 1] = 1 / nl; nor[k * 3 + 2] = -gz / nl; flatSum += 1 / nl;
        const t0 = 1 / tl, t1 = gx / tl, b1 = gz / bl, b2 = 1 / bl;
        tan[k * 3] = t0 * cr; tan[k * 3 + 1] = t1 * cr - b1 * sr; tan[k * 3 + 2] = -b2 * sr;
        bit[k * 3] = t0 * sr; bit[k * 3 + 1] = t1 * sr + b1 * cr; bit[k * 3 + 2] = b2 * cr;
        aoD[k] = ao[k] * Math.max(0.6, Math.min(1.06, 1 + 0.09 * oy[k])); // dents sit in their own shade
      }
      report = true;
    }
    rebuild();

    // ---- GPU buffers ----
    FGL.bufs.forEach((b) => gl.deleteBuffer(b)); FGL.bufs = [];
    if (FGL.vao) gl.deleteVertexArray(FGL.vao);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); FGL.vao = vao;
    const attr = (data, loc_, n, usage) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
      gl.enableVertexAttribArray(loc_); gl.vertexAttribPointer(loc_, n, gl.FLOAT, false, 0, 0); FGL.bufs.push(b); return b;
    };
    const bPos = attr(pos, 0, 3, gl.DYNAMIC_DRAW), bNor = attr(nor, 1, 3, gl.DYNAMIC_DRAW), bTan = attr(tan, 2, 3, gl.DYNAMIC_DRAW), bBit = attr(bit, 3, 3, gl.DYNAMIC_DRAW);
    attr(uv, 4, 2, gl.STATIC_DRAW);
    const bAo = attr(aoD, 5, 1, gl.DYNAMIC_DRAW), bSh = attr(shd, 6, 1, gl.DYNAMIC_DRAW);
    const idx = new Uint16Array((nx - 1) * (nz - 1) * 6);
    let p = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    const bIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); FGL.bufs.push(bIdx);
    gl.bindVertexArray(null);

    // ---- camera: close over the swatch, like the reference photographs ----
    const eye = [0, 44, -38], target = [0, 0, 8];
    const VP = m4mul(m4persp((38 * Math.PI) / 180, W / H, 1, 400), m4look(eye, target, [0, 1, 0]));
    const focus = Math.hypot(eye[1], eye[2] - 2);
    // With the runway the far end of the drape sits under Safari's status bar, where full depth of field, the
    // vignette and the fade into the page left only a dark haze. So on iOS the distance stays nearly sharp, the
    // vignette is lighter and nothing fades: the cloth reads as cloth right up behind the clock and battery.
    // ?farcap= overrides the depth-of-field cap, for testing.
    const FAR_CAP = +(new URLSearchParams(location.search).get('farcap') || (RUNWAY ? 0.15 : 1));

    // ---- reported to the page: the lay, seed and flatness, and where the cursor meets the cloth (x, height, z) ----
    let lastReport = -1e9, wasLive = false;
    function reportCloth() {
      const on = pointerActive() && hit;
      cvGL.dispatchEvent(new CustomEvent('cloth', { detail: {
        lay: LAY.replace('classic-', ''), seed: SEED, wool: WOOL, flatness: flatSum / N, cursor: on ? [hit.x, hit.y, hit.z] : null,
      } }));
      report = false; lastReport = performance.now();
    }
    const SHELLS = small ? 5 : 8, FUZZ = 0.22;
    let t = 0, lb = 0, frameNo = 0, L = [0, 1, 0];

    // where the pointer touches the cloth: trace a ray from the eye into the folds
    const vz_ = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]], vzl = Math.hypot(...vz_), cz_ = vz_.map((v) => v / vzl);
    const cx_ = (() => { const a = [cz_[2], 0, -cz_[0]], l = Math.hypot(...a); return a.map((v) => v / l); })();
    const cy_ = [cz_[1] * cx_[2] - cz_[2] * cx_[1], cz_[2] * cx_[0] - cz_[0] * cx_[2], cz_[0] * cx_[1] - cz_[1] * cx_[0]];
    const tanH = Math.tan((38 * Math.PI) / 360);
    function pick(sx_, sy_) {
      const nxs = ((2 * sx_) / W - 1) * tanH * (W / H), nys = (1 - (2 * sy_) / H) * tanH;
      const dir = [0, 1, 2].map((a) => -cz_[a] + cx_[a] * nxs + cy_[a] * nys);
      const at = (tt) => [eye[0] + dir[0] * tt, eye[1] + dir[1] * tt, eye[2] + dir[2] * tt];
      let prev = 10;
      for (let tt = 10; tt < 220; tt += 0.6) {
        const q = at(tt), h = sampleY(q[0], q[2]);
        if (h > -1e8 && q[1] <= h) {
          let a = prev, b = tt;
          for (let n = 0; n < 8; n++) { const m = (a + b) / 2, qm = at(m); if (qm[1] <= sampleY(qm[0], qm[2])) b = m; else a = m; }
          const hp = at(b); return { x: hp[0], y: hp[1], z: hp[2] };
        }
        prev = tt;
      }
      return null;
    }

    const RT = small ? 3.4 : 4.4;           // radius of the touch, in world units
    const K = 12, KT = 22, KC = 700, KCT = 1100, DAMP = 11, DAMPC = 34;
    const PRESS = 150, MU = 0.8, RUCK = 0.07, TAUT = 0.35, RING = 1.4, KEEP = 0.7, SET = 2.5;
    // how much a node can give: a raised fold flattens towards the broad lie of the cloth; cloth already flat on the table hardly moves
    const crest = new Float32Array(N), give = new Float32Array(N);
    for (let k = 0; k < N; k++) { const r = py[k] - sm[k]; crest[k] = Math.min(1, Math.max(0, r / 1.6)); give[k] = Math.max(0.15, r + 0.35); }
    let contact = 0, hit = null, hvx = 0, hvz = 0, energy = 0, dirty = false, pressing = 0;
    function step(_dt, time) {
      t = time;
      if (pointerActive()) lb += ((ptr.x / W - 0.5) * 0.3 - lb) * 0.02;
      if (reduceMotion) return;
      const DT = 1 / 60, live = pointerActive();
      // hovering rests a fingertip's weight on the cloth; pressing puts a hand on it
      const want = live ? (ptr.down ? 1 : 0.3) : 0;
      contact += (want - contact) * (want > contact ? 0.18 : 0.05);
      pressing += ((ptr.down ? 1 : 0) - pressing) * 0.12;
      if (live) {
        const h = pick(ptr.x, ptr.y);
        if (h && hit) {
          let rx = (h.x - hit.x) / DT, rz = (h.z - hit.z) / DT; const s0 = Math.hypot(rx, rz);
          if (s0 > 160) { rx *= 160 / s0; rz *= 160 / s0; }
          hvx += (rx - hvx) * 0.35; hvz += (rz - hvz) * 0.35;
        }
        hit = h; report = true;
      } else { hvx *= 0.85; hvz *= 0.85; }
      if (live !== wasLive) { wasLive = live; report = true; }
      if (contact < 0.005 && energy < 1e-4) return;
      const R2 = RT * RT, sp = Math.hypot(hvx, hvz), ux = sp > 1e-3 ? hvx / sp : 0, uz = sp > 1e-3 ? hvz / sp : 0;
      const phase = hit ? (hit.x * 0.7 + hit.z * 0.3) : 0;
      let en = 0;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, l = i > 0 ? k - 1 : k, r = i < nx - 1 ? k + 1 : k, u = j > 0 ? k - nx : k, d = j < nz - 1 ? k + nx : k;
        const ey = oy[k] - ryR[k], ex = ox[k] - rxR[k], ez = oz[k] - rzR[k];
        // heavy wool: well over critical damping, plus damping between neighbours so no ripples run through it
        let ay = -K * ey - DAMP * vy[k] + KC * ((oy[l] + oy[r] + oy[u] + oy[d]) * 0.25 - oy[k]) + DAMPC * ((vy[l] + vy[r] + vy[u] + vy[d]) * 0.25 - vy[k]);
        let ax = -KT * ex - DAMP * vx[k] + KCT * ((ox[l] + ox[r] + ox[u] + ox[d]) * 0.25 - ox[k]) + DAMPC * ((vx[l] + vx[r] + vx[u] + vx[d]) * 0.25 - vx[k]);
        let az = -KT * ez - DAMP * vz[k] + KCT * ((oz[l] + oz[r] + oz[u] + oz[d]) * 0.25 - oz[k]) + DAMPC * ((vz[l] + vz[r] + vz[u] + vz[d]) * 0.25 - vz[k]);
        if (hit && contact > 0.005) {
          const dx = px[k] - hit.x, dz = pz[k] - hit.z, d2 = dx * dx + dz * dz;
          if (d2 < R2 * 16) {
            const w = Math.exp(-d2 / R2) * contact;
            // 1. only raised cloth gives under the touch
            ay -= PRESS * w * (0.08 + 0.92 * crest[k]);
            // the cloth pressed out of the fold has to go somewhere: it rises in short wrinkles running out from the touch
            const dd = Math.sqrt(d2), ringW = Math.exp(-((dd - RT * 1.7) ** 2) / (R2 * 0.3));
            const spokes = 0.5 + 0.5 * Math.cos(5 * Math.atan2(dz, dx) + phase);
            ay += RING * PRESS * 0.12 * contact * ringW * spokes * (0.3 + 0.7 * crest[k]);
            // 3. dragging: friction slides the cloth along, it piles into two or three folds ahead and lies taut behind
            ax += MU * w * hvx; az += MU * w * hvz;
            const along = dx * ux + dz * uz, perp = dx * uz - dz * ux, side = Math.exp(-(perp * perp) / (R2 * 1.6));
            const ahead = along > 0 ? Math.max(0, Math.sin((along / RT) * 2.6 - 1.2)) * Math.exp(-along / (RT * 2.2)) : 0;
            ay += RUCK * sp * contact * side * ahead * 6;
            if (along < 0) ay -= TAUT * sp * contact * side * Math.exp(along / (RT * 1.5)) * crest[k];
          }
        }
        vy[k] += ay * DT; vx[k] += ax * DT; vz[k] += az * DT;
        en += vy[k] * vy[k] + ey * ey + vx[k] * vx[k] + vz[k] * vz[k];
      }
      for (let k = 0; k < N; k++) {
        // a fold can be pressed flat, but not through the table
        oy[k] = Math.max(-give[k], Math.min(3.5, oy[k] + vy[k] * DT)); ox[k] += vx[k] * DT; oz[k] += vz[k] * DT;
        // 2. while pressed, the cloth takes a set: most of the new shape stays once the hand lifts
        if (pressing > 0.02) {
          const a = SET * DT * pressing;
          ryR[k] += (KEEP * oy[k] - ryR[k]) * a;
          rxR[k] = Math.max(-3, Math.min(3, rxR[k] + (KEEP * ox[k] - rxR[k]) * a)); // however much it is played with,
          rzR[k] = Math.max(-3, Math.min(3, rzR[k] + (KEEP * oz[k] - rzR[k]) * a)); // the weave never slides far
        }
      }
      energy = en / N;
      if (energy < 1e-4 && contact < 0.005) {
        for (let k = 0; k < N; k++) { oy[k] = ryR[k]; ox[k] = rxR[k]; oz[k] = rzR[k]; }
        vy.fill(0); vx.fill(0); vz.fill(0); energy = 0;
      }
      dirty = true;
    }
    function setUniforms(u) {
      gl.uniformMatrix4fv(u.uVP, false, VP);
      gl.uniform3fv(u.uEye, eye); gl.uniform3fv(u.uL, L);
      gl.uniform3fv(u.uKeyCol, look.key); gl.uniform3fv(u.uFill, look.fill);
      gl.uniform1f(u.uFocus, focus); gl.uniform1f(u.uFocusRange, 26); gl.uniform1f(u.uFarCap, FAR_CAP);
      gl.uniform1f(u.uAvgLift, look.avgLift);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, FGL.tex.alb); gl.uniform1i(u.uAlb, 0);
    }
    function draw(force) {
      if (report && performance.now() - lastReport > 120) reportCloth();
      const active = dirty || contact > 0.005;
      if (frameNo++ % 3 && !force && !reduceMotion && !active) return; // nearly still: 20 frames a second is plenty unless touched
      if (dirty) {
        rebuild(); dirty = false;
        const up = (b, a) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a); };
        up(bPos, pos); up(bNor, nor); up(bTan, tan); up(bBit, bit); up(bAo, aoD);
      }
      // a large soft key from the upper left of the frame, drifting very slowly
      const az = 0.75 + 0.22 * Math.sin(t * 0.045) - lb, el = 0.62 + 0.06 * Math.sin(t * 0.031);
      L = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
      if (frameNo % 6 < 2 || force || (active && frameNo % 2)) { foldShadows(L); gl.bindBuffer(gl.ARRAY_BUFFER, bSh); gl.bufferSubData(gl.ARRAY_BUFFER, 0, shd); }

      gl.bindFramebuffer(gl.FRAMEBUFFER, FGL.fbo);
      gl.viewport(0, 0, CW, CH);
      gl.clearColor(look.bg[0], look.bg[1], look.bg[2], 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(vao);
      const C = FGL.cloth; gl.useProgram(C.p); setUniforms(C.u);
      gl.uniform1f(C.u.uShell, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, FGL.tex.nh); gl.uniform1i(C.u.uNH, 1);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, FGL.tex.hair); gl.uniform1i(C.u.uHair, 3);
      gl.uniform3fv(C.u.uFleck, look.fleck);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, FGL.tex.fib); gl.uniform1i(C.u.uFib, 2);
      gl.disable(gl.BLEND); gl.depthMask(true);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      const F = FGL.fuzz; gl.useProgram(F.p); setUniforms(F.u);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, FGL.tex.fib); gl.uniform1i(F.u.uFib, 2);
      gl.uniform2f(F.u.uBend, 1.5, 0.6);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); // keep blur amount in alpha
      gl.depthMask(false);
      for (let s = 1; s <= SHELLS; s++) {
        const lt = s / SHELLS;
        gl.uniform1f(F.u.uShell, lt * FUZZ); gl.uniform1f(F.u.uLayerT, lt);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      }
      gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, CW, CH);
      gl.bindVertexArray(FGL.emptyVao);
      const Q = FGL.post; gl.useProgram(Q.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, FGL.fboTex); gl.generateMipmap(gl.TEXTURE_2D); gl.uniform1i(Q.u.uScene, 0);
      gl.uniform2f(Q.u.uRes, CW, CH); gl.uniform1f(Q.u.uMaxR, (small ? 7 : 11) * dpr);
      gl.uniform3fv(Q.u.uBg, look.bg);
      gl.uniform1f(Q.u.uSeed, (frameNo * 7.13) % 100);
      gl.uniform4f(Q.u.uQuiet, quiet.x, quiet.y, quiet.rx, quiet.ry); gl.uniform1f(Q.u.uQuietK, quiet.k); gl.uniform1f(Q.u.uEdgeK, RUNWAY ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }
    return { step, draw };
  }

  // ---------- a quiet patch behind the page's small print ----------
  // The cloth is darkened a little behind the headline; the element marked data-cloth-quiet (the material
  // readout) gets the same, a soft oval that follows where the element actually sits and fades away when it
  // is hidden (on phones, or where the screen is too short for it).
  const quietEl = document.querySelector('[data-cloth-quiet]');
  const quiet = { x: 0.85, y: 0.12, rx: 0.2, ry: 0.1, k: 0, kT: 0 };
  function placeQuiet() {
    if (!quietEl) return;
    const r = quietEl.getBoundingClientRect(), c = cvGL.getBoundingClientRect(), s = getComputedStyle(quietEl);
    const shown = r.width > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    quiet.kT = shown ? 0.4 : 0;
    if (!shown) return;
    quiet.x = (r.left - c.left + r.width / 2) / W; quiet.y = 1 - (r.top - c.top + r.height / 2) / H;
    quiet.rx = (r.width / 2 + 110) / W; quiet.ry = (r.height / 2 + 80) / H;
  }

  // ---------- another colourway ----------
  // The page's swatches send a 'wool' event; the cloth is re-dyed in place, running from one colour to the
  // next over about two thirds of a second (at once with reduced motion). The swatches take their colours
  // from the colourways themselves.
  let fade = null;
  const lerpLook = (a, b, e) => {
    for (const k of Object.keys(look)) look[k] = Array.isArray(a[k]) ? a[k].map((v, i) => v + (b[k][i] - v) * e) : a[k] + (b[k] - a[k]) * e;
  };
  function stepFade() {
    if (!fade || !FGL) return false;
    const k = reduceMotion ? 1 : Math.min(1, (performance.now() - fade.t0) / 650), e = k * k * (3 - 2 * k);
    lerpLook(fade.from, fade.to, e);
    FGL.tex.redye(look.warp, look.weft);
    if (k >= 1) { fade = null; setTimeout(tintBars, 50); }
    return true;
  }
  cvGL.addEventListener('wool', (ev) => {
    const name = ev.detail;
    if (!(name in COLOURWAYS) || name === WOOL) return;
    WOOL = name;
    fade = { from: JSON.parse(JSON.stringify(look)), to: lookOf(name), t0: performance.now() };
    if (reduceMotion && sim) { stepFade(); sim.draw(true); }
  });
  for (const b of document.querySelectorAll('[data-wool]')) {
    if (!(b.dataset.wool in COLOURWAYS)) { b.remove(); continue; }
    const w = lookOf(b.dataset.wool).weft;
    b.style.backgroundColor = `rgb(${w.map((v) => Math.round(Math.min(255, v * 1.7))).join(',')})`;
    b.setAttribute('aria-pressed', String(b.dataset.wool === WOOL));
  }

  // ---------- run ----------
  let sim = null, raf = 0, clock = 0, tick = 0;
  function frame() {
    raf = requestAnimationFrame(frame);
    if (scrollY > H) return; // scrolled past it: nothing to draw
    if (tick++ % 30 === 0) placeQuiet();
    quiet.k += (quiet.kT - quiet.k) * 0.04;
    clock += 1 / 60;
    sim.step(1 / 60, clock);
    sim.draw(stepFade());
  }
  // Where the browser paints its own bars (and any overscroll) a flat colour, give it the colour of the cloth's
  // top edge, read from this render, so the cloth runs on into them without a seam. Browsers have taken that
  // colour from different places (theme-color, the root background, the body), so it goes on all of them. On
  // iOS the runway above shows the cloth itself under the bars; this is the fallback at the very top.
  function tintBars() {
    try {
      const c = document.createElement('canvas'); c.width = 64; c.height = 128;
      const x = c.getContext('2d');
      x.fillStyle = `rgb(${P.peat.join(',')})`; x.fillRect(0, 0, 64, 128);
      x.drawImage(cvGL, 0, 0, 64, 128);
      const edge = (row) => {
        const d = x.getImageData(0, row, 64, 2).data, s = [0, 0, 0];
        for (let i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; }
        return '#' + s.map((v) => Math.round(v / (d.length / 4)).toString(16).padStart(2, '0')).join('');
      };
      const top = edge(0), blank = '#' + P.peat.map((v) => v.toString(16).padStart(2, '0')).join('');
      if (top === blank) { setTimeout(tintBars, 250); return; }   // nothing drawn yet: try again shortly
      document.documentElement.style.backgroundColor = top;
      cvGL.style.backgroundColor = top;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = top;
      // one-screen pages only: elsewhere the body is the reading ground
      if (cvGL.hasAttribute('data-tint-page')) document.body.style.backgroundColor = top;
      // Safari looks at what's under its bars again only when the page scrolls, so give it a 1px nudge now
      // that the cloth is there (the page settles straight back)
      if (RUNWAY && scrollY === RUNWAY) { scrollTo(0, RUNWAY - 1); requestAnimationFrame(toRunway); }
    } catch (e) { /* leave the page's own colour */ }
  }
  function start() {
    cancelAnimationFrame(raf);
    [W, H] = size(); small = W < 768;
    sim = makeMilled();
    if (!sim) { document.documentElement.classList.remove('wool-on'); return; }
    document.documentElement.classList.add('wool-on');
    if (reduceMotion) {
      for (let i = 0; i < 240; i++) sim.step(1 / 60, i / 60);
      placeQuiet(); quiet.k = quiet.kT;
      sim.draw(true);
      tintBars();
      return;
    }
    raf = requestAnimationFrame(frame);
    requestAnimationFrame(() => { toRunway(); requestAnimationFrame(tintBars); });   // as soon as the first frame is drawn,
    setTimeout(tintBars, 800);                                       // and again once the first frames have settled
  }
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden && sim && !reduceMotion) raf = requestAnimationFrame(frame);
  });
  // rebuild on a real resize; ignore the small height changes mobile browsers make while scrolling
  let rt = 0;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const [w, h] = size();
      if (w === W && Math.abs(h - H) < H * 0.25) return;
      start();
    }, 200);
  });
  // build after the page has loaded, so the texture work never holds up first paint
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
})();
