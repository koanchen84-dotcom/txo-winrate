/* 台指選擇權勝率模型：資料解析、技術指標、籌碼、波動率、機率分布 */
'use strict';
const M = (() => {

  // ---------- 基本工具 ----------
  const num = v => { if (v === undefined || v === null) return NaN; const s = String(v).replace(/,/g, '').trim(); if (s === '' || s === '-' || s === 'NULL') return NaN; return +s; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ymd = s => { s = String(s).replace(/\//g, '').trim(); return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8); };
  const toDate = s => new Date(s + 'T00:00:00');
  const fmtDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  function erf(x) { // Abramowitz & Stegun 7.1.26 (高精度版)
    const s = Math.sign(x); x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  const N = x => 0.5 * (1 + erf(x / Math.SQRT2));

  // 台股休市日（平日）。每次載入時另以證交所 OpenAPI 官方休市表補齊（addHolidays）；
  // 以下為備援：2026/12/25 行憲紀念日（2025/12/25 亦休市，已由歷史資料驗證）＋ 證交所公告之 2027（民國116年）休市日
  const HOLIDAYS = new Set([
    '2026-12-25',
    '2027-01-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10',
    '2027-03-01', '2027-04-05', '2027-04-06', '2027-04-30', '2027-06-09', '2027-09-15', '2027-09-28',
    '2027-10-11', '2027-10-25', '2027-12-24', '2027-12-31'
  ]);
  const addHolidays = arr => { (arr || []).forEach(d => { if (/^\d{4}-\d{2}-\d{2}$/.test(d)) HOLIDAYS.add(d); }); return HOLIDAYS.size; };
  const isTradingDay = d => { const w = d.getDay(); return w !== 0 && w !== 6 && !HOLIDAYS.has(fmtDate(d)); };
  function tradingDaysBetween(fromStr, toStr) { // (from, to] 區間交易日數
    let d = toDate(fromStr), end = toDate(toStr), n = 0;
    while (d < end) { d.setDate(d.getDate() + 1); if (isTradingDay(d)) n++; }
    return n;
  }

  // ---------- 解析：台指期連續月 ----------
  function parseFutures(csv, futDay) {
    const byDate = new Map();
    const add = (date, month, o, h, l, c, v, st, oi) => {
      if (!/^\d{6}$/.test(month) || !(c > 0)) return;
      if (!byDate.has(date)) byDate.set(date, []);
      const arr = byDate.get(date);
      if (arr.some(r => r.month === month)) return;
      arr.push({ month, o, h, l, c, v: v || 0, st, oi: oi || 0 });
    };
    for (const line of csv.split('\n')) {
      const f = line.split(',');
      if (f.length < 12 || !/^\d{4}\/\d{2}\/\d{2}$/.test(f[0])) continue;
      const c = num(f[6]), st = num(f[10]);
      add(ymd(f[0]), f[2].trim(), num(f[3]), num(f[4]), num(f[5]), isNaN(c) ? st : c, num(f[9]), st, num(f[11]));
    }
    for (const r of futDay || []) { // OpenAPI 最新日（可能比 CSV 新）
      if (r.TradingSession !== '一般') continue;
      const c = num(r.Last), st = num(r.SettlementPrice);
      add(ymd(r.Date), String(r['ContractMonth(Week)']).trim(), num(r.Open), num(r.High), num(r.Low), isNaN(c) ? st : c, num(r.Volume), st, num(r.OpenInterest));
    }
    // 價格一律使用「實際成交價」（與期交所、看盤軟體一致）；另保留換月回溯調整後的收盤價 ac，只用於報酬率/波動率統計
    const dates = [...byDate.keys()].sort();
    const bars = [];
    let curMonth = null, adj = 0;
    for (const date of dates) {
      const rows = byDate.get(date).filter(r => r.o > 0 && r.h > 0 && r.l > 0);
      if (!rows.length) continue;
      rows.sort((a, b) => b.v - a.v);
      let pick = rows[0];
      // 不倒退換月：若成交量最大的契約比目前契約更早到期，維持目前契約
      if (curMonth && pick.month < curMonth) { pick = rows.find(r => r.month === curMonth) || pick; }
      const rolled = curMonth && pick.month !== curMonth;
      if (rolled) {
        const old = rows.find(r => r.month === curMonth);
        if (old) { const diff = pick.c - old.c; for (const b of bars) b.ac += diff; }
      }
      curMonth = pick.month;
      // 官方漲跌 = 今日收盤 − 同一契約前一交易日結算價
      let chg = NaN;
      if (bars.length) {
        const prevRows = byDate.get(bars[bars.length - 1].date) || [];
        const prev = prevRows.find(r => r.month === pick.month);
        if (prev && prev.st > 0) chg = pick.c - prev.st;
      }
      const vAll = rows.reduce((s, r) => s + r.v, 0), oiAll = byDate.get(date).reduce((s, r) => s + (r.oi || 0), 0);
      bars.push({ date, o: pick.o, h: pick.h, l: pick.l, c: pick.c, ac: pick.c, v: pick.v, oi: pick.oi, vAll, oiAll, st: pick.st,
        chg, chgPct: isFinite(chg) ? chg / (pick.c - chg) * 100 : NaN, month: pick.month, raw: pick.c, rolled: !!rolled });
    }
    return bars;
  }

  // ---------- 解析：選擇權 ----------
  function parseOptions(opt, deltaCsv) {
    const expiries = new Map(); // contract -> expiry
    const delta = new Map();
    for (const line of (deltaCsv || '').split('\n')) {
      const f = line.split(',');
      if (f.length < 6 || f[0] !== 'TXO') continue;
      const c = f[2].trim(), cp = f[1] === '買權' ? 'C' : 'P', k = num(f[3]);
      expiries.set(c, ymd(f[5]));
      delta.set(c + '|' + cp + '|' + k, num(f[4]));
    }
    const chains = new Map();
    let dataDate = '';
    for (const r of opt || []) {
      const c = String(r['ContractMonth(Week)']).trim(), k = num(r.StrikePrice), cp = r.CallPut === '買權' ? 'C' : 'P';
      if (!(k > 0)) continue;
      dataDate = ymd(r.Date);
      if (!chains.has(c)) chains.set(c, new Map());
      const ch = chains.get(c);
      if (!ch.has(k)) ch.set(k, { k });
      ch.get(k)[cp] = {
        settle: num(r.SettlementPrice), close: num(r.Close), vol: num(r.Volume) || 0, oi: num(r.OpenInterest) || 0,
        bid: num(r.BestBid), ask: num(r.BestAsk), delta: delta.get(c + '|' + cp + '|' + k)
      };
    }
    // 官方到期日缺漏時，依契約代碼推算：W n = 當月第 n 個週三、F n = 第 n 個週五、月選 = 第 3 個週三；遇休市順延
    const guessExpiry = c => {
      const m = /^(\d{4})(\d{2})(?:([WF])(\d))?$/.exec(c); if (!m) return null;
      const wd = m[3] === 'F' ? 5 : 3, nth = m[3] ? +m[4] : 3;
      const d = new Date(+m[1], +m[2] - 1, 1);
      while (d.getDay() !== wd) d.setDate(d.getDate() + 1);
      d.setDate(d.getDate() + 7 * (nth - 1));
      while (!isTradingDay(d)) d.setDate(d.getDate() + 1);
      return fmtDate(d);
    };
    let guessed = 0;
    for (const c of chains.keys()) if (!expiries.has(c)) { const g = guessExpiry(c); if (g) { expiries.set(c, g); if (g > dataDate) guessed++; } }   // 當天已到期的契約不計入推算數
    // 到期日當天收盤後即已結算，只列出尚未到期的契約
    const list = [...chains.keys()].filter(c => expiries.has(c) && expiries.get(c) > dataDate).map(c => {
      const exp = expiries.get(c);
      let kind = '月選';
      if (/W\d/.test(c)) kind = '週三週選'; else if (/F\d/.test(c)) kind = '週五週選';
      const strikes = [...chains.get(c).values()].sort((a, b) => a.k - b.k);
      return { code: c, expiry: exp, kind, strikes };
    }).sort((a, b) => a.expiry.localeCompare(b.expiry) || a.code.localeCompare(b.code));
    return { list, dataDate, guessed, officialDelta: delta.size > 0 };
  }

  // ---------- 技術指標 ----------
  const sma = (a, n) => a.map((_, i) => i < n - 1 ? NaN : a.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n);
  function ema(a, n) { const k = 2 / (n + 1); const out = []; let e = NaN; a.forEach((x, i) => { e = i === 0 ? x : x * k + e * (1 - k); out.push(e); }); return out; }
  function stdev(a) { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); }

  function indicators(bars) {
    const C = bars.map(b => b.c), AC = bars.map(b => b.ac), H = bars.map(b => b.h), L = bars.map(b => b.l), V = bars.map(b => b.vAll), OI = bars.map(b => b.oiAll);
    const ma5 = sma(C, 5), ma10 = sma(C, 10), ma20 = sma(C, 20), ma60 = sma(C, 60), ma120 = sma(C, 120);
    const e12 = ema(C, 12), e26 = ema(C, 26), dif = e12.map((x, i) => x - e26[i]), dea = ema(dif, 9), hist = dif.map((x, i) => x - dea[i]);
    // RSI14 (Wilder)
    const rsi = []; let ag = 0, al = 0;
    for (let i = 0; i < C.length; i++) {
      if (i === 0) { rsi.push(NaN); continue; }
      const ch = C[i] - C[i - 1], g = Math.max(ch, 0), l = Math.max(-ch, 0);
      if (i <= 14) { ag += g / 14; al += l / 14; rsi.push(i === 14 ? 100 - 100 / (1 + ag / (al || 1e-9)) : NaN); }
      else { ag = (ag * 13 + g) / 14; al = (al * 13 + l) / 14; rsi.push(100 - 100 / (1 + ag / (al || 1e-9))); }
    }
    // KD(9,3,3)
    const K = [], D = []; let k = 50, d = 50;
    for (let i = 0; i < C.length; i++) {
      const lo = Math.min(...L.slice(Math.max(0, i - 8), i + 1)), hi = Math.max(...H.slice(Math.max(0, i - 8), i + 1));
      const rsv = hi === lo ? 50 : (C[i] - lo) / (hi - lo) * 100;
      k = k * 2 / 3 + rsv / 3; d = d * 2 / 3 + k / 3; K.push(k); D.push(d);
    }
    // 布林
    const bbU = [], bbL = [];
    for (let i = 0; i < C.length; i++) {
      if (i < 19) { bbU.push(NaN); bbL.push(NaN); continue; }
      const sd = stdev(C.slice(i - 19, i + 1)) * Math.sqrt(19 / 20);
      bbU.push(ma20[i] + 2 * sd); bbL.push(ma20[i] - 2 * sd);
    }
    // ATR14、歷史波動率
    const tr = bars.map((b, i) => i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - C[i - 1]), Math.abs(b.l - C[i - 1])));
    const atr = sma(tr, 14);
    const lr = AC.map((x, i) => i === 0 ? NaN : Math.log(x / AC[i - 1]));  // 用換月調整價，避免換月價差被當成報酬
    const hvAt = (i, n) => i < n ? NaN : stdev(lr.slice(i - n + 1, i + 1));
    const hv20 = C.map((_, i) => hvAt(i, 20));
    const park = bars.map(b => Math.log(b.h / b.l) ** 2 / (4 * Math.log(2)));
    const parkVol = (i, n) => i < n - 1 ? NaN : Math.sqrt(park.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n);
    const volMA5 = sma(V, 5), volMA20 = sma(V, 20);
    return { C, AC, OI, H, L, V, ma5, ma10, ma20, ma60, ma120, dif, dea, hist, rsi, K, D, bbU, bbL, atr, lr, hv20, hvAt, parkVol, volMA5, volMA20 };
  }

  // 波段高低點（左右各 n 根）
  function swings(bars, n = 3, lookback = 120) {
    const hi = [], lo = [], s = Math.max(n, bars.length - lookback);
    for (let i = s; i < bars.length - n; i++) {
      let isH = true, isL = true;
      for (let j = i - n; j <= i + n; j++) { if (j === i) continue; if (bars[j].h >= bars[i].h) isH = false; if (bars[j].l <= bars[i].l) isL = false; }
      if (isH) hi.push({ i, p: bars[i].h, date: bars[i].date });
      if (isL) lo.push({ i, p: bars[i].l, date: bars[i].date });
    }
    return { hi, lo };
  }

  // ---------- 籌碼 ----------
  function chips(raw) {
    const out = {};
    const pick = (arr, item) => (arr || []).find(r => r.Item === item);
    const fi = pick(raw.instFut, '外資及陸資'), it = pick(raw.instFut, '投信'), dl = pick(raw.instFut, '自營商');
    if (fi) out.foreignFut = { netOI: num(fi['OpenInterest(Net)']), netTrade: num(fi['TradingVolume(Net)']), date: ymd(fi.Date) };
    if (it) out.trustFut = { netOI: num(it['OpenInterest(Net)']), netTrade: num(it['TradingVolume(Net)']) };
    if (dl) out.dealerFut = { netOI: num(dl['OpenInterest(Net)']), netTrade: num(dl['TradingVolume(Net)']) };
    const fo = cp => (raw.instOpt || []).find(r => r.Item === '外資及陸資' && r.CallPut === cp);
    const fc = fo('CALL'), fp = fo('PUT');
    if (fc && fp) out.foreignOpt = {
      callNetOI: num(fc['OpenInterest(Net)']), putNetOI: num(fp['OpenInterest(Net)']),
      callNetVal: num(fc['ContractValueofOpenInterest(Net)(Thousands)']), putNetVal: num(fp['ContractValueofOpenInterest(Net)(Thousands)'])
    };
    const pcr = (raw.pcr || []).map(r => ({ date: ymd(r.Date), volR: num(r['PutCallVolumeRatio%']), oiR: num(r['PutCallOIRatio%']), putOI: num(r.PutOI), callOI: num(r.CallOI) }))
      .sort((a, b) => a.date.localeCompare(b.date));
    out.pcr = pcr;
    // 大額交易人：SettlementMonth 9999xx = 所有月份合計；TypeOfTraders 0 = 全部交易人、1 = 特定法人
    const lf = (raw.largeFut || []).filter(r => String(r.SettlementMonth).startsWith('9999'));
    const lf0 = lf.find(r => r.TypeOfTraders === '0'), lf1 = lf.find(r => r.TypeOfTraders === '1');
    if (lf0) out.largeFut = { top10Net: num(lf0.Top10Buy) - num(lf0.Top10Sell), top5Net: num(lf0.Top5Buy) - num(lf0.Top5Sell), oi: num(lf0.OIOfMarket),
      top10NetInst: lf1 ? num(lf1.Top10Buy) - num(lf1.Top10Sell) : NaN };
    // 選擇權大額交易人：SettlementMonth 999999＝全部到期、6666xx＝週選、yyyymm＝月選；Call／Put 分開
    const lo = (raw.largeOpt || []), pickLO = (cp, t, mon) => lo.find(r => r.CallPut === cp && r.TypeOfTraders === t && String(r.SettlementMonth).startsWith(mon));
    const net10 = r => r ? num(r.Top10Buy) - num(r.Top10Sell) : NaN, net5 = r => r ? num(r.Top5Buy) - num(r.Top5Sell) : NaN;
    const c0 = pickLO('買權', '0', '9999'), p0 = pickLO('賣權', '0', '9999');
    if (c0 && p0) out.largeOpt = { date: ymd(c0.Date), call10: net10(c0), put10: net10(p0), call5: net5(c0), put5: net5(p0), callOI: num(c0.OIOfMarket), putOI: num(p0.OIOfMarket),
      call10Inst: net10(pickLO('買權', '1', '9999')), put10Inst: net10(pickLO('賣權', '1', '9999')) };
    // 加權指數
    const tw = (raw.twseIndex || []).map(r => {
      const d = String(r.Date); const y = +d.slice(0, d.length - 4) + 1911;
      return { date: y + '-' + d.slice(-4, -2) + '-' + d.slice(-2), o: num(r.OpeningIndex), h: num(r.HighestIndex), l: num(r.LowestIndex), c: num(r.ClosingIndex) };
    }).filter(r => r.c > 0).sort((a, b) => a.date.localeCompare(b.date));
    out.spot = tw;
    // 證交所每日收盤行情（MI_INDEX）：加權指數官方收盤與漲跌
    const td = (raw.taiexDay || [])[0];
    if (td) {
      const d = String(td['日期']), y = +d.slice(0, d.length - 4) + 1911, sign = td['漲跌'] === '-' ? -1 : 1;
      out.taiex = { date: y + '-' + d.slice(-4, -2) + '-' + d.slice(-2), c: num(td['收盤指數']), chg: sign * num(td['漲跌點數']), pct: sign * num(td['漲跌百分比']) };
    } else if (tw.length >= 2) {
      const a = tw[tw.length - 1], b = tw[tw.length - 2];
      out.taiex = { date: a.date, c: a.c, chg: a.c - b.c, pct: (a.c / b.c - 1) * 100 };
    }
    const lastSpot = tw[tw.length - 1];
    if (out.taiex && lastSpot && lastSpot.date === out.taiex.date) Object.assign(out.taiex, { o: lastSpot.o, h: lastSpot.h, l: lastSpot.l });
    return out;
  }

  // ---------- 技術綜合分數 ----------
  function techScore(bars, ind, ch, iAt) {   // iAt：回測用的歷史位置（預設最新一天）
    const i = iAt == null ? bars.length - 1 : iAt, c = ind.C[i];
    const parts = [];
    const sgn = x => x > 0 ? 1 : x < 0 ? -1 : 0;
    // 1. 趨勢
    const ma20s = ind.ma20[i] - ind.ma20[i - 5];
    let align = 0;
    if (ind.ma5[i] > ind.ma10[i] && ind.ma10[i] > ind.ma20[i] && ind.ma20[i] > ind.ma60[i]) align = 1;
    else if (ind.ma5[i] < ind.ma10[i] && ind.ma10[i] < ind.ma20[i] && ind.ma20[i] < ind.ma60[i]) align = -1;
    else align = (sgn(ind.ma5[i] - ind.ma20[i]) + sgn(ind.ma20[i] - ind.ma60[i])) / 4;
    const trend = (sgn(c - ind.ma20[i]) + sgn(c - ind.ma60[i]) + sgn(ma20s) + align) / 4;
    parts.push({ key: 'trend', name: '均線趨勢', w: 0.25, s: trend });
    // 2. MACD
    const h0 = ind.hist[i], h1 = ind.hist[i - 1];
    let macd = h0 > 0 ? (h0 > h1 ? 1 : 0.3) : (h0 > h1 ? -0.3 : -1);
    parts.push({ key: 'macd', name: 'MACD 動能', w: 0.15, s: macd });
    // 3. RSI
    const r = ind.rsi[i];
    let rs = clamp((r - 50) / 20, -1, 1);
    if (r > 78) rs = -0.4; else if (r < 22) rs = 0.4;
    parts.push({ key: 'rsi', name: 'RSI(14)', w: 0.10, s: rs });
    // 4. KD
    const k = ind.K[i], d = ind.D[i], kp = ind.K[i - 1], dp = ind.D[i - 1];
    let kd = clamp((k - d) / 15, -1, 1);
    if (kp <= dp && k > d && k < 30) kd = 1;          // 低檔黃金交叉
    if (kp >= dp && k < d && k > 70) kd = -1;         // 高檔死亡交叉
    parts.push({ key: 'kd', name: 'KD(9,3,3)', w: 0.10, s: kd });
    // 5. 布林位置
    const pb = (c - ind.bbL[i]) / (ind.bbU[i] - ind.bbL[i]);
    let bb = clamp((pb - 0.5) * 1.6, -1, 1);
    if (pb > 1.05) bb = -0.3; else if (pb < -0.05) bb = 0.3;
    parts.push({ key: 'bb', name: '布林位置', w: 0.10, s: bb });
    // 6. 價量（價格 × 成交量 × 未平倉）
    const pv = (n) => {
      const dp_ = ind.AC[i] - ind.AC[i - n], doi = ind.OI[i] - ind.OI[i - n];
      const vr = clamp(ind.volMA5[i] / ind.volMA20[i], 0.5, 1.5);
      let s;
      if (dp_ > 0) s = doi > 0 ? 1 : 0.4; else s = doi > 0 ? -1 : -0.4;
      return s * (n === 1 ? clamp(ind.V[i] / ind.volMA20[i], 0.5, 1.3) : vr) / 1.2;
    };
    const pvS = clamp(0.5 * pv(1) + 0.5 * pv(5), -1, 1);
    parts.push({ key: 'pv', name: '價量/未平倉', w: 0.15, s: pvS });
    // 7. 籌碼（外資期貨淨增減、外資選擇權、PCR）
    let chip = 0, cn = 0;
    if (ch.foreignFut) { chip += Math.tanh(ch.foreignFut.netTrade / 6000); cn++; }
    if (ch.foreignOpt) { chip += Math.tanh((ch.foreignOpt.callNetVal - ch.foreignOpt.putNetVal) / 1.5e6); cn++; }
    const p = ch.pcr && ch.pcr.length ? ch.pcr[ch.pcr.length - 1] : null;
    if (p) { chip += clamp((p.oiR - 100) / 40, -1, 1); cn++; }  // 台灣慣例：P/C OI 比高→賣 Put 支撐強→偏多
    if (cn) parts.push({ key: 'chip', name: '籌碼面', w: 0.15, s: chip / cn });  // 無籌碼資料（回測）時不納入
    const score = parts.reduce((s, x) => s + x.w * x.s, 0) / parts.reduce((s, x) => s + x.w, 0);
    return { score, parts, pb };
  }

  // ---------- 選擇權定價 ----------
  function black(F, K, T, sig, isCall) {
    if (T <= 0 || sig <= 0) return Math.max(isCall ? F - K : K - F, 0);
    const v = sig * Math.sqrt(T), d1 = (Math.log(F / K) + v * v / 2) / v, d2 = d1 - v;
    return isCall ? F * N(d1) - K * N(d2) : K * N(-d2) - F * N(-d1);
  }
  function impliedVol(price, F, K, T, isCall) {
    const intr = Math.max(isCall ? F - K : K - F, 0);
    if (!(price > intr + 0.05) || !(price > 0.5)) return NaN;
    let lo = 0.01, hi = 3;
    for (let it = 0; it < 80; it++) { const mid = (lo + hi) / 2; if (black(F, K, T, mid, isCall) > price) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  }
  // 報價合理：委買、委賣都有，且價差不超過 max(5 點, 中價 30%)
  const okQuote = o => !!o && o.bid > 0 && o.ask >= o.bid && o.ask - o.bid <= Math.max(5, 0.3 * (o.bid + o.ask) / 2);
  // 遠期價：優先用「買權、賣權報價都合理」的履約價，取 K + Call 中價 − Put 中價（最接近價平的 7 檔取中位數）；不足 3 檔才用結算價
  function impliedForward(strikes) {
    const q = strikes.filter(s => okQuote(s.C) && okQuote(s.P)).map(s => { const cm = (s.C.bid + s.C.ask) / 2, pm = (s.P.bid + s.P.ask) / 2; return { d: Math.abs(cm - pm), f: s.k + cm - pm }; })
      .sort((a, b) => a.d - b.d).slice(0, 7).map(x => x.f).sort((a, b) => a - b);
    if (q.length >= 3) return q[Math.floor(q.length / 2)];
    const c = strikes.filter(s => s.C && s.P && s.C.settle > 0 && s.P.settle > 0)
      .map(s => ({ k: s.k, d: Math.abs(s.C.settle - s.P.settle), f: s.k + s.C.settle - s.P.settle }))
      .sort((a, b) => a.d - b.d).slice(0, 3);
    return c.length ? c.reduce((s, x) => s + x.f, 0) / c.length : NaN;
  }
  // 買賣權平價校正報價：Call − Put = F − K。收盤時造市商常把某一邊撤掉或拉得很寬，
  // 用同履約價另一邊的委買／委賣推出合理上下限（容許 3 點誤差），和自己的報價取交集。
  // 結果寫入 o.eb／o.ea（校正後委買／委賣）、o.fair（合理價）、o.fsrc（mid＝自己報價中價、parity＝平價校正後中價、settle＝結算價）
  function fairQuotes(strikes, F) {
    const TOL = 3;
    for (const s of strikes) for (const isCall of [true, false]) {
      const o = isCall ? s.C : s.P, q = isCall ? s.P : s.C; if (!o) continue;
      if (o.delta0 === undefined) o.delta0 = o.delta;   // 期交所官方 Delta（每次重算先還原，夜盤調整時會改用模型 Delta）
      o.delta = o.delta0; o.dEst = false;
      const sh = isCall ? F - s.k : s.k - F;
      let b = o.bid > 0 ? o.bid : 0, a = o.ask > 0 ? o.ask : Infinity;
      const own = okQuote(o);
      if (own) { o.eb = o.bid; o.ea = o.ask; o.fair = (o.bid + o.ask) / 2; o.fsrc = 'mid'; continue; }   // 自己的報價已合理就直接用
      if (q && q.bid > 0 && q.bid + sh - TOL > b) b = q.bid + sh - TOL;
      if (q && q.ask > 0 && q.ask + sh + TOL < a) a = q.ask + sh + TOL;
      b = Math.max(0, b);
      const good = isFinite(a) && a > 0 && a >= b && a - b <= Math.max(5, 0.3 * (a + b) / 2);
      o.eb = good ? b : NaN; o.ea = good ? a : NaN;
      if (good) { o.fair = (a + b) / 2; o.fsrc = 'parity'; }
      else if (o.settle > 0) { const lo = b, hi = isFinite(a) && a >= b ? a : Infinity; o.fair = Math.min(hi, Math.max(lo, o.settle)); o.fsrc = 'settle'; }
      else { o.fair = NaN; o.fsrc = 'model'; }
    }
  }
  function smile(strikes, F, T) {
    const pts = [];
    for (const s of strikes) {
      const useCall = s.k >= F, o = useCall ? s.C : s.P;
      if (!o) continue;
      const iv = impliedVol(o.fair > 0 ? o.fair : o.settle, F, s.k, T, useCall);
      if (iv > 0.03 && iv < 2.5) pts.push({ k: s.k, iv });
    }
    const at = k => {
      if (!pts.length) return NaN;
      if (k <= pts[0].k) return pts[0].iv;
      if (k >= pts[pts.length - 1].k) return pts[pts.length - 1].iv;
      for (let j = 1; j < pts.length; j++) if (pts[j].k >= k) { const a = pts[j - 1], b = pts[j]; return a.iv + (b.iv - a.iv) * (k - a.k) / (b.k - a.k); }
      return NaN;
    };
    return { pts, at, atm: at(F) };
  }

  // ---------- 到期價格機率分布（技術模型） ----------
  // 混合：常態(漂移=技術分數) 55% + 歷史波動標準化報酬(Filtered Historical Simulation, 含肥尾/偏態) 45%
  function buildDistribution({ F, n, sigD, score, ind }) {
    const s = sigD * Math.sqrt(n);              // n 可為小數（盤中剩餘不足一天）
    const nI = Math.max(1, Math.round(n));      // 歷史報酬視窗需整數天
    const drift = score * 0.35 * s * Math.min(1, Math.sqrt(20 / Math.max(n, 1)));
    const G = 801, x0 = -8 * s, dx = 16 * s / (G - 1);
    const xs = Array.from({ length: G }, (_, j) => x0 + j * dx);
    const pN = xs.map(x => Math.exp(-0.5 * ((x - (drift - s * s / 2)) / s) ** 2));
    // 歷史 n 日報酬，以當時 HV20 標準化
    const C = ind.AC, z = [];
    for (let t = 21; t + nI < C.length; t++) {
      const hv = ind.hvAt(t, 20);
      if (hv > 0) z.push(Math.log(C[t + nI] / C[t]) / (hv * Math.sqrt(nI)));
    }
    let pE = new Array(G).fill(0);
    if (z.length > 30) {
      const mz = z.reduce((a, b) => a + b, 0) / z.length;
      const sz = stdev(z) || 1;
      const h = Math.max(0.3, 1.06 * Math.pow(z.length, -0.2)) * s;
      for (const zi of z) {
        const xi = (zi - mz) / sz * s + drift - s * s / 2;
        const j0 = Math.max(0, Math.floor((xi - 4 * h - x0) / dx)), j1 = Math.min(G - 1, Math.ceil((xi + 4 * h - x0) / dx));
        for (let j = j0; j <= j1; j++) pE[j] += Math.exp(-0.5 * ((xs[j] - xi) / h) ** 2);
      }
    }
    const norm = a => { const t = a.reduce((x, y) => x + y, 0); return t > 0 ? a.map(v => v / t) : a; };
    const nN = norm(pN), nE = norm(pE), useE = z.length > 30;
    const p = nN.map((v, j) => useE ? 0.55 * v + 0.45 * nE[j] : v);
    const S = xs.map(x => F * Math.exp(x));
    const cdf = []; p.reduce((acc, v, j) => (cdf[j] = acc + v), 0);
    const cdfAt = X => { const x = Math.log(X / F), f = (x - x0) / dx; if (f <= 0) return 0; if (f >= G - 1) return 1; const j = Math.floor(f), w = f - j; return cdf[j] * (1 - w) + cdf[j + 1] * w; };
    const below = X => cdfAt(X), above = X => 1 - cdfAt(X);
    const eCall = K => p.reduce((a, v, j) => a + v * Math.max(S[j] - K, 0), 0);
    const ePut = K => p.reduce((a, v, j) => a + v * Math.max(K - S[j], 0), 0);
    const quant = q => { for (let j = 0; j < G; j++) if (cdf[j] >= q) return S[j]; return S[G - 1]; };
    const between = (a, b) => below(b) - below(a);
    return { F, n, s, drift, S, p, below, above, between, eCall, ePut, quant, samples: z.length, median: quant(0.5) };
  }

  // ---------- 保證金（依期交所「指數選擇權保證金計收方式」） ----------
  // 期交所 OpenAPI 公告之臺指選擇權風險保證金 A/B/C 值
  function parseMargin(arr) {
    const out = { date: '' };
    for (const r of arr || []) {
      const m = /\((A|B|C)\)/.exec(r.Contract || ''); if (!m) continue;
      out[m[1]] = { init: num(r.InitialMargin), maint: num(r.MaintenanceMargin), clear: num(r.ClearingMargin) };
      out.date = ymd(r.Date);
    }
    return out.A && out.B ? Object.assign({ C: { init: 0, maint: 0, clear: 0 } }, out) : null;
  }
  const MULT = 50;   // 臺指選擇權每點 50 元
  // 單一賣出部位：權利金市值 ＋ MAX(A值 − 價外值, B值)；價外值以標的指數價格計算
  function shortMargin(type, k, prem, idx, mp, w = 'init') {
    const otm = type === 'C' ? Math.max((k - idx) * MULT, 0) : Math.max((idx - k) * MULT, 0);
    return prem * MULT + Math.max(mp.A[w] - otm, mp.B[w]);
  }
  // 部位保證金（同一到期契約）：先配對成價差（官方：Call 空頭價差／Put 多頭價差＝履約價差×50；多頭 Call／空頭 Put 價差＝0），
  // 剩餘賣出 Call＋賣出 Put 配成勒式/跨式（MAX(兩邊保證金)＋保證金較低方權利金市值＋C值），其餘以單一部位計
  function positionMargin(legs, idx, mp, w = 'init') {
    const unit = (type, sign) => legs.filter(l => l.type === type && Math.sign(l.qty) === sign).flatMap(l => Array(Math.abs(l.qty)).fill(l));
    const parts = [];
    const pairSpreads = (type) => {
      const shorts = unit(type, -1).sort((a, b) => type === 'C' ? a.k - b.k : b.k - a.k), longs = unit(type, 1).slice(), left = [];
      for (const s of shorts) {
        // 先找「不需保證金」的價差（Call：買進履約價 ≤ 賣出；Put：買進履約價 ≥ 賣出），再找保證金最低的價差
        let best = -1, bestAmt = Infinity;
        longs.forEach((l, i) => {
          const amt = type === 'C' ? (l.k <= s.k ? 0 : (l.k - s.k) * MULT) : (l.k >= s.k ? 0 : (s.k - l.k) * MULT);
          if (amt < bestAmt) { bestAmt = amt; best = i; }
        });
        const single = shortMargin(type, s.k, s.prem, idx, mp, w);
        if (best >= 0 && bestAmt < single) {
          const l = longs.splice(best, 1)[0];
          parts.push({ kind: bestAmt === 0 ? '借方價差' : '貸方價差', desc: `賣 ${s.k}${type}／買 ${l.k}${type}`, amt: bestAmt });
        } else left.push(s);
      }
      return left;
    };
    const sc = pairSpreads('C').map(s => ({ s, m: shortMargin('C', s.k, s.prem, idx, mp, w) })).sort((a, b) => b.m - a.m);
    const sp = pairSpreads('P').map(s => ({ s, m: shortMargin('P', s.k, s.prem, idx, mp, w) })).sort((a, b) => b.m - a.m);
    while (sc.length && sp.length) {   // 勒式／跨式
      const c = sc.shift(), p = sp.shift(), low = c.m <= p.m ? c : p;
      parts.push({ kind: c.s.k === p.s.k ? '賣出跨式' : '賣出勒式', desc: `賣 ${p.s.k}P／賣 ${c.s.k}C`, amt: Math.max(c.m, p.m) + low.s.prem * MULT + mp.C[w] });
    }
    for (const x of [...sc, ...sp]) parts.push({ kind: '單一賣出', desc: `賣 ${x.s.k}${x.s.type}`, amt: x.m });
    return { total: parts.reduce((a, p) => a + p.amt, 0), parts };
  }

  // ---------- Greeks（Black-76，r≈0；T 以交易年計） ----------
  // 回傳點數：delta（每 1 點指數）、gamma、theta（每交易日）、vega（每 1% 波動率）
  function greeks(F, K, T, sig, isCall) {
    if (!(T > 0 && sig > 0)) { const itm = isCall ? F > K : F < K; return { delta: itm ? (isCall ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0 }; }
    const v = sig * Math.sqrt(T), d1 = (Math.log(F / K) + v * v / 2) / v, pdf = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);
    return { delta: isCall ? N(d1) : N(d1) - 1, gamma: pdf / (F * v), theta: -F * pdf * sig / (2 * Math.sqrt(T)) / 252, vega: F * pdf * Math.sqrt(T) / 100 };
  }

  // ---------- 市場隱含（風險中立）分布：由波動率微笑推得 ----------
  // P(S_T > X) = −∂C/∂K = N(d2) − F·φ(d1)·√T·σ'(X)（含 skew 修正的數位選擇權價格；r≈0）
  // 以加權最小平方法把波動率微笑擬合成 log-moneyness 的三次多項式（平滑，讓 σ'(K) 連續、密度不鋸齒）
  function smoothSmile(sm, F, T) {
    const a0 = sm.atm > 0 ? sm.atm : 0.3, band = Math.max(0.03, 3.5 * a0 * Math.sqrt(T));
    const pts = sm.pts.map(p => ({ x: Math.log(p.k / F), y: p.iv })).filter(p => Math.abs(p.x) <= band);
    if (pts.length < 6) return null;
    const deg = pts.length >= 10 ? 3 : 2, m = deg + 1, A = Array.from({ length: m }, () => new Array(m + 1).fill(0));
    const wid = band / 1.6;
    for (const p of pts) {
      const w = Math.exp(-0.5 * (p.x / wid) ** 2), pw = Array.from({ length: m }, (_, i) => p.x ** i);
      for (let i = 0; i < m; i++) { for (let j = 0; j < m; j++) A[i][j] += w * pw[i] * pw[j]; A[i][m] += w * pw[i] * p.y; }
    }
    for (let c = 0; c < m; c++) {   // 高斯消去
      let piv = c; for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]]; if (Math.abs(A[c][c]) < 1e-14) return null;
      for (let r = 0; r < m; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= m; k++) A[r][k] -= f * A[c][k]; }
    }
    const coef = A.map((row, i) => row[m] / row[i]);
    const xs = pts.map(p => p.x), xmin = Math.min(...xs), xmax = Math.max(...xs);
    const poly = x => coef.reduce((s, c, i) => s + c * x ** i, 0);
    return K => { const x = Math.min(xmax, Math.max(xmin, Math.log(K / F))); return Math.max(0.03, poly(x)); };   // 範圍外持平外插
  }

  // 波動率微笑樣條：IV 點先做 1-2-1 輕度平滑，再以 Catmull-Rom（一階導數連續）插值，貼近每檔實際 IV
  function smileSpline(sm, F, passes = 1) {
    let P = sm.pts.map(p => ({ x: Math.log(p.k / F), y: p.iv })).sort((a, b) => a.x - b.x);
    if (P.length < 4) return null;
    for (let s = 0; s < passes; s++) P = P.map((p, i) => (i === 0 || i === P.length - 1) ? p : { x: p.x, y: 0.25 * P[i - 1].y + 0.5 * p.y + 0.25 * P[i + 1].y });
    const n = P.length, m = P.map((p, i) => i === 0 ? (P[1].y - p.y) / (P[1].x - p.x) : i === n - 1 ? (p.y - P[n - 2].y) / (p.x - P[n - 2].x) : (P[i + 1].y - P[i - 1].y) / (P[i + 1].x - P[i - 1].x));
    return K => {
      const x = Math.log(K / F);
      if (x <= P[0].x) return P[0].y; if (x >= P[n - 1].x) return P[n - 1].y;
      let i = 1; while (P[i].x < x) i++;
      const a = P[i - 1], b = P[i], h = b.x - a.x, t = (x - a.x) / h, t2 = t * t, t3 = t2 * t;
      return Math.max(0.03, (2 * t3 - 3 * t2 + 1) * a.y + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * b.y + (t3 - t2) * h * m[i]);
    };
  }

  function marketDist(F, T, sm, _S, sigFallback, method) {
    // 預設用加權三次多項式：實測 9 個契約重現結算價誤差 1.3～3.7%，且分布平滑；樣條會放大結算價四捨五入的雜訊（誤差 1.1～5.5%、粗糙度高 100 倍）
    const fit = method === 'spline' ? (smileSpline(sm, F, 1) || smoothSmile(sm, F, T)) : smoothSmile(sm, F, T);
    // 自建細網格（±10σ、2001 點），避免與模型分布共用較粗網格造成積分誤差
    const s0 = (sm.atm > 0 ? sm.atm : sigFallback) * Math.sqrt(T), GG = 2001;
    const S = Array.from({ length: GG }, (_, j) => F * Math.exp(-10 * s0 + j * 20 * s0 / (GG - 1)));
    const sigAt = x => { const v = fit ? fit(x) : sm.at(x); return v > 0 ? v : (sm.atm > 0 ? sm.atm : sigFallback); };
    const rawAbove = X => {
      const s = sigAt(X), v = s * Math.sqrt(T), d1 = (Math.log(F / X) + v * v / 2) / v, d2 = d1 - v;
      const h = X * 0.004, ds = (sigAt(X + h) - sigAt(X - h)) / (2 * h);
      return clamp(N(d2) - F * Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI) * Math.sqrt(T) * ds, 0, 1);
    };
    const G = S.length, cdf = new Array(G);
    let prev = 0;
    for (let j = 0; j < G; j++) { prev = Math.max(prev, Math.min(1, 1 - rawAbove(S[j]))); cdf[j] = prev; }   // 強制 CDF 單調
    const p = cdf.map((c, j) => j ? c - cdf[j - 1] : c); p[G - 1] += 1 - cdf[G - 1];
    const x0 = Math.log(S[0] / F), dx = Math.log(S[1] / S[0]);
    const below = X => { if (!(X > 0)) return 0; const f = (Math.log(X / F) - x0) / dx; if (f <= 0) return 0; if (f >= G - 1) return 1; const j = Math.floor(f), w = f - j; return cdf[j] * (1 - w) + cdf[j + 1] * w; };
    return { F, S, p, below, above: X => 1 - below(X), between: (a, b) => below(b) - below(a) };
  }

  return { num, clamp, ymd, toDate, fmtDate, N, isTradingDay, addHolidays, marketDist, parseMargin, shortMargin, positionMargin, greeks, MULT, tradingDaysBetween, parseFutures, parseOptions, indicators, swings, chips, techScore, black, impliedVol, impliedForward, okQuote, fairQuotes, smile, buildDistribution, stdev };
})();
