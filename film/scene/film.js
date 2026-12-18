/* Barrow explainer film. The whole film is a pure function of time: window.seek(t). */
(function () {
'use strict';

/* ───────── math ───────── */
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const E = {
  lin: t => t,
  inQ: t => t * t,
  outQ: t => 1 - (1 - t) * (1 - t),
  inC: t => t * t * t,
  outC: t => 1 - Math.pow(1 - t, 3),
  ioC: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQ4: t => 1 - Math.pow(1 - t, 4),
  ioQ4: t => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
  outX: t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inX: t => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10)),
  ioX: t => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
  ioS: t => -(Math.cos(Math.PI * t) - 1) / 2,
};
const P = (t, a, b, e = E.outX) => e(clamp((t - a) / (b - a)));
const fmt = (n, d = 2) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
function rng(seed) { return function () { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

/* ───────── dom ───────── */
const stage = document.getElementById('stage');
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function refs(root) { const o = {}; root.querySelectorAll('[data-k]').forEach(e => { o[e.dataset.k] = e; }); return o; }
function T(el, x = 0, y = 0, s = 1, r = 0) { el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${r.toFixed(3)}deg) scale(${s.toFixed(4)})`; }
function O(el, o) { el.style.opacity = clamp(o).toFixed(4); }
function show(el, on) { el.style.visibility = on ? 'visible' : 'hidden'; }
function rise(maskEl, p) { maskEl.firstElementChild.style.transform = `translate3d(0,${((1 - p) * 112).toFixed(2)}%,0)`; }
function txt(el, s) { if (el.textContent !== s) el.textContent = s; }
function at(x, y, extra = '') { return `position:absolute;left:${x}px;top:${y}px;${extra}`; }

/* enter and exit envelopes */
const IN = (t, t0, d = 0.9) => P(t, t0, t0 + d, E.outX);
const OUT = (t, t1, d = 0.5) => P(t, t1 - d, t1, E.inC);
function lift(el, t, t0, t1, opt = {}) {
  const pi = IN(t, t0, opt.din || 0.9), po = t1 == null ? 0 : OUT(t, t1, opt.dout || 0.5);
  const dy = opt.dy == null ? 40 : opt.dy;
  T(el, opt.x || 0, (1 - pi) * dy - po * (opt.dyo == null ? 36 : opt.dyo));
  O(el, Math.min(clamp(pi * 1.6), 1 - po));
}

const AV = ['#8b7fa8', '#5d7a8c', '#a07a5f', '#6b8a6e', '#8a5f7a', '#4f5d8a', '#9a8a5a', '#7a6a9a', '#6a8a8a', '#94707a'];

/* ───────── logo mark svg ───────── */
let uid = 0;
function markSVG(size) {
  const id = 'm' + (uid++);
  return `<svg viewBox="0 0 1024 1024" width="${size}" height="${size}">
    <defs>
      <clipPath id="${id}t"><rect width="1024" height="1024" rx="188"/></clipPath>
      <clipPath id="${id}m"><rect data-k="mrect" x="0" y="0" width="1024" height="1024"/></clipPath>
      <clipPath id="${id}s"><polygon data-k="spoly" points="0,0 1024,0 1024,1024 0,1024"/></clipPath>
    </defs>
    <g clip-path="url(#${id}t)">
      <rect width="1024" height="1024" fill="#6d28d9"/>
      <g clip-path="url(#${id}m)"><path data-k="mpath" d="${LOGO.mountain}" fill="#fff"/></g>
      <g clip-path="url(#${id}s)"><path d="${LOGO.slash}" fill="#2e1065"/></g>
    </g></svg>`;
}

/* ───────── global layer: logo, chrome, rings ───────── */
const logo = h(`<div id="logo"><div class="tile" data-k="tile">${markSVG(200)}</div>
  <div class="word" data-k="word">${'Barrow'.split('').map(c => `<span>${c}</span>`).join('')}</div></div>`);
const chrome = h(`<div class="chrome">
  <div class="topRule" data-k="rule"></div>
  <div class="secLbl" data-k="sec"><b data-k="secN">01</b><span data-k="secT">Trading today</span></div>
  <div class="illus" data-k="illus"><i></i>Illustration</div>
  <div class="siteTag" data-k="site">barrow.work</div>
</div>`);
const fx = h(`<div class="scene" style="z-index:19;pointer-events:none">
  <div data-k="openLine" style="${at(0, 539.5, 'height:1px;width:1px;background:#16121f;transform-origin:0 0')}"></div>
  <div data-k="ring1" style="${at(0, 0, 'width:200px;height:200px;margin:-100px 0 0 -100px;border:1.5px solid #6d28d9;border-radius:44px')}"></div>
  <div data-k="ring2" style="${at(0, 0, 'width:200px;height:200px;margin:-100px 0 0 -100px;border:1.5px solid #6d28d9;border-radius:44px')}"></div>
</div>`);
const fadeWhite = h(`<div id="fadeWhite"></div>`);
const L = refs(logo), CH = refs(chrome), FX = refs(fx);

const SECTIONS = [null, ['01', 'Trading today'], ['02', 'One floor'], ['03', 'The call'], ['04', 'Copy or fade'], ['05', 'The money'], ['06', 'Trust'], ['07', 'Money in and out'], null];
const SC = [0, 4, 10, 18, 26, 36, 44, 52, 58, 64];

/* ───────── scenes ───────── */
const scenes = [];
function scene(t0, t1, html, init, update) {
  const root = h(`<div class="scene">${html}</div>`);
  const s = { t0, t1, root, r: refs(root), update };
  scenes.push(s);
  s.init = init;
  return s;
}

/* ═════════ Scene 2: trading is already social (4 to 10) ═════════ */
const BUBS = [
  { x: 130, y: 360, r: -2.2, kind: 'msg', who: '@moonboi', c: 0, tm: '2m', text: 'trust me, this one prints' },
  { x: 780, y: 332, r: 2.6, kind: 'shot', big: '+412%', cap: ['IMG_2231.png', 'cropped'] },
  { x: 1250, y: 392, r: -1.4, kind: 'msg', who: '@degen_dan', c: 1, tm: '1m', text: 'longing here. trust me' },
  { x: 210, y: 616, r: 1.8, kind: 'msg', who: '@anon_88', c: 2, tm: 'now', text: "who's in??" },
  { x: 640, y: 660, r: -2.8, kind: 'shot', big: '+$18,440', cap: ['pnl_final.jpg', 'no link'] },
  { x: 1190, y: 640, r: 2.0, kind: 'msg', who: '@signals_vip', c: 3, tm: 'now', text: 'DM for the entry' },
  { x: 150, y: 830, r: -1.2, kind: 'msg', who: '@kat', c: 4, tm: 'now', text: 'called it last week' },
  { x: 1280, y: 848, r: -2.4, kind: 'msg', who: '@rando', c: 5, tm: 'now', text: 'source: my screenshot' },
];
function bubHTML(b) {
  if (b.kind === 'msg') return `<div class="bubIn"><div class="bh"><span class="av" style="background:${AV[b.c]}">${b.who[1].toUpperCase()}</span>${b.who}<span class="tm">${b.tm}</span></div><div class="bt">${b.text}</div></div>`;
  const r = rng(b.big.length * 77), pts = [];
  let v = 120; for (let i = 0; i <= 40; i++) { v -= (r() - 0.32) * 9; pts.push(`${i * 9.5},${v.toFixed(1)}`); }
  return `<div class="shot" style="width:420px"><div class="scr"><svg viewBox="0 0 382 150" width="382" height="150" preserveAspectRatio="none"><polyline points="${pts.join(' ')}" fill="none" stroke="#3ddc84" stroke-width="2.5"/></svg><div class="big">${b.big}</div></div><div class="cap"><span>${b.cap[0]}</span><span>${b.cap[1]}</span></div></div>`;
}
const s2 = scene(4, 10, `
  <div data-k="h1" style="${at(120, 156)}"><div class="mask h1" data-k="h1m"><span class="in">Trading is already <em>social.</em></span></div></div>
  <div data-k="bubs"></div>
  <div data-k="h2" style="${at(120, 380)}">
    <div class="mask h1" data-k="h2a" style="font-size:104px"><span class="in">But the <em>call</em>, the <em>trade</em> and the <em>proof</em></span></div>
    <div class="mask h1" data-k="h2b" style="font-size:104px"><span class="in">live in different places.</span></div>
  </div>`,
function init() {
  const r = this.r;
  this.b = BUBS.map((b, i) => {
    const html = bubHTML(b);
    const A = h(`<div class="bub">${html}</div>`), B = h(`<div class="bub">${html}</div>`);
    r.bubs.appendChild(A); r.bubs.appendChild(B);
    const w = A.offsetWidth, hh = A.offsetHeight;
    const rr = rng(i * 131 + 7);
    // jagged crack from top to bottom
    const cx = w * (0.42 + rr() * 0.18), n = 6, pts = [];
    for (let k = 0; k <= n; k++) { const yy = (hh * k) / n; const xx = cx + (k === 0 || k === n ? 0 : (rr() - 0.5) * 46) + (k === n ? (rr() - 0.5) * 40 : 0); pts.push([xx, yy]); }
    pts[0][1] = -2; pts[n][1] = hh + 2;
    const left = [[-40, -40], [pts[0][0], -40], ...pts, [pts[n][0], hh + 40], [-40, hh + 40]];
    const right = [[pts[0][0], -40], [w + 40, -40], [w + 40, hh + 40], [pts[n][0], hh + 40], ...pts.slice().reverse()];
    const poly = a => `polygon(${a.map(p => `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`).join(',')})`;
    const crack = h(`<svg class="crack" width="${w}" height="${hh}" viewBox="0 0 ${w} ${hh}"><polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#16121f" stroke-width="2" stroke-linejoin="bevel" pathLength="1" stroke-dasharray="1 1"/></svg>`);
    A.appendChild(crack);
    A.style.transformOrigin = B.style.transformOrigin = `${cx}px ${hh / 2}px`;
    return { A, B, crack, cl: crack.firstElementChild, w, hh, cpL: poly(left), cpR: poly(right), d: rr() * 0.12, sp: 0.6 + rr() * 0.8, b };
  });
},
function update(t) {
  const r = this.r;
  // headline 1
  rise(r.h1m, IN(t, 4.0, 0.8));
  const o1 = OUT(t, 8.4, 0.4);
  T(r.h1, 0, -o1 * 50); O(r.h1, 1 - o1);
  // bubbles
  this.b.forEach((q, i) => {
    const bt = 4.0 + i * 0.5, b = q.b;
    const p = P(t, bt, bt + 0.55, E.outX);
    const drift = -(t - bt) * 7;
    const baseX = b.x, baseY = b.y + (1 - p) * 34 + (t > bt ? drift : 0);
    const sc = 0.92 + 0.08 * p;
    const visible = t >= bt;
    const ft = t - (8.02 + q.d);
    if (!visible) { show(q.A, false); show(q.B, false); return; }
    if (ft < 0) {
      show(q.A, true); show(q.B, false);
      q.A.style.clipPath = 'none';
      T(q.A, baseX, baseY, sc, b.r * p);
      O(q.A, clamp((t - bt) / 0.14));
      const ck = P(t, 7.96, 8.04, E.lin);
      q.cl.style.strokeDashoffset = 1 - ck; O(q.crack, ck > 0 ? 1 : 0);
      return;
    }
    show(q.A, true); show(q.B, true);
    q.A.style.clipPath = q.cpL; q.B.style.clipPath = q.cpR;
    q.cl.style.strokeDashoffset = 0; O(q.crack, 1);
    const g = 3600 * q.sp, fall = 0.5 * g * ft * ft, rot = ft * 60 * q.sp;
    const o = 1 - P(ft, 0, 0.75, E.inQ);
    T(q.A, baseX - ft * 140, baseY + fall + ft * 40, sc, b.r - rot); O(q.A, o);
    T(q.B, baseX + ft * 160, baseY + fall * 1.12, sc, b.r + rot * 1.2); O(q.B, o);
    q.crack.style.opacity = o;
  });
  // headline 2
  rise(r.h2a, IN(t, 8.35, 0.9)); rise(r.h2b, IN(t, 8.5, 0.9));
  const o2 = OUT(t, 10.0, 0.45);
  T(r.h2, 0, -o2 * 50); O(r.h2, 1 - o2);
});

/* ═════════ Scene 3: one floor (10 to 18) ═════════ */
const CW = 440, CHh = 520, CY = 340, CX0 = 960 - CW * 1.5;
const s3 = scene(10, 18, `
  <div data-k="head" style="${at(120, 156)}"><div class="mask h1" data-k="hm"><span class="in">Barrow puts them on <em>one floor.</em></span></div></div>
  <div data-k="cam" style="${at(0, 0, 'width:1920px;height:1080px;transform-origin:960px 600px')}">
    <div data-k="halo" style="${at(CX0, CY, `width:${CW * 3}px;height:${CHh}px;border:1.5px solid #6d28d9`)}"></div>
    <div data-k="shadow" style="${at(CX0, CY, `width:${CW * 3}px;height:${CHh}px;box-shadow:0 2px 4px rgba(22,18,31,.04),0 50px 90px -40px rgba(59,21,120,.30)`)}"></div>
    <div class="card" data-k="c0" style="${at(0, CY, `width:${CW}px;height:${CHh}px;padding:40px 40px`)}">
      <div class="kick">Call</div>
      <div style="display:flex;align-items:center;gap:14px;margin-top:40px"><span class="av avK" style="width:48px;height:48px;font-size:20px">K</span><span class="handle">@kestrel</span></div>
      <div class="serif" style="font-size:76px;line-height:1;letter-spacing:-.02em;margin-top:30px">BTC <em class="em">long</em></div>
      <div class="mono" style="font-size:24px;color:#625b70;margin-top:18px">5x &nbsp;&nbsp; $200 margin</div>
      <div style="position:absolute;left:40px;right:40px;bottom:40px;border-top:1px solid #e4dfee;padding-top:20px;display:flex;justify-content:space-between;align-items:center">
        <span class="lbl">Posted to Gang</span><span class="mono" style="font-size:26px;font-weight:500">3:00</span></div>
    </div>
    <div class="card" data-k="c1" style="${at(0, CY, `width:${CW}px;height:${CHh}px;padding:40px 40px`)}">
      <div class="kick">Trade</div>
      <div class="lbl" style="margin-top:40px">Filled at Chainlink index</div>
      <div class="mono" style="font-size:52px;font-weight:500;margin-top:16px;letter-spacing:-.01em">97,412.50</div>
      <div style="margin-top:34px">
        <div class="row"><span>Side</span><span class="v up">Long</span></div>
        <div class="row"><span>Leverage</span><span class="v">5x</span></div>
        <div class="row" style="border-bottom:1px solid #e4dfee"><span>Size</span><span class="v">$1,000</span></div>
      </div>
    </div>
    <div class="card" data-k="c2" style="${at(0, CY, `width:${CW}px;height:${CHh}px;padding:40px 40px`)}">
      <div class="kick">Receipt</div>
      <div class="lbl" style="margin-top:40px">From the ledger</div>
      <div style="margin-top:34px">
        <div class="row"><span>Entry</span><span class="v">97,412.50</span></div>
        <div class="row"><span>Copies</span><span class="v">26</span></div>
        <div class="row" style="border-bottom:1px solid #e4dfee"><span>Copy fee</span><span class="v">10 bps</span></div>
      </div>
      <div style="position:absolute;left:40px;right:40px;bottom:40px;display:flex;align-items:center;gap:14px">
        <svg width="30" height="30" viewBox="0 0 30 30"><rect x=".5" y=".5" width="29" height="29" fill="#5b21b6"/><path d="M8 15.5l4.5 4.5L22 10.5" stroke="#fff" stroke-width="2.4" fill="none"/></svg>
        <span style="font:500 20px/1 'Schibsted Grotesk';color:#3d3749">No screenshots</span></div>
    </div>
    <div data-k="bar" style="${at(CX0, CY, `height:6px;width:${CW * 3}px;background:#5b21b6;transform-origin:0 0`)}"></div>
  </div>`,
function init() {},
function update(t) {
  const r = this.r;
  rise(r.hm, IN(t, 12.3, 0.9));
  const gap = 64;
  const q = P(t, 11.6, 12.0, E.inC);
  const g = gap * (1 - q);
  const p0 = P(t, 10.0, 10.8), p1 = P(t, 10.5, 11.3), p2 = P(t, 11.0, 11.8);
  T(r.c0, lerp(-560, CX0 - g, p0), 0); O(r.c0, t >= 10 ? 1 : 0);
  T(r.c1, CX0 + CW, lerp(760, 0, p1)); O(r.c1, t >= 10.5 ? 1 : 0);
  T(r.c2, lerp(1960, CX0 + 2 * CW + g, p2), 0); O(r.c2, t >= 11 ? 1 : 0);
  const locked = t >= 12.0;
  r.c1.style.borderLeftColor = r.c2.style.borderLeftColor = locked ? 'transparent' : '';
  // lock accents
  const pb = P(t, 12.0, 12.55, E.outX);
  r.bar.style.transform = `scaleX(${pb.toFixed(4)})`; O(r.bar, locked ? 1 : 0);
  O(r.shadow, P(t, 12.0, 12.8, E.outC));
  const ph = P(t, 12.0, 12.7, E.outC);
  const grow = 6 + ph * 34;
  r.halo.style.left = (CX0 - grow) + 'px'; r.halo.style.top = (CY - grow) + 'px';
  r.halo.style.width = (CW * 3 + grow * 2) + 'px'; r.halo.style.height = (CHh + grow * 2) + 'px';
  O(r.halo, locked ? (1 - ph) * 0.7 : 0);
  // slow push
  const push = P(t, 12.0, 18.0, E.ioS);
  const o = OUT(t, 18.0, 0.5);
  r.cam.style.transform = `translate3d(0,${(-o * 40).toFixed(2)}px,0) scale(${(1 + push * 0.035).toFixed(4)})`;
  O(r.cam, 1 - o);
  T(r.head, 0, -o * 40); O(r.head, 1 - o);
});

/* ═════════ Scenes 4 and 5: the call, copy or fade (18 to 36) ═════════ */
const TK = { x: 120, y: 340, w: 640, h: 640 };
const FD = { x: 880, y: 340, w: 920, h: 640 };
const SLOT0 = { x: FD.x + 20, y: FD.y + 124 }, SLOTH = 166;
const CARD5 = { x: 120, y: 340 };
const TAPS = [];
{
  const names = ['wren', 'moss', 'juno', 'atlas', 'pike', 'vale', 'orrin', 'sable', 'finch', 'rook', 'lark', 'quill', 'birch', 'ember', 'cove', 'flint', 'heron', 'iris', 'jett', 'koa', 'lumen', 'nix', 'opal', 'pax', 'reed', 'sol'];
  const sizes = [50, 25, 100, 10, 250, 40, 75, 20, 150, 10, 60, 30, 500, 15, 80, 45, 120, 10, 200, 35, 90, 25, 40, 60, 300, 20];
  for (let i = 0; i < 26; i++) TAPS.push({ t: 26.5 + i * 0.25, copy: i % 2 === 0, who: '@' + names[i], size: sizes[i], c: i % AV.length });
}
function timerR(t) {
  if (t < 22) return 180;
  if (t < 26) return 180 - (t - 22);
  if (t < 33) return 176 - 171 * E.inQ(clamp((t - 26) / 6.95));
  return Math.max(0, 4 - Math.floor((t - 33) / 0.5 + 1e-9) * 1 + 0) ;
}
function timerShow(t) {
  if (t < 33) return Math.ceil(timerR(t) - 1e-9);
  if (t >= 35) return 0;
  return 4 - Math.floor((t - 33) / 0.5 + 1e-9);
}
function timerFrac(t) {
  if (t < 33) return timerR(t) / 180;
  if (t >= 35.0) return 0;
  const k = Math.floor((t - 33) / 0.5 + 1e-9), tk = 33 + k * 0.5;
  const from = (5 - k) / 180, to = (4 - k) / 180;
  return lerp(from, to, P(t, tk, tk + 0.16, E.outC));
}
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function feedItem(who, c, title, meta, state) {
  return `<div class="card" style="width:880px;height:146px;padding:0 32px;display:flex;align-items:center;gap:26px;border-color:#e4dfee">
    <span class="av" style="background:${AV[c]};width:52px;height:52px;font-size:21px">${who[1].toUpperCase()}</span>
    <div style="flex:1"><div style="font:600 22px/1 'Schibsted Grotesk';color:#3d3749">${who} <span style="font-weight:400;color:#625b70">called</span></div>
    <div class="serif" style="font-size:44px;line-height:1;margin-top:10px;letter-spacing:-.015em;color:#3d3749">${title}</div></div>
    <div style="text-align:right"><div class="lbl">${state}</div><div class="mono" style="font-size:20px;color:#625b70;margin-top:10px">${meta}</div></div></div>`;
}
const RING_R = 52, RING_C = 2 * Math.PI * RING_R;
const s45 = scene(18, 36, `
  <div data-k="hA" style="${at(120, 156)}"><div class="mask h1" data-k="hAm"><span class="in">A call is a real <em>trade.</em></span></div>
    <div class="mask sub" data-k="sAm" style="margin-top:16px"><span class="in">Posted to the member's Gang. It opens a 3:00 window.</span></div></div>
  <div data-k="hB" style="${at(120, 156)}"><div class="mask h1" data-k="hBm"><span class="in">Copy or <em>fade.</em></span></div>
    <div class="mask sub" data-k="sBm" style="margin-top:16px"><span class="in">Same side or the other side, at your own size, from $10.</span></div></div>

  <div class="card shadow" data-k="tk" style="${at(TK.x, TK.y, `width:${TK.w}px;height:${TK.h}px`)}">
    <div style="${at(36, 34, 'right:36px;display:flex;justify-content:space-between;align-items:flex-end')}">
      <div><div class="serif" style="font-size:52px;line-height:1;letter-spacing:-.02em">BTC</div><div class="lbl" style="margin-top:10px">Perpetual</div></div>
      <div style="text-align:right"><div class="lbl"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#0f7a4a;margin-right:8px;vertical-align:1px"></span>Chainlink index</div>
      <div class="mono" data-k="tkPx" style="font-size:30px;font-weight:500;margin-top:10px">97,412.50</div></div></div>
    <div class="seg" style="${at(36, 140, 'width:568px')}"><div class="on">Long</div><div style="color:#625b70">Short</div></div>
    <div style="${at(36, 232, 'width:568px')}">
      <div style="display:flex;justify-content:space-between"><span class="lbl">Leverage</span><span class="mono" data-k="lev" style="font-size:22px;font-weight:600">1x</span></div>
      <div style="position:relative;height:48px;margin-top:8px">
        <div style="${at(0, 22, 'width:568px;height:2px;background:#e4dfee')}"></div>
        <div data-k="levFill" style="${at(0, 22, 'width:568px;height:2px;background:#5b21b6;transform-origin:0 0')}"></div>
        ${Array.from({ length: 10 }, (_, i) => `<div style="${at(i * (568 / 9) - 0.5, 16, 'width:1px;height:14px;background:#cfc7de')}"></div>`).join('')}
        <div data-k="thumb" style="${at(-12, 11, 'width:24px;height:24px;border-radius:50%;background:#fff;border:2px solid #5b21b6;box-shadow:0 2px 6px rgba(59,21,120,.25)')}"></div>
      </div>
      <div class="mono" style="display:flex;justify-content:space-between;font-size:14px;color:#625b70"><span>1x</span><span>10x</span></div>
    </div>
    <div style="${at(36, 352, 'width:568px')}">
      <div class="lbl">Margin</div>
      <div class="field" style="margin-top:10px"><span data-k="mg">$<span data-k="caret" style="display:inline-block;width:2px;height:30px;background:#5b21b6;vertical-align:-5px;margin-left:2px"></span></span><span style="font:500 18px/1 'IBM Plex Mono';color:#625b70">USDG</span></div>
      <div style="display:flex;justify-content:space-between;margin-top:14px"><span class="lbl">Size</span><span class="mono" data-k="size" style="font-size:20px;color:#3d3749">$0</span></div>
    </div>
    <div class="btnP" data-k="btn" style="${at(36, 494, 'width:568px;height:66px')}">Open long</div>
    <div style="${at(36, 578, 'width:568px;display:flex;justify-content:space-between;align-items:center;border-top:1px solid #e4dfee;height:62px')}">
      <span style="font:600 22px/1 'Schibsted Grotesk'">Post to Gang</span>
      <div class="switch" data-k="sw"><div class="knob" data-k="knob"></div></div></div>
    <div class="stamp" data-k="stamp" style="${at(130, 186)}"><div class="s1">FILLED</div><div class="s2">at index 97,412.50</div></div>
  </div>

  <div class="card" data-k="fd" style="${at(FD.x, FD.y, `width:${FD.w}px;height:${FD.h}px;background:#f6f4fa;border-color:#e4dfee`)}">
    <div style="${at(20, 34, 'right:20px;display:flex;justify-content:space-between;align-items:flex-end;padding:0 12px')}">
      <div><div class="lbl">Gang feed</div><div class="serif" style="font-size:44px;line-height:1;margin-top:10px;letter-spacing:-.015em">Night Shift</div></div>
      <div class="mono" style="font-size:18px;color:#625b70">142 members</div></div>
    <div data-k="old0" style="${at(20, 124)}">${feedItem('@wren', 1, 'ETH short 3x', '12 copies', 'Window closed')}</div>
    <div data-k="old1" style="${at(20, 124 + SLOTH)}">${feedItem('@moss', 3, 'SOL long 2x', '8 copies', 'Window closed')}</div>
  </div>

  <div data-k="btns">
    <div class="bigBtn copyBtn" data-k="bCopy" style="${at(120, 540, 'width:430px;height:200px')}"><div class="t">Copy</div><div class="d">Same side</div></div>
    <div class="bigBtn fadeBtn" data-k="bFade" style="${at(570, 540, 'width:430px;height:200px')}"><div class="t">Fade</div><div class="d">Other side</div></div>
    <div data-k="shutWrap" style="${at(120, 540, 'width:880px;height:200px;overflow:hidden')}">
      <div data-k="shut" style="${at(0, 0, 'width:880px;height:200px;background:#16121f;display:flex;align-items:center;justify-content:center;gap:20px')}">
        <svg width="26" height="30" viewBox="0 0 26 30"><rect x="1" y="12" width="24" height="17" fill="none" stroke="#fff" stroke-width="2"/><path d="M6 12V8a7 7 0 0 1 14 0v4" fill="none" stroke="#fff" stroke-width="2"/></svg>
        <span style="font:500 24px/1 'IBM Plex Mono';letter-spacing:.2em;color:#fff">WINDOW CLOSED</span></div></div>
    <div data-k="flyers"></div>
  </div>
  <div data-k="counts" style="${at(120, 790, 'width:880px;display:flex;gap:0')}">
    <div style="width:250px"><div class="lbl">Copies</div><div class="bigNum" data-k="nCopy" style="font-size:96px;margin-top:12px">0</div></div>
    <div style="width:250px"><div class="lbl">Fades</div><div class="bigNum" data-k="nFade" style="font-size:96px;margin-top:12px">0</div></div>
    <div style="flex:1;text-align:right"><div class="lbl">Total size</div><div class="bigNum mono" data-k="nTot" style="font:500 56px/1 'IBM Plex Mono';margin-top:30px">$0</div></div>
  </div>
  <div class="card" data-k="fills" style="${at(1100, 340, 'width:700px;height:640px;border-color:#e4dfee')}">
    <div style="${at(36, 34, 'right:36px;display:flex;justify-content:space-between;align-items:center')}"><span class="lbl">Fills on this call</span>
      <span class="mono" style="font-size:16px;color:#0f7a4a;letter-spacing:.1em"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#0f7a4a;margin-right:8px;vertical-align:1px"></span>LIVE</span></div>
    <div style="${at(36, 80, 'right:36px;height:1px;background:#16121f')}"></div>
    <div data-k="rows" style="${at(36, 81, 'right:36px;height:540px;overflow:hidden')}"></div>
  </div>

  <div class="card shadow" data-k="call" style="${at(0, 0, 'width:880px;height:146px;padding:0 32px;display:flex;align-items:center;gap:26px;transform-origin:0 0')}">
    <div data-k="accent" style="${at(-1, -1, 'width:5px;height:148px;background:#5b21b6;transform-origin:0 0')}"></div>
    <span class="av avK" style="width:52px;height:52px;font-size:21px">K</span>
    <div style="flex:1"><div style="font:600 22px/1 'Schibsted Grotesk';color:#16121f">@kestrel <span style="font-weight:400;color:#625b70">called</span></div>
      <div class="serif" style="font-size:44px;line-height:1;margin-top:10px;letter-spacing:-.015em">BTC <em class="em">long</em> 5x</div>
      <div class="mono" style="font-size:18px;color:#625b70;margin-top:10px">$200 margin at 97,412.50</div></div>
    <div data-k="closed" class="pill" style="border-color:#625b70;color:#625b70">Closed</div>
    <div style="position:relative;width:124px;height:124px">
      <svg width="124" height="124" viewBox="0 0 124 124" style="position:absolute;inset:0;transform:rotate(-90deg)">
        <circle cx="62" cy="62" r="${RING_R}" fill="none" stroke="#ede7f8" stroke-width="6"/>
        <circle data-k="ring" cx="62" cy="62" r="${RING_R}" fill="none" stroke="#5b21b6" stroke-width="6" stroke-dasharray="${RING_C}" stroke-dashoffset="0"/></svg>
      <div class="mono" data-k="time" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:600">3:00</div></div>
  </div>`,
function init() {
  const r = this.r;
  this.rows = TAPS.map(tp => {
    const el = h(`<div class="fillRow"><div class="who"><span class="av sm" style="background:${AV[tp.c]}">${tp.who[1].toUpperCase()}</span>${tp.who}</div>
      <div class="act" style="color:${tp.copy ? '#5b21b6' : '#16121f'}">${tp.copy ? 'Copy' : 'Fade'}</div><div class="sz">$${tp.size}</div></div>`);
    r.rows.appendChild(el); return el;
  });
  this.fly = TAPS.map(tp => { const el = h(`<div class="mono" style="${at(0, 0, `font-size:24px;font-weight:600;color:${tp.copy ? '#ffffff' : '#16121f'}`)}">+$${tp.size}</div>`); r.flyers.appendChild(el); return el; });
},
function update(t) {
  const r = this.r;
  /* headlines */
  rise(r.hAm, IN(t, 18.1, 0.9)); rise(r.sAm, IN(t, 22.15, 0.9));
  const oA = OUT(t, 26.0, 0.5); T(r.hA, 0, -oA * 40); O(r.hA, 1 - oA);
  rise(r.hBm, IN(t, 26.05, 0.9)); rise(r.sBm, IN(t, 26.3, 0.9));
  const oB = OUT(t, 36.0, 0.5); T(r.hB, 0, -oB * 40); O(r.hB, 1 - oB); show(r.hB, t >= 26);

  /* ticket */
  lift(r.tk, t, 18.25, 26.0, { din: 1.0, dy: 60 });
  show(r.tk, t < 26.05);
  const jitter = Math.floor(t * 4) ; const jr = rng(jitter * 13)();
  txt(r.tkPx, fmt(97412.5 + (t < 20 ? (jr - 0.5) * 6 : 0)));
  const lp = P(t, 18.75, 19.35, E.ioC);
  const lev = lerp(1, 5, lp);
  txt(r.lev, `${Math.round(lev)}x`);
  const tx = ((lev - 1) / 9) * 568;
  r.thumb.style.transform = `translate3d(${tx.toFixed(2)}px,0,0)`;
  r.levFill.style.transform = `scaleX(${(tx / 568).toFixed(4)})`;
  const typed = t < 18.95 ? '' : t < 19.1 ? '2' : t < 19.25 ? '20' : '200';
  r.mg.firstChild.nodeValue = '$' + typed;
  O(r.caret, t < 19.55 && Math.floor(t * 4) % 2 === 0 ? 1 : (t < 19.55 && t > 18.9 ? 1 : 0));
  txt(r.size, typed === '200' ? '$1,000' : typed === '20' ? '$100' : typed === '2' ? '$10' : '$0');
  const press = t >= 19.72 && t < 20.0 ? 1 : 0;
  r.btn.style.background = press ? '#3b1578' : (t >= 20.0 ? '#3b1578' : '#5b21b6');
  r.btn.style.transform = `translateY(${press}px)`;
  txt(r.btn, t >= 20.0 ? 'Filled' : 'Open long');
  // stamp lands exactly at 20.0
  const st = P(t, 19.84, 20.0, E.inC);
  O(r.stamp, t < 19.84 ? 0 : clamp(st * 1.4) * (1 - 0.1 * P(t, 20.4, 21, E.outC)));
  T(r.stamp, 0, 0, lerp(1.7, 1, st), lerp(-14, -6, st));
  // toggle at 21.0
  const sw = P(t, 21.0, 21.24, E.outX);
  r.knob.style.transform = `translateX(${(sw * 28).toFixed(2)}px)`;
  r.sw.style.background = sw > 0 ? `rgb(${lerp(207, 91, sw) | 0},${lerp(199, 33, sw) | 0},${lerp(222, 182, sw) | 0})` : '#cfc7de';

  /* feed panel */
  lift(r.fd, t, 18.45, 26.0, { din: 1.0, dy: 60 });
  show(r.fd, t < 26.05);
  const mk = P(t, 21.75, 22.15, E.outX);
  T(r.old0, 0, mk * SLOTH); T(r.old1, 0, mk * SLOTH); O(r.old1, 1 - mk);
  // keep old1 visible below as slot 2 (panel has room for three)
  O(r.old1, 1);

  /* the call card: emerges at 21.3, drops into slot at 22.0, moves to hero at 26 */
  const fly = P(t, 21.3, 22.0, E.lin);
  let cx, cy, cs, lift2 = 0, co;
  if (t < 26) {
    const sx = TK.x - 120, sy = TK.y + 420;
    const px = E.ioC(fly), py = E.inC(fly);
    cx = lerp(sx, SLOT0.x, px);
    cy = lerp(sy, SLOT0.y, py) - Math.sin(Math.PI * Math.min(fly * 1.0, 1)) * 150;
    cs = lerp(0.72, 1, E.outC(fly));
    lift2 = Math.sin(Math.PI * fly);
    co = clamp((t - 21.3) / 0.15);
  } else {
    const m = P(t, 25.6, 26.45, E.ioC);
    cx = lerp(SLOT0.x, CARD5.x, m); cy = lerp(SLOT0.y, CARD5.y, m); cs = 1; co = 1; lift2 = Math.sin(Math.PI * m) * 0.6;
  }
  if (t >= 25.6 && t < 26) { const m = P(t, 25.6, 26.45, E.ioC); cx = lerp(SLOT0.x, CARD5.x, m); cy = lerp(SLOT0.y, CARD5.y, m); lift2 = Math.sin(Math.PI * m) * 0.6; }
  const oC = OUT(t, 36.0, 0.5);
  T(r.call, cx, cy - oC * 40, cs); O(r.call, Math.min(co, 1 - oC)); show(r.call, t >= 21.3);
  r.call.style.boxShadow = `0 1px 2px rgba(22,18,31,.05), 0 ${(16 + lift2 * 40).toFixed(1)}px ${(40 + lift2 * 60).toFixed(1)}px -${(24 - lift2 * 4).toFixed(1)}px rgba(59,21,120,${(0.18 + lift2 * 0.14).toFixed(3)})`;
  r.accent.style.transform = `scaleY(${P(t, 22.0, 22.3, E.outX).toFixed(4)})`;
  const sec = timerShow(t);
  txt(r.time, mmss(sec));
  r.ring.setAttribute('stroke-dashoffset', (RING_C * (1 - timerFrac(t))).toFixed(2));
  // last ticks pulse
  let pulse = 0;
  if (t >= 33 && t < 35.5) { const k = Math.floor((t - 33) / 0.5); const tk = 33 + k * 0.5; pulse = 1 - P(t, tk, tk + 0.3, E.outC); }
  r.time.style.transform = `scale(${(1 + pulse * 0.12).toFixed(4)})`;
  r.time.style.color = t >= 33 ? '#c2261c' : '#16121f';
  if (t >= 35) r.time.style.color = '#625b70';
  O(r.closed, P(t, 35.0, 35.3, E.outC)); r.closed.style.display = t >= 35 ? '' : 'none';

  /* scene 5 controls */
  show(r.btns, t >= 25.9); show(r.counts, t >= 25.9); show(r.fills, t >= 25.9);
  lift(r.btns, t, 26.05, 36.0, { din: 1.0 });
  lift(r.counts, t, 26.25, 36.0, { din: 1.0 });
  lift(r.fills, t, 26.15, 36.0, { din: 1.0, dy: 60 });
  let lastC = -1, lastF = -1, nC = 0, nF = 0, tot = 0;
  TAPS.forEach((tp, i) => { if (t >= tp.t) { if (tp.copy) { nC++; lastC = tp.t; } else { nF++; lastF = tp.t; } tot += tp.size; } });
  txt(r.nCopy, String(nC)); txt(r.nFade, String(nF)); txt(r.nTot, '$' + fmt(tot, 0));
  const shut = t >= 35.0;
  const pc = lastC < 0 || shut ? 0 : 1 - P(t, lastC, lastC + 0.2, E.outC);
  const pf = lastF < 0 || shut ? 0 : 1 - P(t, lastF, lastF + 0.2, E.outC);
  T(r.bCopy, 0, 0, 1 - pc * 0.03); r.bCopy.style.background = `rgb(${lerp(91, 59, pc) | 0},${lerp(33, 21, pc) | 0},${lerp(182, 120, pc) | 0})`;
  T(r.bFade, 0, 0, 1 - pf * 0.03); r.bFade.style.background = `rgb(${lerp(255, 237, pf) | 0},${lerp(255, 231, pf) | 0},${lerp(255, 248, pf) | 0})`;
  const sh = P(t, 34.82, 35.0, E.inC);
  T(r.shut, 0, (sh - 1) * 200); show(r.shut, t >= 34.82);
  // flyers
  this.fly.forEach((el, i) => {
    const tp = TAPS[i]; const u = (t - tp.t) / 0.6;
    if (u < 0 || u > 1) { show(el, false); return; }
    show(el, true);
    const bx = tp.copy ? 120 + 300 : 570 + 300;
    T(el, bx, 690 - E.outC(u) * 56); O(el, (1 - E.inQ(u)) * clamp(u * 8));
  });
  // fill rows
  this.rows.forEach((el, k) => {
    const tk = TAPS[k].t;
    if (t < tk) { show(el, false); return; }
    show(el, true);
    let y = -58 * (1 - P(t, tk, tk + 0.22, E.outC));
    for (let j = k + 1; j < TAPS.length; j++) { if (t >= TAPS[j].t) y += 58 * P(t, TAPS[j].t, TAPS[j].t + 0.22, E.outC); }
    el.style.transform = `translate3d(0,${y.toFixed(2)}px,0)`;
    el.style.opacity = (clamp((t - tk) / 0.12) * (1 - clamp((y - 420) / 100))).toFixed(3);
    el.style.background = t - tk < 0.5 ? `rgba(237,231,248,${(1 - clamp((t - tk) / 0.5)).toFixed(3)})` : 'transparent';
  });
});

/* ═════════ Scene 6: the money (36 to 44) ═════════ */
const s6 = scene(36, 44, `
  <div data-k="head" style="${at(120, 156)}"><div class="mask h1" data-k="hm"><span class="in">Callers earn when you <em>copy.</em></span></div>
    <div class="mask sub" data-k="sm" style="margin-top:16px"><span class="in">From the ledger, not a screenshot.</span></div></div>
  <div data-k="body">
    <div class="node shadow" data-k="nA" style="${at(120, 420, 'width:540px;height:400px')}">
      <div class="lbl">Copy fee</div>
      <div class="bigNum" style="font-size:120px;margin-top:22px">10 <span style="font-size:56px;color:#625b70">bps</span></div>
      <div class="mono" style="font-size:20px;color:#625b70;margin-top:18px">on $2,360 copied</div>
      <div style="${at(30, 290, 'width:480px;height:64px;background:#f6f4fa')}"></div>
      <div data-k="barR" style="${at(30, 290, 'width:480px;height:64px;background:#ede7f8;transform-origin:0 0')}"></div>
      <div data-k="barL" style="${at(30, 290, 'width:216px;height:64px;background:#5b21b6;transform-origin:0 0')}"></div>
      <div data-k="cut" style="${at(30 + 216 - 1, 276, 'width:2px;height:92px;background:#16121f;transform-origin:0 0')}"></div>
      <div class="mono" data-k="feeAmt" style="${at(30, 254, 'width:480px;text-align:right;font-size:20px;color:#16121f')}">$0.00</div>
    </div>
    <div class="node shadow" data-k="nB" style="${at(760, 420, 'width:400px;height:400px;text-align:center')}">
      <div class="lbl">Held 24 h</div>
      <svg data-k="lock" width="96" height="112" viewBox="0 0 120 140" style="${at(152, 70, 'overflow:visible')}">
        <path data-k="shackle" d="M30 64V42a30 30 0 0 1 60 0v22" fill="none" stroke="#16121f" stroke-width="7"/>
        <rect data-k="body" x="14" y="62" width="92" height="72" fill="#16121f"/>
        <circle cx="60" cy="92" r="8" fill="#fff"/><rect x="57" y="96" width="6" height="16" fill="#fff"/></svg>
      <div class="mono" data-k="clock" style="${at(0, 284, 'width:400px;text-align:center;font-size:34px;font-weight:500')}">24:00:00</div>
      <div class="lbl" data-k="relLbl" style="${at(0, 336, 'width:400px;text-align:center;color:#0f7a4a')}">Released</div>
    </div>
    <div class="node shadow" data-k="nC" style="${at(1260, 420, 'width:540px;height:400px')}">
      <div style="display:flex;align-items:center;gap:14px"><span class="av avK" style="width:48px;height:48px;font-size:20px">K</span><span class="handle">@kestrel</span><span class="lbl" style="margin-left:auto">Caller</span></div>
      <div class="lbl" style="margin-top:70px">Balance</div>
      <div class="monoBig" data-k="bal" style="font-size:64px;margin-top:16px">$1,204.30</div>
      <div class="mono" data-k="chip" style="${at(30, 320, 'font-size:24px;font-weight:600;color:#0f7a4a')}">+$1.06 from copies</div>
    </div>
    <svg width="1920" height="1080" style="${at(0, 0)}" data-k="wires">
      <line x1="660" y1="620" x2="760" y2="620" stroke="#cfc7de" stroke-width="1.5"/>
      <line x1="1160" y1="620" x2="1260" y2="620" stroke="#cfc7de" stroke-width="1.5"/>
    </svg>
    <div data-k="tok" style="${at(0, 0, 'width:216px;height:64px;background:#5b21b6;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 18px;transform-origin:0 0')}">
      <span class="mono" style="font-size:22px;font-weight:600">45%</span><span class="mono" data-k="tokAmt" style="font-size:22px">$1.06</span></div>
  </div>`,
function init() {},
function update(t) {
  const r = this.r;
  rise(r.hm, IN(t, 36.1, 0.9)); rise(r.sm, IN(t, 41.35, 0.9));
  const o = OUT(t, 44.0, 0.5);
  T(r.head, 0, -o * 40); O(r.head, 1 - o);
  T(r.body, 0, -o * 40); O(r.body, 1 - o);
  // nodes enter
  [['nA', 36.2], ['nB', 36.35], ['nC', 36.5]].forEach(([k, t0]) => lift(r[k], t, t0, null, { dy: 60, din: 1.0 }));
  O(r.wires, P(t, 36.6, 37.2, E.outC));
  // fee fills 36.7 to 37.7
  const f = P(t, 36.7, 37.7, E.ioC);
  r.barR.style.transform = `scaleX(${f.toFixed(4)})`;
  r.barL.style.transform = `scaleX(${clamp(f / 0.45).toFixed(4)})`;
  r.barR.style.background = '#5b21b6';
  txt(r.feeAmt, '$' + fmt(2.36 * f));
  // cut line draws 37.75 to 38.0
  const cut = P(t, 37.75, 38.0, E.inC);
  r.cut.style.transform = `scaleY(${cut.toFixed(4)})`; O(r.cut, t < 37.75 ? 0 : 1 - P(t, 38.3, 38.7, E.outC));
  // split at 38.0
  const split = t >= 38.0;
  r.barR.style.background = split ? '#ede7f8' : '#5b21b6';
  r.barR.style.left = split ? '246px' : '30px'; r.barR.style.width = split ? '264px' : '480px';
  if (split) r.barR.style.transform = 'none';
  show(r.barL, !split);
  // token: from bar position in node A, to lock B, to balance C
  const ax = 120 + 1 + 30, ay = 420 + 1 + 290;
  const bx = 760 + 200 - 108, by = 420 + 1 + 200;
  const cxp = 1260 + 1 + 300, cyp = 420 + 1 + 196;
  let x = ax, y = ay, s = 1, op = split ? 1 : 0;
  const s1 = P(t, 38.0, 38.25, E.outX);
  const m1 = P(t, 38.25, 38.95, E.ioC);
  const m2 = P(t, 41.05, 41.65, E.ioC);
  x = ax; y = ay + s1 * 26;
  if (t >= 38.25) { x = lerp(ax, bx, m1); y = lerp(ay + 26, by, m1) - Math.sin(Math.PI * m1) * 110; }
  if (t >= 41.05) { x = lerp(bx, cxp, m2); y = lerp(by, cyp, m2) - Math.sin(Math.PI * m2) * 110; s = lerp(1, 0.6, m2); op = 1 - P(t, 41.5, 41.7, E.lin); }
  T(r.tok, x, y, s); O(r.tok, op); show(r.tok, t >= 38.0 && t < 41.75);
  // lock and escrow clock
  const cd = P(t, 38.95, 41.0, E.ioS);
  const secs = Math.round(24 * 3600 * (1 - cd));
  const hh = Math.floor(secs / 3600), mm = Math.floor((secs % 3600) / 60), ss = secs % 60;
  txt(r.clock, `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`);
  const rel = P(t, 41.0, 41.22, E.outX);
  r.shackle.setAttribute('transform', `translate(0 ${(-16 * rel).toFixed(2)}) rotate(${(-22 * P(t, 41.08, 41.4, E.outC)).toFixed(2)} 90 64)`);
  const lockCol = t >= 41.0 ? '#5b21b6' : '#16121f';
  r.shackle.setAttribute('stroke', lockCol); r.body.setAttribute('fill', lockCol);
  O(r.relLbl, P(t, 41.05, 41.4, E.outC));
  r.clock.style.color = t >= 41.0 ? '#5b21b6' : '#16121f';
  // balance
  const bp = P(t, 41.55, 42.25, E.outC);
  txt(r.bal, '$' + fmt(1204.3 + 1.06 * bp));
  O(r.chip, P(t, 41.6, 42.0, E.outC)); T(r.chip, 0, (1 - P(t, 41.6, 42.2, E.outX)) * 14);
});

/* ═════════ Scene 7: trust (44 to 52) ═════════ */
const CHART = { x: 120, y: 400, w: 1560, h: 500 };
const PRICES = (() => { const r = rng(4242), a = []; let v = 0; let m = 0; for (let i = 0; i <= 240; i++) { m = m * 0.86 + (r() - 0.46) * 0.9; v += m; a.push(v); } const lo = Math.min(...a), hi = Math.max(...a); return a.map(q => (q - lo) / (hi - lo)); })();
const pxAt = i => CHART.x + (i / (PRICES.length - 1)) * CHART.w;
const pyAt = v => CHART.y + CHART.h - 30 - v * (CHART.h - 80);
const priceVal = v => 96800 + v * 1240;
const s7 = scene(44, 52, `
  <div data-k="hA" style="${at(120, 156)}"><div class="mask h1" data-k="hAm"><span class="in">Live <em>Chainlink</em> index prices.</span></div>
    <div class="mask sub" data-k="sAm" style="margin-top:16px"><span class="in">Perps and synthetic spot. Up to 10x on crypto.</span></div></div>
  <div data-k="hB" style="${at(120, 156)}"><div class="mask h1" data-k="hBm"><span class="in">Proof of <em>reserves.</em></span></div>
    <div class="mask sub" data-k="sBm" style="margin-top:16px"><span class="in">The wallet balance, shown next to what Barrow owes users.</span></div></div>
  <div data-k="chart" style="${at(0, 0, 'width:1920px;height:1080px')}">
    <svg width="1920" height="1080" style="${at(0, 0)}">
      <defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b21b6" stop-opacity=".14"/><stop offset="1" stop-color="#5b21b6" stop-opacity="0"/></linearGradient>
      <clipPath id="cclip"><rect data-k="cclip" x="0" y="0" width="0" height="1080"/></clipPath></defs>
      <g data-k="grid"></g>
      <path data-k="area" fill="url(#cg)" clip-path="url(#cclip)"/>
      <path data-k="line" fill="none" stroke="#5b21b6" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1"/>
      <line data-k="vline" y1="${CHART.y}" y2="${CHART.y + CHART.h}" stroke="#cfc7de" stroke-width="1"/>
      <circle data-k="halo" r="22" fill="#5b21b6" opacity=".12"/>
      <circle data-k="dot" r="7" fill="#5b21b6" stroke="#fff" stroke-width="3"/>
    </svg>
    <div style="${at(120, 360, 'display:flex;gap:16px;align-items:center')}"><span class="lbl" style="color:#16121f">BTC/USD</span><span class="lbl"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#0f7a4a;margin-right:8px;vertical-align:1px"></span>Chainlink index</span></div>
    <div data-k="tag" style="${at(0, 0, 'background:#16121f;color:#fff;padding:10px 14px;font:500 22px/1 IBM Plex Mono;white-space:nowrap')}">97,412.50</div>
  </div>
  <div data-k="res" style="${at(0, 0, 'width:1920px;height:1080px')}">
    <div style="${at(120, 420, 'width:1460px')}">
      <div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font:500 30px/1 'Schibsted Grotesk'">In the wallet</span><span class="monoBig" data-k="v1">$0</span></div>
      <div style="position:relative;height:72px;margin-top:22px;background:#f6f4fa"><div data-k="b1" style="${at(0, 0, 'width:100%;height:72px;background:#5b21b6;transform-origin:0 0')}"></div></div>
    </div>
    <div style="${at(120, 640, 'width:1460px')}">
      <div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font:500 30px/1 'Schibsted Grotesk'">Owed to users</span><span class="monoBig" data-k="v2">$0</span></div>
      <div style="position:relative;height:72px;margin-top:22px;background:#f6f4fa"><div data-k="b2" style="${at(0, 0, 'width:100%;height:72px;background:#2e1065;transform-origin:0 0')}"></div></div>
    </div>
    <div data-k="eq" style="${at(1579, 470, 'width:2px;height:326px;background:#16121f;transform-origin:0 0')}"></div>
    <svg data-k="check" width="140" height="140" viewBox="0 0 140 140" style="${at(1650, 563)}">
      <circle data-k="cc" cx="70" cy="70" r="66" fill="#5b21b6"/>
      <path data-k="ck" d="M44 72l18 18 36 -40" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="square" pathLength="1" stroke-dasharray="1 1"/></svg>
    <div class="mono" data-k="ckLbl" style="${at(1600, 730, 'width:240px;text-align:center;font-size:18px;letter-spacing:.14em;color:#5b21b6')}">MATCHED</div>
  </div>`,
function init() {
  const r = this.r;
  let d = '';
  PRICES.forEach((v, i) => { d += (i ? 'L' : 'M') + pxAt(i).toFixed(1) + ' ' + pyAt(v).toFixed(1); });
  r.line.setAttribute('d', d);
  r.area.setAttribute('d', d + `L${pxAt(PRICES.length - 1)} ${CHART.y + CHART.h}L${CHART.x} ${CHART.y + CHART.h}Z`);
  let g = '';
  for (let k = 0; k <= 4; k++) {
    const y = CHART.y + 20 + k * ((CHART.h - 20) / 4);
    g += `<line x1="${CHART.x}" x2="${CHART.x + CHART.w + 120}" y1="${y}" y2="${y}" stroke="${k === 4 ? '#cfc7de' : '#eeeaf4'}" stroke-width="1"/>`;
    const val = priceVal(clamp((CHART.y + CHART.h - 30 - y) / (CHART.h - 80), -0.2, 1.2));
    if (k < 4) g += `<text x="${CHART.x + CHART.w + 120}" y="${y - 10}" text-anchor="end" font-family="IBM Plex Mono" font-size="16" fill="#625b70">${fmt(Math.round(val / 10) * 10, 0)}</text>`;
  }
  r.grid.innerHTML = g;
},
function update(t) {
  const r = this.r;
  rise(r.hAm, IN(t, 44.1, 0.9)); rise(r.sAm, IN(t, 44.35, 0.9));
  const oA = OUT(t, 47.7, 0.45); T(r.hA, 0, -oA * 40); O(r.hA, 1 - oA); show(r.hA, t < 47.75);
  rise(r.hBm, IN(t, 47.75, 0.9)); rise(r.sBm, IN(t, 47.95, 0.9)); show(r.hB, t >= 47.7);
  const oB = OUT(t, 52.0, 0.5); T(r.hB, 0, -oB * 40); O(r.hB, 1 - oB);
  // chart
  const p = P(t, 44.0, 47.0, E.ioS);
  const n = PRICES.length - 1, fi = p * n, i0 = Math.floor(fi), fr = fi - i0;
  const v = i0 >= n ? PRICES[n] : lerp(PRICES[i0], PRICES[i0 + 1], fr);
  const hx = CHART.x + p * CHART.w, hy = pyAt(v);
  r.line.style.strokeDashoffset = (1 - p).toFixed(5);
  r.cclip.setAttribute('width', hx.toFixed(1));
  r.dot.setAttribute('cx', hx); r.dot.setAttribute('cy', hy);
  r.halo.setAttribute('cx', hx); r.halo.setAttribute('cy', hy);
  const hp = ((t - 44) % 1) ; r.halo.setAttribute('r', (10 + 26 * E.outC(hp)).toFixed(2)); r.halo.setAttribute('opacity', (0.22 * (1 - hp)).toFixed(3));
  r.vline.setAttribute('x1', hx); r.vline.setAttribute('x2', hx);
  // live jitter after draw completes
  const live = t > 47 ? (rng(Math.floor(t * 5))() - 0.5) * 4 : 0;
  txt(r.tag, fmt(priceVal(v) + live));
  T(r.tag, hx + 22, hy - 54);
  lift(r.chart, t, 44.05, 47.75, { din: 0.6, dy: 20, dout: 0.5 });
  show(r.chart, t < 47.8);
  // reserves
  show(r.res, t >= 47.7);
  lift(r.res, t, 47.8, 52.0, { din: 0.9 });
  const p1 = P(t, 48.0, 49.0, E.ioC), p2 = P(t, 48.0, 49.0, E.outQ4);
  r.b1.style.transform = `scaleX(${p1.toFixed(4)})`; r.b2.style.transform = `scaleX(${p2.toFixed(4)})`;
  const TOT = 4218330.12;
  txt(r.v1, '$' + fmt(TOT * p1)); txt(r.v2, '$' + fmt(TOT * p2));
  const ck = P(t, 49.0, 49.35, E.outX);
  r.eq.style.transform = `scaleY(${P(t, 49.0, 49.3, E.outX).toFixed(4)})`; O(r.eq, t >= 49 ? 1 : 0);
  O(r.check, t >= 49 ? 1 : 0);
  r.cc.setAttribute('r', (66 * lerp(0.5, 1, ck)).toFixed(2));
  r.ck.style.strokeDashoffset = (1 - P(t, 49.08, 49.4, E.outC)).toFixed(4);
  O(r.ckLbl, P(t, 49.2, 49.6, E.outC));
});

/* ═════════ Scene 8: money in and out (52 to 58) ═════════ */
const NL = { x: 120, y: 440, w: 460, h: 340 }, NR = { x: 1340, y: 440, w: 460, h: 340 };
const PATH_Y = 560, PATH_Y2 = 700;
function coinHTML(label, size) {
  return `<div style="width:${size}px;height:${size}px;border-radius:50%;background:#fff;border:3px solid #5b21b6;display:flex;align-items:center;justify-content:center;flex-direction:column;box-shadow:0 14px 30px -14px rgba(59,21,120,.45)">
    <div style="width:${size - 22}px;height:${size - 22}px;border-radius:50%;border:1px solid #cfc7de;display:flex;align-items:center;justify-content:center;font:600 ${Math.round(size * 0.2)}px/1 'IBM Plex Mono';color:#5b21b6;letter-spacing:.02em">${label}</div></div>`;
}
const s8 = scene(52, 58, `
  <div data-k="head" style="${at(120, 156)}"><div class="mask h1" data-k="hm"><span class="in">Money in, money <em>out.</em></span></div>
    <div class="mask sub" data-k="sm" style="margin-top:16px"><span class="in">Deposit USDG on Robinhood Chain. Custodial. Credited after confirmations.</span></div></div>
  <div data-k="body">
    <svg width="1920" height="1080" style="${at(0, 0)}">
      <line data-k="p1" x1="${NL.x + NL.w}" x2="${NR.x}" y1="${PATH_Y}" y2="${PATH_Y}" stroke="#cfc7de" stroke-width="1.5"/>
      <g data-k="blocks"></g>
      <line data-k="p2" x1="${NR.x}" x2="${NL.x + NL.w}" y1="${PATH_Y2}" y2="${PATH_Y2}" stroke="#16121f" stroke-width="1.5" pathLength="1" stroke-dasharray="1 1"/>
      <path data-k="arrow" d="M${NL.x + NL.w + 18} ${PATH_Y2 - 10} L${NL.x + NL.w + 2} ${PATH_Y2} L${NL.x + NL.w + 18} ${PATH_Y2 + 10}" fill="none" stroke="#16121f" stroke-width="1.5"/>
    </svg>
    <div class="lbl" data-k="chainLbl" style="${at(NL.x + NL.w, PATH_Y - 64, `width:${NR.x - NL.x - NL.w}px;text-align:center;color:#16121f`)}">Robinhood Chain</div>
    <div class="node shadow" data-k="nL" style="${at(NL.x, NL.y, `width:${NL.w}px;height:${NL.h}px`)}">
      <div class="lbl">Your wallet</div>
      <div class="monoBig" data-k="lBal" style="margin-top:150px;font-size:44px">500.00</div>
      <div class="mono" style="font-size:18px;color:#625b70;margin-top:12px">USDG</div>
    </div>
    <div class="node shadow" data-k="nR" style="${at(NR.x, NR.y, `width:${NR.w}px;height:${NR.h}px`)}">
      <div class="lbl">Barrow company wallet</div>
      <div class="lbl" style="margin-top:40px;font-size:13px">Confirmations</div>
      <div data-k="confs" style="display:flex;gap:8px;margin-top:12px"></div>
      <div class="lbl" style="margin-top:34px;font-size:13px">Your balance</div>
      <div style="display:flex;align-items:baseline;gap:16px;margin-top:12px"><span class="monoBig" data-k="rBal" style="font-size:44px">0.00</span><span class="mono" style="font-size:18px;color:#625b70">USDG</span>
        <span class="mono" data-k="cred" style="margin-left:auto;font-size:20px;font-weight:600;color:#0f7a4a">CREDITED</span></div>
    </div>
    <div data-k="trail"></div>
    <div data-k="coin" style="${at(0, 0)}">${coinHTML('USDG', 120)}</div>
    <div data-k="coin2" style="${at(0, 0)}">${coinHTML('120', 84)}</div>
    <div data-k="wd" style="${at(NL.x + NL.w, PATH_Y2 + 40, `width:${NR.x - NL.x - NL.w}px;text-align:center`)}">
      <div style="font:500 30px/1.3 'Schibsted Grotesk';color:#16121f">Small withdrawals are paid automatically.</div>
      <div data-k="wd2" style="font:400 24px/1.3 'Schibsted Grotesk';color:#625b70;margin-top:10px">Larger ones are reviewed.</div></div>
  </div>`,
function init() {
  const r = this.r;
  let g = '';
  const x0 = NL.x + NL.w + 40, x1 = NR.x - 40, n = 10;
  for (let i = 0; i < n; i++) { const x = x0 + (i * (x1 - x0)) / (n - 1); g += `<rect x="${x - 7}" y="${PATH_Y - 7}" width="14" height="14" fill="#fff" stroke="#cfc7de" stroke-width="1.5"/>`; }
  r.blocks.innerHTML = g;
  this.blocks = Array.from(r.blocks.children);
  for (let i = 0; i < 6; i++) r.confs.appendChild(h(`<div style="width:44px;height:14px;background:#ede7f8"></div>`));
  this.confs = Array.from(r.confs.children);
  this.trail = [];
  for (let i = 0; i < 6; i++) { const el = h(`<div style="${at(0, 0, 'width:120px;height:120px;border-radius:50%;background:#5b21b6')}"></div>`); r.trail.appendChild(el); this.trail.push(el); }
},
function update(t) {
  const r = this.r;
  rise(r.hm, IN(t, 52.1, 0.9)); rise(r.sm, IN(t, 52.35, 0.9));
  const o = OUT(t, 57.5, 0.5);
  T(r.head, 0, -o * 40); O(r.head, 1 - o);
  T(r.body, 0, -o * 40); O(r.body, 1 - o);
  lift(r.nL, t, 52.15, null, { dy: 50 }); lift(r.nR, t, 52.3, null, { dy: 50 });
  O(r.chainLbl, P(t, 52.3, 52.8, E.outC));
  // coin in
  const cx0 = NL.x + 40, cx1 = NR.x + NR.w - 160, cy = PATH_Y - 60;
  const m = P(t, 52.5, 53.45, E.ioC);
  const pos = tt => { const mm = P(tt, 52.5, 53.45, E.ioC); return [lerp(cx0, cx1, mm), cy - Math.sin(Math.PI * mm) * 40]; };
  const [x, y] = pos(t);
  const sIn = P(t, 52.2, 52.6, E.outX);
  const absorb = P(t, 53.45, 53.75, E.inC);
  T(r.coin, x, y + absorb * 10, sIn * (1 - absorb * 0.5)); O(r.coin, Math.min(sIn, 1 - absorb)); show(r.coin, t >= 52.2 && t < 53.8);
  txt(r.lBal, t < 52.5 ? '500.00' : t < 55.5 ? '0.00' : fmt(120 * P(t, 56.2, 56.5, E.outC)));
  this.trail.forEach((el, i) => {
    const dt = (i + 1) * 0.022; const [tx, ty] = pos(t - dt);
    const v = Math.sin(Math.PI * m);
    T(el, tx, ty); O(el, t > 52.5 && t < 53.45 ? 0.06 * (1 - i / 6) * v : 0);
  });
  // chain blocks light as coin passes
  this.blocks.forEach((b, i) => {
    const bx = +b.getAttribute('x') + 7; const lit = x + 60 > bx && t >= 52.5;
    b.setAttribute('fill', lit ? '#5b21b6' : '#fff'); b.setAttribute('stroke', lit ? '#5b21b6' : '#cfc7de');
  });
  // confirmations 53.45 to 53.95
  this.confs.forEach((c, i) => { c.style.background = t >= 53.45 + i * 0.09 ? '#5b21b6' : '#ede7f8'; });
  // credit at 54.0
  const cp = P(t, 54.0, 54.45, E.outX);
  const wdp = P(t, 55.5, 55.85, E.outC);
  txt(r.rBal, fmt(500 * cp - 120 * wdp));
  O(r.cred, t >= 54.0 ? 1 : 0); T(r.cred, 0, (1 - P(t, 54.0, 54.4, E.outX)) * 12);
  // withdraw at 55.5
  r.p2.style.strokeDashoffset = (1 - P(t, 55.2, 55.5, E.outC)).toFixed(4);
  O(r.arrow, P(t, 55.35, 55.5, E.lin));
  const w = P(t, 55.5, 56.3, E.ioC);
  const wx = lerp(NR.x + 40, NL.x + NL.w - 140, w), wy = PATH_Y2 - 42 - Math.sin(Math.PI * w) * 30;
  const wIn = P(t, 55.4, 55.6, E.outX), wOut = P(t, 56.25, 56.5, E.inC);
  T(r.coin2, wx, wy, wIn * (1 - wOut * 0.5)); O(r.coin2, Math.min(wIn, 1 - wOut)); show(r.coin2, t >= 55.4 && t < 56.55);
  lift(r.wd, t, 55.65, null, { dy: 24 }); O(r.wd2, P(t, 56.1, 56.6, E.outC));
});

/* ═════════ Scene 9: end card (58 to 64) ═════════ */
const s9 = scene(58, 64, `
  <div data-k="tag" style="${at(0, 588, 'width:1920px;text-align:center')}"><div class="mask h1" data-k="tm" style="font-size:84px;display:inline-block"><span class="in">Hear the call. Make the <em>trade.</em></span></div></div>
  <div data-k="rl" style="${at(900, 724, 'width:120px;height:1px;background:#5b21b6;transform-origin:50% 0')}"></div>
  <div data-k="url" style="${at(0, 760, 'width:1920px;text-align:center;font:500 34px/1 IBM Plex Mono;color:#5b21b6;letter-spacing:.02em')}">barrow.work</div>
  <div data-k="disc" style="${at(0, 968, 'width:1920px;text-align:center;font:500 16px/1 IBM Plex Mono;color:#625b70;letter-spacing:.16em;text-transform:uppercase')}">Custodial. Not advice.</div>`,
function init() {},
function update(t) {
  const r = this.r;
  rise(r.tm, IN(t, 58.8, 1.0));
  r.rl.style.transform = `scaleX(${P(t, 59.3, 60.1, E.ioC).toFixed(4)})`;
  lift(r.url, t, 59.6, null, { dy: 20, din: 0.9 });
  lift(r.disc, t, 60.4, null, { dy: 12, din: 0.9 });
});

/* ───────── assemble ───────── */
stage.appendChild(chrome);
scenes.forEach(s => stage.appendChild(s.root));
stage.appendChild(fx);
stage.appendChild(logo);
stage.appendChild(fadeWhite);

let GW = 0;
function layout() {
  GW = 252 + L.word.offsetWidth;
  scenes.forEach(s => s.init && s.init.call(s));
}

function slashPoly(p) {
  const [tx, ty] = LOGO.slashTop, [bx, by] = LOGO.slashTip;
  const top = [tx + 30, ty - 30];
  const dx = bx - top[0], dy = by - top[1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const q = [top[0] + dx * p * 1.08, top[1] + dy * p * 1.08];
  const a = [top[0] - ux * 60 + nx * 400, top[1] - uy * 60 + ny * 400], b = [top[0] - ux * 60 - nx * 400, top[1] - uy * 60 - ny * 400];
  const c = [q[0] - nx * 400, q[1] - ny * 400], d = [q[0] + nx * 400, q[1] + ny * 400];
  return [a, b, c, d].map(z => z.map(v => v.toFixed(1)).join(',')).join(' ');
}

function updateGlobal(t) {
  /* logo */
  const center = { x: 960 - GW / 2, y: 440, s: 1 };
  const folio = { x: 120, y: 54, s: 0.2 };
  const end = { x: 960 - GW / 2, y: 330, s: 1 };
  let st;
  const lerpS = (a, b, p) => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), s: Math.exp(lerp(Math.log(a.s), Math.log(b.s), p)) });
  if (t < 3.5) st = center;
  else if (t < 4.25) st = lerpS(center, folio, P(t, 3.5, 4.25, E.ioQ4));
  else if (t < 57.2) st = folio;
  else st = lerpS(folio, end, P(t, 57.2, 58.0, E.ioQ4));
  // gentle settle after impact on the end card
  logo.style.transform = `translate3d(${st.x.toFixed(2)}px,${st.y.toFixed(2)}px,0) scale(${st.s.toFixed(5)})`;
  const tileOff = t < 3.5 ? ((GW - 200) / 2) * (1 - P(t, 2.0, 2.75, E.outX)) : 0;
  const pop = P(t, 0.5, 1.15, E.outX);
  let pulse = 0;
  if (t >= 2.0 && t < 2.6) pulse = 1 - P(t, 2.0, 2.6, E.outC);
  if (t >= 58.0 && t < 58.6) pulse = 1 - P(t, 58.0, 58.6, E.outC);
  L.tile.style.transform = `translate3d(${tileOff.toFixed(2)}px,0,0) scale(${(pop * (1 + 0.04 * pulse)).toFixed(4)})`;
  O(L.tile, t < 0.5 ? 0 : 1);
  const mr = P(t, 0.9, 1.6, E.ioC);
  L.mrect.setAttribute('y', lerp(735, 280, mr).toFixed(1));
  L.mpath.setAttribute('transform', `translate(0 ${((1 - E.outC(clamp((t - 0.9) / 0.9))) * 60).toFixed(2)})`);
  const sp = P(t, 1.86, 2.0, E.inC);
  L.spoly.setAttribute('points', t >= 2.0 ? '-100,-100 1124,-100 1124,1124 -100,1124' : slashPoly(sp));
  // wordmark letters
  Array.from(L.word.children).forEach((sp2, i) => {
    const t0 = 2.2 + i * 0.17;
    const p = t >= 3.5 ? 1 : P(t, t0, t0 + 0.4, E.outC);
    sp2.style.opacity = (t >= 3.5 ? 1 : clamp((t - t0) / 0.1)).toFixed(3);
    sp2.style.transform = `translate3d(0,${((1 - p) * 20).toFixed(2)}px,0)`;
  });
  /* fx: opening line and rings */
  const ol = P(t, 0.0, 0.5, E.outC), oc = P(t, 0.5, 0.62, E.inC);
  const wl = 320 * ol * (1 - oc);
  FX.openLine.style.transform = `translate3d(${(960 - wl / 2).toFixed(2)}px,0,0) scaleX(${wl.toFixed(2)})`;
  O(FX.openLine, t < 0.62 ? 0.9 : 0);
  const r1 = P(t, 2.0, 3.0, E.outC);
  FX.ring1.style.transform = `translate3d(${(960 - GW / 2 + tileOff + 100).toFixed(2)}px,540px,0) scale(${lerp(1.02, 3.4, r1).toFixed(4)})`;
  O(FX.ring1, t >= 2.0 && t < 3.0 ? 0.55 * (1 - r1) : 0);
  const r2 = P(t, 58.0, 59.0, E.outC);
  FX.ring2.style.transform = `translate3d(${(end.x + 100).toFixed(2)}px,${(end.y + 100).toFixed(2)}px,0) scale(${lerp(1.02, 3.4, r2).toFixed(4)})`;
  O(FX.ring2, t >= 58.0 && t < 59.0 ? 0.55 * (1 - r2) : 0);

  /* chrome */
  const cin = P(t, 3.7, 4.6, E.ioC), cout = P(t, 57.0, 57.6, E.inC);
  CH.rule.style.transform = `scaleX(${(cin * (1 - cout)).toFixed(4)})`;
  let si = 0; for (let i = 0; i < SC.length - 1; i++) if (t >= SC[i]) si = i;
  const sec = SECTIONS[si];
  if (sec) { txt(CH.secN, sec[0]); txt(CH.secT, sec[1]); }
  const s0 = SC[si], s1 = SC[si + 1];
  const so = sec ? Math.min(P(t, s0 + 0.15, s0 + 0.7, E.outC), 1 - P(t, s1 - 0.4, s1, E.inC)) : 0;
  O(CH.sec, so); T(CH.sec, 0, (1 - P(t, s0 + 0.15, s0 + 0.8, E.outX)) * 10);
  O(CH.illus, Math.min(P(t, 10.2, 10.8, E.outC), 1 - P(t, 57.4, 57.9, E.inC)));
  O(CH.site, Math.min(P(t, 4.2, 4.8, E.outC), 1 - P(t, 57.0, 57.5, E.inC)));
  /* fade to white */
  O(fadeWhite, P(t, 63.0, 64.0, E.ioS));
}

function seek(t) {
  updateGlobal(t);
  for (const s of scenes) {
    const vis = t >= s.t0 - 0.05 && t < s.t1 + 0.05;
    s.root.style.display = vis ? '' : 'none';
    if (vis) s.update.call(s, t);
  }
}

window.seek = seek;
window.ready = document.fonts.ready.then(() => Promise.all([
  document.fonts.load('400 96px Newsreader'), document.fonts.load('italic 400 96px Newsreader'), document.fonts.load('500 96px Newsreader'),
  document.fonts.load('400 30px "Schibsted Grotesk"'), document.fonts.load('600 30px "Schibsted Grotesk"'),
  document.fonts.load('500 30px "IBM Plex Mono"'), document.fonts.load('600 30px "IBM Plex Mono"'), document.fonts.load('400 30px "IBM Plex Mono"'),
])).then(() => { layout(); seek(0); return true; });
})();
