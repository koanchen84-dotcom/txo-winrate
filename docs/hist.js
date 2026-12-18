/* 選擇權歷史：IV 百分位（以期交所每日結算價反推）與賣方策略回測（真實歷史權利金＋最後結算價） */
'use strict';
const Hist = (() => {
  let D = null, dates = [], idx = new Map(), byDate = new Map(), byC = new Map(), loading = null;
  const ds = n => { const s = String(n); return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8); };
  const MULT = 50, COST = 1;   // 每點 50 元；每隻腳約 1 點成本（手續費＋期交稅）

  function load() {
    if (D) return Promise.resolve(D);
    if (loading) return loading;
    if (!location.protocol.startsWith('http')) return Promise.resolve(null);
    loading = fetch('data/hist.json?t=' + Math.floor(Date.now() / 3.6e6), { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => { if (j && j.atm) prep(j); return D; }).catch(() => null);
    return loading;
  }
  // 距到期交易日：資料內有的日期直接相減；未來的到期日再用交易日曆補
  const dteOf = (d, e) => idx.has(e) ? idx.get(e) - idx.get(d) : (dates.length - 1 - idx.get(d)) + M.tradingDaysBetween(ds(dates[dates.length - 1]), ds(e));
  function prep(j) {
    D = j; dates = [...new Set(j.atm.map(r => r[0]))].sort((a, b) => a - b); idx = new Map(dates.map((d, i) => [d, i])); byDate = new Map();
    for (const [d, c, e, K, C, P, F] of j.atm) {
      const n = dteOf(d, e); if (!(n >= 1)) continue;
      const T = n / 252, ivs = [M.impliedVol(C, F, K, T, true), M.impliedVol(P, F, K, T, false)].filter(isFinite);
      if (!ivs.length) continue;
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push({ n, T, iv: ivs.reduce((a, b) => a + b, 0) / ivs.length, c });
    }
    byDate.forEach(a => a.sort((x, y) => x.n - y.n));
    byC = new Map();   // 契約 → 逐日快照（停損追蹤用）
    for (const r of j.q) { if (!byC.has(r[1])) byC.set(r[1], []); byC.get(r[1]).push(r); }
    byC.forEach(a => a.sort((x, y) => x[0] - y[0]));
  }
  // 固定天期 IV：在兩個到期日之間以「總變異數」線性內插
  function cmIV(d, n) {
    const a = byDate.get(d); if (!a || !a.length) return NaN;
    if (n <= a[0].n) return a[0].iv;
    if (n >= a[a.length - 1].n) return a[a.length - 1].iv;
    for (let i = 1; i < a.length; i++) if (a[i].n >= n) {
      const x = a[i - 1], y = a[i], w = (n - x.n) / (y.n - x.n), v = (x.iv * x.iv * x.T) * (1 - w) + (y.iv * y.iv * y.T) * w;
      return Math.sqrt(v / (n / 252));
    }
    return NaN;
  }
  // IV 百分位與「IV 是否高估實際波動」：closes = Map(yyyymmdd → 收盤價)
  function ivStats(n, closes) {
    if (!D) return null;
    n = Math.max(1, Math.min(60, Math.round(n)));
    const ser = dates.map(d => ({ d, iv: cmIV(d, n) })).filter(x => isFinite(x.iv)).slice(-250);
    if (ser.length < 40) return null;
    const cur = ser[ser.length - 1], past = ser.map(x => x.iv), sorted = past.slice().sort((a, b) => a - b);
    const pctile = past.filter(v => v <= cur.iv).length / past.length, lo = sorted[0], hi = sorted[sorted.length - 1];
    // 事後實際波動：之後 n 個交易日的年化波動（期貨收盤，含夜盤跳空）
    const cd = [...closes.keys()].sort((a, b) => a - b), ci = new Map(cd.map((d, i) => [d, i]));
    const rv = [], pairs = [];
    for (const x of ser) {
      const i = ci.get(x.d); if (i === undefined || i + Math.max(n, 2) >= cd.length) { rv.push(NaN); continue; }
      const m = Math.max(n, 5), rs = []; for (let k = i + 1; k <= i + m; k++) rs.push(Math.log(closes.get(cd[k]) / closes.get(cd[k - 1])));
      const mu = rs.reduce((a, b) => a + b, 0) / rs.length, v = Math.sqrt(rs.reduce((a, b) => a + (b - mu) ** 2, 0) / (rs.length - 1) * 252);
      rv.push(v); if (isFinite(v) && v > 0) pairs.push([x.iv, v]);
    }
    const over = pairs.filter(([iv, r]) => iv > r).length, ratio = pairs.length ? pairs.reduce((a, [iv, r]) => a + r / iv, 0) / pairs.length : NaN;
    return { n, ser, rv, cur: cur.iv, curDate: cur.d, pctile, rank: hi > lo ? (cur.iv - lo) / (hi - lo) : NaN, lo, hi, med: sorted[Math.floor(sorted.length / 2)], over: pairs.length ? over / pairs.length : NaN, ratio, npairs: pairs.length };
  }

  // ---------- 賣方策略回測 ----------
  const KIND = { all: () => true, W: c => /W\d$/.test(c), F: c => /F\d$/.test(c), M: c => /^\d{6}$/.test(c) };
  const okQ = o => o.b > 0 && o.a >= o.b && o.a - o.b <= Math.max(5, 0.3 * (o.a + o.b) / 2);
  const sellPx = o => okQ(o) ? o.b : o.s, buyPx = o => okQ(o) ? o.a : o.s;
  // 某快照中某腳的報價：資料只存價外那側，價內那側用買賣權平價 P = C + K − F 換算
  function quoteAt(row, k, call) {
    const F = row[4], arr = row[5];
    for (let i = 0; i < arr.length; i += 4) if (arr[i] === k) {
      const isCall = k >= F, sh = isCall === call ? 0 : (call ? F - k : k - F), good = okQ({ b: arr[i + 2], a: arr[i + 3] }), adj = v => good && v > 0 ? Math.max(v + sh, 0) : 0;   // 報價是否合理以原始那側判斷，換算後不可放寬
      return { k, s: Math.max(arr[i + 1] + sh, call ? F - k : k - F, 0), b: adj(arr[i + 2]), a: adj(arr[i + 3]) };
    }
    const iv = call ? Math.max(F - k, 0) : Math.max(k - F, 0); return { k, s: iv, b: 0, a: 0 };   // 超出資料範圍：深價外≈0、深價內≈內含價值
  }
  const STOPS = { none: '不停損', x1: '賠 1 倍權利金停損', x2: '賠 2 倍權利金停損', x3: '賠 3 倍權利金停損', touch: '指數越過賣出價停損' };
  const optCache = new WeakMap();   // 每筆報價快照的 Delta 只算一次（熱力圖會重複回測）
  const DTES = [1, 2, 3, 4, 5, 7, 10, 15, 20], DELTAS = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
  // 勝率熱力圖：同一策略、不同進場天數 × Delta
  function grid(p) {
    if (!D) return null;
    return DTES.map(dte => DELTAS.map(delta => { const r = backtest({ ...p, dte, delta }); return r && r.n ? { dte, delta, n: r.n, win: r.win, mean: r.mean, worst: r.worst } : { dte, delta, n: 0 }; }));
  }
  // p = { strat: 'sp'|'sc'|'ss'|'bps'|'bcs'|'ic', dte, delta, width, kind }
  function backtest(p) {
    if (!D) return null;
    const trades = [];
    for (const [d, c, e, n, F, arr] of D.q) {
      if (n !== p.dte || !KIND[p.kind](c) || !(D.fsp[c] > 0)) continue;
      const T = n / 252; let opts = optCache.get(arr);
      if (!opts) { opts = []; optCache.set(arr, opts); for (let i = 0; i < arr.length; i += 4) {
        const k = arr[i], o = { k, s: arr[i + 1], b: arr[i + 2], a: arr[i + 3], call: k >= F };
        const ref = okQ(o) ? (o.b + o.a) / 2 : o.s; if (!(ref > 0)) continue;
        const iv = M.impliedVol(ref, F, k, T, o.call); if (!isFinite(iv)) continue;
        const v = iv * Math.sqrt(T), d1 = (Math.log(F / k) + v * v / 2) / v; o.delta = o.call ? M.N(d1) : M.N(d1) - 1; opts.push(o);
      } }
      const pick = call => { let best = null; for (const o of opts) if (o.call === call && (!best || Math.abs(Math.abs(o.delta) - p.delta) < Math.abs(Math.abs(best.delta) - p.delta))) best = o; return best && Math.abs(Math.abs(best.delta) - p.delta) <= 0.06 ? best : null; };
      const at = k => opts.find(o => o.k === k);
      const legs = [];
      const needP = ['sp', 'ss', 'bps', 'ic', 'lp'].includes(p.strat), needC = ['sc', 'ss', 'bcs', 'ic', 'lc'].includes(p.strat), wing = ['bps', 'bcs', 'ic'].includes(p.strat), lq = ['lp', 'lc'].includes(p.strat) ? 1 : -1;   // lq＝主腳方向：買方樂透單為 +1
      let ok = true;
      if (needP) { const s = pick(false); if (!s) ok = false; else { legs.push({ o: s, q: lq, t: 'P' }); if (wing) { const w = at(s.k - p.width); if (w) legs.push({ o: w, q: 1, t: 'P' }); else ok = false; } } }
      if (needC) { const s = pick(true); if (!s) ok = false; else { legs.push({ o: s, q: lq, t: 'C' }); if (wing) { const w = at(s.k + p.width); if (w) legs.push({ o: w, q: 1, t: 'C' }); else ok = false; } } }
      if (!ok || !legs.length) continue;
      const credit = legs.reduce((a, l) => a + (l.q < 0 ? sellPx(l.o) : -buyPx(l.o)), 0);
      if (!(lq < 0 ? credit >= 1 : -credit >= 1)) continue;   // 賣方權利金、買方成本都至少 1 點
      const S = D.fsp[c], pay = legs.reduce((a, l) => a + l.q * (l.t === 'C' ? Math.max(S - l.o.k, 0) : Math.max(l.o.k - S, 0)), 0);
      const holdPnl = credit + pay - COST * legs.length;   // 不停損、持有到結算
      let pnl = holdPnl, stop = null;
      // 停損：之後每個交易日收盤檢查（結算價判斷是否觸發，平倉用委買／委賣價）
      if (lq < 0 && p.stop && p.stop !== 'none') {
        const mult = { x1: 1, x2: 2, x3: 3 }[p.stop];
        for (const r of byC.get(c) || []) {
          if (r[0] <= d) continue;
          const qs = legs.map(l => quoteAt(r, l.o.k, l.t === 'C'));
          const mark = legs.reduce((a, l, i) => a - l.q * qs[i].s, 0);   // 買回整組所需（結算價）
          const hit = mult ? mark - credit >= mult * credit : legs.some(l => l.q < 0 && (l.t === 'P' ? r[4] < l.o.k : r[4] > l.o.k));
          if (!hit) continue;
          const close = legs.reduce((a, l, i) => a + (l.q < 0 ? buyPx(qs[i]) : -sellPx(qs[i])), 0);
          pnl = credit - close - 2 * COST * legs.length; stop = { d: r[0], n: r[3], F: r[4] }; break;
        }
      }
      const breach = legs.some(l => l.q < 0 && (l.t === 'P' ? S < l.o.k : S > l.o.k));
      trades.push({ d, c, e, F, S, credit, pnl, holdPnl, stop, breach, L: legs.map(l => ({ type: l.t, k: l.o.k, prem: l.q < 0 ? sellPx(l.o) : buyPx(l.o), qty: l.q })), legs: legs.map(l => `${l.q < 0 ? '賣' : '買'} ${l.o.k}${l.t}`).join('、') });
    }
    trades.sort((a, b) => a.e - b.e || a.d - b.d);
    if (!trades.length) return { trades, n: 0 };
    const pn = trades.map(t => t.pnl), n = pn.length, mean = pn.reduce((a, b) => a + b, 0) / n;
    // 交易員常用指標：平均賺／平均賠、獲利因子（總賺 ÷ 總賠）、最長連續虧損
    const gains = pn.filter(x => x > 0), losses = pn.filter(x => x < 0), sumG = gains.reduce((a, b) => a + b, 0), sumL = -losses.reduce((a, b) => a + b, 0);
    const avgWin = gains.length ? sumG / gains.length : NaN, avgLoss = losses.length ? sumL / losses.length : NaN;
    let run = 0, streak = 0; pn.forEach(x => { run = x < 0 ? run + 1 : 0; streak = Math.max(streak, run); });
    let cum = 0, peak = 0, mdd = 0; const curve = trades.map(t => { cum += t.pnl; peak = Math.max(peak, cum); mdd = Math.min(mdd, cum - peak); return { e: t.e, cum }; });
    const sorted = pn.slice().sort((a, b) => a - b);
    return { trades, n, win: pn.filter(x => x > 0).length / n, mean, med: sorted[Math.floor(n / 2)], total: cum, worst: sorted[0], best: sorted[n - 1], mdd, avgWin, avgLoss, pf: sumL > 0 ? sumG / sumL : NaN, beWin: avgLoss / (avgWin + avgLoss), streak, breach: trades.filter(t => t.breach).length / n, stopped: trades.filter(t => t.stop).length / n, saved: trades.reduce((a, t) => a + (t.stop ? t.pnl - t.holdPnl : 0), 0), holdTotal: trades.reduce((a, t) => a + t.holdPnl, 0), avgCredit: trades.reduce((a, t) => a + t.credit, 0) / n, curve, from: trades[0].e, to: trades[n - 1].e };
  }
  return { load, ivStats, backtest, grid, DTES, DELTAS, STOPS, ds, ready: () => !!D, gen: () => D && D.gen, MULT };
})();
