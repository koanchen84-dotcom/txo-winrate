/* 圖表：Canvas（K 線、未平倉、分布）＋ SVG（儀表、雷達、損益圖、走勢線）。不依賴外部套件 */
'use strict';
const Charts = (() => {
  const COL = { up: '#f6465d', down: '#1fbf75', grid: '#232833', text: '#8b93a3', ma5: '#ffb72b', ma20: '#3d8bfd', ma60: '#c084fc', bb: '#5b6577',
    call: '#f6465d', put: '#1fbf75', gold: '#ffb72b', blue: '#3d8bfd', purple: '#a78bfa', accent: '#ff8a1f' };
  const fmt = (v, d = 0) => isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }) : '-';

  function setup(cv) {
    if (!cv.dataset.h) cv.dataset.h = cv.getAttribute('height');
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = Math.round(+cv.dataset.h * (w < 520 ? 0.75 : 1));
    cv.style.height = h + 'px'; cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h); ctx.font = '11px -apple-system, Segoe UI, Microsoft JhengHei, sans-serif';
    return { ctx, w, h };
  }
  // 滑鼠與觸控共用（觸控：點一下/拖曳顯示十字線，不阻擋捲動）
  function bindHover(cv, fn) {
    cv.onmousemove = e => fn(e); cv.onmouseleave = () => tip(null);
    cv.ontouchstart = cv.ontouchmove = e => { const t = e.touches[0]; if (t) fn({ clientX: t.clientX, clientY: t.clientY }); };
  }
  function yAxis(ctx, x, top, bot, lo, hi, ticks, w, digits = 0) {
    ctx.fillStyle = COL.text; ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= ticks; i++) {
      const v = lo + (hi - lo) * i / ticks, y = bot - (bot - top) * i / ticks;
      ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(w, y + .5); ctx.stroke();
      ctx.fillText(fmt(v, digits), x + 4, y);
    }
  }
  // 橫軸：履約價／指數點位刻度（取整齊的間距，約 6～9 個標籤）
  function xAxis(ctx, lo, hi, X, y, w) {
    const span = hi - lo; if (!(span > 0)) return;
    const step = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find(s => span / s <= Math.max(4, Math.floor(w / 95))) || 20000;
    ctx.fillStyle = COL.text; ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      const x = X(v); if (x < 18 || x > w - 18) continue;
      ctx.beginPath(); ctx.moveTo(x + .5, y - 13); ctx.lineTo(x + .5, y - 9); ctx.stroke();
      ctx.fillText(fmt(v), x, y);
    }
  }
  function line(ctx, arr, X, Y, color, width = 1.2, dash) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.beginPath(); let st = false;
    arr.forEach((v, i) => { if (!isFinite(v)) return; const x = X(i), y = Y(v); if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
  }

  // ---------- K 線 ----------
  function drawMain(cv, bars, ind, opt) {
    const { ctx, w, h } = setup(cv);
    const n = Math.min(w < 520 ? 60 : 120, bars.length), s0 = bars.length - n, ext = opt.extend || 0;
    const right = 60, plotW = w - right, slot = plotW / (n + ext + 1), bw = Math.max(1.5, slot * 0.64);
    const pTop = 8, pBot = h * 0.76, vTop = h * 0.81, vBot = h - 16;
    let lo = Infinity, hi = -Infinity;
    for (let i = s0; i < bars.length; i++) { lo = Math.min(lo, bars[i].l, ind.bbL[i] || Infinity); hi = Math.max(hi, bars[i].h, ind.bbU[i] || -Infinity); }
    if (opt.band) { lo = Math.min(lo, opt.band.lo2); hi = Math.max(hi, opt.band.hi2); }
    const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
    const X = i => (i - s0 + 0.5) * slot, Y = v => pBot - (v - lo) / (hi - lo) * (pBot - pTop);
    yAxis(ctx, plotW, pTop, pBot, lo, hi, 6, plotW);
    if (opt.band) {
      const xa = X(bars.length - 1) + slot / 2, xb = Math.min(plotW, X(bars.length - 1 + ext));
      ctx.fillStyle = 'rgba(255,183,43,.09)'; ctx.fillRect(xa, Y(opt.band.hi2), xb - xa, Y(opt.band.lo2) - Y(opt.band.hi2));
      ctx.fillStyle = 'rgba(255,183,43,.20)'; ctx.fillRect(xa, Y(opt.band.hi), xb - xa, Y(opt.band.lo) - Y(opt.band.hi));
      ctx.fillStyle = COL.gold; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(opt.band.label, xb - 2, Y(opt.band.hi2) - 2);
    }
    // 換月標記
    ctx.fillStyle = 'rgba(139,147,163,.5)'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let i = s0 + 1; i < bars.length; i++) if (bars[i].rolled) { ctx.fillRect(X(i), pTop, 1, pBot - pTop); ctx.fillText('換月', X(i), pTop); }
    const sl = a => a.map((v, i) => i >= s0 ? v : NaN);
    line(ctx, sl(ind.bbU), X, Y, COL.bb, 1, [4, 3]); line(ctx, sl(ind.bbL), X, Y, COL.bb, 1, [4, 3]);
    line(ctx, sl(ind.ma60), X, Y, COL.ma60, 1.3); line(ctx, sl(ind.ma20), X, Y, COL.ma20, 1.3); line(ctx, sl(ind.ma5), X, Y, COL.ma5, 1.1);
    for (let i = s0; i < bars.length; i++) {
      const b = bars[i], up = b.c >= b.o, col = up ? COL.up : COL.down, x = X(i);
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + .5, Y(b.h)); ctx.lineTo(x + .5, Y(b.l)); ctx.stroke();
      const y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
      ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    }
    ctx.textBaseline = 'middle';
    for (const L of opt.levels || []) {
      if (L.p < lo || L.p > hi) continue;
      const y = Y(L.p); ctx.strokeStyle = L.color; ctx.globalAlpha = .7; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotW, y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      ctx.fillStyle = L.color; ctx.textAlign = 'left'; ctx.fillText(L.label + ' ' + fmt(L.p), 4, y - 7);
    }
    const last = bars[bars.length - 1];
    ctx.fillStyle = (last.chg >= 0 ? COL.up : COL.down); ctx.fillRect(plotW, Y(last.c) - 9, right, 18);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(fmt(last.c), plotW + 4, Y(last.c));
    let vmax = 0, oiLo = Infinity, oiHi = -Infinity;
    for (let i = s0; i < bars.length; i++) { vmax = Math.max(vmax, bars[i].vAll); oiLo = Math.min(oiLo, bars[i].oiAll); oiHi = Math.max(oiHi, bars[i].oiAll); }
    for (let i = s0; i < bars.length; i++) {
      const b = bars[i], x = X(i), vh = b.vAll / vmax * (vBot - vTop);
      ctx.fillStyle = (b.c >= b.o ? COL.up : COL.down) + '88'; ctx.fillRect(x - bw / 2, vBot - vh, bw, vh);
    }
    const OY = v => vBot - (v - oiLo) / ((oiHi - oiLo) || 1) * (vBot - vTop);
    line(ctx, bars.map((b, i) => i >= s0 ? b.oiAll : NaN), X, OY, COL.gold, 1.2);
    ctx.fillStyle = COL.text; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('成交量（柱）/ 未平倉（金線）全月份', 4, vTop - 2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (let i = s0; i < bars.length; i += (w < 520 ? 15 : 20)) ctx.fillText(bars[i].date.slice(5), X(i), h - 1);
    bindHover(cv, e => {
      const r = cv.getBoundingClientRect(), i = Math.floor((e.clientX - r.left) / slot) + s0;
      if (i < s0 || i >= bars.length) return tip(null);
      const b = bars[i];
      tip(e, `<b>${b.date}</b>（${b.month}）<br>開 ${fmt(b.o)}　高 ${fmt(b.h)}<br>低 ${fmt(b.l)}　收 ${fmt(b.c)}<br>漲跌 ${isFinite(b.chg) ? (b.chg > 0 ? '+' : '') + fmt(b.chg) : '-'}　近月量 ${fmt(b.v)}<br>MA20 ${fmt(ind.ma20[i])}　MA60 ${fmt(ind.ma60[i])}`);
    });
  }

  function drawInd(cv, bars, ind, mode) {
    const { ctx, w, h } = setup(cv);
    const n = Math.min(w < 520 ? 60 : 120, bars.length), s0 = bars.length - n, right = 60, plotW = w - right, slot = plotW / (n + 1);
    const X = i => (i - s0 + 0.5) * slot, L = bars.length - 1, top = 16, bot = h - 4;
    ctx.fillStyle = COL.text; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const sl = a => a.map((v, i) => i >= s0 ? v : NaN);
    if (mode === 'macd') {
      let m = 0; for (let i = s0; i < bars.length; i++) m = Math.max(m, Math.abs(ind.hist[i]), Math.abs(ind.dif[i]), Math.abs(ind.dea[i]));
      const Y = v => (top + bot) / 2 - v / m * (bot - top) / 2;
      ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(0, Y(0)); ctx.lineTo(plotW, Y(0)); ctx.stroke();
      for (let i = s0; i < bars.length; i++) { const v = ind.hist[i]; ctx.fillStyle = v >= 0 ? COL.up + 'bb' : COL.down + 'bb'; ctx.fillRect(X(i) - slot * .3, Math.min(Y(0), Y(v)), slot * .6, Math.abs(Y(v) - Y(0))); }
      line(ctx, sl(ind.dif), X, Y, COL.ma5, 1.1); line(ctx, sl(ind.dea), X, Y, COL.ma20, 1.1);
      ctx.fillStyle = COL.text; ctx.fillText(`MACD(12,26,9)  DIF ${fmt(ind.dif[L], 1)}  DEA ${fmt(ind.dea[L], 1)}  OSC ${fmt(ind.hist[L], 1)}`, 4, 1);
    } else {
      const Y = v => bot - v / 100 * (bot - top);
      [20, 50, 80].forEach(v => { ctx.strokeStyle = COL.grid; ctx.setLineDash(v === 50 ? [] : [3, 3]); ctx.beginPath(); ctx.moveTo(0, Y(v)); ctx.lineTo(plotW, Y(v)); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = COL.text; ctx.fillText(v, plotW + 4, Y(v) - 6); });
      if (mode === 'kd') { line(ctx, sl(ind.K), X, Y, COL.ma5, 1.2); line(ctx, sl(ind.D), X, Y, COL.ma20, 1.2); ctx.fillText(`KD(9,3,3)  K ${fmt(ind.K[L], 1)}  D ${fmt(ind.D[L], 1)}`, 4, 1); }
      else { line(ctx, sl(ind.rsi), X, Y, COL.purple, 1.3); ctx.fillText(`RSI(14)  ${fmt(ind.rsi[L], 1)}`, 4, 1); }
    }
  }

  // ---------- 未平倉分布 ----------
  function drawOI(cv, strikes, F, marks) {
    const { ctx, w, h } = setup(cv);
    if (!strikes.length) return;
    const top = 30, bot = h - 22, left = 8, right = 8, pw = w - left - right;
    const kLo = strikes[0].k, kHi = strikes[strikes.length - 1].k;
    const X = k => left + (k - kLo) / ((kHi - kLo) || 1) * pw;
    let m = 1; strikes.forEach(s => { m = Math.max(m, s.C ? s.C.oi : 0, s.P ? s.P.oi : 0); });
    const mid = (top + bot) / 2, Yc = v => mid - v / m * (mid - top), Yp = v => mid + v / m * (bot - mid);
    const bw = Math.max(1.5, pw / strikes.length * 0.75);
    ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(left, mid); ctx.lineTo(left + pw, mid); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(left, bot + .5); ctx.lineTo(left + pw, bot + .5); ctx.stroke();
    xAxis(ctx, kLo, kHi, X, h - 6, w);
    strikes.forEach(s => {
      const x = X(s.k);
      if (s.C) { ctx.fillStyle = COL.call; ctx.fillRect(x - bw / 2, Yc(s.C.oi), bw, mid - Yc(s.C.oi)); }
      if (s.P) { ctx.fillStyle = COL.put; ctx.fillRect(x - bw / 2, mid, bw, Yp(s.P.oi) - mid); }
    });
    const vline = (k, col, label, yTxt) => { if (!(k >= kLo && k <= kHi)) return; const x = X(k); ctx.strokeStyle = col; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(label, Math.min(w - 50, Math.max(50, x)), yTxt); };
    vline(F, '#fff', '市場預估 ' + fmt(F), 12);
    // 最大痛點標籤放上方；與遠期標籤太近時換到第二行，避免重疊
    if (marks.maxPain) vline(marks.maxPain, COL.purple, '最大痛點 ' + fmt(marks.maxPain), Math.abs(X(marks.maxPain) - X(F)) < 110 ? 25 : 12);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = COL.call; ctx.fillText('Call 牆 ' + fmt(marks.callWall) + '（' + fmt(marks.callWallOI) + '口）', left, top + 10);
    ctx.fillStyle = COL.put; ctx.fillText('Put 牆 ' + fmt(marks.putWall) + '（' + fmt(marks.putWallOI) + '口）', left, bot - 4);
    bindHover(cv, e => {
      const r = cv.getBoundingClientRect(), k = kLo + (e.clientX - r.left - left) / pw * (kHi - kLo);
      let best = strikes[0]; strikes.forEach(s => { if (Math.abs(s.k - k) < Math.abs(best.k - k)) best = s; });
      tip(e, `<b>${fmt(best.k)}</b><br>Call OI ${fmt(best.C ? best.C.oi : 0)}　結算 ${fmt(best.C ? best.C.settle : NaN, 1)}<br>Put OI ${fmt(best.P ? best.P.oi : 0)}　結算 ${fmt(best.P ? best.P.settle : NaN, 1)}`);
    });
  }

  // ---------- 機率分布 ----------
  function drawDist(cv, dist, mkt, marks) {
    const { ctx, w, h } = setup(cv);
    const lo = dist.quant(0.002), hi = dist.quant(0.998), top = 28, bot = h - 22, left = 8, pw = w - 16;
    const X = S => left + (S - lo) / (hi - lo) * pw;
    const pts = [];
    for (let j = 1; j < dist.S.length - 1; j++) { const S = dist.S[j]; if (S < lo || S > hi) continue; pts.push([S, dist.p[j] / (dist.S[j + 1] - dist.S[j - 1]) * 2]); }
    const mk = [];
    if (mkt && mkt.S && mkt.p) {   // 市場隱含分布（波動率微笑推得），以 3 點平滑後畫密度
      for (let j = 2; j < mkt.S.length - 2; j++) { const S = mkt.S[j]; if (S < lo || S > hi) continue; mk.push([S, (mkt.p[j - 1] + mkt.p[j] + mkt.p[j + 1]) / 3 / (mkt.S[j + 1] - mkt.S[j - 1]) * 2]); }
    } else if (mkt && mkt.sig > 0) {
      const v = mkt.sig * Math.sqrt(mkt.T);
      for (let i = 0; i <= 300; i++) { const S = lo + (hi - lo) * i / 300; const z = (Math.log(S / mkt.F) + v * v / 2) / v; mk.push([S, Math.exp(-z * z / 2) / (S * v * Math.sqrt(2 * Math.PI))]); }
    }
    const ym = Math.max(...pts.map(p => p[1]), ...mk.map(p => p[1]));
    const Y = d => bot - d / ym * (bot - top);
    if (marks.sp && marks.sc) { ctx.fillStyle = 'rgba(167,139,250,.12)'; ctx.fillRect(X(marks.sp), top, X(marks.sc) - X(marks.sp), bot - top); }
    const poly = (arr, col, width, fill) => {
      ctx.beginPath(); arr.forEach(([S, d], i) => i ? ctx.lineTo(X(S), Y(d)) : ctx.moveTo(X(S), Y(d)));
      if (fill) { ctx.lineTo(X(arr[arr.length - 1][0]), bot); ctx.lineTo(X(arr[0][0]), bot); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
      else { ctx.strokeStyle = col; ctx.lineWidth = width; ctx.stroke(); }
    };
    ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(left, bot + .5); ctx.lineTo(left + pw, bot + .5); ctx.stroke();
    xAxis(ctx, lo, hi, X, h - 6, w);
    if (pts.length) { poly(pts, null, 0, 'rgba(255,183,43,.13)'); poly(pts, COL.gold, 2); }
    if (mk.length) poly(mk, COL.blue, 1.5);
    const vl = (S, col, label, y) => { if (!(S > lo && S < hi)) return; ctx.strokeStyle = col; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(S), top); ctx.lineTo(X(S), bot); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(label, Math.min(w - 45, Math.max(45, X(S))), y); };
    vl(dist.F, '#fff', '市場預估 ' + fmt(dist.F), 11);
    if (marks.sp) vl(marks.sp, COL.put, 'SP ' + fmt(marks.sp), 24);
    if (marks.sc) vl(marks.sc, COL.call, 'SC ' + fmt(marks.sc), 24);
    bindHover(cv, e => {
      const r = cv.getBoundingClientRect(), S = lo + (e.clientX - r.left - left) / pw * (hi - lo);
      tip(e, `到期價 <b>${fmt(S)}</b><br>模型：收在其下 ${(dist.below(S) * 100).toFixed(1)}%　其上 ${(dist.above(S) * 100).toFixed(1)}%`);
    });
  }

  // ---------- SVG 圖 ----------
  const svgEl = (vb, inner, extra = '') => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" ${extra}>${inner}</svg>`;

  function sparkline(vals, up) {
    const W = 180, H = 56, lo = Math.min(...vals), hi = Math.max(...vals), n = vals.length;
    const pts = vals.map((v, i) => [i / (n - 1) * W, H - 4 - (v - lo) / ((hi - lo) || 1) * (H - 8)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
    const col = up ? COL.up : COL.down;
    return svgEl(`0 0 ${W} ${H}`, `<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d}L${W} ${H}L0 ${H}Z" fill="url(#sg)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="1.8"/>
      <circle cx="${pts[n - 1][0]}" cy="${pts[n - 1][1]}" r="3" fill="${col}"/>`, 'class="spark" preserveAspectRatio="none"');
  }

  // 半圓儀表：score -1 ~ +1
  function gauge(score, label) {
    const cx = 120, cy = 112, r = 92, a0 = Math.PI, ang = a0 - (score + 1) / 2 * Math.PI;
    const pt = (a, rr) => [cx + rr * Math.cos(a), cy - rr * Math.sin(a)];
    const arc = (a1, a2, col) => { const [x1, y1] = pt(a1, r), [x2, y2] = pt(a2, r); return `<path d="M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}" stroke="${col}" stroke-width="16" fill="none"/>`; };
    const segs = [[COL.down, 1, .7], ['#4fc98d', .7, .55], ['#5d6575', .55, .45], ['#f6838f', .45, .3], [COL.up, .3, 0]];
    let s = ''; segs.forEach(([c, f1, f2]) => { s += arc(Math.PI * f1, Math.PI * f2 + 0.005, c); });
    const [nx, ny] = pt(ang, r - 22);
    const col = score >= 0.15 ? COL.up : score <= -0.15 ? COL.down : '#8b93a3';
    s += `<line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="#e9ecf1" stroke-width="3.5" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="7" fill="#e9ecf1"/>
      <text x="${cx}" y="${cy + 30}" text-anchor="middle" font-size="26" font-weight="800" fill="${col}">${score > 0 ? '+' : ''}${Math.round(score * 100)}</text>
      <text x="${cx}" y="${cy + 48}" text-anchor="middle" font-size="13" fill="${col}">${label}</text>
      <text x="22" y="${cy + 18}" font-size="11" fill="${COL.down}">偏空</text><text x="218" y="${cy + 18}" text-anchor="end" font-size="11" fill="${COL.up}">偏多</text>`;
    return `<div class="gauge">${svgEl('0 0 240 170', s)}</div>`;
  }

  // 雷達圖：parts [{name, s(-1~1)}]
  function radar(parts) {
    const cx = 170, cy = 150, R = 110, n = parts.length;
    const pt = (i, f) => { const a = -Math.PI / 2 + i / n * 2 * Math.PI; return [cx + R * f * Math.cos(a), cy + R * f * Math.sin(a)]; };
    let s = '';
    [0.25, 0.5, 0.75, 1].forEach(f => { s += `<polygon points="${parts.map((_, i) => pt(i, f).join(',')).join(' ')}" fill="none" stroke="${f === 0.5 ? '#3a4150' : '#262b35'}" stroke-width="${f === 0.5 ? 1.4 : 1}"/>`; });
    parts.forEach((p, i) => { const [x, y] = pt(i, 1); s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#262b35"/>`; });
    const poly = parts.map((p, i) => pt(i, (p.s + 1) / 2).join(',')).join(' ');
    s += `<polygon points="${poly}" fill="rgba(255,138,31,.25)" stroke="${COL.accent}" stroke-width="2"/>`;
    parts.forEach((p, i) => {
      const [x, y] = pt(i, (p.s + 1) / 2); s += `<circle cx="${x}" cy="${y}" r="3.5" fill="${p.s >= 0 ? COL.up : COL.down}"/>`;
      const [lx, ly] = pt(i, 1.2), anchor = Math.abs(lx - cx) < 10 ? 'middle' : lx > cx ? 'start' : 'end';
      s += `<text x="${lx}" y="${ly}" text-anchor="${anchor}" font-size="12" fill="#c3cad5" dominant-baseline="middle">${p.name}</text>
        <text x="${lx}" y="${ly + 14}" text-anchor="${anchor}" font-size="11" font-weight="700" fill="${p.s >= 0 ? COL.up : COL.down}" dominant-baseline="middle">${p.s > 0 ? '+' : ''}${Math.round(p.s * 100)}</text>`;
    });
    s += `<text x="${cx}" y="${cy + R / 2 + 4}" text-anchor="middle" font-size="9" fill="#5d6575">中性線</text>`;
    return svgEl('0 0 340 310', s);
  }

  // 到期損益圖：legs [{type:'C'|'P', k, prem, qty(-1 賣 / +1 買)}]，疊上模型機率密度
  function payoff(legs, dist, opts = {}) {
    const W = 320, H = 166, pl = 6, pr = 6, pt = 28, pb = 22;
    const lo = dist.quant(0.01), hi = dist.quant(0.99);
    const pnl = S => legs.reduce((a, l) => a + l.qty * ((l.type === 'C' ? Math.max(S - l.k, 0) : Math.max(l.k - S, 0)) - l.prem), 0);
    const N = 160, xs = Array.from({ length: N + 1 }, (_, i) => lo + (hi - lo) * i / N), ys = xs.map(pnl);
    const yMax = Math.max(...ys, 1), yMin = Math.min(...ys, -1), span = yMax - yMin;
    const X = S => pl + (S - lo) / (hi - lo) * (W - pl - pr), Y = v => pt + (yMax - v) / span * (H - pt - pb);
    // 機率密度背景
    let dens = [], dm = 0;
    for (let j = 1; j < dist.S.length - 1; j++) { const S = dist.S[j]; if (S < lo || S > hi) continue; const d = dist.p[j] / (dist.S[j + 1] - dist.S[j - 1]); dens.push([S, d]); dm = Math.max(dm, d); }
    const dPath = dens.map(([S, d], i) => (i ? 'L' : 'M') + X(S).toFixed(1) + ' ' + (H - pb - d / dm * (H - pt - pb) * 0.9).toFixed(1)).join('') + `L${X(hi)} ${H - pb}L${X(lo)} ${H - pb}Z`;
    let s = `<path d="${dPath}" fill="rgba(61,139,253,.12)"/>`;
    s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="#3a4150"/>`;
    // 損益線：獲利段紅、虧損段綠（台股慣例）
    const seg = (cond, col) => { let d = '', on = false; xs.forEach((S, i) => { if (cond(ys[i])) { d += (on ? 'L' : 'M') + X(S).toFixed(1) + ' ' + Y(ys[i]).toFixed(1); on = true; } else on = false; }); return `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round"/>`; };
    const area = (cond, col) => { let d = ''; let run = []; const flush = () => { if (run.length > 1) d += 'M' + run.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join('L') + `L${run[run.length - 1][0].toFixed(1)} ${Y(0)}L${run[0][0].toFixed(1)} ${Y(0)}Z`; run = []; }; xs.forEach((S, i) => { if (cond(ys[i])) run.push([X(S), Y(ys[i])]); else flush(); }); flush(); return `<path d="${d}" fill="${col}"/>`; };
    s += area(v => v >= 0, 'rgba(246,70,93,.16)') + area(v => v < 0, 'rgba(31,191,117,.14)');
    s += seg(v => v >= 0, COL.up) + seg(v => v < 0, COL.down);
    // 損益兩平與履約價
    (opts.be || []).forEach(b => { if (b > lo && b < hi) s += `<line x1="${X(b)}" x2="${X(b)}" y1="${pt}" y2="${H - pb}" stroke="${COL.gold}" stroke-dasharray="3 3"/><text x="${X(b)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="${COL.gold}">${fmt(b)}</text>`; });
    s += `<line x1="${X(dist.F)}" x2="${X(dist.F)}" y1="${pt}" y2="${H - pb}" stroke="#fff" stroke-opacity=".5"/><text x="${X(dist.F)}" y="11" text-anchor="middle" font-size="10" fill="#c3cad5">市場預估 ${fmt(dist.F)}</text>`;
    s += `<text x="${W - pr}" y="22" text-anchor="end" font-size="10" fill="${COL.up}">圖內最大獲利 ${fmt(yMax, 1)}</text>`;
    return svgEl(`0 0 ${W} ${H}`, s, 'class="payoff" width="100%"');
  }

  // P/C 走勢
  function pcrLine(pcr) {
    const W = 340, H = 170, pl = 30, pr = 8, pt = 10, pb = 22, d = pcr.slice(-20);
    if (d.length < 2) return '<p class="muted">資料不足</p>';
    const all = d.flatMap(x => [x.oiR, x.volR]), lo = Math.min(...all, 50) * 0.95, hi = Math.max(...all, 110) * 1.05;
    const X = i => pl + i / (d.length - 1) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
    let s = '';
    [lo, (lo + hi) / 2, hi].forEach(v => { s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#232833"/><text x="${pl - 4}" y="${Y(v) + 3}" text-anchor="end" font-size="9" fill="#8b93a3">${Math.round(v)}</text>`; });
    if (100 > lo && 100 < hi) s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(100)}" y2="${Y(100)}" stroke="#5d6575" stroke-dasharray="4 3"/><text x="${W - pr}" y="${Y(100) - 3}" text-anchor="end" font-size="9" fill="#8b93a3">100%</text>`;
    const path = k => d.map((x, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x[k]).toFixed(1)).join('');
    s += `<path d="${path('volR')}" fill="none" stroke="${COL.blue}" stroke-width="1.6"/><path d="${path('oiR')}" fill="none" stroke="${COL.gold}" stroke-width="2.2"/>`;
    const l = d[d.length - 1];
    s += `<circle cx="${X(d.length - 1)}" cy="${Y(l.oiR)}" r="3.5" fill="${COL.gold}"/>`;
    [0, Math.floor((d.length - 1) / 2), d.length - 1].forEach(i => { s += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="#8b93a3">${d[i].date.slice(5)}</text>`; });
    return svgEl(`0 0 ${W} ${H}`, s);
  }

  function tip(e, html) {
    const t = document.getElementById('tooltip');
    if (!e) { t.style.display = 'none'; return; }
    t.innerHTML = html; t.style.display = 'block';
    const x = Math.min(window.innerWidth - t.offsetWidth - 10, e.clientX + 14), y = Math.min(window.innerHeight - t.offsetHeight - 10, e.clientY + 14);
    t.style.left = Math.max(6, x) + 'px'; t.style.top = Math.max(6, y) + 'px';
  }

  return { drawMain, drawInd, drawOI, drawDist, sparkline, gauge, radar, payoff, pcrLine, tip, fmt, COL };
})();
