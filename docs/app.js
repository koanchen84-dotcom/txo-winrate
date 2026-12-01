/* 主程式：載入資料 → 計算 → 畫面 */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const f0 = (v, d = 0) => Charts.fmt(v, d);
  const pct = (v, d = 1) => isFinite(v) ? (v * 100).toFixed(d) + '%' : '-';
  const sgnTxt = (v, d = 0) => isFinite(v) ? (v > 0 ? '+' : '') + f0(v, d) : '-';
  const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
  const S = { raw: null, bars: null, ind: null, opts: null, ch: null, ts: null, sw: null };

  // 資料來源依序嘗試：① 本機 server.ps1 即時 API　② 靜態 data/market.json（GitHub Pages）　③ 離線快照 data/market.js（直接開檔）
  async function fetchMarket(refresh) {
    const errs = [];
    if (location.protocol.startsWith('http')) {
      for (const url of ['api/market' + (refresh ? '?refresh=1' : ''), 'data/market.json?t=' + Date.now()]) {
        try {
          const r = await fetch(url, { cache: 'no-store' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const j = await r.json();
          if (j && j.opt) { S.source = url.startsWith('api') ? '即時（本機伺服器）' : '雲端排程資料'; return j; }
        } catch (e) { errs.push(url.split('?')[0] + '：' + e.message); }
      }
    }
    if (!window.MARKET_DATA) await new Promise(res => { const s = document.createElement('script'); s.src = 'data/market.js?t=' + Date.now(); s.onload = s.onerror = res; document.head.appendChild(s); });
    if (window.MARKET_DATA) { S.source = '離線快照'; return window.MARKET_DATA; }
    const hint = location.protocol === 'file:'
      ? '您是直接開啟 index.html 檔案，瀏覽器會阻擋資料讀取。請改為雙擊資料夾中的 <b>start.bat</b>（會自動開啟 http://localhost:8765/），或使用已部署的手機/雲端網址。'
      : '請確認 server.ps1（start.bat）正在執行，或雲端排程已產生 data/market.json。';
    throw new Error(hint + '<br><small>' + errs.join('；') + '</small>');
  }

  async function load(refresh) {
    $('loading').classList.remove('hide');
    document.querySelectorAll('.card.err').forEach(e => e.remove());
    try {
      S.raw = await fetchMarket(refresh);
      S.bars = M.parseFutures(S.raw.futCsv, S.raw.futDay);
      if (S.bars.length < 70) throw new Error('台指期歷史資料不足（' + S.bars.length + ' 天）');
      S.ind = M.indicators(S.bars);
      S.opts = M.parseOptions(S.raw.opt, S.raw.deltaCsv);
      S.ch = M.chips(S.raw);
      S.ts = M.techScore(S.bars, S.ind, S.ch);
      S.sw = M.swings(S.bars, 3, 120);
      if (!S.opts.list.length) throw new Error('查無臺指選擇權資料');
      $('dataDate').textContent = '資料日期 ' + S.opts.dataDate + '　更新 ' + S.raw.generatedAt.slice(5, 16) + '　' + S.source;
      initControls();
      if (S.opts.guessed) { $('expiryNote').textContent = '⚠ 本次未取得期交所官方到期日/Delta，到期日依契約代碼推算（週三/週五/第三個週三，遇休市順延），Delta 以模型計算。'; $('expiryNote').className = 'note warn'; }
      render();
    } catch (e) {
      console.error(e);
      document.querySelector('main').insertAdjacentHTML('afterbegin', `<div class="card err"><b>資料載入失敗</b><br>${e.message}</div>`);
    } finally { $('loading').classList.add('hide'); }
  }

  function initControls() {
    const sel = $('contractSel'), list = S.opts.list, prev = sel.value;
    sel.innerHTML = list.map(c => `<option value="${c.code}">${c.expiry.slice(5).replace('-', '/')}（${weekday(c.expiry)}）${c.kind} ${c.code}</option>`).join('');
    if (prev && list.some(c => c.code === prev)) sel.value = prev;
    const inp = $('expiryInput');
    inp.min = list[0].expiry; inp.max = list[list.length - 1].expiry;
    if (!inp.value) inp.value = list.find(c => c.code === sel.value).expiry;
  }
  const weekday = s => '日一二三四五六'[M.toDate(s).getDay()];

  function onDateInput() {
    const v = $('expiryInput').value, list = S.opts.list;
    if (!v) return;
    let c = list.find(x => x.expiry >= v), note = '';
    if (!c) { c = list[list.length - 1]; note = `查無 ${v} 之後的契約，改用最遠的 ${c.expiry}（${c.code}）。`; }
    else if (c.expiry !== v) note = `${v.slice(5).replace('-', '/')}（週${weekday(v)}）不是 TXO 到期日，已採用之後最近的到期契約：${c.expiry.slice(5).replace('-', '/')}（週${weekday(c.expiry)}）${c.kind} ${c.code}。`;
    $('contractSel').value = c.code;
    $('expiryNote').textContent = note; $('expiryNote').className = 'note' + (note ? ' warn' : '');
    render();
  }

  // ---------- 主計算 ----------
  function compute() {
    const c = S.opts.list.find(x => x.code === $('contractSel').value) || S.opts.list[0];
    const bars = S.bars, ind = S.ind, L = bars.length - 1;
    const dataDate = S.opts.dataDate || bars[L].date;
    const n = Math.max(1, M.tradingDaysBetween(dataDate, c.expiry));
    const T = n / 252;
    const strikes = c.strikes;
    let F = M.impliedForward(strikes); if (!(F > 0)) F = bars[L].raw;
    const sm = M.smile(strikes, F, T);
    const hvA = ind.hv20[L] * Math.sqrt(252), hv60A = ind.hvAt(L, 60) * Math.sqrt(252), pkA = ind.parkVol(L, 20) * Math.sqrt(252);
    // 天期越長，短期波動越會均值回歸 → HV20 權重遞減、改用 HV60
    const wS = Math.min(1, 20 / n), hvUse = hv60A > 0 ? wS * hvA + (1 - wS) * hv60A : hvA;
    const ws = [[sm.atm, 0.5], [hvUse, 0.25], [pkA, 0.25]].filter(x => x[0] > 0);
    const sigA = ws.reduce((s, x) => s + x[0] * x[1], 0) / ws.reduce((s, x) => s + x[1], 0);
    const dist = M.buildDistribution({ F, n, sigD: sigA / Math.sqrt(252), score: S.ts.score, ind });
    // 市場隱含機率（各履約價 IV）
    const sigK = k => { const v = sm.at(k); return v > 0 ? v : (sm.atm > 0 ? sm.atm : sigA); };
    const mAbove = (X, k) => { if (!(X > 0)) return 1; const s = sigK(k) * Math.sqrt(T); return M.N((Math.log(F / X) - s * s / 2) / s); };
    // 未平倉牆 / 最大痛點
    let callWall = null, putWall = null;
    const wR = Math.max(0.03, Math.min(3 * dist.s, 0.10)), wLo = F * (1 - wR), wHi = F * (1 + wR);
    for (const s of strikes) {
      if (s.k < wLo || s.k > wHi) continue;
      if (s.C && s.k >= F && (!callWall || s.C.oi > callWall.C.oi)) callWall = s;
      if (s.P && s.k <= F && (!putWall || s.P.oi > putWall.P.oi)) putWall = s;
    }
    let maxPain = null, minPay = Infinity;
    const withOI = strikes.filter(s => (s.C && s.C.oi) || (s.P && s.P.oi));
    for (const x of withOI) {
      let pay = 0; for (const s of withOI) pay += (s.C ? s.C.oi : 0) * Math.max(x.k - s.k, 0) + (s.P ? s.P.oi : 0) * Math.max(s.k - x.k, 0);
      if (pay < minPay) { minPay = pay; maxPain = x.k; }
    }
    const def = $('winDef').value, target = +$('target').value / 100;
    // 每檔計算
    const prem = (o, k, isCall) => (o && o.settle > 0) ? o.settle : M.black(F, k, T, sigK(k), isCall);
    // 官方 Delta 缺漏時以 Black-76（波動率微笑）推算
    const bDelta = (k, isCall) => { const v = sigK(k) * Math.sqrt(T); const d1 = (Math.log(F / k) + v * v / 2) / v; return isCall ? M.N(d1) : M.N(d1) - 1; };
    for (const s of strikes) {
      if (s.C && !isFinite(s.C.delta)) s.C.delta = bDelta(s.k, true);
      if (s.P && !isFinite(s.P.delta)) s.P.delta = bDelta(s.k, false);
    }
    const rows = strikes.map(s => {
      const k = s.k, cp = prem(s.C, k, true), pp = prem(s.P, k, false);
      const scW = def === 'otm' ? dist.below(k) : dist.below(k + cp);
      const spW = def === 'otm' ? dist.above(k) : dist.above(k - pp);
      const scM = def === 'otm' ? 1 - mAbove(k, k) : 1 - mAbove(k + cp, k);
      const spM = def === 'otm' ? mAbove(k, k) : mAbove(k - pp, k);
      return {
        k, s, cp, pp, scW, spW, scM, spM,
        bcW: dist.above(k + cp), bpW: dist.below(k - pp), bcM: mAbove(k + cp, k), bpM: 1 - mAbove(k - pp, k),
        scEV: cp - dist.eCall(k), spEV: pp - dist.ePut(k),
        otmC: dist.below(k), otmP: dist.above(k)
      };
    });
    // 建議履約價
    // 先挑「勝率 ≥ 門檻 且 模型期望值 ≥ 0」中權利金最高者；若都為負期望值，改挑期望值最高者並標示警告
    const minPrem = 1;
    const pick = (cands, premKey, evKey) => {
      if (!cands.length) return { r: null, evOk: false };
      const atTarget = cands.slice().sort((a, b) => b[premKey] - a[premKey])[0];
      const pos = cands.filter(r => r[evKey] >= 0).sort((a, b) => b[premKey] - a[premKey]);
      // 正期望值但權利金只剩零頭（< 達門檻者的 25%）沒有實戰意義 → 仍回報達門檻者並警示
      if (pos.length && pos[0][premKey] >= 0.25 * atTarget[premKey]) return { r: pos[0], evOk: true };
      return { r: atTarget, evOk: false };
    };
    const spP = pick(rows.filter(r => r.k < F && r.pp >= minPrem && r.spW >= target), 'pp', 'spEV');
    const scP = pick(rows.filter(r => r.k > F && r.cp >= minPrem && r.scW >= target), 'cp', 'scEV');
    const spC = spP.r, scC = scP.r, spEVok = spP.evOk, scEVok = scP.evOk;
    let ic = null;
    if (spC && scC) {
      const credit = spC.pp + scC.cp;
      const win = def === 'otm' ? dist.between(spC.k, scC.k) : dist.between(spC.k - credit, scC.k + credit);
      ic = { put: spC, call: scC, credit, win, ev: credit - dist.ePut(spC.k) - dist.eCall(scC.k) };
    }
    // 關鍵價位
    const last = bars[L].c;
    const res = S.sw.hi.filter(x => x.p > last).sort((a, b) => a.p - b.p).slice(0, 2);
    const sup = S.sw.lo.filter(x => x.p < last).sort((a, b) => b.p - a.p).slice(0, 2);
    // 換算：K 線為「近月期貨」價，關鍵價位的期貨→選定契約遠期價換算差
    const basisAdj = F - bars[L].raw;
    return { c, n, T, F, sm, hvA, hv60A, pkA, sigA, dist, rows, callWall, putWall, maxPain, def, target, spC, scC, spEVok, scEVok, ic, res, sup, basisAdj, dataDate };
  }

  function render() {
    if (!S.bars) return;
    const R = compute();
    renderKPIs(R); renderCharts(R); renderAnalysis(R); renderStrategies(R); renderTable(R); renderMethod(R);
  }

  // ---------- KPI ----------
  function renderKPIs(R) {
    const b = S.bars, L = b.length - 1, chg = b[L].c - b[L - 1].c, ind = S.ind;
    const spot = S.ch.spot.length ? S.ch.spot[S.ch.spot.length - 1] : null;
    const p = S.ch.pcr.length ? S.ch.pcr[S.ch.pcr.length - 1] : null;
    const sc = S.ts.score, lab = scoreLabel(sc);
    const ff = S.ch.foreignFut;
    const k = [
      ['台指期近月 ' + b[L].month, f0(b[L].raw), `<span class="${cls(chg)}">${sgnTxt(chg)}（${sgnTxt(chg / b[L - 1].c * 100, 2)}%）</span>　量 ${f0(b[L].v)}`],
      ['加權指數' + (spot ? ' ' + spot.date.slice(5) : ''), spot ? f0(spot.c, 2) : '-', spot ? `近月基差 ${sgnTxt(b[L].raw - spot.c)}` : '證交所資料未取得'],
      ['選定契約 遠期價', f0(R.F), `${R.c.code}　到期 ${R.c.expiry.slice(5)}　剩 ${R.n} 個交易日`],
      ['ATM 隱含波動率', pct(R.sm.atm), `HV20 ${pct(R.hvA)}　HV60 ${pct(R.hv60A)}`],
      ['到期 1σ 預期波動', '±' + f0(R.dist.s * R.F), `${f0(R.dist.quant(0.1587))} ～ ${f0(R.dist.quant(0.8413))}`],
      ['技術綜合分數', `<span class="${cls(sc)}">${sgnTxt(sc * 100)}</span>`, lab.t],
      ['P/C 未平倉比', p ? p.oiR.toFixed(1) + '%' : '-', p ? `成交量比 ${p.volR.toFixed(1)}%` : ''],
      ['外資台指期淨未平倉', ff ? `<span class="${cls(ff.netOI)}">${sgnTxt(ff.netOI)}</span>` : '-', ff ? `當日 <span class="${cls(ff.netTrade)}">${sgnTxt(ff.netTrade)}</span> 口` : '']
    ];
    $('kpis').innerHTML = k.map(([t, v, d]) => `<div class="kpi"><div class="t">${t}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join('');
  }
  function scoreLabel(s) {
    if (s >= 0.45) return { t: '強勢偏多', c: 'bull' }; if (s >= 0.15) return { t: '偏多', c: 'bull' };
    if (s > -0.15) return { t: '中性盤整', c: 'neu' }; if (s > -0.45) return { t: '偏空', c: 'bear' }; return { t: '強勢偏空', c: 'bear' };
  }

  // ---------- 圖表 ----------
  function renderCharts(R) {
    const adj = R.basisAdj, d = R.dist;
    const levels = [];
    R.res.forEach((x, i) => levels.push({ p: x.p, label: '壓力' + (i + 1), color: '#f87171' }));
    R.sup.forEach((x, i) => levels.push({ p: x.p, label: '支撐' + (i + 1), color: '#4ade80' }));
    if (R.callWall) levels.push({ p: R.callWall.k - adj, label: 'Call OI牆', color: '#fca5a5' });
    if (R.putWall) levels.push({ p: R.putWall.k - adj, label: 'Put OI牆', color: '#86efac' });
    Charts.drawMain($('chartMain'), S.bars, S.ind, {
      levels, extend: Math.min(Math.max(R.n, 3), 25),
      band: { lo: d.quant(0.1587) - adj, hi: d.quant(0.8413) - adj, lo2: d.quant(0.0228) - adj, hi2: d.quant(0.9772) - adj, label: R.c.expiry.slice(5) + ' 1σ/2σ' }
    });
    Charts.drawInd($('chartInd'), S.bars, S.ind);
    const lo = R.F - 3.2 * d.s * R.F, hi = R.F + 3.2 * d.s * R.F;
    Charts.drawOI($('chartOI'), R.c.strikes.filter(s => s.k >= lo && s.k <= hi), R.F, {
      maxPain: R.maxPain, callWall: R.callWall && R.callWall.k, callWallOI: R.callWall && R.callWall.C.oi, putWall: R.putWall && R.putWall.k, putWallOI: R.putWall && R.putWall.P.oi
    });
    Charts.drawDist($('chartDist'), d, { F: R.F, T: R.T, sig: R.sm.atm }, { sp: R.spC && R.spC.k, sc: R.scC && R.scC.k });
  }

  // ---------- 專業分析 ----------
  function meter(p) {
    const w = Math.abs(p.s) * 50, left = p.s >= 0 ? 50 : 50 - w, col = p.s >= 0 ? 'var(--up)' : 'var(--down)';
    return `<div class="meter"><span class="lab">${p.name}</span><span class="bar"><i style="left:${left}%;width:${w}%;background:${col}"></i><i style="left:50%;width:1px;background:#556"></i></span><span class="num ${cls(p.s)}">${sgnTxt(p.s * 100)}</span></div>`;
  }
  function renderAnalysis(R) {
    const b = S.bars, ind = S.ind, L = b.length - 1, c = b[L].c, ts = S.ts, ch = S.ch, d = R.dist;
    const lab = scoreLabel(ts.score);
    $('scoreBadge').className = 'badge ' + lab.c; $('scoreBadge').textContent = `技術綜合 ${sgnTxt(ts.score * 100)}｜${lab.t}`;
    const chg = c - b[L - 1].c, chgP = chg / b[L - 1].c * 100;
    const ma = k => ind[k][L];
    const bias20 = (c / ma('ma20') - 1) * 100, bias60 = (c / ma('ma60') - 1) * 100;
    const slope20 = ma('ma20') - ind.ma20[L - 5];
    let alignTxt = '均線糾結、方向不明';
    if (ma('ma5') > ma('ma10') && ma('ma10') > ma('ma20') && ma('ma20') > ma('ma60')) alignTxt = '短中長期均線呈<b class="up">多頭排列</b>（5>10>20>60）';
    else if (ma('ma5') < ma('ma10') && ma('ma10') < ma('ma20') && ma('ma20') < ma('ma60')) alignTxt = '短中長期均線呈<b class="down">空頭排列</b>（5<10<20<60）';
    else if (ma('ma20') > ma('ma60')) alignTxt = '中期均線（MA20 > MA60）仍偏多，但短線均線交錯';
    else alignTxt = '中期均線（MA20 < MA60）偏空，短線均線交錯';
    // MACD
    const h0 = ind.hist[L], h1 = ind.hist[L - 1];
    const crossM = (ind.dif[L] > ind.dea[L]) !== (ind.dif[L - 1] > ind.dea[L - 1]) ? (ind.dif[L] > ind.dea[L] ? '，今日出現<b class="up">黃金交叉</b>' : '，今日出現<b class="down">死亡交叉</b>') : '';
    const macdTxt = `DIF ${f0(ind.dif[L], 1)}、DEA ${f0(ind.dea[L], 1)}，柱狀體 ${f0(h0, 1)}（${h0 >= 0 ? '紅柱' : '綠柱'}${Math.abs(h0) > Math.abs(h1) ? '放大' : '收斂'}）${crossM}。${ind.dif[L] > 0 ? 'DIF 位於零軸之上，中期動能仍屬多方。' : 'DIF 位於零軸之下，中期動能屬空方。'}`;
    const r = ind.rsi[L];
    const rsiTxt = r > 75 ? '進入超買區，追價風險升高、留意乖離修正' : r > 60 ? '位於強勢區' : r > 40 ? '位於中性區' : r > 25 ? '位於弱勢區' : '進入超賣區，留意跌深反彈';
    const K = ind.K[L], D = ind.D[L];
    const kdCross = (K > D) !== (ind.K[L - 1] > ind.D[L - 1]) ? (K > D ? '剛形成黃金交叉' : '剛形成死亡交叉') : (K > D ? 'K 在 D 之上' : 'K 在 D 之下');
    const bw = (ind.bbU[L] - ind.bbL[L]) / ind.ma20[L] * 100;
    const bwArr = []; for (let i = L - 60; i <= L; i++) bwArr.push((ind.bbU[i] - ind.bbL[i]) / ind.ma20[i] * 100);
    const bwAvg = bwArr.reduce((a, x) => a + x, 0) / bwArr.length;
    // 價量
    const vr = b[L].v / ind.volMA20[L], doi1 = b[L].oi - b[L - 1].oi, doi5 = b[L].oi - b[L - 5].oi, dp5 = c - b[L - 5].c;
    const quad = (dp, doi) => dp > 0 ? (doi > 0 ? '價漲＋未平倉增：<b class="up">新多進場</b>，攻擊性買盤' : '價漲＋未平倉減：<b>空單回補</b>推升，續航力需觀察')
      : (doi > 0 ? '價跌＋未平倉增：<b class="down">新空進場</b>，賣壓主動' : '價跌＋未平倉減：<b>多單了結</b>，屬獲利/停損調節');
    // 籌碼
    const ff = ch.foreignFut, fo = ch.foreignOpt, lf = ch.largeFut;
    const pcr = ch.pcr, p0 = pcr[pcr.length - 1], p5 = pcr[Math.max(0, pcr.length - 6)];
    // 波動
    const ivhv = R.sm.atm - R.hvA;
    const volRegime = !(R.sm.atm > 0) ? '無法取得隱含波動率' : ivhv > 0.03 ? `隱含波動率高於實際波動 ${pct(ivhv)}，<b>權利金偏貴，有利賣方收租</b>` : ivhv < -0.03 ? `隱含波動率低於實際波動 ${pct(-ivhv)}，<b>權利金偏便宜，賣方風險報酬較差、買方相對有利</b>` : '隱含與實際波動接近，權利金定價合理';
    const adj = R.basisAdj;
    const resTxt = R.res.length ? R.res.map(x => `${f0(x.p)}（${x.date.slice(5)} 波段高）`).join('、') : '近 120 日無更高波段高點（創高區）';
    const supTxt = R.sup.length ? R.sup.map(x => `${f0(x.p)}（${x.date.slice(5)} 波段低）`).join('、') : '近 120 日無更低波段低點';
    const em1 = d.s * R.F;

    // 策略建議文字
    const sc = ts.score, pref = sc >= 0.15 ? 'put' : sc <= -0.15 ? 'call' : 'both';
    const sp = R.spC, scc = R.scC, ic = R.ic, tgt = pct(R.target, 0);
    const winName = R.def === 'otm' ? '不被履約機率' : '獲利機率';
    let strat = '';
    if (pref === 'put') strat += `<p>技術面偏多（${sgnTxt(sc * 100)}），<b>主策略以賣出價外 Put（Sell Put / 牛市價差）為主</b>，利用下檔支撐收取權利金；不建議逆勢裸賣近價 Call。</p>`;
    else if (pref === 'call') strat += `<p>技術面偏空（${sgnTxt(sc * 100)}），<b>主策略以賣出價外 Call（Sell Call / 熊市價差）為主</b>，利用上檔壓力收取權利金；不建議逆勢裸賣近價 Put。</p>`;
    else strat += `<p>技術面中性（${sgnTxt(sc * 100)}），<b>主策略為區間收租：賣出勒式（Short Strangle）或鐵兀鷹（Iron Condor）</b>，兩側都要設停損。</p>`;
    if (sp) strat += `<p>• Sell Put 建議：<b>${f0(sp.k)}</b>（權利金 ${f0(sp.pp, 1)} 點，模型${winName} <b>${pct(sp.spW)}</b>，市場隱含 ${pct(sp.spM)}，期望值 ${sgnTxt(sp.spEV, 1)} 點）${R.sup[0] ? (sp.k <= R.sup[0].p + adj ? '，位於波段支撐之下，安全邊際較佳' : '，<span class="down">仍在第一支撐之上，需留意跌破支撐的風險</span>') : ''}。</p>`;
    else strat += `<p>• Sell Put：在 ${tgt} 門檻下沒有權利金 ≥ 1 點的履約價，代表此到期日下檔賣方收益過薄。</p>`;
    if (scc) strat += `<p>• Sell Call 建議：<b>${f0(scc.k)}</b>（權利金 ${f0(scc.cp, 1)} 點，模型${winName} <b>${pct(scc.scW)}</b>，市場隱含 ${pct(scc.scM)}，期望值 ${sgnTxt(scc.scEV, 1)} 點）${R.res[0] ? (scc.k >= R.res[0].p + adj ? '，位於波段壓力之上，安全邊際較佳' : '，<span class="up">仍在第一壓力之下，需留意突破壓力的風險</span>') : ''}。</p>`;
    else strat += `<p>• Sell Call：在 ${tgt} 門檻下沒有權利金 ≥ 1 點的履約價。</p>`;
    const evWarn = [];
    if (sp && !R.spEVok) evWarn.push('Sell Put');
    if (scc && !R.scEVok) evWarn.push('Sell Call');
    if (evWarn.length) strat += `<p class="note warn">⚠ ${evWarn.join('、')} 在門檻內所有履約價的模型期望值皆為負：模型估計的波動（${pct(R.sigA)}）高於市場隱含波動（${pct(R.sm.atm)}），代表目前權利金不足以補償實際波動風險。勝率高不等於划算，建議降低口數、改用價差單限制風險，或等待隱含波動率回升再進場。</p>`;
    if (ic) strat += `<p>• 雙賣組合 ${f0(ic.put.k)}P / ${f0(ic.call.k)}C：合計收 ${f0(ic.credit, 1)} 點，兩側同時${R.def === 'otm' ? '不被履約' : '獲利'}機率 <b>${pct(ic.win)}</b>（雙賣勝率一定低於單邊），建議買進更外側履約價做成鐵兀鷹以鎖住最大虧損。</p>`;
    strat += `<p><b>風險控管：</b>①單筆虧損以權利金 2～3 倍或標的有效跌破/突破關鍵價位即停損；②${R.n <= 3 ? '本契約距到期僅 ' + R.n + ' 個交易日，Gamma 風險極高，價平附近履約價權利金會劇烈變動，部位宜小' : '距到期 ' + R.n + ' 個交易日，可分批建倉並隨指數移動調整履約價'}；③保證金使用率建議低於 30～40%，預留急漲急跌緩衝；④結算以到期日 13:30 前加權指數為準（週選/月選皆同），留意結算日前一晚美股與重大事件。</p>`;

    const html = `
      <div class="sec wide"><h3>盤勢總結</h3>
        <p>資料日期 <b>${R.dataDate}</b>，台指期近月（${b[L].month}）收 <b>${f0(b[L].raw)}</b>，<span class="${cls(chg)}">${sgnTxt(chg)} 點（${sgnTxt(chgP, 2)}%）</span>，成交量 ${f0(b[L].v)} 口（20 日均量的 ${vr.toFixed(2)} 倍）。綜合七大面向的技術分數為 <b class="${cls(sc)}">${sgnTxt(sc * 100)}</b>，判讀為「<b>${lab.t}</b>」。</p>
        <p>選定 <b>${R.c.expiry}（${R.c.kind} ${R.c.code}）</b>，以選擇權買賣權平價推得遠期價 ${f0(R.F)}，剩 ${R.n} 個交易日。模型（技術漂移＋歷史肥尾分布）估計到期中位數 <b>${f0(d.median)}</b>（較遠期價 ${sgnTxt(d.median - R.F)}），1σ 區間 <b>${f0(d.quant(0.1587))} ～ ${f0(d.quant(0.8413))}</b>，2σ 區間 ${f0(d.quant(0.0228))} ～ ${f0(d.quant(0.9772))}；上漲機率 ${pct(d.above(R.F))}、下跌機率 ${pct(d.below(R.F))}。</p>
        ${ts.parts.map(meter).join('')}
      </div>
      <div class="sec"><h3>① 趨勢結構（均線）</h3>
        <p>${alignTxt}。MA5 ${f0(ma('ma5'))}、MA20 ${f0(ma('ma20'))}、MA60 ${f0(ma('ma60'))}、MA120 ${f0(ma('ma120'))}。</p>
        <p>收盤相對 MA20 乖離 <span class="${cls(bias20)}">${sgnTxt(bias20, 2)}%</span>、相對 MA60 乖離 <span class="${cls(bias60)}">${sgnTxt(bias60, 2)}%</span>；MA20 近 5 日${slope20 > 0 ? '<b class="up">上揚</b>' : '<b class="down">下彎</b>'} ${sgnTxt(slope20)} 點。${Math.abs(bias20) > 5 ? '乖離已大，短線易出現回歸均線的修正或震盪。' : '乖離尚在合理範圍。'}</p>
      </div>
      <div class="sec"><h3>② 動能指標</h3>
        <p><b>MACD</b>：${macdTxt}</p>
        <p><b>RSI(14)</b> = ${f0(r, 1)}，${rsiTxt}。<b>KD</b>：K ${f0(K, 1)} / D ${f0(D, 1)}，${kdCross}${K > 80 ? '，位於高檔鈍化區' : K < 20 ? '，位於低檔鈍化區' : ''}。</p>
        <p><b>布林通道</b>：上軌 ${f0(ind.bbU[L])}、下軌 ${f0(ind.bbL[L])}，%B = ${f0(ts.pb, 2)}${ts.pb > 1 ? '（突破上軌，強勢但過熱）' : ts.pb < 0 ? '（跌破下軌，弱勢但超跌）' : ''}；帶寬 ${f0(bw, 1)}%（60 日均 ${f0(bwAvg, 1)}%），${bw < bwAvg * 0.8 ? '<b>通道收斂，醞釀表態，賣方需提防突破行情</b>' : bw > bwAvg * 1.2 ? '通道擴張，處於趨勢/高波動階段' : '帶寬正常'}。</p>
      </div>
      <div class="sec"><h3>③ 價量結構</h3>
        <p>當日：${quad(chg, doi1)}（全月份未平倉 ${sgnTxt(doi1)} 口）${vr < 0.8 ? '，<b>但成交量僅 20 日均量的 ' + vr.toFixed(2) + ' 倍，屬量縮表態，訊號可信度打折</b>' : vr > 1.3 ? '，且爆量（' + vr.toFixed(2) + ' 倍均量），訊號可信度高' : ''}。</p>
        <p>近 5 日：指數 ${sgnTxt(dp5)} 點、未平倉 ${sgnTxt(doi5)} 口 → ${quad(dp5, doi5)}。</p>
        <p>5 日均量 / 20 日均量 = ${(ind.volMA5[L] / ind.volMA20[L]).toFixed(2)}，${ind.volMA5[L] > ind.volMA20[L] * 1.15 ? '量能明顯放大，行情動能強' : ind.volMA5[L] < ind.volMA20[L] * 0.85 ? '量能萎縮，行情進入觀望' : '量能持平'}。ATR(14) ${f0(ind.atr[L])} 點（約 ${(ind.atr[L] / c * 100).toFixed(2)}%）。</p>
      </div>
      <div class="sec"><h3>④ 籌碼面（期交所）</h3>
        <ul>
          ${ff ? `<li>外資台指期淨未平倉 <b class="${cls(ff.netOI)}">${sgnTxt(ff.netOI)}</b> 口，當日 <span class="${cls(ff.netTrade)}">${sgnTxt(ff.netTrade)}</span> 口${ff.netOI < -30000 ? '（大量淨空單，部分為現貨避險，但仍壓抑上檔）' : ff.netOI > 30000 ? '（淨多單偏高，對盤勢有支撐）' : ''}。</li>` : ''}
          ${ch.trustFut ? `<li>投信淨未平倉 ${sgnTxt(ch.trustFut.netOI)} 口、自營商 ${sgnTxt(ch.dealerFut ? ch.dealerFut.netOI : NaN)} 口。</li>` : ''}
          ${fo ? `<li>外資台指選擇權：Call 淨 ${sgnTxt(fo.callNetOI)} 口（${sgnTxt(fo.callNetVal / 1e5, 1)} 億元）、Put 淨 ${sgnTxt(fo.putNetOI)} 口（${sgnTxt(fo.putNetVal / 1e5, 1)} 億元）→ ${fo.callNetVal - fo.putNetVal > 0 ? '<span class="up">選擇權部位偏多</span>' : '<span class="down">選擇權部位偏空</span>'}。</li>` : ''}
          ${p0 ? `<li>P/C 未平倉比 ${p0.oiR.toFixed(1)}%（5 日前 ${p5.oiR.toFixed(1)}%）${p0.oiR > 100 ? '，Put 未平倉多於 Call，賣 Put 支撐強' : p0.oiR < 70 ? '，Put 未平倉明顯偏少，下檔支撐籌碼薄弱' : ''}；成交量比 ${p0.volR.toFixed(1)}%。</li>` : ''}
          ${lf ? `<li>大額交易人（全月份）前十大淨部位 ${sgnTxt(lf.top10Net)} 口，其中特定法人 ${sgnTxt(lf.top10NetInst)} 口。</li>` : ''}
        </ul>
      </div>
      <div class="sec"><h3>⑤ 波動率</h3>
        <p>歷史波動率 HV20 ${pct(R.hvA)}、HV60 ${pct(R.hv60A)}、Parkinson(20) ${pct(R.pkA)}；選定契約 ATM 隱含波動率 <b>${pct(R.sm.atm)}</b>。</p>
        <p>${volRegime}。</p>
        <p>模型採用綜合年化波動 ${pct(R.sigA)}（IV 50%＋HV 25%＋高低價波動 25%；天期超過 20 日時 HV 逐步由 HV20 轉為 HV60），換算到期 1σ 約 <b>±${f0(em1)} 點</b>（±${(d.s * 100).toFixed(2)}%）。</p>
      </div>
      <div class="sec"><h3>⑥ 關鍵價位</h3>
        <ul>
          <li>壓力（期貨價）：${resTxt}；布林上軌 ${f0(ind.bbU[L])}</li>
          <li>支撐（期貨價）：${supTxt}；MA20 ${f0(ma('ma20'))}、布林下軌 ${f0(ind.bbL[L])}</li>
          <li>選擇權籌碼：Call 最大未平倉 <b>${R.callWall ? f0(R.callWall.k) : '-'}</b>（${R.callWall ? f0(R.callWall.C.oi) : 0} 口）為上檔壓力；Put 最大未平倉 <b>${R.putWall ? f0(R.putWall.k) : '-'}</b>（${R.putWall ? f0(R.putWall.P.oi) : 0} 口）為下檔支撐；最大痛點 ${f0(R.maxPain)}。</li>
          <li>週/月選結算以加權指數計算，近月期貨與選定契約遠期價差約 ${sgnTxt(adj)} 點。</li>
        </ul>
      </div>
      <div class="sec wide"><h3>⑦ 選擇權操作建議（${R.c.expiry.slice(5)} 到期、勝率門檻 ${tgt}）</h3>${strat}</div>`;
    $('analysis').innerHTML = html;
    // 手機：分析段落可收合；預設只展開「盤勢總結」與「操作建議」，展開狀態跨重新計算保留
    if (innerWidth < 760) {
      document.querySelectorAll('#analysis .sec').forEach((sec, i, all) => {
        const h = sec.querySelector('h3'), key = h.textContent.replace(/[（(].*$/, '').trim();
        h.insertAdjacentHTML('beforeend', '<span class="tg">▼</span>');
        const open = S.openSecs ? S.openSecs.has(key) : (i === 0 || i === all.length - 1);
        sec.classList.toggle('collapsed', !open);
        h.addEventListener('click', () => {
          sec.classList.toggle('collapsed');
          S.openSecs = new Set([...document.querySelectorAll('#analysis .sec:not(.collapsed) h3')].map(x => x.textContent.replace(/[（(].*$/, '').replace('▼', '').trim()));
        });
      });
    }
  }

  // ---------- 策略卡 ----------
  function renderStrategies(R) {
    const pref = S.ts.score >= 0.15 ? 'sp' : S.ts.score <= -0.15 ? 'sc' : 'ic';
    const winName = R.def === 'otm' ? '不被履約機率' : '獲利機率';
    const card = (key, title, body) => `<div class="strat ${key}"><span class="tag ${pref === key ? 'fav' : ''}">${pref === key ? '★ 依技術面優先' : '備選'}</span><h3>${title}</h3>${body}</div>`;
    const rows = arr => `<div class="rows">${arr.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>`;
    const none = `<p class="note">在目前門檻 ${pct(R.target, 0)} 下沒有權利金 ≥ 1 點的履約價，可調低門檻或改選較遠到期日。</p>`;
    const sp = R.spC, sc = R.scC, ic = R.ic;
    const evNote = ok => ok ? '' : '<p class="note warn">⚠ 達門檻的履約價模型期望值皆為負（此為剛好達門檻、權利金最高者）：權利金不足以補償模型估計的波動風險，宜小量或改價差單。</p>';
    let h = '';
    h += card('sp', 'Sell Put（賣出賣權）', sp ? `<div class="big">${f0(sp.k)} P</div>${rows([
      ['模型' + winName, `<b>${pct(sp.spW)}</b>`], ['市場隱含', pct(sp.spM) + `（優勢 <span class="${cls(sp.spW - sp.spM)}">${sgnTxt((sp.spW - sp.spM) * 100, 1)}%</span>）`],
      ['權利金', `${f0(sp.pp, 1)} 點 ≈ ${f0(sp.pp * 50)} 元`], ['損益兩平', f0(sp.k - sp.pp, 1)], ['期望值', `<span class="${cls(sp.spEV)}">${sgnTxt(sp.spEV, 1)} 點</span>`],
      ['官方 Delta', sp.s.P && isFinite(sp.s.P.delta) ? sp.s.P.delta.toFixed(3) : '-'], ['未平倉', f0(sp.s.P ? sp.s.P.oi : 0)]])}${evNote(R.spEVok)}` : none);
    h += card('sc', 'Sell Call（賣出買權）', sc ? `<div class="big">${f0(sc.k)} C</div>${rows([
      ['模型' + winName, `<b>${pct(sc.scW)}</b>`], ['市場隱含', pct(sc.scM) + `（優勢 <span class="${cls(sc.scW - sc.scM)}">${sgnTxt((sc.scW - sc.scM) * 100, 1)}%</span>）`],
      ['權利金', `${f0(sc.cp, 1)} 點 ≈ ${f0(sc.cp * 50)} 元`], ['損益兩平', f0(sc.k + sc.cp, 1)], ['期望值', `<span class="${cls(sc.scEV)}">${sgnTxt(sc.scEV, 1)} 點</span>`],
      ['官方 Delta', sc.s.C && isFinite(sc.s.C.delta) ? sc.s.C.delta.toFixed(3) : '-'], ['未平倉', f0(sc.s.C ? sc.s.C.oi : 0)]])}${evNote(R.scEVok)}` : none);
    h += card('ic', '雙賣區間（勒式 / 鐵兀鷹）', ic ? `<div class="big">${f0(ic.put.k)}P / ${f0(ic.call.k)}C</div>${rows([
      ['同時' + (R.def === 'otm' ? '不被履約' : '獲利'), `<b>${pct(ic.win)}</b>`], ['合計權利金', `${f0(ic.credit, 1)} 點 ≈ ${f0(ic.credit * 50)} 元`],
      ['損益兩平區間', `${f0(ic.put.k - ic.credit)} ～ ${f0(ic.call.k + ic.credit)}`], ['期望值', `<span class="${cls(ic.ev)}">${sgnTxt(ic.ev, 1)} 點</span>`],
      ['建議保護', `買 ${f0(ic.put.k - 500)}P / ${f0(ic.call.k + 500)}C 成鐵兀鷹`]])}` : none);
    $('strategies').innerHTML = h;
  }

  // ---------- 勝率表 ----------
  function renderTable(R) {
    const range = +$('rangeSel').value, stepSel = $('stepSel').value;
    const half = Math.max(600, range * R.dist.s * R.F);
    let rows = R.rows.filter(r => r.k >= R.F - half && r.k <= R.F + half);
    let step = stepSel === 'auto' ? [50, 100, 200, 500].find(st => rows.filter(r => r.k % st === 0).length <= 70) || 500 : +stepSel;
    rows = rows.filter(r => r.k % step === 0);
    const atmK = rows.reduce((b, r) => (!b || Math.abs(r.k - R.F) < Math.abs(b.k - R.F)) ? r : b, null);
    $('tableTitle').textContent = `${R.c.code}｜到期 ${R.c.expiry}｜遠期價 ${f0(R.F)}｜間距 ${step}｜勝率定義：${R.def === 'otm' ? '到期價外' : '含權利金獲利'}`;
    const adj = R.basisAdj, srK = [...R.res, ...R.sup].map(x => x.p + adj);
    const tgt = R.target;
    const winCell = (m, mk, tipHtml, dir) => {
      const edge = m - mk;
      const hi = dir === 'sell' && m >= tgt;
      const heat = Math.max(0, Math.min(1, (m - 0.5) / 0.5));
      const bg = dir === 'sell' ? `rgba(245,185,66,${(heat * 0.22).toFixed(3)})` : `rgba(96,165,250,${(Math.max(0, m - 0.15) * 0.4).toFixed(3)})`;
      return `<td class="win ${hi ? 'hi' : ''} ${edge >= 0.03 ? 'edge' : ''}" style="background:${bg}" data-tip="${tipHtml}"><span class="m">${pct(m)}</span><span class="s">市場 ${pct(mk)}</span></td>`;
    };
    const evCell = v => `<td class="ev ${v > 0 ? 'pos' : 'neg'}">${sgnTxt(v, 1)}</td>`;
    const html = rows.map(r => {
      const s = r.s, C = s.C || {}, P = s.P || {};
      const marks = [];
      if (R.callWall && r.k === R.callWall.k) marks.push('<span class="mk cw">C牆</span>');
      if (R.putWall && r.k === R.putWall.k) marks.push('<span class="mk pw">P牆</span>');
      if (r.k === R.maxPain) marks.push('<span class="mk mp">痛點</span>');
      if (srK.some(p => Math.abs(p - r.k) < step / 2)) marks.push('<span class="mk sr">關鍵</span>');
      const tC = `<b>${f0(r.k)} Call</b><br>權利金 ${f0(r.cp, 1)}（損益兩平 ${f0(r.k + r.cp)}）<br>到期價外機率 ${pct(r.otmC)}<br>賣方獲利機率 模型 ${pct(R.def === 'otm' ? R.dist.below(r.k + r.cp) : r.scW)}<br>買方獲利機率 模型 ${pct(r.bcW)} / 市場 ${pct(r.bcM)}<br>賣方期望值 ${sgnTxt(r.scEV, 1)} 點（${sgnTxt(r.scEV * 50)} 元）`;
      const tP = `<b>${f0(r.k)} Put</b><br>權利金 ${f0(r.pp, 1)}（損益兩平 ${f0(r.k - r.pp)}）<br>到期價外機率 ${pct(r.otmP)}<br>賣方獲利機率 模型 ${pct(R.def === 'otm' ? R.dist.above(r.k - r.pp) : r.spW)}<br>買方獲利機率 模型 ${pct(r.bpW)} / 市場 ${pct(r.bpM)}<br>賣方期望值 ${sgnTxt(r.spEV, 1)} 點（${sgnTxt(r.spEV * 50)} 元）`;
      const itmC = r.k < R.F ? 'itm' : '', itmP = r.k > R.F ? 'itm' : '';
      return `<tr class="${r === atmK ? 'atm' : ''}">
        <td class="${itmC}">${f0(C.oi || 0)}</td><td class="${itmC}">${f0(r.cp, 1)}</td><td class="${itmC}">${isFinite(C.delta) ? C.delta.toFixed(3) : '-'}</td>
        ${winCell(r.bcW, r.bcM, tC, 'buy')}${winCell(r.scW, r.scM, tC, 'sell')}${evCell(r.scEV)}
        <td class="k">${f0(r.k)}${marks.join('')}</td>
        ${evCell(r.spEV)}${winCell(r.spW, r.spM, tP, 'sell')}${winCell(r.bpW, r.bpM, tP, 'buy')}
        <td class="${itmP}">${isFinite(P.delta) ? P.delta.toFixed(3) : '-'}</td><td class="${itmP}">${f0(r.pp, 1)}</td><td class="${itmP}">${f0(P.oi || 0)}</td>
      </tr>`;
    }).join('');
    const tb = document.querySelector('#chain tbody');
    tb.innerHTML = html;
    const atmRow = tb.querySelector('tr.atm');
    if (atmRow) { const wrap = document.querySelector('.table-wrap'); wrap.scrollTop = atmRow.offsetTop - wrap.clientHeight / 2; }
  }

  function renderMethod(R) {
    $('methodText').innerHTML = `
      <h4>資料</h4>
      <p>台指期（TX）日資料取自期交所「期貨每日交易行情下載」近 13 個月；以每日成交量最大的單月契約串成連續月，換月時以兩契約價差回溯調整（back-adjust），成交量與未平倉為全月份合計。選擇權行情、官方 Delta 與到期日、P/C 比、三大法人、大額交易人來自期交所 OpenAPI；加權指數來自證交所 OpenAPI。伺服器每 15～20 分鐘快取一次，按「更新資料」可強制重抓。</p>
      <h4>技術綜合分數（-100 ～ +100）</h4>
      <p>七大面向加權：均線趨勢 25%、MACD 15%、RSI 10%、KD 10%、布林位置 10%、價量/未平倉 15%、籌碼（外資期貨淨買賣、外資選擇權淨部位、P/C 未平倉比）15%。RSI/布林在極端區會轉為均值回歸訊號。</p>
      <h4>到期價格分布</h4>
      <p>① 遠期價：以選定契約的買賣權平價（K + C − P，取 |C−P| 最小三檔平均）推得，已反映該契約的基差與除息。② 波動率：ATM 隱含波動率 50%＋HV20 25%＋Parkinson 高低價波動 25%。③ 分布：常態分布 55%（中心依技術分數漂移，最大 ±0.35σ，長天期遞減）＋「歷史波動標準化報酬」45%（把過去 13 個月每段 n 日報酬除以當時 HV20 再乘上目前波動，保留台股真實的肥尾與偏態）。</p>
      <h4>勝率定義</h4>
      <p>賣方「含權利金」勝率 = 到期指數未越過損益兩平點（Sell Put：K − 權利金；Sell Call：K + 權利金）的機率；「到期價外」= 不被履約的機率。買方勝率 = 越過損益兩平點的機率。市場隱含勝率以各履約價的隱含波動率（波動率微笑）用 Black-76 反推，模型與市場的差距即為技術面判斷相對市場定價的「優勢」。權利金使用期交所結算價，實際成交請以即時報價為準。</p>
      <h4>免責聲明</h4>
      <p>本工具為統計與技術分析參考，非投資建議。機率模型無法預測突發事件（地緣政治、美股重挫、政策等），賣方策略具有虧損大於權利金數十倍的尾部風險，請務必設定停損並控制部位。</p>`;
  }

  // ---------- 事件 ----------
  $('expiryInput').addEventListener('change', onDateInput);
  $('contractSel').addEventListener('change', () => {
    const c = S.opts.list.find(x => x.code === $('contractSel').value);
    $('expiryInput').value = c.expiry; $('expiryNote').textContent = ''; render();
  });
  ['winDef', 'rangeSel', 'stepSel'].forEach(id => $(id).addEventListener('change', render));
  $('target').addEventListener('input', () => { $('targetVal').textContent = $('target').value + '%'; });
  $('target').addEventListener('change', render);
  $('btnRefresh').addEventListener('click', () => load(true));
  let rt, lastW = innerWidth;
  window.addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rt); rt = setTimeout(render, 200); });
  const isTouch = matchMedia('(hover: none)').matches;
  const tbody = document.querySelector('#chain tbody');
  if (!isTouch) {
    tbody.addEventListener('mousemove', e => { const td = e.target.closest('td[data-tip]'); if (td) Charts.tip(e, td.dataset.tip); else Charts.tip(null); });
    tbody.addEventListener('mouseleave', () => Charts.tip(null));
  }
  // 手機：點一下顯示細節，再點別處關閉
  document.addEventListener('click', e => {
    const td = e.target.closest('#chain td[data-tip]');
    if (td) { Charts.tip(e, td.dataset.tip); e.stopPropagation(); }
    else if (isTouch && !e.target.closest('canvas')) Charts.tip(null);
  });
  window.addEventListener('scroll', () => { if (isTouch) Charts.tip(null); }, { passive: true });
  // 表格檢視（手機預設「賣方精簡」）
  const setView = v => {
    $('chain').className = 'v-' + v;
    document.querySelectorAll('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    try { localStorage.setItem('txoView', v); } catch (_) { }
  };
  document.querySelectorAll('#viewSeg button').forEach(b => b.addEventListener('click', () => setView(b.dataset.v)));
  let savedView = null; try { savedView = localStorage.getItem('txoView'); } catch (_) { }
  setView(savedView || (innerWidth < 760 ? 'seller' : 'full'));
  // 底部導覽：標示目前所在區塊
  const navLinks = [...document.querySelectorAll('#bottomNav a')];
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(en => {
      if (en.isIntersecting) navLinks.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id));
    }), { rootMargin: '-35% 0px -60% 0px' });
    navLinks.forEach(a => { const t = document.querySelector(a.getAttribute('href')); if (t) io.observe(t); });
  }
  // PWA：離線快取（僅 http/https）
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
  load(false);
})();
