/* 純 Canvas 繪圖（不依賴外部套件） */
'use strict';
const Charts = (() => {
  const COL = { up: '#ef4444', down: '#22c55e', grid: '#222b38', text: '#8b98a9', ma5: '#f5b942', ma20: '#60a5fa', ma60: '#c084fc', bb: '#64748b',
    call: '#f87171', put: '#4ade80', gold: '#f5b942', blue: '#60a5fa', purple: '#a78bfa' };
  const fmt = (v, d = 0) => isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }) : '-';

  function setup(cv) {
    if (!cv.dataset.h) cv.dataset.h = cv.getAttribute('height');
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = Math.round(+cv.dataset.h * (w < 520 ? 0.72 : 1));
    cv.style.height = h + 'px';
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h); ctx.font = '11px Segoe UI, Microsoft JhengHei, sans-serif';
    return { ctx, w, h };
  }
  function yAxis(ctx, x, top, bot, lo, hi, ticks, w, digits = 0) {
    ctx.fillStyle = COL.text; ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let i = 0; i <= ticks; i++) {
      const v = lo + (hi - lo) * i / ticks, y = bot - (bot - top) * i / ticks;
      ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(w, y + .5); ctx.stroke();
      ctx.fillText(fmt(v, digits), x + 4, y);
    }
  }
  function line(ctx, arr, X, Y, color, width = 1.2, dash) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.beginPath(); let st = false;
    arr.forEach((v, i) => { if (!isFinite(v)) return; const x = X(i), y = Y(v); if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
  }

  function drawMain(cv, bars, ind, opt) {
    const { ctx, w, h } = setup(cv);
    const n = Math.min(w < 520 ? 60 : 120, bars.length), s0 = bars.length - n, ext = opt.extend || 0;
    const right = 64, plotW = w - right, slot = plotW / (n + ext + 1), bw = Math.max(1.5, slot * 0.62);
    const pTop = 8, pBot = h * 0.76, vTop = h * 0.80, vBot = h - 16;
    const idx = i => i - s0;
    let lo = Infinity, hi = -Infinity;
    for (let i = s0; i < bars.length; i++) { lo = Math.min(lo, bars[i].l, ind.bbL[i] || Infinity); hi = Math.max(hi, bars[i].h, ind.bbU[i] || -Infinity); }
    if (opt.band) { lo = Math.min(lo, opt.band.lo); hi = Math.max(hi, opt.band.hi); }
    const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
    const X = i => (idx(i) + 0.5) * slot, Y = v => pBot - (v - lo) / (hi - lo) * (pBot - pTop);
    yAxis(ctx, plotW, pTop, pBot, lo, hi, 6, plotW);
    // 到期預期區間
    if (opt.band) {
      const xa = X(bars.length - 1), xb = Math.min(plotW, X(bars.length - 1 + ext));
      ctx.fillStyle = 'rgba(245,185,66,.10)'; ctx.fillRect(xa, Y(opt.band.hi2), xb - xa, Y(opt.band.lo2) - Y(opt.band.hi2));
      ctx.fillStyle = 'rgba(245,185,66,.20)'; ctx.fillRect(xa, Y(opt.band.hi), xb - xa, Y(opt.band.lo) - Y(opt.band.hi));
      ctx.fillStyle = COL.gold; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      ctx.fillText('到期 ' + opt.band.label, xb - 2, Y(opt.band.hi2) - 2);
    }
    // 布林、均線
    const sl = a => a.map((v, i) => i >= s0 ? v : NaN);
    line(ctx, sl(ind.bbU), X, Y, COL.bb, 1, [4, 3]); line(ctx, sl(ind.bbL), X, Y, COL.bb, 1, [4, 3]);
    line(ctx, sl(ind.ma60), X, Y, COL.ma60, 1.3); line(ctx, sl(ind.ma20), X, Y, COL.ma20, 1.3); line(ctx, sl(ind.ma5), X, Y, COL.ma5, 1.1);
    // K 棒
    for (let i = s0; i < bars.length; i++) {
      const b = bars[i], up = b.c >= b.o, col = up ? COL.up : COL.down, x = X(i);
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + .5, Y(b.h)); ctx.lineTo(x + .5, Y(b.l)); ctx.stroke();
      const y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
      ctx.fillRect(x - bw / 2, y1, bw, Math.max(1, y2 - y1));
    }
    // 關鍵價位
    ctx.textBaseline = 'middle';
    for (const L of opt.levels || []) {
      if (L.p < lo || L.p > hi) continue;
      const y = Y(L.p); ctx.strokeStyle = L.color; ctx.globalAlpha = .75; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotW, y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      ctx.fillStyle = L.color; ctx.textAlign = 'left'; ctx.fillText(L.label + ' ' + fmt(L.p), 4, y - 7);
    }
    // 最新價標籤
    const last = bars[bars.length - 1];
    ctx.fillStyle = last.c >= bars[bars.length - 2].c ? COL.up : COL.down; ctx.fillRect(plotW, Y(last.c) - 9, right, 18);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(fmt(last.c), plotW + 4, Y(last.c));
    // 成交量 + 未平倉
    let vmax = 0, oiLo = Infinity, oiHi = -Infinity;
    for (let i = s0; i < bars.length; i++) { vmax = Math.max(vmax, bars[i].v); oiLo = Math.min(oiLo, bars[i].oi); oiHi = Math.max(oiHi, bars[i].oi); }
    for (let i = s0; i < bars.length; i++) {
      const b = bars[i], x = X(i), vh = b.v / vmax * (vBot - vTop);
      ctx.fillStyle = (b.c >= b.o ? COL.up : COL.down) + '99'; ctx.fillRect(x - bw / 2, vBot - vh, bw, vh);
    }
    const OY = v => vBot - (v - oiLo) / ((oiHi - oiLo) || 1) * (vBot - vTop);
    line(ctx, bars.map((b, i) => i >= s0 ? b.oi : NaN), X, OY, COL.gold, 1.2);
    ctx.fillStyle = COL.text; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('成交量（柱）/ 全月份未平倉（金線）', 4, vTop - 2);
    // 日期軸
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    for (let i = s0; i < bars.length; i += (w < 520 ? 15 : 20)) ctx.fillText(bars[i].date.slice(5), X(i), h - 1);
    // 十字線
    cv.onmousemove = e => {
      const r = cv.getBoundingClientRect(), i = Math.floor((e.clientX - r.left) / slot) + s0;
      if (i < s0 || i >= bars.length) return Charts.tip(null);
      const b = bars[i];
      Charts.tip(e, `<b>${b.date}</b>（${b.month}）<br>開 ${fmt(b.o)}　高 ${fmt(b.h)}<br>低 ${fmt(b.l)}　收 ${fmt(b.c)}<br>量 ${fmt(b.v)}　未平倉 ${fmt(b.oi)}<br>MA20 ${fmt(ind.ma20[i])}　MA60 ${fmt(ind.ma60[i])}`);
    };
    cv.onmouseleave = () => Charts.tip(null);
  }

  function drawInd(cv, bars, ind) {
    const { ctx, w, h } = setup(cv);
    const n = Math.min(w < 520 ? 60 : 120, bars.length), s0 = bars.length - n, right = 64, plotW = w - right, slot = plotW / (n + 1);
    const X = i => (i - s0 + 0.5) * slot;
    // MACD (上半)
    const t1 = 6, b1 = h * 0.5 - 6;
    let m = 0; for (let i = s0; i < bars.length; i++) m = Math.max(m, Math.abs(ind.hist[i]), Math.abs(ind.dif[i]), Math.abs(ind.dea[i]));
    const Y1 = v => (t1 + b1) / 2 - v / m * (b1 - t1) / 2;
    ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(0, Y1(0)); ctx.lineTo(plotW, Y1(0)); ctx.stroke();
    for (let i = s0; i < bars.length; i++) { const v = ind.hist[i]; ctx.fillStyle = v >= 0 ? COL.up + 'aa' : COL.down + 'aa'; ctx.fillRect(X(i) - slot * .3, Math.min(Y1(0), Y1(v)), slot * .6, Math.abs(Y1(v) - Y1(0))); }
    line(ctx, ind.dif.map((v, i) => i >= s0 ? v : NaN), X, Y1, COL.ma5, 1.1); line(ctx, ind.dea.map((v, i) => i >= s0 ? v : NaN), X, Y1, COL.ma20, 1.1);
    ctx.fillStyle = COL.text; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const L = bars.length - 1;
    ctx.fillText(`MACD(12,26,9)  DIF ${fmt(ind.dif[L], 1)}  DEA ${fmt(ind.dea[L], 1)}  OSC ${fmt(ind.hist[L], 1)}`, 4, 2);
    // KD + RSI (下半)
    const t2 = h * 0.5 + 8, b2 = h - 4, Y2 = v => b2 - v / 100 * (b2 - t2);
    [20, 50, 80].forEach(v => { ctx.strokeStyle = COL.grid; ctx.setLineDash(v === 50 ? [] : [3, 3]); ctx.beginPath(); ctx.moveTo(0, Y2(v)); ctx.lineTo(plotW, Y2(v)); ctx.stroke(); ctx.setLineDash([]); ctx.fillText(v, plotW + 4, Y2(v) - 6); });
    line(ctx, ind.K.map((v, i) => i >= s0 ? v : NaN), X, Y2, COL.ma5, 1.1); line(ctx, ind.D.map((v, i) => i >= s0 ? v : NaN), X, Y2, COL.ma20, 1.1);
    line(ctx, ind.rsi.map((v, i) => i >= s0 ? v : NaN), X, Y2, COL.purple, 1.1, [4, 2]);
    ctx.fillStyle = COL.text; ctx.fillText(`K ${fmt(ind.K[L], 1)}  D ${fmt(ind.D[L], 1)}  RSI14 ${fmt(ind.rsi[L], 1)}（虛線）`, 4, t2 - 2);
  }

  function drawOI(cv, strikes, F, marks) {
    const { ctx, w, h } = setup(cv);
    if (!strikes.length) return;
    const top = 18, bot = h - 22, left = 8, right = 50, pw = w - left - right;
    const kLo = strikes[0].k, kHi = strikes[strikes.length - 1].k;
    const X = k => left + (k - kLo) / ((kHi - kLo) || 1) * pw;
    let m = 1; strikes.forEach(s => { m = Math.max(m, s.C ? s.C.oi : 0, s.P ? s.P.oi : 0); });
    const mid = (top + bot) / 2, Yc = v => mid - v / m * (mid - top), Yp = v => mid + v / m * (bot - mid);
    const bw = Math.max(1, pw / strikes.length * 0.8);
    ctx.strokeStyle = COL.grid; ctx.beginPath(); ctx.moveTo(left, mid); ctx.lineTo(left + pw, mid); ctx.stroke();
    strikes.forEach(s => {
      const x = X(s.k);
      if (s.C) { ctx.fillStyle = COL.call; ctx.fillRect(x - bw / 2, Yc(s.C.oi), bw, mid - Yc(s.C.oi)); }
      if (s.P) { ctx.fillStyle = COL.put; ctx.fillRect(x - bw / 2, mid, bw, Yp(s.P.oi) - mid); }
    });
    const vline = (k, col, label, yTxt) => { if (!(k >= kLo && k <= kHi)) return; const x = X(k); ctx.strokeStyle = col; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(label, x, yTxt); };
    vline(F, '#fff', '遠期 ' + fmt(F), 10);
    if (marks.maxPain) vline(marks.maxPain, COL.purple, '最大痛點 ' + fmt(marks.maxPain), h - 4);
    ctx.fillStyle = COL.text; ctx.textAlign = 'left';
    ctx.fillText('Call OI 最大 ' + fmt(marks.callWall) + '（' + fmt(marks.callWallOI) + '口）', left, top + 10);
    ctx.fillText('Put OI 最大 ' + fmt(marks.putWall) + '（' + fmt(marks.putWallOI) + '口）', left, bot - 4);
    ctx.textAlign = 'right'; ctx.fillText(fmt(kLo), left + 30, h - 4); ctx.fillText(fmt(kHi), w - 4, h - 4);
    cv.onmousemove = e => {
      const r = cv.getBoundingClientRect(), k = kLo + (e.clientX - r.left - left) / pw * (kHi - kLo);
      let best = strikes[0]; strikes.forEach(s => { if (Math.abs(s.k - k) < Math.abs(best.k - k)) best = s; });
      Charts.tip(e, `<b>${fmt(best.k)}</b><br>Call OI ${fmt(best.C ? best.C.oi : 0)}　結算 ${fmt(best.C ? best.C.settle : NaN, 1)}<br>Put OI ${fmt(best.P ? best.P.oi : 0)}　結算 ${fmt(best.P ? best.P.settle : NaN, 1)}`);
    };
    cv.onmouseleave = () => Charts.tip(null);
  }

  function drawDist(cv, dist, mkt, marks) {
    const { ctx, w, h } = setup(cv);
    const lo = dist.quant(0.002), hi = dist.quant(0.998), top = 14, bot = h - 22, left = 8, pw = w - 16;
    const X = S => left + (S - lo) / (hi - lo) * pw;
    // 模型密度（以價格網格離散機率 / 網格寬度）
    const pts = [];
    for (let j = 1; j < dist.S.length - 1; j++) { const S = dist.S[j]; if (S < lo || S > hi) continue; pts.push([S, dist.p[j] / (dist.S[j + 1] - dist.S[j - 1]) * 2]); }
    const mk = [];
    if (mkt && mkt.sig > 0) {
      const v = mkt.sig * Math.sqrt(mkt.T);
      for (let i = 0; i <= 300; i++) { const S = lo + (hi - lo) * i / 300; const z = (Math.log(S / mkt.F) + v * v / 2) / v; mk.push([S, Math.exp(-z * z / 2) / (S * v * Math.sqrt(2 * Math.PI))]); }
    }
    const ym = Math.max(...pts.map(p => p[1]), ...mk.map(p => p[1]));
    const Y = d => bot - d / ym * (bot - top);
    // 陰影：賣方獲利區間
    if (marks.sp && marks.sc) { ctx.fillStyle = 'rgba(167,139,250,.12)'; ctx.fillRect(X(marks.sp), top, X(marks.sc) - X(marks.sp), bot - top); }
    const poly = (arr, col, width, fill) => {
      ctx.beginPath(); arr.forEach(([S, d], i) => i ? ctx.lineTo(X(S), Y(d)) : ctx.moveTo(X(S), Y(d)));
      if (fill) { ctx.lineTo(X(arr[arr.length - 1][0]), bot); ctx.lineTo(X(arr[0][0]), bot); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
      else { ctx.strokeStyle = col; ctx.lineWidth = width; ctx.stroke(); }
    };
    if (pts.length) { poly(pts, null, 0, 'rgba(245,185,66,.12)'); poly(pts, COL.gold, 2); }
    if (mk.length) poly(mk, COL.blue, 1.5);
    const vl = (S, col, label, y) => { if (!(S > lo && S < hi)) return; ctx.strokeStyle = col; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(S), top); ctx.lineTo(X(S), bot); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(label, X(S), y); };
    vl(dist.F, '#fff', '遠期 ' + fmt(dist.F), 10);
    if (marks.sp) vl(marks.sp, COL.put, 'Sell Put ' + fmt(marks.sp), h - 4);
    if (marks.sc) vl(marks.sc, COL.call, 'Sell Call ' + fmt(marks.sc), h - 4);
    ctx.fillStyle = COL.text; ctx.textAlign = 'left'; ctx.fillText(fmt(lo), left, bot + 12); ctx.textAlign = 'right'; ctx.fillText(fmt(hi), w - 8, bot + 12);
    cv.onmousemove = e => {
      const r = cv.getBoundingClientRect(), S = lo + (e.clientX - r.left - left) / pw * (hi - lo);
      Charts.tip(e, `到期價 <b>${fmt(S)}</b><br>模型：收在其下 ${(dist.below(S) * 100).toFixed(1)}%　其上 ${(dist.above(S) * 100).toFixed(1)}%`);
    };
    cv.onmouseleave = () => Charts.tip(null);
  }

  function tip(e, html) {
    const t = document.getElementById('tooltip');
    if (!e) { t.style.display = 'none'; return; }
    t.innerHTML = html; t.style.display = 'block';
    const x = Math.min(window.innerWidth - t.offsetWidth - 10, e.clientX + 14), y = Math.min(window.innerHeight - t.offsetHeight - 10, e.clientY + 14);
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }

  return { drawMain, drawInd, drawOI, drawDist, tip, fmt };
})();
