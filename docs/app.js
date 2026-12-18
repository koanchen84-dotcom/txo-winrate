/* 主程式：載入資料 → 計算 → 各分頁畫面 */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const f0 = (v, d = 0) => Charts.fmt(v, d);
  const pct = (v, d = 1) => isFinite(v) ? (v * 100).toFixed(d) + '%' : '-';
  const sgnTxt = (v, d = 0) => isFinite(v) ? (v > 0 ? '+' : '') + f0(v, d) : '-';
  const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
  const S = { raw: null, bars: null, ind: null, opts: null, ch: null, ts: null, sw: null, code: null, R: null, tab: 'ov', indMode: 'macd' };
  const weekday = s => '日一二三四五六'[M.toDate(s).getDay()];
  const nTxt = n => Number.isInteger(n) ? String(n) : n.toFixed(2);   // 剩餘交易日（盤中為小數）

  // ---------- 資料來源：① 本機 API ② 雲端 data/market.json ③ 離線快照 ----------
  async function fetchMarket(refresh, apiOnly) {
    const errs = [];
    if (location.protocol.startsWith('http')) {
      const hasApi = !/github\.io$/.test(location.hostname);   // 雲端（GitHub Pages）沒有本機即時 API，不必嘗試
      for (const url of [...(hasApi ? ['api/market' + (refresh ? '?refresh=1' : '')] : []), ...(apiOnly ? [] : ['data/market.json?t=' + Date.now()])]) {
        try {
          const r = await fetch(url, { cache: 'no-store' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const j = await r.json();
          if (j && j.opt) { S.source = url.startsWith('api') ? '即時' : '雲端'; return j; }
        } catch (e) { errs.push(url.split('?')[0] + '：' + e.message); }
      }
    }
    if (apiOnly) return null;   // 已用快照顯示，沒有即時 API（雲端版）就維持快照
    if (!window.MARKET_DATA) await new Promise(res => { const s = document.createElement('script'); s.src = 'data/market.js?t=' + Date.now(); s.onload = s.onerror = res; document.head.appendChild(s); });
    if (window.MARKET_DATA) { S.source = '離線快照'; return window.MARKET_DATA; }
    const hint = location.protocol === 'file:'
      ? '您是直接開啟 index.html 檔案。請改為雙擊 <b>start.bat</b>，或使用雲端網址。'
      : '請確認 server.ps1（start.bat）正在執行，或雲端排程已產生資料。';
    throw new Error(hint + '<br><small>' + errs.join('；') + '</small>');
  }

  // 載入流程：① 先用快照 data/market.json 立即顯示（不必等待）② 再向本機即時 API 取最新資料，取得後無縫替換
  async function load(refresh) {
    document.querySelectorAll('.card.err').forEach(e => e.remove());
    let painted = false;
    if (!refresh && location.protocol.startsWith('http')) {
      try {
        const r = await fetch('data/market.json?t=' + Date.now(), { cache: 'no-store' });
        if (r.ok) { const j = await r.json(); if (j && j.opt) { S.source = location.hostname === 'localhost' ? '快照' : '雲端'; apply(j); painted = true; } }
      } catch (_) { /* 沒有快照就走一般流程 */ }
    }
    if (!painted) $('loading').classList.remove('hide');
    else if (location.hostname === 'localhost') $('dataDate').textContent = S.pillText + '・更新中…';
    try {
      const raw = await fetchMarket(refresh, painted);
      if (raw) apply(raw);
    } catch (e) {
      if (painted) $('dataDate').textContent = S.pillText;
      else { console.error(e); document.querySelector('main').insertAdjacentHTML('afterbegin', `<div class="card err"><b>資料載入失敗</b><br>${e.message}</div>`); }
    } finally { $('loading').classList.add('hide'); }
  }
  function apply(raw) {
    try {
      S.raw = raw;
      S.holCount = (S.raw.holidays || []).length;
      M.addHolidays(S.raw.holidays);   // 證交所官方休市日（須在計算到期日/交易日前載入）
      S.opts = M.parseOptions(S.raw.opt, S.raw.deltaCsv);
      S.opts.all = S.opts.list; S.opts.list = S.opts.all.filter(c => !settled(c.expiry));   // 已結算契約不列出
      // 所有資料對齊到「選擇權最新完整交易日」：盤中下載的期貨月檔可能含當日未收盤的半日資料，必須排除
      S.bars = M.parseFutures(S.raw.futCsv, S.raw.futDay).filter(b => !S.opts.dataDate || b.date <= S.opts.dataDate);
      if (S.bars.length < 70) throw new Error('台指期歷史資料不足（' + S.bars.length + ' 天）');
      S.ind = M.indicators(S.bars);
      Object.keys(S).filter(k => /^(bt|cal)\d+$/.test(k)).forEach(k => delete S[k]);   // 資料更新後清除回測快取
      S.ch = M.chips(S.raw);
      S.margin = M.parseMargin(S.raw.optMargin);   // 期交所公告 A/B/C 值
      S.ts = M.techScore(S.bars, S.ind, S.ch);
      S.sw = M.swings(S.bars, 3, 120);
      if (!S.opts.list.length) throw new Error('查無臺指選擇權資料');
      S.pillText = `資料 ${S.opts.dataDate.slice(5).replace('-', '/')}・更新 ${S.raw.generatedAt.slice(5, 16).replace('-', '/')}・${S.source}`;
      $('dataDate').textContent = S.pillText;
      // 網址參數 ?d=到期日（可輸入任意日期，自動對應之後最近的契約）&tab=分頁
      const qs = new URLSearchParams(location.search), qd = qs.get('d');
      if (!S.code && qd && /^\d{4}-\d{2}-\d{2}$/.test(qd)) { const c = S.opts.list.find(x => x.expiry >= qd); if (c) { S.code = c.code; if (c.expiry !== qd) setNote(`${qd.slice(5).replace('-', '/')} ${settled(qd) ? '已過或已結算' : '不是 TXO 到期日'}，已採用之後最近的契約：${c.expiry.slice(5).replace('-', '/')} ${c.kind} ${c.code}。`, true); } }
      if (!S.code || !S.opts.list.some(c => c.code === S.code)) S.code = S.opts.list[0].code;
      renderChips();
      if (S.opts.guessed) setNote('⚠ 本次未取得期交所官方到期日/Delta，到期日依契約代碼推算（週三/週五/第三個週三，遇休市順延），Delta 以模型計算。', true);
      if (S.source === "即時" && S.liveMode === undefined) S.liveMode = true;   // 本機版預設開啟盤中即時重算
      render(); pollLive();
    } catch (e) {
      console.error(e);
      document.querySelector('main').insertAdjacentHTML('afterbegin', `<div class="card err"><b>資料載入失敗</b><br>${e.message}</div>`);
    }
  }
  const setNote = (t, warn) => { $('expiryNote').innerHTML = t || ''; $('expiryNote').className = 'note' + (warn ? ' warn' : ''); };

  // ---------- 到期日籤 ----------
  // 流動性：各契約當日成交量（全部履約價、買賣權合計）佔尚未到期契約總量的比例
  function liqOf(c) {
    if (!S.liq) { const m = new Map(); let tot = 0; for (const x of S.opts.list) { const v = x.strikes.reduce((a, s) => a + (s.C ? s.C.vol : 0) + (s.P ? s.P.vol : 0), 0), oi = x.strikes.reduce((a, s) => a + (s.C ? s.C.oi : 0) + (s.P ? s.P.oi : 0), 0); m.set(x.code, { v, oi }); tot += v; } S.liq = { m, tot, list: S.opts.list }; }
    const x = S.liq.m.get(c.code) || { v: 0, oi: 0 }, sh = S.liq.tot > 0 ? x.v / S.liq.tot : 0;
    return { ...x, sh, lv: x.v >= 10000 || sh >= 0.15 ? 3 : x.v >= 1000 || sh >= 0.02 ? 2 : 1 };
  }
  const LIQ_TXT = { 3: '量大', 2: '量普通', 1: '量很少' };
  // 推薦的到期日：近的量最大那個（主力），以及剩 15 天以上裡量最大的（想放久一點、避險用）
  function liqPicks() {
    const L = S.opts.list.map(c => ({ c, q: liqOf(c), n: daysLeft(c.expiry) })).filter(x => x.n >= 1);   // 今天到期的不推薦（快結算了）
    const top = L.reduce((a, b) => b.q.v > a.q.v ? b : a, L[0]);
    const far = L.filter(x => x.n >= 15 && x.q.lv >= 2).sort((a, b) => b.q.v - a.q.v)[0] || null;
    const hot = L.filter(x => x.q.lv === 3).map(x => x.c.code);
    return { top, far, hot, rec: new Set([top && top.c.code, far && far.c.code].filter(Boolean)) };
  }
  // 選到量少的契約時，挑天數最接近、量夠的替代
  function liqAlt(c) {
    const n0 = daysLeft(c.expiry), L = S.opts.list.filter(x => x.code !== c.code && daysLeft(x.expiry) >= 1).map(x => ({ c: x, q: liqOf(x), n: daysLeft(x.expiry) })).filter(x => x.q.lv >= 2);
    return L.sort((a, b) => (b.q.lv - a.q.lv) * 0.3 + Math.abs(a.n - n0) / Math.max(5, n0) - Math.abs(b.n - n0) / Math.max(5, n0))[0] || null;
  }
  const liqBtn = (x, why) => x ? `<button class="liqgo" data-code="${x.c.code}">改用 ${x.c.expiry.slice(5).replace('-', '/')}（${x.c.kind}・${LIQ_TXT[x.q.lv]} ${f0(x.q.v)} 口${why ? '・' + why : ''}）</button>` : '';
  // 選擇權前十大交易人：Call 淨賣＋Put 淨買＝偏空；Call 淨買＋Put 淨賣＝偏多
  function largeOptView(lo) {
    const bear = (lo.call10 < 0) + (lo.put10 > 0), bull = (lo.call10 > 0) + (lo.put10 < 0);
    return bear === 2 ? '合起來：<b class="down">前十大偏空</b>（賣 Call 又買 Put）。' : bull === 2 ? '合起來：<b class="up">前十大偏多</b>（買 Call 又賣 Put）。' : lo.call10 < 0 && lo.put10 < 0 ? '合起來：前十大 Call、Put 都淨賣，<b>偏向盤整收租</b>（看不容易大漲也不容易大跌）。' : '合起來：前十大 Call、Put 都淨買，押大波動。';
  }
  function renderLiqNote() {
    const el = $('liqNote'); if (!el || !S.opts) return; const c = S.opts.list.find(x => x.code === S.code); if (!c) { el.innerHTML = ''; return; }
    const q = liqOf(c);
    el.className = 'note liqnote' + (q.lv === 1 ? ' warn' : '');
    const P = liqPicks(), d5 = c => c.expiry.slice(5).replace('-', '/'), alt = q.lv < 3 && !P.rec.has(c.code) ? liqAlt(c) : null;
    const rec = `<span class="liqrec">👍 成交量好的到期日：${[P.top, P.far].filter(Boolean).filter((x, i, a) => a.findIndex(y => y.c.code === x.c.code) === i).map(x => `<b>${d5(x.c)}</b>（${x === P.top ? '最活絡' : '剩 15 天以上量最大'}，${f0(x.q.v)} 口）`).join('、')}。量少的到期日掛單少、買賣價差大，<b>成交不到或要讓價成交，等於一進場就先賠滑價</b>。</span>`;
    el.innerHTML = (q.lv === 3 ? '' : q.lv === 2 ? `這個到期日成交量普通（${f0(q.v)} 口，佔 ${pct(q.sh, 0)}），價外較遠的履約價買賣價差可能偏大，建議用限價單。` : `⚠ 這個到期日<b>成交量很少</b>（${f0(q.v)} 口，佔 ${pct(q.sh, 1)}），多半只有造市商掛單：權利金和勝率只能當參考，實際下單很可能成交不到或要讓很多價。`) + (q.lv < 3 ? '<br>' : '') + rec + (alt ? '<br>' + liqBtn(alt, '天數最接近') : '') + (daysLeft(c.expiry) < 1 && P.top ? `<br><span class="down">⏰ 這個契約<b>今天 13:30 結算</b>，只剩幾小時，價格跳動非常劇烈，新手不建議進場。</span>${liqBtn(P.top, '')}` : '');
  }
  function renderChips() {
    if (S.liq && S.liq.list !== S.opts.list) S.liq = null;
    const P = liqPicks();
    $('expChips').innerHTML = S.opts.list.map(c => {
      const n = daysLeft(c.expiry), k = c.kind === '月選' ? ['m', '月'] : c.kind === '週三週選' ? ['w', '週三'] : ['f', '週五'], q = liqOf(c);
      return `<button class="echip ${c.code === S.code ? 'on' : ''}" data-code="${c.code}" title="${LIQ_TXT[q.lv]}：成交 ${f0(q.v)} 口（${pct(q.sh, 1)}）、未平倉 ${f0(q.oi)} 口"><span class="lq3 l${q.lv}" aria-label="${LIQ_TXT[q.lv]}"><i></i><i></i><i></i></span><div class="d">${c.expiry.slice(5).replace('-', '/')}${P.rec.has(c.code) ? '<b class="rec">推薦</b>' : ''}</div><div class="t"><i class="${k[0]}">${k[1]}</i>${n === 0 ? '今天' : n + ' 天'}</div></button>`;
    }).join('');
    const inp = $('expiryInput'), list = S.opts.list;
    inp.min = list[0].expiry; inp.max = list[list.length - 1].expiry;
    inp.value = list.find(c => c.code === S.code).expiry;
    const on = $('expChips').querySelector('.on'); if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    renderLiqNote();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('.liqgo'); if (!b) return;
    S.code = b.dataset.code; setNote(''); renderChips(); render(); if (S.liveMode) pollLive();
    const on = $('expChips').querySelector('.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
  });
  $('expChips').addEventListener('click', e => {
    const b = e.target.closest('.echip'); if (!b) return;
    S.code = b.dataset.code; setNote(''); renderChips(); render(); if (S.liveMode) pollLive();
  });
  $('expiryInput').addEventListener('change', () => {
    const v = $('expiryInput').value, list = S.opts.list; if (!v) return;
    let c = list.find(x => x.expiry >= v), note = '';
    if (!c) { c = list[list.length - 1]; note = `查無 ${v} 之後的契約，改用最遠的 ${c.expiry}（${c.code}）。`; }
    else if (c.expiry !== v) note = `${v.slice(5).replace('-', '/')}（週${weekday(v)}）不是 TXO 到期日，已採用之後最近的契約：${c.expiry.slice(5).replace('-', '/')}（週${weekday(c.expiry)}）${c.kind} ${c.code}。`;
    S.code = c.code; setNote(note, !!note); renderChips(); render(); if (S.liveMode) pollLive();
  });

  // ---------- 主計算 ----------
  function compute(code = S.code) {
    const c = S.opts.list.find(x => x.code === code) || S.opts.list[0];
    const bars = S.bars, ind = S.ind, L = bars.length - 1;
    const dataDate = S.opts.dataDate || bars[L].date;
    // 盤中即時模式（本機版）：權利金改用即時委買賣中價、剩餘時間扣掉今天已過的盤中時間
    const live = liveActive(c);
    let n = live ? liveDays(c.expiry) : Math.max(1, M.tradingDaysBetween(dataDate, c.expiry)), T = n / 252;
    const strikes = live ? S.liveMap[c.code].strikes : c.strikes;
    let F = M.impliedForward(strikes); if (!(F > 0)) F = bars[L].c;
    M.fairQuotes(strikes, F);   // 買賣權平價校正（缺邊或過寬的收盤報價）
    const sm = M.smile(strikes, F, T);
    // 夜盤調整：收盤後夜盤台指期已經漲跌時，用各履約價自己的隱含波動率（固定）把收盤權利金重新估價到夜盤價位
    let night = null;
    const ns = !live && !S.nightOff && dataDate === bars[L].date ? nightSession() : null;
    if (ns && Math.abs(ns.c - bars[L].c) >= 1) {
      const dF = ns.c - bars[L].c, iv = k => { const v = sm.at(k); return v > 0 ? v : sm.atm; };
      const n2 = ns.idx ? Math.max(1, n - 1) : n, T2 = n2 / 252;   // 依今天加權收盤估價時，已經過了一整個交易日（時間價值也要扣）
      if (iv(F) > 0) {
        for (const s of strikes) for (const isCall of [true, false]) {
          const o = isCall ? s.C : s.P; if (!o) continue;
          const v = iv(s.k); if (!(v > 0)) continue;
          const sh = M.black(F + dF, s.k, T2, v, isCall) - M.black(F, s.k, T, v, isCall);
          if (o.fair > 0) o.fair = Math.max(0.1, o.fair + sh);
          if (o.eb >= 0 && o.ea > 0) { o.eb = Math.max(0, o.eb + sh); o.ea = Math.max(o.eb + 0.1, o.ea + sh); }
          o.nsh = sh; o.delta = NaN;   // 官方 Delta 是收盤時的，夜盤大漲跌後改用模型 Delta
        }
        night = { ...ns, dF, F0: F }; F += dF; n = n2; T = T2;
      }
    }
    const hvA = ind.hv20[L] * Math.sqrt(252), hv60A = ind.hvAt(L, 60) * Math.sqrt(252), pkA = ind.parkVol(L, 20) * Math.sqrt(252);
    const wS = Math.min(1, 20 / n), hvUse = hv60A > 0 ? wS * hvA + (1 - wS) * hv60A : hvA;
    // 波動率＝ATM IV 75% ＋ 校正後 HV 25%，並限制在 IV 的 0.9～1.15 倍之間（IV 是市場對未來波動的共識，通常比歷史波動更準；HV 只用來微調）。
    // 不採用 Parkinson 高低價波動：只含日盤高低、不含夜盤跳空，回測低估實際波動約 1.8 倍。
    // HV 乘上「歷史預估誤差校正係數」cal.c（過去一年 HV 對實際 n 日波動的 RMS 誤差）。
    const cal = hvCalib(Math.min(20, Math.max(1, Math.round(n))));
    const hvCal = hvUse * cal.c;
    const IVW = 0.75, IV_LO = 0.9, IV_HI = 1.15;
    let sigA = sm.atm > 0 ? (hvCal > 0 ? IVW * sm.atm + (1 - IVW) * hvCal : sm.atm) : hvCal;
    if (sm.atm > 0) sigA = Math.min(IV_HI * sm.atm, Math.max(IV_LO * sm.atm, sigA));
    const dist = M.buildDistribution({ F, n, sigD: sigA / Math.sqrt(252), score: S.ts.score, ind });
    const sigK = k => { const v = sm.at(k); return v > 0 ? v : (sm.atm > 0 ? sm.atm : sigA); };
    const mkt = M.marketDist(F, T, sm, dist.S, sigA);   // 市場隱含分布（含波動率微笑 skew 修正）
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
    // 權利金貼近市場：委買、委賣都有且價差合理 → 用中價；否則用結算價；都沒有才用模型估價。
    // 賣方實際只賣得到委買價、買方要付委賣價，所以勝率／期望值依買賣方向分別計算。
    // 自己的報價缺邊或過寬時，先用買賣權平價（同履約價另一邊的報價）校正出合理委買／委賣（M.fairQuotes）
    const okE = o => o && o.eb >= 0 && o.ea > 0 && isFinite(o.ea);
    const prem = (o, k, isCall) => o && o.fair > 0 ? o.fair : (o && o.settle > 0) ? o.settle : M.black(F, k, T, sigK(k), isCall);
    const pSrc = o => o && o.fair > 0 ? o.fsrc : (o && o.settle > 0) ? 'settle' : 'model';
    const sellPx = (o, ref) => okE(o) ? o.eb : night ? ref : (o && o.bid > 0 && o.bid < ref && o.bid >= 0.6 * ref) ? o.bid : ref;
    const buyPx = (o, ref) => okE(o) ? o.ea : night ? ref : (o && o.ask > ref && o.ask <= 1.6 * ref) ? o.ask : ref;
    const bDelta = (k, isCall) => { const v = sigK(k) * Math.sqrt(T); const d1 = (Math.log(F / k) + v * v / 2) / v; return isCall ? M.N(d1) : M.N(d1) - 1; };
    for (const s of strikes) {
      if (s.C) { s.C.mDelta = bDelta(s.k, true); if (!isFinite(s.C.delta)) { s.C.delta = s.C.mDelta; s.C.dEst = true; } }
      if (s.P) { s.P.mDelta = bDelta(s.k, false); if (!isFinite(s.P.delta)) { s.P.delta = s.P.mDelta; s.P.dEst = true; } }
    }
    const rows = strikes.map(s => {
      const k = s.k, cp = prem(s.C, k, true), pp = prem(s.P, k, false);
      const cs = sellPx(s.C, cp), ps = sellPx(s.P, pp), cb = buyPx(s.C, cp), pb = buyPx(s.P, pp);
      return {
        k, s, cp, pp, cs, ps, cb, pb, cSrc: pSrc(s.C), pSrc: pSrc(s.P),
        scW: def === 'otm' ? dist.below(k) : dist.below(k + cs), spW: def === 'otm' ? dist.above(k) : dist.above(k - ps),
        scM: def === 'otm' ? mkt.below(k) : mkt.below(k + cs), spM: def === 'otm' ? mkt.above(k) : mkt.above(k - ps),
        bcW: dist.above(k + cb), bpW: dist.below(k - pb), bcM: mkt.above(k + cb), bpM: mkt.below(k - pb),
        scEV: cs - dist.eCall(k), spEV: ps - dist.ePut(k), otmC: dist.below(k), otmP: dist.above(k)
      };
    });
    const minPrem = 1;
    const pick = (cands, premKey, evKey) => {
      if (!cands.length) return { r: null, evOk: false };
      const atTarget = cands.slice().sort((a, b) => b[premKey] - a[premKey])[0];
      const pos = cands.filter(r => r[evKey] >= 0).sort((a, b) => b[premKey] - a[premKey]);
      if (pos.length && pos[0][premKey] >= 0.25 * atTarget[premKey]) return { r: pos[0], evOk: true };
      return { r: atTarget, evOk: false };
    };
    const spP = pick(rows.filter(r => r.k < F && r.ps >= minPrem && r.spW >= target), 'ps', 'spEV');
    const scP = pick(rows.filter(r => r.k > F && r.cs >= minPrem && r.scW >= target), 'cs', 'scEV');
    const spC = spP.r, scC = scP.r;
    let ic = null;
    if (spC && scC) {
      const credit = spC.ps + scC.cs;
      const win = def === 'otm' ? dist.between(spC.k, scC.k) : dist.between(spC.k - credit, scC.k + credit);
      ic = { put: spC, call: scC, credit, win, ev: credit - dist.ePut(spC.k) - dist.eCall(scC.k) };
    }
    const last = bars[L].c;
    const res = S.sw.hi.filter(x => x.p > last).sort((a, b) => a.p - b.p).slice(0, 2);
    const sup = S.sw.lo.filter(x => x.p < last).sort((a, b) => b.p - a.p).slice(0, 2);
    const basisAdj = (night ? F - night.dF : F) - bars[L].c;   // 選定契約遠期價 − 近月期貨價（夜盤調整前，兩者同為日盤收盤）
    // 保證金價外值用的標的指數價格：本機即時模式用盤中加權指數，否則用最新收盤
    const idxPx = (live && S.live && S.live.spot) ? S.live.spot.c : (S.ch.taiex && S.ch.taiex.date === S.opts.dataDate && S.ch.taiex.c) || F;   // 證交所已公布今天收盤、選擇權仍是前一天時，不混用
    return { c, n, T, F, night, live, strikes, sigK, idxPx, sm, hvA, hv60A, pkA, sigA, cal, hvUse, hvCal, dist, rows, callWall, putWall, maxPain, def, target, spC, scC, spEVok: spP.evOk, scEVok: scP.evOk, ic, res, sup, basisAdj, dataDate, mkt };
  }

  function render() {
    if (!S.bars) return;
    S.R = compute();
    renderQuote(); renderLiveBar(); renderOverview(); renderChain(); renderStrat(); renderLotto(); renderHedge(); if (S.hz === 'roll') renderRoll(); renderTech(); renderChip(); renderMethod();
    drawActive(); requestAnimationFrame(() => requestAnimationFrame(drawActive));
    updateURL();
  }
  // 網址同步目前的到期日與分頁，方便加入書籤／分享
  function updateURL() {
    if (!S.R || !history.replaceState) return;
    const qs = new URLSearchParams(location.search); qs.set('d', S.R.c.expiry); qs.set('tab', S.tab);
    history.replaceState(null, '', location.pathname + '?' + qs.toString());
  }
  // Canvas 只能在可見分頁繪製
  function drawActive() {
    const R = S.R; if (!R) return;
    if (S.tab === 'tech') {
      const d = R.dist, adj = R.basisAdj, levels = [];
      R.res.forEach((x, i) => levels.push({ p: x.p, label: '壓力' + (i + 1), color: '#f6838f' }));
      R.sup.forEach((x, i) => levels.push({ p: x.p, label: '支撐' + (i + 1), color: '#4fc98d' }));
      Charts.drawMain($('chartMain'), S.bars, S.ind, { levels, extend: Math.min(Math.max(R.n, 3), 25),
        band: { lo: d.quant(0.1587) - adj, hi: d.quant(0.8413) - adj, lo2: d.quant(0.0228) - adj, hi2: d.quant(0.9772) - adj, label: R.c.expiry.slice(5) + ' 1σ/2σ' } });
      Charts.drawInd($('chartInd'), S.bars, S.ind, S.indMode);
    }
    if (S.tab === 'chip') {
      const lo = R.F - 3.2 * R.dist.s * R.F, hi = R.F + 3.2 * R.dist.s * R.F;
      Charts.drawOI($('chartOI'), R.c.strikes.filter(s => s.k >= lo && s.k <= hi), R.F, {
        maxPain: R.maxPain, callWall: R.callWall && R.callWall.k, callWallOI: R.callWall && R.callWall.C.oi, putWall: R.putWall && R.putWall.k, putWallOI: R.putWall && R.putWall.P.oi });
    }
    if (S.tab === 'strat') renderRank();
    if (S.tab === 'strat') Charts.drawDist($('chartDist'), R.dist, R.mkt, { sp: R.spC && R.spC.k, sc: R.scC && R.scC.k });
    if (S.tab === 'chain') { const a = document.querySelector('#chain tr.atm'), w = document.querySelector('.table-wrap'); if (a && !S.scrolled) { w.scrollTop = a.offsetTop - w.clientHeight / 2; S.scrolled = true; } }
  }
  function setTab(t) {
    S.tab = t;
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === t));
    try { localStorage.setItem('txoTab', t); } catch (_) { }
    if (innerWidth < 760) window.scrollTo({ top: document.querySelector('.expbar').offsetTop, behavior: 'instant' });
    drawActive(); updateURL();
  }
  document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  // 跳到某張卡：先切分頁，再捲到該卡（data-jump＝卡片 id；網址 ?go=bt 也可直接開回測）
  const jumpTo = id => { const el = $(id); if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' })); };
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-goto]'); if (g) setTab(g.dataset.goto);
    const j = e.target.closest('[data-jump]'); if (j) jumpTo(j.dataset.jump);
  });
  { const go = new URLSearchParams(location.search).get('go'), map = { bt: 'btCard', risk: 'builder', rank: 'rank' }; if (map[go]) { setTab('strat'); let n = 0; const tick = setInterval(() => { if ((S.R && Hist.ready() && $('btHOut').querySelector('.bstats')) || ++n > 30) { clearInterval(tick); setTimeout(() => $(map[go]).scrollIntoView({ block: 'start', behavior: 'instant' }), 150); } }, 300); } }

  function scoreLabel(s) {
    if (s >= 0.45) return { t: '強勢偏多', c: 'bull' }; if (s >= 0.15) return { t: '偏多', c: 'bull' };
    if (s > -0.15) return { t: '中性盤整', c: 'neu' }; if (s > -0.45) return { t: '偏空', c: 'bear' }; return { t: '強勢偏空', c: 'bear' };
  }

  // ---------- 報價 ----------
  // 報價區：主數字為「加權指數」（TXO 結算標的）；台指期為輔助。本機版盤中會以期交所 MIS 即時報價覆蓋
  function renderQuote() {
    const b = S.bars, L = b.length - 1, q = b[L], tx = S.ch.taiex, lv = S.live; let ns = null;
    const closes = b.slice(-40).map(x => x.c);
    const ix = lv && lv.spot ? lv.spot : tx ? { c: tx.c, chg: tx.chg, pct: tx.pct, o: tx.o, h: tx.h, l: tx.l } : null;
    const fu = lv && lv.fut ? lv.fut : { c: q.c, chg: q.chg, pct: q.chgPct, name: 'TX' + q.month };
    const same = (lv && lv.spot) || !tx || tx.date === q.date;   // 收盤後證交所先公布、期交所還沒：指數是今天、期貨仍是前一天
    const arrow = v => v > 0 ? '▲' : v < 0 ? '▼' : '';
    const stamp = lv && lv.spot ? `<span class="qtag live">● 盤中即時 ${lv.time}</span>` : `<span class="qtag">收盤 ${(tx ? tx.date : q.date).slice(5).replace('-', '/')}</span>`;
    $('quote').innerHTML = `
      <div><div class="qname"><b>加權指數</b>TXO 結算標的 ${stamp}</div>
        <div class="qp ${cls(ix ? ix.chg : 0)}">${ix ? f0(ix.c, 2) : '-'}</div>
        <div class="qc ${cls(ix ? ix.chg : 0)}">${ix ? `${arrow(ix.chg)} ${f0(Math.abs(ix.chg), 2)}　${sgnTxt(ix.pct, 2)}%` : ''}</div></div>
      <div class="qstats">
        <div class="kv">開<b>${ix && ix.o ? f0(ix.o, 2) : '-'}</b></div><div class="kv">高<b class="up">${ix && ix.h ? f0(ix.h, 2) : '-'}</b></div><div class="kv">低<b class="down">${ix && ix.l ? f0(ix.l, 2) : '-'}</b></div>
        <div class="kv">台指期 ${fu.name}${lv && !lv.spot ? ' 夜盤 ' + lv.time : ''}${!lv && !same ? ' ' + q.date.slice(5).replace('-', '/') : ''}<b class="${cls(fu.chg)}">${f0(fu.c)}</b></div><div class="kv">期貨漲跌<b class="${cls(fu.chg)}">${sgnTxt(fu.chg)}（${sgnTxt(fu.pct, 2)}%）</b></div><div class="kv">基差<b>${ix && !(lv && !lv.spot) && same ? sgnTxt(fu.c - ix.c) : '-'}</b></div>
        ${!lv && !same ? `<div class="kv ns" style="grid-column:1/-1">加權指數已是 ${tx.date.slice(5).replace('-', '/')} 收盤；台指期與選擇權仍是 ${q.date.slice(5).replace('-', '/')} 資料，期交所約 15:00 後公布今天的收盤</div>` : ''}
        <div class="kv">期貨量<b>${f0(lv && lv.fut ? lv.fut.v : q.v)}</b></div><div class="kv">期貨未平倉<b>${f0(q.oi)}</b></div><div class="kv">期貨結算<b>${f0(q.st)}</b></div>
        ${!lv && (ns = nightSession()) && !ns.idx ? `<div class="kv ns">夜盤 ${ns.date.slice(5).replace('-', '/')} 05:00<b class="${cls(ns.chg)}">${f0(ns.c)}（${sgnTxt(ns.chg)}、${sgnTxt(ns.pct, 2)}%）</b></div>` : ''}
      </div>
      <div>${Charts.sparkline(closes, q.c >= closes[0])}<div class="muted" style="text-align:right">近月期 40 日</div></div>
      <div class="qnote">${lv ? (lv.spot ? '' : '夜盤沒有加權指數現貨，主數字為最近收盤；台指期為夜盤即時。') + '即時報價來自期交所行情資訊網（本機版個人使用）。勝率是否即時以上方狀態列為準；技術面與籌碼為收盤資料。' : '收盤資料（證交所、期交所每日官方收盤），網站於收盤後當天約 16:45～21:00 更新（GitHub 排程可能延遲），隔天早上再補抓一次；非盤中即時。電腦本機版（start.bat）才有盤中即時報價。'}</div>`;
  }

  // ---------- 本機版盤中即時報價（期交所 MIS，經本機 server.ps1；雲端版無此 API 時自動停用） ----------
  const twNow = () => new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);
  // 契約是否已停止交易（到期日 13:30 後）
  const twMin = () => { const t = twNow(); return t.getHours() * 60 + t.getMinutes(); };
  const settled = exp => { const d = M.fmtDate(twNow()); return exp < d || (exp === d && twMin() >= 810); };
  // 以「現在」起算，還有幾個交易日（到期日當天為 0）；與計算用天數（自資料日收盤起算）分開
  const daysLeft = exp => { const t = twNow(), d = M.fmtDate(t); return M.tradingDaysBetween(d, exp) + (d < exp && M.isTradingDay(t) && twMin() < 825 ? 1 : 0); };   // 今天日盤收盤前，今天也算一天
  const leftTxt = exp => daysLeft(exp) === 0 ? '今天到期' : `現在剩 ${daysLeft(exp)} 個交易日`;
  const remTxt = R => R.night && R.night.idx ? `以 ${R.night.date.slice(5).replace('-', '/')} 加權指數收盤估算（剩 ${nTxt(R.n)} 個交易日）` : R.live ? `距結算 ${nTxt(R.n)} 個交易日` : `以 ${R.dataDate.slice(5).replace('-', '/')} 收盤計算（當時剩 ${nTxt(R.n)} 個交易日），${leftTxt(R.c.expiry)}`;
  // 頁面開著跨過結算時間或換日時，自動移除已結算契約並更新剩餘天數
  function pruneSettled() {
    if (!S.opts || !S.opts.all) return;
    const list = S.opts.all.filter(c => !settled(c.expiry)), day = M.fmtDate(twNow()) + (twMin() >= 825);
    if ((list.length === S.opts.list.length && S.day === day) || !list.length) return;
    S.day = day; S.opts.list = list;
    if (!list.some(c => c.code === S.code)) { const old = S.code; S.code = list[0].code; S.liveStr = null; S.liveMap = {}; setNote(`${old} 已結算，已切換到 ${list[0].expiry.slice(5).replace('-', '/')} ${list[0].code}。`, true); }
    renderChips(); render();
  }
  setInterval(pruneSettled, 30000);
  const hms = t => { t = String(t || '').padStart(6, '0'); return t.slice(0, 2) + ':' + t.slice(2, 4) + ':' + t.slice(4, 6); };
  // 目前是否為 TXO 交易時段：一般 08:45–13:45；盤後 15:00–次日 05:00
  function inSession() {
    const t = twNow(), d = new Date(t.getFullYear(), t.getMonth(), t.getDate()), m = t.getHours() * 60 + t.getMinutes();
    const y = new Date(d); y.setDate(y.getDate() - 1);
    if (M.isTradingDay(d) && m >= 525 && m <= 825) return 'day';
    if ((M.isTradingDay(d) && m >= 900) || (m < 300 && M.isTradingDay(y))) return 'night';
    return null;
  }
  // 盤中剩餘交易日：今天剩餘比例（至結算平均時段中點 13:15）＋ 今天之後到到期日的交易日數
  function liveDays(expiry) {
    const t = twNow(), d = new Date(t.getFullYear(), t.getMonth(), t.getDate()), m = t.getHours() * 60 + t.getMinutes(), today = M.fmtDate(d);
    const f = M.isTradingDay(d) ? M.clamp((795 - Math.max(m, 525)) / (795 - 525), 0, 1) : 0;
    const n = expiry === today ? f : f + M.tradingDaysBetween(today, expiry);
    return Math.max(0.02, n);
  }
  // 即時報價有效條件：同契約、同時段、期貨報價未過時、90 秒內抓到，否則一律回到收盤資料
  function liveActive(c) { const L = (S.liveMap || {})[c.code]; return !!(S.liveMode && S.live && L && L.code === c.code && L.ok && L.sess === inSession() && Date.now() - L.at < 90000); }
  // 期貨最近成交時間距現在的秒數（只比時分秒，夜盤跨午夜適用；日期須為今天或昨天）
  function quoteAge(x) {
    const t = twNow(), d = M.fmtDate(t).replace(/-/g, ''), y = new Date(t); y.setDate(y.getDate() - 1);
    if (!x || x.Status === 'TC' || !/^\d{6}$/.test(x.CTime || '') || ![d, M.fmtDate(y).replace(/-/g, '')].includes(x.CDate)) return Infinity;
    const s = +x.CTime.slice(0, 2) * 3600 + +x.CTime.slice(2, 4) * 60 + +x.CTime.slice(4), now = t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds();
    const age = (now - s + 86400) % 86400; return age > 86340 ? 0 : age;   // 容許本機時鐘慢 1 分鐘
  }

  // 由即時報價建立履約價表：權利金＝委買委賣中價（價差合理時），否則最新成交價；無報價者沿用昨日結算價並標記
  function buildLiveStrikes(c, list) {
    const q = new Map();
    for (const x of list) {
      const m = /^[A-Z0-9]{3}(\d+)([A-X])\d-[ON]$/.exec(x.SymbolID || ''); if (!m) continue;
      const k = +m[1], cp = m[2] <= 'L' ? 'C' : 'P', bid = M.num(x.CBestBidPrice), ask = M.num(x.CBestAskPrice), last = M.num(x.CLastPrice);
      let px = NaN;
      // 只採用雙邊報價的中價：最新成交價可能是數小時前（指數已變動），會扭曲波動率微笑
      if (bid > 0 && ask >= bid) { const mid = (bid + ask) / 2; if (mid >= 1 && ask - bid <= Math.max(3, 0.25 * mid)) px = mid; }
      q.set(k + cp, { px, bid, ask, bsz: M.num(x.CBestBidSize), asz: M.num(x.CBestAskSize), vol: M.num(x.CTotalVolume) || 0, t: x.CTime });
    }
    let nLive = 0, tMax = '';
    const strikes = c.strikes.map(s => {
      const o = { k: s.k };
      for (const cp of ['C', 'P']) {
        if (!s[cp]) continue;
        const lq = q.get(s.k + cp), useLive = lq && lq.px > 0;
        if (useLive) { nLive++; if ((lq.t || '') > tMax) tMax = lq.t; }
        // 無可用即時報價時不混用昨日結算價（新舊價格混用會破壞買賣權平價），改由即時波動率微笑以模型估價
        o[cp] = Object.assign({}, s[cp], { settle: useLive ? lq.px : NaN, live: useLive, bid: lq ? lq.bid : NaN, ask: lq ? lq.ask : NaN, bidSz: lq ? lq.bsz : NaN, askSz: lq ? lq.asz : NaN, vol: lq ? lq.vol : s[cp].vol, delta: NaN });
      }
      return o;
    });
    return { code: c.code, strikes, nLive, ok: nLive >= 20, time: tMax ? hms(tMax) : '' };
  }
  async function pollLive() {
    if (S.source !== '即時') return;
    const sess = inSession(); S.sess = sess; S.liveErr = '';
    try {
      if (!sess) throw new Error('');
      const j = await (await fetch('api/live?s=' + sess, { cache: 'no-store' })).json();
      const list = (j.RtData && j.RtData.QuoteList) || [], n = v => M.num(v);
      const fu = list.filter(x => /-[FM]$/.test(x.SymbolID) && n(x.CLastPrice) > 0)[0], sp = sess === 'day' ? list.find(x => x.SymbolID === 'TXF-S') : null;
      const age = quoteAge(fu);
      if (age > 300) throw new Error(isFinite(age) ? `期貨報價已 ${Math.round(age / 60)} 分鐘未更新` : '未取得有效的即時報價');
      S.live = {
        sess, time: hms(fu.CTime),
        spot: sp && n(sp.CLastPrice) > 0 ? { c: n(sp.CLastPrice), chg: n(sp.CDiff), pct: n(sp.CDiffRate), o: n(sp.COpenPrice), h: n(sp.CHighPrice), l: n(sp.CLowPrice) } : null,   // 夜盤沒有現貨指數
        fut: { c: n(fu.CLastPrice), chg: n(fu.CDiff), pct: n(fu.CDiffRate), v: n(fu.CTotalVolume), name: fu.DispCName }
      };
      if (S.liveMode) {
        // 除了選定的到期日，轉倉頁用到的兩個到期日也要抓即時報價，才不會一邊即時、一邊昨收
        const codes = [...new Set([S.code, ...(S.tab === 'hedge' && S.hz === 'roll' && S.rollCodes ? S.rollCodes : [])])], map = {};
        for (const code of codes) {
          const c = S.opts.list.find(x => x.code === code); if (!c) continue;
          try {
            const oj = await (await fetch(`api/liveopt?c=${encodeURIComponent(c.code)}&s=${sess}`, { cache: 'no-store' })).json();
            const ol = (oj.RtData && oj.RtData.QuoteList) || [];
            if (!ol.length) { if (code === S.code) throw new Error('未取得選擇權即時報價'); continue; }
            map[code] = Object.assign(buildLiveStrikes(c, ol), { sess, at: Date.now(), time: S.live.time });
          } catch (e) { if (code === S.code) throw e; }
        }
        S.liveMap = map; S.liveStr = map[S.code] || null;
      }
    } catch (e) { S.live = null; S.liveStr = null; S.liveMap = {}; S.liveErr = sess ? (e.message || '連線失敗') : ''; }   // 失敗或過時：清除即時資料，回到收盤
    if (S.R && (S.liveMode || S.R.live)) render(); else { renderQuote(); renderLiveBar(); }
    updateLiveBtn();
  }
  function updateLiveBtn() {
    const b = $('btnLive'); if (!b) return;
    b.hidden = S.source !== '即時';
    b.classList.toggle('on', !!S.liveMode);
    b.title = S.liveMode ? '盤中即時重算：開（點擊改用收盤資料）' : '盤中即時重算：關（點擊開啟）';
  }
  setInterval(() => { if (!document.hidden) pollLive(); }, 20000);
  function renderLiveBar() {
    const R = S.R, el = $('liveBar'); if (!el) return;
    if (R && R.live) el.innerHTML = `⚡ <b>${S.liveStr.sess === 'night' ? '夜盤' : '日盤'}即時重算</b>・期貨報價時間 ${S.liveStr.time || '-'}・${S.liveStr.nLive} 檔權利金採即時委買賣中價（表中綠點）・距結算剩 <b>${nTxt(R.n)}</b> 個交易日・技術面與籌碼以 ${S.opts.dataDate.slice(5).replace('-', '/')} 收盤為準・每 20 秒更新`;
    else if (S.source === '即時' && S.liveMode && !S.sess) el.innerHTML = `目前非交易時段，顯示 ${S.opts.dataDate.slice(5).replace('-', '/')} 收盤資料（開盤後自動切換即時重算）。${R ? remTxt(R) : ""}`;
    else if (S.source === '即時' && S.liveMode && S.liveStr && !S.liveStr.ok) el.innerHTML = '此契約目前即時報價不足，暫以收盤資料計算';
    else if (S.source === '即時' && S.liveMode && S.liveErr) el.innerHTML = `⚠ 即時報價無法使用（${S.liveErr}），改用收盤資料。${R ? remTxt(R) : ''}`;
    else el.innerHTML = R ? `勝率${remTxt(R)}` : '';
    if (R && !R.live && R.night && R.night.idx) el.innerHTML = `<div class="nightadj">📉 <b>已依今天收盤估價</b>：${R.night.date.slice(5).replace('-', '/')} 加權指數收盤${R.night.dF >= 0 ? '漲' : '跌'} <b class="${cls(R.night.dF)}">${f0(Math.abs(R.night.dF))} 點</b>，台指期估約 ${f0(R.night.c)}（以前一日基差推算）。期交所還沒公布今天的選擇權收盤，權利金與勝率先用各履約價隱含波動率重新估價、並扣掉一天時間價值；公布後（約 15:00～16:45）自動改用實際收盤。<button class="link" id="nightOff">改看 ${S.opts.dataDate.slice(5).replace('-', '/')} 收盤原價</button></div><div>` + el.innerHTML + '</div>';
    else if (R && !R.live && R.night) el.innerHTML = `<div class="nightadj">🌙 <b>已依夜盤調整</b>：${R.night.date.slice(5).replace('-', '/')} 05:00 台指期 ${f0(R.night.c)}，比日盤收盤${R.night.dF >= 0 ? '漲' : '跌'} <b class="${cls(R.night.dF)}">${f0(Math.abs(R.night.dF))} 點</b>。權利金、勝率已用各履約價收盤隱含波動率重新估價到夜盤價位（開盤實際報價仍可能不同，波動率也可能變）。<button class="link" id="nightOff">改看收盤原價</button></div><div>` + el.innerHTML + '</div>';
    else if (R && !R.live && S.nightOff && nightSession()) el.innerHTML = `<div>顯示 ${S.opts.dataDate.slice(5).replace('-', '/')} 日盤收盤原價（未調整）。<button class="link" id="nightOn">${nightSession().idx ? '依今天收盤估價' : '依夜盤調整'}</button></div><div>` + el.innerHTML + '</div>';
  }
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('#nightOff, #nightOn'); if (!t) return; S.nightOff = t.id === 'nightOff'; S.R = null; render(); });
  // 期交所公布的最新「盤後（夜盤）」結果：晚於最近一般時段的近月台指期
  function nightSession() {
    const b = S.bars, q = b[b.length - 1];
    // 來源一：OpenAPI 期貨日報（晚間公布）；來源二：期交所下載頁的盤後列（夜盤 05:00 結束後即有，較早）
    const cand = (S.raw.futDay || []).filter(r => r.TradingSession === '盤後' && String(r['ContractMonth(Week)']).trim() === q.month)
      .map(r => ({ date: M.ymd(r.Date), c: M.num(r.Last), chg: M.num(r.Change), pct: M.num(String(r['%']).replace('%', '')) }));
    for (const line of String(S.raw.futNight || '').split('\n')) {
      const f = line.split(',');
      if (f.length > 8 && f[2].trim() === q.month) cand.push({ date: M.ymd(f[0]), c: M.num(f[6]), chg: M.num(f[7]), pct: M.num(String(f[8]).replace('%', '')) });
    }
    const td = M.fmtDate(twNow());   // 夜盤結果只在該日日盤收盤前有意義
    const ok = cand.filter(x => x.date > q.date && x.c > 0 && (x.date > td || (x.date === td && twMin() < 825))).sort((a, b) => b.date.localeCompare(a.date));
    if (ok[0]) return ok[0];
    // 證交所已公布今天收盤、期交所還沒：以加權指數今天的漲跌點數＋前一日基差推估台指期（期交所公布後自動改用實際資料）
    const tx = S.ch.taiex;
    if (tx && tx.date > q.date && M.tradingDaysBetween(q.date, tx.date) === 1 && isFinite(tx.chg)) return { date: tx.date, c: Math.round(q.c + tx.chg), chg: tx.chg, pct: tx.pct, idx: true };
    return null;
  }

  // 加權指數參考值：證交所收盤（與期貨同日時）；否則以近月期貨扣除選定契約基差近似
  function indexRef(R) {
    const b = S.bars, q = b[b.length - 1], spot = S.ch.spot.length ? S.ch.spot[S.ch.spot.length - 1] : null;
    if (spot && spot.date === q.date) return { now: spot.c, basis: q.c - spot.c, label: '加權', exact: true, date: spot.date };
    return { now: q.c + R.basisAdj, basis: -R.basisAdj, label: '指數≈', exact: false, date: q.date };
  }

  // ---------- 總覽 ----------
  // ---------- 歷史 IV 與賣方策略回測（hist.js） ----------
  const closesMap = () => { const m = new Map(); for (const b of S.bars || []) m.set(+String(b.date).replace(/-/g, ''), b.ac || b.c); return m; };
  const ivStatsNow = R => Hist.ready() ? Hist.ivStats(R.n, closesMap()) : null;
  // 簡易折線圖：series = [{ v: [...], col, w }]，xs 為日期（yyyymmdd）
  function lineSvg(xs, series, opt = {}) {
    const W = 360, H = opt.h || 150, pl = 34, pr = 8, pt = 10, pb = 20, all = series.flatMap(s => s.v).filter(isFinite);
    if (!all.length) return '';
    let lo = Math.min(...all, opt.zero ? 0 : Infinity), hi = Math.max(...all, opt.zero ? 0 : -Infinity); if (hi === lo) hi = lo + 1;
    const X = i => pl + i / Math.max(1, xs.length - 1) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
    let s = '';
    for (let g = 0; g <= 3; g++) { const v = lo + (hi - lo) * g / 3, y = Y(v); s += `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="1"/><text x="${pl - 4}" y="${(y + 3).toFixed(1)}" fill="var(--muted)" font-size="10" text-anchor="end">${opt.fmt ? opt.fmt(v) : v.toFixed(0)}</text>`; }
    if (opt.zero && lo < 0 && hi > 0) s += `<line x1="${pl}" y1="${Y(0).toFixed(1)}" x2="${W - pr}" y2="${Y(0).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="3 3"/>`;
    for (const sr of series) {
      let d = '', pen = false; sr.v.forEach((v, i) => { if (!isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; });
      s += `<path d="${d}" fill="none" stroke="${sr.col}" stroke-width="${sr.w || 2}" stroke-linejoin="round"/>`;
    }
    const lab = i => { const t = String(xs[i]); return t.slice(4, 6) + '/' + t.slice(6, 8); };
    [0, Math.floor((xs.length - 1) / 2), xs.length - 1].forEach((i, j) => { s += `<text x="${X(i).toFixed(1)}" y="${H - 5}" fill="var(--muted)" font-size="10" text-anchor="${['start', 'middle', 'end'][j]}">${String(xs[i]).slice(2, 4)}/${lab(i)}</text>`; });
    return `<svg viewBox="0 0 ${W} ${H}" class="lsvg" role="img" aria-label="${opt.label || '折線圖'}">${s}</svg>`;
  }
  function renderIvHist(R) {
    const el = $('ivHist'); if (!el) return;
    if (!Hist.ready()) { el.innerHTML = location.protocol.startsWith('http') ? '<p class="muted">歷史 IV 載入中…</p>' : '<p class="muted">歷史 IV 需用雲端網址或 start.bat 開啟。</p>'; return; }
    const st = ivStatsNow(R); if (!st) { el.innerHTML = '<p class="muted">歷史 IV 資料不足。</p>'; return; }
    const p = st.pctile, tag = p >= 0.8 ? ['偏高', 'up', '權利金相對貴，對賣方有利；但 IV 高通常代表市場預期有大波動或事件，部位要更小'] : p <= 0.2 ? ['偏低', 'down', '權利金相對便宜，賣方收到的保護較少，要更謹慎；買方相對划算'] : ['中間', '', '權利金貴賤大致正常'];
    el.innerHTML = `<h4 class="subh">現在的權利金跟過去一年比貴不貴？<small class="muted">（IV 百分位，天期 ${st.n} 個交易日）</small></h4>
      <div class="bstats">
        <div class="bst"><div class="t">IV 百分位</div><div class="v ${tag[1]}">${pct(p, 0)}</div><div class="d">過去一年有 ${pct(p, 0)} 的日子 IV 比現在低（${tag[0]}）</div></div>
        <div class="bst"><div class="t">目前 IV（${Hist.ds(st.curDate).slice(5).replace('-', '/')}）</div><div class="v">${pct(st.cur, 1)}</div><div class="d">一年區間 ${pct(st.lo, 0)}～${pct(st.hi, 0)}，中位數 ${pct(st.med, 0)}</div></div>
        <div class="bst"><div class="t">IV 高於事後實際波動</div><div class="v">${isFinite(st.over) ? pct(st.over, 0) : '—'}</div><div class="d">${isFinite(st.ratio) ? `實際波動平均是 IV 的 ${st.ratio.toFixed(2)} 倍（${st.npairs} 個樣本）` : '樣本不足'}</div></div>
      </div>
      <p class="note" style="padding:0;margin:6px 0">${tag[2]}。${p >= 0.7 && R.sm.atm > 0 && R.hvA > 0 && R.sm.atm < R.hvA * 0.97 ? `<b>⚠ 但跟最近 20 天的實際波動（${pct(R.hvA, 0)}）比還是偏便宜</b>：最近行情特別劇烈，所以「跟過去一年比偏貴」和「跟最近比偏便宜」兩個說法同時成立，賣方不能只看百分位。` : ''}${isFinite(st.ratio) ? (st.ratio < 0.95 ? '過去一年 IV 多半<b>高估</b>了之後的實際波動，長期對賣方有利（但大跌時賣方會一次賠很多）。' : st.ratio > 1.05 ? '過去一年 IV 多半<b>低估</b>了之後的實際波動，賣方收的權利金不夠補償風險。' : '過去一年 IV 大致準確反映之後的實際波動。') : ''}</p>
      <details class="adv"><summary>看一年走勢圖</summary>${lineSvg(st.ser.map(x => x.d), [{ v: st.ser.map(x => x.iv * 100), col: 'var(--accent)' }, { v: st.rv.map(x => x * 100), col: 'var(--accent2)', w: 1.5 }], { label: 'IV 與事後實際波動', fmt: v => v.toFixed(0) + '%' })}
      <div class="legend"><i class="lg" style="background:var(--accent)"></i>隱含波動率 IV <i class="lg" style="background:var(--accent2)"></i>之後實際發生的波動</div></details>`;
  }
  // 資金曲線：上方累計損益（含不停損對照、每筆賺賠點、最大回落區段），下方回落深度；點／滑過顯示該筆
  function equityChart(r, p) {
    const T = r.trades, n = T.length, M = Hist.MULT, W = 360, H1 = 160, H2 = 56, pl = 38, pr = 8, pt = 10, gap = 18, H = pt + H1 + gap + H2 + 18;
    let cum = 0, hold = 0, peak = 0, pk = -1; const pts = T.map((t, i) => { cum += t.pnl * M; hold += t.holdPnl * M; if (cum > peak) { peak = cum; pk = i; } return { i, t, cum, hold, dd: cum - peak, pk }; });
    // 最大回落區段：從前高到谷底；之後是否回到前高
    let mi = -1, mdd = 0; pts.forEach(q => { if (q.dd < mdd) { mdd = q.dd; mi = q.i; } });
    const from = mi >= 0 ? pts[mi].pk : -1, back = mi >= 0 ? pts.findIndex(q => q.i > mi && q.cum >= (from >= 0 ? pts[from].cum : 0)) : -1;
    let run = 0, maxRun = 0; T.forEach(t => { run = t.pnl < 0 ? run + 1 : 0; maxRun = Math.max(maxRun, run); });
    const highs = pts.filter((q, i) => q.cum > 0 && q.cum === Math.max(...pts.slice(0, i + 1).map(x => x.cum))).length;
    const showHold = p.stop !== 'none', vals = pts.map(q => q.cum).concat(showHold ? pts.map(q => q.hold) : [], [0]);
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) hi = lo + 1; const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const X = i => pl + (n > 1 ? i / (n - 1) : 0.5) * (W - pl - pr), Y = v => pt + (hi - v) / (hi - lo) * H1;
    const y2 = pt + H1 + gap, ddLo = Math.min(-1, mdd), Y2 = v => y2 + v / ddLo * H2;
    const k = v => Math.abs(v) >= 1e4 ? (v / 1e4).toFixed(Math.abs(v) >= 1e5 ? 0 : 1) + '萬' : v.toFixed(0);
    let s = '';
    // 最大回落區段底色
    if (mi >= 0) { const x0 = from >= 0 ? X(from) : pl, x1 = X(mi); s += `<rect x="${x0.toFixed(1)}" y="${pt}" width="${Math.max(2, x1 - x0).toFixed(1)}" height="${H1}" fill="var(--downbg)"/>`; }
    for (let g = 0; g <= 3; g++) { const v = lo + (hi - lo) * g / 3, y = Y(v); s += `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="var(--line)"/><text x="${pl - 4}" y="${(y + 3).toFixed(1)}" fill="var(--muted)" font-size="10" text-anchor="end">${k(v)}</text>`; }
    s += `<line x1="${pl}" y1="${Y(0).toFixed(1)}" x2="${W - pr}" y2="${Y(0).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="3 3"/>`;
    const path = f => pts.map((q, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(f(q)).toFixed(1)).join('');
    if (showHold) s += `<path d="${path(q => q.hold)}" fill="none" stroke="var(--muted)" stroke-width="1.3" stroke-dasharray="4 3"/>`;
    s += `<path d="${path(q => q.cum)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>`;
    // 每筆：賺＝紅點、賠＝綠點，停損出場加框；最慘 3 筆放大
    const worst3 = new Set(T.map((t, i) => [t.pnl, i]).sort((a, b) => a[0] - b[0]).slice(0, 3).filter(x => x[0] < 0).map(x => x[1]));
    pts.forEach((q, i) => { const big = worst3.has(i); s += `<circle cx="${X(i).toFixed(1)}" cy="${Y(q.cum).toFixed(1)}" r="${big ? 4 : 2.3}" fill="${q.t.pnl >= 0 ? 'var(--up)' : 'var(--down)'}" ${q.t.stop ? 'stroke="var(--text)" stroke-width="1"' : ''}/>`; });
    // 下方：回落深度（離前高多遠）
    s += `<text x="${pl - 4}" y="${y2 + 8}" fill="var(--muted)" font-size="10" text-anchor="end">0</text><text x="${pl - 4}" y="${y2 + H2}" fill="var(--muted)" font-size="10" text-anchor="end">${k(ddLo)}</text>`;
    s += `<line x1="${pl}" y1="${y2}" x2="${W - pr}" y2="${y2}" stroke="var(--line)"/>`;
    s += `<path d="M${X(0).toFixed(1)} ${y2}${pts.map((q, i) => 'L' + X(i).toFixed(1) + ' ' + Y2(q.dd).toFixed(1)).join('')}L${X(n - 1).toFixed(1)} ${y2}Z" fill="var(--downbg)" stroke="var(--down)" stroke-width="1.2"/>`;
    s += `<text x="${pl}" y="${y2 - 4}" fill="var(--muted)" font-size="10">回落深度（離前高多遠）</text>`;
    [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i).forEach((i, j, a) => { s += `<text x="${X(i).toFixed(1)}" y="${H - 4}" fill="var(--muted)" font-size="10" text-anchor="${a.length === 1 ? 'middle' : ['start', 'middle', 'end'][j]}">${Hist.ds(T[i].e).slice(2).replace(/-/g, '/')}</text>`; });
    // 觸控區＋游標線
    const bw = (W - pl - pr) / Math.max(1, n - 1);
    s += `<line class="eqcur" x1="0" x2="0" y1="${pt}" y2="${y2 + H2}" stroke="var(--text)" stroke-width="1" opacity="0"/>`;
    pts.forEach((q, i) => { s += `<rect class="eqhit" data-i="${i}" x="${(X(i) - bw / 2).toFixed(1)}" y="${pt}" width="${bw.toFixed(1)}" height="${y2 + H2 - pt}" fill="transparent"/>`; });
    const info = i => { const q = pts[i], t = q.t; return `<b>${Hist.ds(t.e).slice(2).replace(/-/g, '/')} 到期</b>（第 ${i + 1}／${n} 筆）：這筆 <span class="${cls(t.pnl)}">${sgnTxt(t.pnl * M)} 元</span>${t.stop ? '・⛔停損出場' : ''}，累計 <span class="${cls(q.cum)}">${sgnTxt(q.cum)} 元</span>${q.dd < 0 ? `，離前高 <span class="down">${f0(q.dd)} 元</span>` : '，<span class="up">創新高</span>'}`; };
    const ddTxt = mi < 0 ? '整段期間累計損益沒有從高點回落過。' : `最大回落 <b class="down">${f0(mdd)} 元</b>：${from >= 0 ? Hist.ds(T[from].e).slice(2).replace(/-/g, '/') + ' 的高點' : '一開始'}掉到 ${Hist.ds(T[mi].e).slice(2).replace(/-/g, '/')}（連續 ${mi - from} 筆），${back >= 0 ? `之後花了 ${back - mi} 筆才回到前高。` : '<b>到現在還沒回到前高</b>。'}`;
    const sum = `<div class="eqsum"><span>${ddTxt}</span><span>最長連賠 <b>${maxRun}</b> 次・創新高 <b>${highs}</b> 次${showHold ? `・虛線＝不停損（最後 ${sgnTxt(pts[n - 1].hold)} 元）` : ''}</span></div>`;
    const html = `<div class="eqwrap" data-n="${n}"><svg viewBox="0 0 ${W} ${H}" class="lsvg eqsvg" role="img" aria-label="資金曲線與回落">${s}</svg><div class="eqinfo">${info(n - 1)}</div></div>
      <div class="legend"><i class="lg" style="background:var(--accent)"></i>累計${showHold ? ' <i class="lg" style="background:var(--muted)"></i>不停損' : ''} <i class="lg" style="background:var(--up);width:6px;height:6px;border-radius:50%"></i>賺 <i class="lg" style="background:var(--down);width:6px;height:6px;border-radius:50%"></i>賠 <i class="lg" style="background:var(--downbg);height:8px"></i>最大回落</div><div class="legend">大點＝最慘 3 筆${showHold ? '・白框＝停損出場' : ''}</div>${sum}`;
    return { html, info, X: i => X(i), H };
  }
  let eqCur = null;
  // ---------- 正股對沖專區（0050／00631L） ----------
  const HDG_DEF = { '0050': { name: '0050 元大台灣50', beta: 1 }, '00631L': { name: '00631L 元大台灣50正2', beta: 2 } };
  const HDG = Object.assign({ sym: '0050', pos: {}, ratio: 1, floor: 0.05 }, (() => { try { return JSON.parse(localStorage.getItem('hedgeIn')) || {}; } catch (_) { return {}; } })());
  const hdgPos = () => (HDG.pos[HDG.sym] = HDG.pos[HDG.sym] || { shares: '', cost: '', px: '' });   // 兩檔各自記住持股
  const hdgSave = () => { try { localStorage.setItem('hedgeIn', JSON.stringify(HDG)); } catch (_) { } };
  const etfSeries = sym => ((S.raw && S.raw.etf && S.raw.etf[sym]) || []).filter(r => r[1] > 0);
  // β：ETF 日報酬對台指期近月日報酬迴歸（同一天），剔除單日 ±15% 以上（分割等異常）；樣本不足用理論值（0050＝1、正2＝2）
  function etfBeta(sym) {
    const e = etfSeries(sym), fut = closesMap(), xs = [], ys = [];
    for (let i = 1; i < e.length; i++) {
      const a = fut.get(e[i - 1][0]), b = fut.get(e[i][0]); if (!(a > 0 && b > 0)) continue;
      const x = Math.log(b / a), y = Math.log(e[i][1] / e[i - 1][1]); if (Math.abs(x) > 0.15 || Math.abs(y) > 0.15) continue;
      xs.push(x); ys.push(y);
    }
    const n = xs.length; if (n < 20) return { beta: HDG_DEF[sym].beta, n, r2: NaN, est: true };
    const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    return { beta: sxy / sxx, n, r2: sxy * sxy / (sxx * syy), est: false };
  }
  const futMg = (name, key = 'InitialMargin') => { const r = ((S.raw && S.raw.futMargin) || []).find(x => x.Contract === name); return r ? M.num(r[key]) : NaN; };
  function hdgSync() {
    const set = (id, v) => { const e = $(id); if (e && document.activeElement !== e) e.value = v; };
    const ps = hdgPos(); set('hdgShares', ps.shares); set('hdgCost', ps.cost); set('hdgPx', ps.px);
    $('hdgSym').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === HDG.sym));
    $('hdgRatio').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.r === +HDG.ratio));
    $('hdgFloor').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.f === +HDG.floor));
  }
  function renderHedge() {
    const el = $('hdgOut'), R = S.R; if (!el || !R) return;
    hdgSync();
    const ser = etfSeries(HDG.sym), last = ser[ser.length - 1], autoPx = last ? last[1] : NaN, def = HDG_DEF[HDG.sym];
    $('hdgPx').placeholder = isFinite(autoPx) ? String(autoPx) : '請輸入';
    $('hdgSub').textContent = last ? `${Hist.ds(last[0]).slice(5).replace('-', '/')} 收盤 ${autoPx}` : '尚未取得股價，請自行輸入';
    const ps = hdgPos(), px = +ps.px > 0 ? +ps.px : autoPx, sh = +ps.shares;
    if (!(sh > 0) || !(px > 0)) { el.innerHTML = `<div class="card"><p class="muted">👆 先填入<b>持有股數</b>${isFinite(autoPx) ? '' : '和<b>目前股價</b>'}，下面就會算出你的台指曝險和各種保護方式。</p></div>`; return; }
    const V = sh * px, cost = +ps.cost, unreal = cost > 0 ? V - cost : NaN, b = etfBeta(HDG.sym), ratio = +HDG.ratio;
    const E = V * b.beta * ratio;   // 要保護的台指曝險（元／台指漲跌 100%）
    const bars = S.bars, Ff = R.night ? R.night.c : bars[bars.length - 1].c, F = R.F;
    // 情境一律用「結算時的加權指數點位」，漲跌幅相對今天的加權指數 S0（不是選擇權遠期價、也不是期貨價）
    const S0 = (R.night ? (R.night.idx && S.ch.taiex ? S.ch.taiex.c : R.idxPx + R.night.dF) : R.idxPx) || F, perPt = V * b.beta / S0;
    // 期貨：以微台為單位湊口數（大台 200、小台 50、微台 10 元／點）
    const nU = Math.max(0, Math.round(E / (S0 * 10))), tx = Math.floor(nU / 20), mtx = Math.floor((nU - tx * 20) / 5), tmf = nU - tx * 20 - mtx * 5, fUnits = tx * 200 + mtx * 50 + tmf * 10;
    const fMg = tx * futMg('臺股期貨') + mtx * futMg('小型臺指') + tmf * futMg('微型臺指期貨');
    const fMt = tx * futMg('臺股期貨', 'MaintenanceMargin') + mtx * futMg('小型臺指', 'MaintenanceMargin') + tmf * futMg('微型臺指期貨', 'MaintenanceMargin');
    // 放空期貨：台指上漲時期貨帳戶虧損，權益低於維持保證金就會被追繳（股票的獲利在證券戶，不能直接補期貨保證金）
    const fLoss = r => fUnits * Ff * r, fNeed = r => Math.max(fMg, fMt + fLoss(r)), fRoom = fUnits > 0 ? (fMg - fMt) / fUnits : NaN;
    const fTxt = [tx && `大台 ${tx} 口`, mtx && `小台 ${mtx} 口`, tmf && `微台 ${tmf} 口`].filter(Boolean).join('＋') || '不到 1 口微台';
    // 選擇權：TXO 每點 50 元，口數＝曝險 ÷（遠期價 × 50）
    const N = Math.max(1, Math.round(E / (S0 * 50))), COSTP = 1, covO = N * S0 * 50 / (V * b.beta), covF = fUnits * S0 / (V * b.beta), overO = covO > ratio * 1.3;
    const covTxt = (c, ov) => `實際保護約 <b>${pct(c, 0)}</b> 的部位${ov ? '<br><span class="down">⚠ 部位小於 1 口台指選擇權的對沖量（1 口約 ' + wan(S0 * 50) + ' 元台指曝險），買 1 口會過度避險：大跌時多賺、平時保險費也多付；可改用微台期貨精準調整</span>' : ''}`;
    const puts = R.rows.filter(r => r.s.P && r.k < F && r.pb > 0), calls = R.rows.filter(r => r.s.C && r.k > F && r.cs > 0);
    const pick = (arr, tgt) => arr.slice().sort((a, b) => Math.abs(a.k - tgt) - Math.abs(b.k - tgt))[0];
    const p1 = pick(puts, S0 * (1 - HDG.floor));
    const p2 = p1 ? pick(puts.filter(r => r.k < p1.k), p1.k - Math.max(500, Math.round(F * 0.06 / 100) * 100)) : null;
    const cc = p1 ? calls.filter(r => r.k >= F * 1.01).sort((a, b) => Math.abs(a.cs - p1.pb) - Math.abs(b.cs - p1.pb))[0] : null;
    const cPut = p1 ? N * (p1.pb + COSTP) * M.MULT : NaN, cSpr = p1 && p2 ? N * (p1.pb - p2.ps + 2 * COSTP) * M.MULT : NaN, cCol = p1 && cc ? N * (p1.pb - cc.cs + 2 * COSTP) * M.MULT : NaN;
    const colMg = p1 && cc ? marginFor([{ type: 'C', k: cc.k, prem: cc.cs, qty: -N }, { type: 'P', k: p1.k, prem: p1.pb, qty: N }]) : null;
    const etfPL = m => V * b.beta * m;
    const pay = { fut: m => fUnits * (Ff - S0 * (1 + m)), put: m => { const St = S0 * (1 + m); return p1 ? N * M.MULT * Math.max(p1.k - St, 0) - cPut : NaN; },
      spr: m => { const St = S0 * (1 + m); return p1 && p2 ? N * M.MULT * (Math.max(p1.k - St, 0) - Math.max(p2.k - St, 0)) - cSpr : NaN; },
      col: m => { const St = S0 * (1 + m); return p1 && cc ? N * M.MULT * (Math.max(p1.k - St, 0) - Math.max(St - cc.k, 0)) - cCol : NaN; } };
    const ivs = ivStatsNow(R), ivHi = ivs && ivs.pctile >= 0.7, short = R.n < 4;
    const rec = overO && nU >= 1 ? 'fut' : ivHi ? 'spr' : 'put';
    const exp = R.c.expiry.slice(5).replace('-', '/'), days = R.n;
    hdgCtx = { F: S0, Ff, V, etfPL, pay, p1, p2, cc, N, fUnits, fMg, fMt, cost: { put: cPut, spr: cSpr, col: cCol, fut: 0 }, exp };
    const card = (key, title, tag, body) => `<div class="hdgm ${rec === key ? 'fav' : ''}"><div class="hdgt"><h3>${title}</h3>${rec === key ? '<span class="badge up">推薦</span>' : `<span class="muted">${tag}</span>`}</div>${body}</div>`;
    const rowsKV = arr => `<div class="rows">${arr.map(([a, v]) => `<span>${a}</span><span>${v}</span>`).join('')}</div>`;
    const m10 = -0.1;
    // 小跌、大跌兩個情境＋「要跌多少避險才划算」（到期時避險部位的賺賠 > 0 的最小跌幅）
    const two = f => [['跌 5% 時', `不避險 <b class="${cls(etfPL(-0.05))}">${wan(etfPL(-0.05), 1)}</b> → 避險後 <b class="${cls(etfPL(-0.05) + f(-0.05))}">${wan(etfPL(-0.05) + f(-0.05), 1)}</b>`],
      ['跌 20% 時', `不避險 <b class="${cls(etfPL(-0.2))}">${wan(etfPL(-0.2), 1)}</b> → 避險後 <b class="${cls(etfPL(-0.2) + f(-0.2))}">${wan(etfPL(-0.2) + f(-0.2), 1)}</b>`]];
    const beOf = f => { if (f(0) > 0) return 0; for (let m = 0; m >= -0.6; m -= 0.001) if (f(m) > 0) return -m; return NaN; };
    // 滑價：選擇權買在委賣、賣在委買，和中間價的差（半個價差）就是滑價，已算進上面的成本；期貨價差通常只有 1 點
    const hs = (o, b, a2) => o && a2 > b ? (a2 - b) / 2 : 0, slipO = legs => { const pt = legs.reduce((t, l) => t + hs(...l), 0); return ['滑價（已算進成本）', `約 ${f0(N * pt * M.MULT)} 元：買在委賣、賣在委買，和中間價差約 ${f0(pt, 1)} 點。遠月、深價外的選擇權買賣價差大、量少，實際可能要再讓價；可先掛中間價等成交`]; };
    const beRow = (f, cost) => { const b = beOf(f); return ['什麼時候划算', !isFinite(b) ? '<span class="down">保險費比最多能理賠的還多，不建議</span>' : b === 0 ? '下跌時都比不避險好（倒收權利金）' : `台指<b>跌超過 ${pct(b, 1)}</b> 避險才比不避險好；跌得比這少或上漲時，等於多付 ${wan(cost)} 元保險費（像保險的自負額＋保費）`]; };
    const cards = [
      card('put', '① 買 Put（保險）', '最直覺', p1 ? rowsKV([['買進', `<b>${N} 口 ${f0(p1.k)} Put</b>（${exp} 到期）`], ['保險費', `${f0(cPut)} 元（部位的 ${pct(cPut / V, 2)}，每交易日約 ${f0(cPut / Math.max(1, days))} 元）`], ['保護從哪開始', `台指跌破 ${f0(p1.k)}（比今天約 −${pct(1 - p1.k / S0, 1)}）`], ['保護比例', covTxt(covO, overO)], slipO([[p1.s.P, p1.ps, p1.pb]]), beRow(pay.put, cPut), ...two(pay.put)]) + '<p class="note">優點：上漲完全不受限、最多只賠保險費。缺點：每期都要付錢，波動率高時特別貴。</p>' : '<p class="muted">這個到期日找不到合適的 Put 報價。</p>'),
      card('spr', '② Put 價差（便宜的保險）', '省保險費', p1 && p2 ? rowsKV([['組合', `買 ${N} 口 ${f0(p1.k)} Put＋賣 ${N} 口 ${f0(p2.k)} Put`], ['保險費', `${f0(cSpr)} 元（部位的 ${pct(cSpr / V, 2)}，比單買 Put 省 ${pct(1 - cSpr / cPut, 0)}）`], ['保護範圍', `台指 ${f0(p1.k)} ～ ${f0(p2.k)} 之間；跌破 ${f0(p2.k)} 後不再保護`], ['保護比例', covTxt(covO, overO)], slipO([[p1.s.P, p1.ps, p1.pb], [p2.s.P, p2.ps, p2.pb]]), beRow(pay.spr, cSpr), ...two(pay.spr)]) + '<p class="note">優點：便宜，買方價差不需保證金。缺點：只擋中等跌幅，股災級大跌時保護有上限。</p>' : '<p class="muted">這個到期日找不到合適的價差報價。</p>'),
      card('col', '③ 領口（零成本保護）', '用上漲換保險', p1 && cc ? rowsKV([['組合', `買 ${N} 口 ${f0(p1.k)} Put＋賣 ${N} 口 ${f0(cc.k)} Call`], ['淨成本', `${cCol >= 0 ? f0(cCol) + ' 元' : '倒收 ' + f0(-cCol) + ' 元'}（含手續費）`], slipO([[p1.s.P, p1.ps, p1.pb], [cc.s.C, cc.cs, cc.cb]]), ['代價', `台指漲過 ${f0(cc.k)}（比今天約 +${pct(cc.k / S0 - 1, 1)}）以上的獲利被 Call 吃掉`], beRow(pay.col, Math.max(0, cCol)), ...two(pay.col), ['保護比例', covTxt(covO, overO)], ['保證金', colMg ? `賣 Call 約需 ${f0(colMg.init)} 元` : '依期貨商計算']]) + '<p class="note">優點：幾乎不用花錢。缺點：放棄大漲的獲利；賣 Call 要保證金，急漲時可能被追繳。</p>' : '<p class="muted">這個到期日找不到合適的領口報價。</p>'),
      card('fut', '④ 放空台指期（全面鎖住）', '最便宜但上下都鎖', rowsKV([['放空', `<b>${fTxt}</b>（近月台指期約 ${f0(Ff)}）`], ['避險金額', `${wan(fUnits * Ff)} 元（目標 ${wan(E)} 元，實際保護約 ${pct(covF, 0)}）`], ['滑價', `幾乎沒有：近月台指期成交量大，買賣價差通常只有 1 點，進出一次約 ${f0(fUnits * 2)} 元（每點 ${f0(fUnits)} 元）。要注意的是每月轉倉的價差與正逆價差，不是滑價`], ['原始保證金', isFinite(fMg) ? `${f0(fMg)} 元（下單最低要有的錢）` : '依期貨商公告'], ['維持保證金', isFinite(fMt) ? `${f0(fMt)} 元（帳戶權益低於這個就會被追繳）` : '依期貨商公告'], ['只放原始保證金', isFinite(fRoom) ? `台指<b>漲約 ${f0(fRoom)} 點（+${pct(fRoom / Ff, 1)}）</b>就會被追繳` : '—'], ['建議放多少', isFinite(fMt) ? `<b>${f0(Math.ceil(fNeed(0.1) / 1e4) * 1e4)} 元</b>：可撐台指漲 10%（${f0(Ff * 0.1)} 點）不被追繳<br>保守 ${f0(Math.ceil(fNeed(0.2) / 1e4) * 1e4)} 元：可撐漲 20%` : '—'], ...two(pay.fut)]) + '<p class="note">優點：沒有保險費，口數可調得很精準（微台每點 10 元）。缺點：上漲時期貨賠錢、抵掉股票的漲幅；每月要轉倉。股票賺的錢在證券戶，<b>不會自動補到期貨戶</b>，大漲時要另外匯錢補保證金，來不及補會被砍倉（部分期貨商可用股票抵繳保證金，可詢問）。</p>')
    ].join('');
    const sc = [-0.2, -0.1, -0.05, 0, 0.05, 0.1];
    const tbl = `<div class="table-wrap"><table class="cmp hdgtbl"><thead><tr><th>台指到期</th><th>不避險</th><th>買 Put</th><th>Put 價差</th><th>領口</th><th>期貨</th></tr></thead><tbody>${sc.map(m => { const base = etfPL(m), c = v => isFinite(v) ? `<td class="${cls(v)}">${wan(v, 1)}</td>` : '<td>—</td>'; return `<tr><td>${m > 0 ? '漲' : m < 0 ? '跌' : '持平'} ${m ? pct(Math.abs(m), 0) : ''}<small>${f0(S0 * (1 + m))}</small></td>${c(base)}${c(base + pay.put(m))}${c(base + pay.spr(m))}${c(base + pay.col(m))}${c(base + pay.fut(m))}</tr>`; }).join('')}</tbody></table></div>`;
    const hc = S.opts.list.find(x => x.code === S.code), hq = hc ? liqOf(hc) : null, hP = liqPicks();
    const hLiq = hq && hP.far && hP.far.c.code === S.code ? `<p class="note liqnote" style="margin:0 0 8px">👍 ${exp} 是剩 15 天以上<b>成交量最大</b>的到期日（${f0(hq.v)} 口），適合拿來避險；價外較遠的履約價仍建議掛限價單，不要直接市價。</p>` : hq && hq.lv < 3 ? `<p class="note warn liqnote" style="margin:0 0 8px">⚠ ${exp} 這個到期日成交量${hq.lv === 1 ? '<b>很少</b>' : '普通'}（${f0(hq.v)} 口）：選擇權買賣價差大，卡片上的價格是委買／委賣報價，<b>實際可能掛了沒人成交，或要讓價才成交（等於先賠滑價）</b>。避險要放久一點，建議用剩 15 天以上中<b>量最大的到期日</b>，每月滾動；期貨則幾乎沒有這個問題。<br>${hP.far && hP.far.c.code !== S.code ? liqBtn(hP.far, '避險推薦') : ''}${hP.top && hP.top.c.code !== S.code && (!hP.far || hP.top.c.code !== hP.far.c.code) ? liqBtn(hP.top, '最活絡，但很快到期') : ''}</p>` : '';
    const why = overO && nU >= 1 ? `你的部位只需要約 ${(E / (S0 * 50)).toFixed(2)} 口台指選擇權，選擇權最少 1 口會<b>過度避險</b>，所以優先推薦口數能調得很細的<b>微台期貨</b>；如果想保留上漲空間，仍可買 1 口 Put 當「超額保險」。` : ivHi ? `目前 IV 在過去一年的 ${pct(ivs.pctile, 0)} 百分位，保險費偏貴，所以優先推薦 <b>Put 價差</b>（或零成本的領口）。` : `目前 IV ${ivs ? `在過去一年的 ${pct(ivs.pctile, 0)} 百分位，` : ''}保險費不算貴，優先推薦最單純的 <b>買 Put</b>。`;
    el.innerHTML = `<div class="card"><div class="card-h"><h2>你的部位</h2><span class="muted">${def.name}</span></div>
        <div class="bstats">
          <div class="bst"><div class="t">市值</div><div class="v">${wan(V)} 元</div><div class="d">${f0(sh)} 股 × ${px}</div></div>
          <div class="bst"><div class="t">未實現損益</div><div class="v ${cls(unreal)}">${isFinite(unreal) ? wan(unreal, 1) + ' 元' : '—'}</div><div class="d">${cost > 0 ? `成本均價 ${f0(cost / sh, 2)}（${sgnTxt(unreal / cost * 100, 1)}%）` : '填入成本可計算'}</div></div>
          <div class="bst"><div class="t">對台指的敏感度 β</div><div class="v">${b.beta.toFixed(2)}</div><div class="d">${b.est ? '資料不足，用理論值' : `過去 ${b.n} 個交易日迴歸，相關性 R² ${b.r2.toFixed(2)}`}</div></div>
          <div class="bst"><div class="t">台指每漲跌 1 點</div><div class="v">${f0(perPt)} 元</div><div class="d">台指跌 1,000 點 ≈ 你賠 ${wan(perPt * 1000)} 元</div></div>
        </div>
        <p class="btplain">要保護 ${pct(ratio, 0)} 的部位，相當於要對沖 <b>${wan(E)} 元</b>的台指曝險，大約是 <b>${(E / (S0 * 50)).toFixed(1)} 口小台</b>或 <b>${(E / (S0 * 50)).toFixed(1)} 口台指選擇權</b>。${HDG.sym === '00631L' ? '<br>⚠ 正2 每天重新調整成 2 倍，波動大時長期報酬會偏離「台指的 2 倍」，避險口數要定期依最新市值重算。' : ''}</p>
      </div>
      <div class="card"><div class="card-h"><h2>四種保護方式</h2><span class="muted">${exp} 到期・剩 ${nTxt(days)} 個交易日${R.night ? (R.night.idx ? '・已依今天收盤估價' : '・已依夜盤調整') : ''}</span></div>
        ${hLiq}
        <p class="btplain">${why}${short ? `<br>⚠ 這個到期日只剩 ${nTxt(days)} 個交易日，保護很快就到期；長期持股建議在上方改選<b>月選</b>（量較大），每月滾動。` : ''}</p>
        ${days >= 15 ? `<p class="note" style="padding:0">📌 卡片裡的賺賠都是<b>放到 ${exp} 到期</b>的結果。還剩 ${nTxt(days)} 個交易日：如果很快就大跌，Put 還有時間價值，提早賣掉通常比放到到期好；如果一直沒跌，保險費會一天天流失。<button class="link" id="hdgLearn2">為什麼避險後有時反而賠更多？</button></p>` : ''}<div class="hdgms">${cards}</div>
      </div>
      <div class="card" id="hdgSimCard"><div class="card-h"><h2>🎯 自己設定：到期時台指在幾點？</h2><span class="muted">${exp} 結算・用今天的真實報價</span></div>
        <p class="btplain" style="margin-top:0">拖拉或直接輸入你預期的結算點位，看每種保護<b>到時候賺賠多少、為什麼</b>。避險後比不避險賠更多，通常是「跌得不夠深，保險沒理賠，只付了保險費」。</p>
        <div class="hdgsimctl"><input type="range" id="hdgT" min="-30" max="20" step="0.5"><label>台指 <input type="number" id="hdgTpt" step="100" inputmode="numeric"> 點 <b id="hdgTpct"></b></label></div>
        <div id="hdgSimChart"></div><div id="hdgSimOut"></div></div>
      <div class="card"><div class="card-h"><h2>到期時各種情境</h2><span class="muted">部位總損益（元）；漲跌幅相對今天加權指數 ${f0(S0, 0)}</span></div>${tbl}
        <p class="note" style="padding:0;margin-top:6px">假設 ETF 漲跌＝台指漲跌 × β（${b.beta.toFixed(2)}），持有到 ${exp} 結算；${R.night ? `選擇權價格是把 ${S.opts.dataDate.slice(5).replace('-', '/')} 收盤報價依${R.night.idx ? '今天加權指數收盤' : '夜盤台指期'}<b>模型估算</b>的，不是實際報價（大漲大跌時隱含波動率常會跟著變，實際可能差很多），` : `選擇權用 ${S.opts.dataDate.slice(5).replace('-', '/')} 收盤委買／委賣價（賣出用委買、買進用委賣），`}每口每腳扣 1 點成本；選擇權的成本已包含買賣價差（滑價），期貨幾乎沒有滑價。期貨以近月合約價 ${f0(Ff)} 到期收斂到加權指數計算（已含目前基差 ${sgnTxt(Ff - S0, 0)} 點），未計轉倉成本、ETF 配息與追蹤誤差。${HDG.sym === '00631L' ? '正2 多日下來的實際漲跌會因每日再平衡而偏離 2 倍（大跌時通常跌更多）。' : ''}本頁只是試算工具，不構成投資建議。<button class="link" id="hdgLearn">怎麼選？看對沖原理與 SOP ›</button></p>
      </div>`;
    renderHdgSim();
  }
  var hdgCtx;   // renderHedge 算好的報價與損益函式，給點位模擬用
  function renderHdgSim(fromPts) {
    const c = hdgCtx; if (!c || !$('hdgT')) return;
    if (!isFinite(+HDG.tgt)) HDG.tgt = -10;
    const m = HDG.tgt / 100, St = c.F * (1 + m), base = c.etfPL(m), pts = v => f0(Math.round(v));
    $('hdgT').value = Math.round(HDG.tgt * 2) / 2; if (!fromPts) $('hdgTpt').value = Math.round(St); $('hdgTpct').textContent = `（${m > 0 ? '+' : ''}${(m * 100).toFixed(1)}%）`; $('hdgTpct').className = cls(m);
    const W = 480, H = 250, X0 = 20, X1 = 466, lo = -0.3, hi = 0.2, X = x => X0 + (x - lo) / (hi - lo) * (X1 - X0), ms = Array.from({ length: 101 }, (_, i) => lo + (hi - lo) * i / 100);
    const lines = [['不避險', '#8b93a3', x => c.etfPL(x)], ['買 Put', '#f6465d', x => c.etfPL(x) + c.pay.put(x)], ['Put 價差', '#ffb72b', x => c.etfPL(x) + c.pay.spr(x)], ['領口', '#3d8bfd', x => c.etfPL(x) + c.pay.col(x)], ['期貨', '#a78bfa', x => c.etfPL(x) + c.pay.fut(x)]].filter(l => isFinite(l[2](0)));
    const all = lines.flatMap(l => ms.map(l[2])), mx = Math.max(...all.map(Math.abs)) * 1.08, Y = v => 115 - v / mx * 95;
    let g = `<line x1="${X0}" y1="${Y(0)}" x2="${X1}" y2="${Y(0)}" stroke="#8b93a3" stroke-width="1"/>`;
    [-0.3, -0.2, -0.1, 0, 0.1, 0.2].forEach(x => { g += `<text x="${Math.min(452, Math.max(30, X(x)))}" y="232" fill="#8b93a3" font-size="14" text-anchor="middle">${x > 0 ? '+' : ''}${Math.round(x * 100)}%</text>`; });
    lines.forEach((l, i) => { g += `<path d="${ms.map((x, j) => (j ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(l[2](x)).toFixed(1)).join('')}" fill="none" stroke="${l[1]}" stroke-width="${i ? 2.4 : 2}" ${i ? '' : 'stroke-dasharray="6 4"'}/>`; g += `<rect x="${X0 + i * 92}" y="242" width="12" height="4" fill="${l[1]}"/><text x="${X0 + 16 + i * 92}" y="248" fill="${l[1]}" font-size="13" font-weight="700">${l[0]}</text>`; });
    if (c.p1) g += `<line x1="${X(c.p1.k / c.F - 1)}" y1="18" x2="${X(c.p1.k / c.F - 1)}" y2="215" stroke="#3a4150" stroke-dasharray="3 3"/><text x="${X(c.p1.k / c.F - 1) + 3}" y="212" fill="#8b93a3" font-size="12">Put ${f0(c.p1.k)}</text>`;
    g += `<line x1="${X(m)}" y1="10" x2="${X(m)}" y2="215" stroke="#e9ecf1" stroke-width="1.4"/>` + lines.map(l => `<circle cx="${X(m)}" cy="${Y(l[2](m))}" r="4.5" fill="${l[1]}"/>`).join('');
    $('hdgSimChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="lsvg" role="img" aria-label="各種保護方式在不同結算點位的損益">${g}</svg>`;
    // 每種方式的結果與原因
    const res = [], k1 = c.p1 && c.p1.k, k2 = c.p2 && c.p2.k, kc = c.cc && c.cc.k;
    const why = {
      put: () => St >= k1 ? `台指 ${pts(St)} <b>沒跌破履約價 ${f0(k1)}</b>，Put 到期<b>理賠 0</b>，只付了保險費 ${wan(c.cost.put)} 元。` : `跌破 ${f0(k1)} 共 ${pts(k1 - St)} 點，Put 理賠 ${wan(c.pay.put(m) + c.cost.put)} 元，扣掉保險費 ${wan(c.cost.put)} 元。${c.pay.put(m) < 0 ? '跌得還不夠深，理賠<b>還沒賺回保險費</b>。' : ''}`,
      spr: () => St >= k1 ? `沒跌破 ${f0(k1)}，價差<b>理賠 0</b>，只付了保險費 ${wan(c.cost.spr)} 元。` : St > k2 ? `在 ${f0(k1)}～${f0(k2)} 保護區內，理賠 ${wan(c.pay.spr(m) + c.cost.spr)} 元，扣保險費 ${wan(c.cost.spr)} 元。` : `跌破 ${f0(k2)}，<b>理賠已到上限</b> ${wan(c.pay.spr(m) + c.cost.spr)} 元；再跌的部分沒有保護。`,
      col: () => St > kc ? `漲過賣出的 Call ${f0(kc)}，以上的漲幅被 Call 吃掉 ${wan(c.N * 50 * (St - kc))} 元（<b>少賺</b>）。` : St < k1 ? `跌破 ${f0(k1)}，Put 理賠 ${wan(c.N * 50 * (k1 - St))} 元${c.cost.col < 0 ? '，另外倒收權利金' : ''}。` : `台指在 ${f0(k1)}～${f0(kc)} 之間，Put 和 Call 都不動，只差淨成本${c.cost.col >= 0 ? ' ' + wan(c.cost.col) + ' 元' : '（倒收 ' + wan(-c.cost.col) + ' 元）'}。`,
      fut: () => `空單${m < 0 ? '賺' : '賠'} ${wan(Math.abs(c.pay.fut(m)))} 元，抵掉股票的${m < 0 ? '虧損' : '獲利'}。${m > 0 && isFinite(c.fMt) ? `期貨戶要撐得住 ${wan(c.pay.fut(m) * -1)} 元虧損，存款需約 ${wan(c.fMt - c.pay.fut(m))} 元以上才不會被追繳。` : ''}`
    };
    const nm = { put: '買 Put', spr: 'Put 價差', col: '領口', fut: '放空期貨' };
    for (const key of ['put', 'spr', 'col', 'fut']) { if (key !== 'fut' && !(key === 'put' ? c.p1 : key === 'spr' ? c.p1 && c.p2 : c.p1 && c.cc)) continue; const tot = base + c.pay[key](m); res.push({ key, tot, d: tot - base, txt: why[key]() }); }
    const best = res.reduce((a, b) => b.tot > a.tot ? b : a, { tot: base, key: 'none' });
    const dTxt = (d, mm) => Math.abs(d) < 1 ? '和不避險差不多' : d > 0 ? `比不避險<b class="up">${mm < 0 ? '少賠' : '多賺'} ${wan(d)}</b>` : `比不避險<b class="down">${mm < 0 ? '多賠' : '少賺'} ${wan(-d)}</b>`;
    $('hdgSimOut').innerHTML = `<div class="hdgsimhead">不避險：股票${base < 0 ? '賠' : '賺'} <b class="${cls(base)}">${wan(Math.abs(base))} 元</b>${best.key === 'none' ? '　<span class="muted">（這個點位不避險反而最好：沒有發生需要保險的大跌）</span>' : ''}</div><div class="hdgms">` + res.map(r => `<div class="hdgm ${r.key === best.key ? 'fav' : ''}"><div class="hdgt"><h3>${nm[r.key]}</h3>${r.key === best.key ? '<span class="badge up">這個點位最好</span>' : ''}</div><div class="hdgsimv"><b class="${cls(r.tot)}">${wan(r.tot, 1)} 元</b>　${dTxt(r.d, m)}</div><p class="note" style="padding:0;margin:4px 0 0">${r.txt}</p></div>`).join('') + '</div>';
  }
  $('hdgOut').addEventListener('input', e => {
    if (e.target.id === 'hdgT') { HDG.tgt = +e.target.value; hdgSave(); renderHdgSim(); }
    else if (e.target.id === 'hdgTpt' && hdgCtx) { const v = +e.target.value; if (v > hdgCtx.F * 0.5 && v < hdgCtx.F * 1.5) { HDG.tgt = (v / hdgCtx.F - 1) * 100; hdgSave(); renderHdgSim(true); } }
  });
  $('hdgOut').addEventListener('click', e => { if (e.target.id !== 'hdgLearn' && e.target.id !== 'hdgLearn2') return; setTab('learn'); const x = document.getElementById(e.target.id === 'hdgLearn2' ? 'hsimBox' : 'Lt'); if (x) x.scrollIntoView({ block: 'start', behavior: 'instant' }); });
  $('hdgSym').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; HDG.sym = b.dataset.s; hdgSave(); renderHedge(); });
  $('hdgRatio').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; HDG.ratio = +b.dataset.r; hdgSave(); renderHedge(); });
  $('hdgFloor').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; HDG.floor = +b.dataset.f; hdgSave(); renderHedge(); });
  [['hdgShares', 'shares'], ['hdgCost', 'cost'], ['hdgPx', 'px']].forEach(([id, k]) => $(id).addEventListener('input', () => { hdgPos()[k] = $(id).value; hdgSave(); renderHedge(); }));
  // ---------- 選擇權轉倉評估 ----------
  const ROLL = Object.assign({ code: '', side: 's', type: 'P', k: '', qty: 1, entry: '', to: '', mode: 'same', k2: '' }, (() => { try { return JSON.parse(localStorage.getItem('rollIn')) || {}; } catch (_) { return {}; } })());
  const rollSave = () => { ROLL.touched = true; try { localStorage.setItem('rollIn', JSON.stringify(ROLL)); } catch (_) { } };
  let rollR = null;   // 本次 render 各契約的計算結果快取
  const rollGet = code => { if (!rollR || rollR.list !== S.opts.list || rollR.tag !== S.R) rollR = { list: S.opts.list, tag: S.R, m: new Map() }; if (!rollR.m.has(code)) { try { rollR.m.set(code, compute(code)); } catch (_) { rollR.m.set(code, null); } } return rollR.m.get(code); };
  // 結算標的：今天加權指數（夜盤時加上期貨漲跌）
  const idxNow = R => (R.night ? (R.night.idx && S.ch.taiex ? S.ch.taiex.c : R.idxPx + R.night.dF) : R.idxPx) || R.F;
  // 某契約某履約價的報價資訊
  function rollLeg(R, type, k, side, open) {
    const r = R && R.rows.find(x => x.k === k); if (!r || !r.s[type]) return null;
    const S0 = idxNow(R), sell = type === 'C' ? r.cs : r.ps, buy = type === 'C' ? r.cb : r.pb, mid = type === 'C' ? r.cp : r.pp;
    // 開倉：買方付委賣、賣方收委買；平倉：反過來
    const px = open ? (side === 'b' ? buy : sell) : (side === 'b' ? sell : buy);
    const intr = Math.max(type === 'C' ? S0 - k : k - S0, 0), tv = Math.max(mid - intr, 0), slip = Math.abs(px - mid);   // 時間價值用中價算，滑價另外列
    const otm = type === 'C' ? r.otmC : r.otmP, o = r.s[type];
    const useBid = open ? side !== 'b' : side === 'b', sgr = spreadGrade(sell, buy);   // 成交在委買價那一邊（賣出）或委賣價那一邊（買進）
    return { r, k, px, mid, intr, tv, slip, S0, n: R.n, T: R.T, otm, vol: o.vol || 0, oi: o.oi || 0, bidSz: o.bidSz, askSz: o.askSz, sell, buy, sgr, sz: useBid ? o.bidSz : o.askSz, live: !!R.live, est: (type === 'C' ? r.cSrc : r.pSrc) === 'model' };
  }
  function renderRoll() {
    const box = $('rollOut'); if (!box || !S.opts) return;
    const list = S.opts.list.filter(c => daysLeft(c.expiry) >= 0), d5 = c => c.expiry.slice(5).replace('-', '/');
    if (!list.find(c => c.code === ROLL.code)) { const t = liqPicks().top; ROLL.code = (t ? t.c : list[0]).code; }
    const cur = list.find(c => c.code === ROLL.code), later = list.filter(c => c.expiry > cur.expiry);
    $('rlCode').innerHTML = list.map(c => `<option value="${c.code}" ${c.code === ROLL.code ? 'selected' : ''}>${d5(c)} ${c.kind}（${daysLeft(c.expiry) < 1 ? '今天到期' : '剩 ' + daysLeft(c.expiry) + ' 天'}）</option>`).join('');
    document.querySelectorAll('#rlSide button').forEach(b => b.classList.toggle('on', b.dataset.v === ROLL.side));
    document.querySelectorAll('#rlType button').forEach(b => b.classList.toggle('on', b.dataset.v === ROLL.type));
    document.querySelectorAll('#rlMode button').forEach(b => b.classList.toggle('on', b.dataset.v === ROLL.mode));
    const Ro = rollGet(cur.code); if (!Ro) { box.innerHTML = '<p class="muted">這個到期日沒有報價資料。</p>'; return; }
    const ks = Ro.rows.filter(r => r.s[ROLL.type]).map(r => r.k), S0 = idxNow(Ro);
    if (!ks.includes(+ROLL.k)) ROLL.k = ks.reduce((a, b) => Math.abs(b - S0 * (ROLL.type === 'P' ? 0.95 : 1.05)) < Math.abs(a - S0 * (ROLL.type === 'P' ? 0.95 : 1.05)) ? b : a, ks[0]);
    $('rlK').innerHTML = ks.map(k => `<option value="${k}" ${k === +ROLL.k ? 'selected' : ''}>${f0(k)}${k === Math.round(S0 / 100) * 100 ? '（價平）' : ''}</option>`).join('');
    $('rlQty').value = ROLL.qty; $('rlEntry').value = ROLL.entry;
    if (!later.length) { $('rlTo').innerHTML = ''; box.innerHTML = '<p class="muted">沒有更遠的到期日可以轉。</p>'; return; }
    const P = liqPicks();
    if (!later.find(c => c.code === ROLL.to)) ROLL.to = (P.far && later.includes(P.far.c) ? P.far.c : later.find(c => liqOf(c).lv >= 2) || later[0]).code;
    $('rlTo').innerHTML = later.map(c => { const q = liqOf(c); return `<option value="${c.code}" ${c.code === ROLL.to ? 'selected' : ''}>${d5(c)} ${c.kind}（剩 ${daysLeft(c.expiry)} 天・${LIQ_TXT[q.lv]}${P.rec.has(c.code) ? '・推薦' : ''}）</option>`; }).join('');
    const side = ROLL.side, type = ROLL.type, K = +ROLL.k, N = Math.max(1, Math.round(+ROLL.qty || 1)), sg = side === 'b' ? 1 : -1, MU = M.MULT, TN = type === 'C' ? 'Call' : 'Put';
    const old = rollLeg(Ro, type, K, side, false); if (!old) { box.innerHTML = '<p class="muted">找不到這個履約價的報價。</p>'; return; }
    const entry = +ROLL.entry > 0 ? +ROLL.entry : NaN;
    // 目標履約價：同履約價／同價外距離（依目前指數的 % 距離）／自選
    const pickK = (R, mode) => { const kk = R.rows.filter(r => r.s[type]).map(r => r.k); if (!kk.length) return NaN; const want = mode === 'same' ? K : mode === 'dist' ? idxNow(R) * K / S0 : +ROLL.k2 || K; return kk.reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a, kk[0]); };
    { const rc = [ROLL.code, ROLL.to].join(); if ((!S.rollCodes || S.rollCodes.join() !== rc) && S.liveMode) setTimeout(pollLive, 0); S.rollCodes = [ROLL.code, ROLL.to]; }
    const Rt = rollGet(ROLL.to); if (!Rt) { box.innerHTML = '<p class="muted">目標到期日沒有報價資料。</p>'; return; }
    const ktList = Rt.rows.filter(r => r.s[type]).map(r => r.k), K2 = pickK(Rt, ROLL.mode);
    $('rlK2').innerHTML = ktList.map(k => `<option value="${k}" ${k === K2 ? 'selected' : ''}>${f0(k)}</option>`).join(''); $('rlK2').disabled = ROLL.mode !== 'pick';
    const nw = rollLeg(Rt, type, K2, side, true); if (!nw) { box.innerHTML = '<p class="muted">目標到期日找不到合適的履約價。</p>'; return; }
    // 金額（元，正＝拿到錢）
    const closeCash = sg * old.px * MU * N, openCash = -sg * nw.px * MU * N, net = closeCash + openCash;
    const realized = isFinite(entry) ? sg * (old.px - entry) * MU * N : NaN;
    const tvOld = old.tv * MU * N, tvNew = nw.tv * MU * N, inOld = old.intr * MU * N, inNew = nw.intr * MU * N;
    const tvDayOld = old.tv / Math.max(1, old.n), tvDayNew = nw.tv / Math.max(1, nw.n);
    const mgOld = side === 's' && S.margin ? M.shortMargin(type, K, old.px, old.S0, S.margin) * N : NaN, mgNew = side === 's' && S.margin ? M.shortMargin(type, K2, nw.px, nw.S0, S.margin) * N : NaN;
    // 稅費：期交稅＝權利金 × 50 × 0.1%（到期結算時按結算差額 0.1%），手續費每口約 FEE_PER_LOT 元（依券商而定）
    const feeLeg = px => (FEE_PER_LOT + px * MU * 0.001) * N, feeSettle = pts => pts > 0 ? (FEE_PER_LOT + pts * MU * 0.001) * N : 0;
    const feeRoll = feeLeg(old.px) + feeLeg(nw.px), netAfter = net - feeRoll;
    // 新部位在某個台指點位的估計價值（模型，波動率不變）：tLeft 為剩餘年數
    const fwdAt = (St, tLeft) => St * Math.pow(Rt.F / idxNow(Rt), Rt.T > 0 ? tLeft / Rt.T : 0);
    const vNew = (St, tLeft) => M.black(fwdAt(St, tLeft), K2, Math.max(tLeft, 1e-6), Rt.sigK(K2), type === 'C');
    const tRem = Math.max(Rt.T - (daysLeft(Ro.c.expiry) < 1 ? 0 : Ro.T), 1 / 252);   // 舊部位到期那天，新部位還剩的時間
    const qN = liqOf(Rt.c), qO = liqOf(Ro.c), sn = side === 'b' ? '買進' : '賣出';
    const itm = old.intr > 0, legTxt = (c, k) => `${sn} ${N} 口 ${d5(c)} ${f0(k)} ${TN}`;
    const kv = rows => `<div class="rows">${rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>`;
    const money = (v, plus) => isFinite(v) ? `<b class="${cls(v)}">${plus && v > 0 ? '+' : ''}${f0(v)} 元</b>` : '—';
    const otmTxt = (l, c) => isFinite(l.otm) ? `${pct(l.otm, 0)}（${side === 's' ? '賣方到期歸零、全收權利金的機率' : '買方到期一毛不剩的機率'}）` : '—';
    // 滑價很大：單邊買賣價差的一半 ≥ 30 點，或 ≥ 中價的 5%，或沒有實際報價
    const bigSlip = l => l.slip >= 30 || (l.mid > 0 && l.slip / l.mid >= 0.05) || l.est;
    const MORE = ['滑價', '掛單量', '剩餘', '成交量'], kvMore = rows => kv(rows.filter(r => !MORE.includes(r[0]))) + `<details class="more"><summary>更多細節（滑價、掛單量、成交量）</summary>${kv(rows.filter(r => MORE.includes(r[0])))}</details>`;
    const legCard = (title, c, l, isOld) => `<div class="hdgm"><div class="hdgt"><h3>${title}</h3><span class="muted">${legTxt(c, l.k)}</span></div>${kvMore([
      [isOld ? (side === 'b' ? '平倉賣出價' : '平倉買回價') : (side === 'b' ? '買進價（委賣）' : '賣出價（委買）'), `${f0(l.px, 1)} 點${l.est ? '（模型估算）' : ''}＝${f0(l.px * MU * N)} 元`],
      ['內在價值', `${f0(l.intr, 1)} 點${l.intr > 0 ? `（${type === 'C' ? '指數高於' : '指數低於'}履約價，價內）` : '（價外，沒有內在價值）'}`],
      ['時間價值', `${f0(l.tv, 1)} 點＝${f0(l.tv * MU * N)} 元（用買賣中價 ${f0(l.mid, 1)} 算）`],
      ['點差', `${sgTag(l.sell, l.buy)}<br><small class="muted">${l.sgr.hint}</small>`],
      ['滑價', `${bigSlip(l) ? '<b class="down">⚠ 滑價很大</b> ' : ''}${f0(l.slip, 1)} 點＝${f0(l.slip * MU * N)} 元（${isOld ? (side === 'b' ? '賣在委買' : '買在委賣') : (side === 'b' ? '買在委賣' : '賣在委買')}，比中價${isOld === (side === 'b') ? '少拿' : '多付'}）`],
      ['掛單量', isFinite(l.sz) ? `委買 ${f0(l.bidSz)} 口／委賣 ${f0(l.askSz)} 口；你要成交的${(isOld ? side === 'b' : side !== 'b') ? '委買' : '委賣'}那邊${l.sz > 0 ? `掛 <b>${f0(l.sz)}</b> 口` : '<b class="down">⚠ 現在沒有人掛單</b>，這個價格是估的，實際要等人掛或讓價'}${l.sz > 0 && l.sz < N ? `，<b class="down">⚠ 不夠你的 ${N} 口</b>，剩下的要用更差的價格成交，滑價會更大` : ''}` : '<span class="muted">收盤資料沒有掛單口數；電腦本機版（start.bat）盤中才看得到</span>'],
      ['剩餘', `${nTxt(l.n)} 個交易日，平均每天時間價值約 ${f0(l.tv / Math.max(1, l.n), 1)} 點`],
      ['到期價外機率', otmTxt(l, c)],
      ['成交量', `${f0(l.vol)} 口（未平倉 ${f0(l.oi)}）・整個到期日 ${LIQ_TXT[liqOf(c).lv]}`],
      ...(side === 's' ? [['保證金', isFinite(isOld ? mgOld : mgNew) ? `約 ${f0(isOld ? mgOld : mgNew)} 元（原始）` : '—']] : []),
      ...(isOld && isFinite(entry) ? [['未實現損益', `${money(realized, 1)}（成交均價 ${f0(entry, 1)} 點）`]] : [])])}</div>`;
    // 到期情境：結算時台指在某點位，轉倉 vs 不轉倉（各放到自己的到期日）
    const pay = (k, St) => Math.max(type === 'C' ? St - k : k - St, 0);
    const base = isFinite(entry) ? entry : old.px;
    const scen = [-0.1, -0.05, -0.02, 0, 0.02, 0.05, 0.1].map(m => { const St = S0 * (1 + m); const stay = sg * (pay(K, St) - base) * MU * N - feeSettle(pay(K, St)); const roll = sg * (old.px - base) * MU * N + sg * (pay(K2, St) - nw.px) * MU * N - feeRoll - feeSettle(pay(K2, St)); const day = sg * (old.px - base) * MU * N + sg * (vNew(St, tRem) - nw.px) * MU * N - feeRoll; return { m, St, stay, roll, day }; });
    // 持平時「轉倉 − 不轉倉」拆解（以目前指數為準）：新部位時間價值、舊部位剩下的時間價值、兩邊滑價
    const tvO = old.mid - pay(K, S0), tvN = nw.mid - pay(K2, S0), slipPts = Math.abs(old.px - old.mid) + Math.abs(nw.px - nw.mid);
    const feeDiff = feeRoll + feeSettle(pay(K2, S0)) - feeSettle(pay(K, S0));
    const dFlat = (-sg * (tvN - tvO) - slipPts) * MU * N - feeDiff;
    const brk = `<details class="adv rltips"><summary><b>「差別」從哪來？</b>（台指持平時 ${wan(dFlat, 1)} 元）</summary><p>
      ${(() => { const pm = (v, plus) => (v >= 0) === plus ? '＋' : '−', A = x => f0(Math.abs(x * MU * N)); return side === 's' ? `${pm(tvN, true)} 新部位可以再收的時間價值 <b>${A(tvN)}</b> 元<br>${pm(tvO, false)} 不轉倉時舊部位剩下的時間價值（放到結算也會歸你）<b>${A(tvO)}</b> 元${tvO < 0 ? '（舊部位現在比內在價值還便宜，買回反而省一點）' : ''}<br>` : `${pm(tvN, false)} 新部位要付的時間價值 <b>${A(tvN)}</b> 元<br>${pm(tvO, true)} 舊部位賣掉時拿回的時間價值 <b>${A(tvO)}</b> 元${tvO < 0 ? '（舊部位現在比內在價值還便宜）' : ''}<br>`; })()}− 兩邊的買賣價差（滑價）<b>${f0(slipPts * MU * N)}</b> 元<br>− 稅費差（轉倉多付一次平倉＋開倉的期交稅與手續費）<b>${f0(feeDiff)}</b> 元</p>
      <p class="muted">時間價值以「權利金 − 依目前指數算的內在價值」計算，深度價內的遠月選擇權還會反映遠期價和現在指數的差（台指期正價差時，Put 會比內在價值便宜，看起來時間價值變少甚至是負的）。兩個欄位假設結算時台指在同一點位；履約價都價內或都價外時，每一列的差別都一樣。</p></details>`;
    // 候選：之後各到期日（量夠的）× 同履約價／同價外距離／再往價外一檔
    const cands = [];
    for (const c of later) {
      const q = liqOf(c); if (q.lv < 2 && c.code !== ROLL.to) continue; const R = rollGet(c.code); if (!R) continue;
      const kk = R.rows.filter(r => r.s[type]).map(r => r.k).sort((a, b) => a - b), kd = pickK(R, 'dist'), i = kk.indexOf(kd), step = side === 's' ? (type === 'P' ? -1 : 1) : 0;
      const set = new Set([K, kd, kk[i + (step || (type === 'P' ? -1 : 1))]].filter(x => kk.includes(x)));
      for (const k of set) { const l = rollLeg(R, type, k, side, true); if (!l || !(l.px > 0)) continue; const nc = (sg * old.px - sg * l.px) * MU * N; cands.push({ c, k, l, nc, q, tvd: l.tv / Math.max(1, l.n), on: c.code === ROLL.to && k === K2 }); }
    }
    cands.sort((a, b) => a.c.expiry.localeCompare(b.c.expiry) || a.k - b.k);
    // 建議
    const tips = [], dOld = old.n, left = isFinite(entry) && entry > 0 ? old.tv / entry : NaN;
    if (side === 's') {
      if (itm) tips.push(`⚠ 這口 ${TN} 已經<b>價內 ${f0(old.intr)} 點</b>（內在價值 ${f0(inOld)} 元是你目前的帳面虧損來源）。<b>轉倉不會讓虧損消失，只是延後</b>：平倉時這筆內在價值就實現了。只有轉倉後是<b>淨收入</b>、而且新履約價的價外機率夠高才值得轉，否則考慮直接停損。`);
      else if (isFinite(entry) && old.px > entry) tips.push(`⚠ 雖然還是價外，但現在買回要 ${f0(old.px, 1)} 點，比你當初賣的 ${f0(entry, 1)} 點貴（帳面虧損 ${f0((old.px - entry) * MU * N)} 元，通常是台指往你的履約價靠近、或波動率升高）。<b>轉倉等於先認賠這部分</b>，再用新部位收的權利金慢慢賺回；如果你覺得台指還會繼續往不利方向走，轉到更價外的履約價比較安全。`);
      else if (dOld <= 5 || (isFinite(left) && left < 0.2)) tips.push(`✅ 舊部位是價外、只剩 ${f0(old.tv, 1)} 點時間價值${isFinite(left) ? `（當初收的權利金已賺到 ${pct(1 - left, 0)}）` : ''}，大部分時間價值已經收到，<b>可以考慮轉倉</b>。最後幾天價格對台指變動很敏感（Gamma 風險），台指一急動，價外很快變價內；平掉剩的 ${f0(old.tv * MU * N)} 元換取安心通常划算。`);
      else tips.push(`舊部位還有 ${nTxt(dOld)} 個交易日、${f0(old.tv, 1)} 點時間價值沒收完，<b>不急著轉</b>；賣方通常在剩 3～5 天、或時間價值只剩兩成以下時再轉。`);
      if (netAfter < 0) tips.push(`⚠ 這樣轉倉扣掉稅費要<b>倒貼 ${f0(-netAfter)} 元</b>（買回的錢比新賣的多）：等於花錢延後風險。可以改轉到更遠的到期日或更價外的履約價，讓轉倉變成淨收入。`);
      else tips.push(`這樣轉倉扣掉稅費是<b>淨收入 ${f0(netAfter)} 元</b>；新部位每天約收 ${f0(tvDayNew, 1)} 點時間價值（舊部位每天約 ${f0(tvDayOld, 1)} 點）。`);
      if (isFinite(mgNew) && isFinite(mgOld)) tips.push(`保證金從約 ${f0(mgOld)} 元變成約 ${f0(mgNew)} 元${mgNew > mgOld ? `，要多準備 ${f0(mgNew - mgOld)} 元` : ''}。`);
    } else {
      if (dOld <= 5) tips.push(`舊部位只剩 ${nTxt(dOld)} 個交易日，時間價值剩 ${f0(old.tv, 1)} 點、每天平均掉 ${f0(tvDayOld, 1)} 點，${old.intr > 0 ? '而且已經價內，' : ''}<b>如果還看同一個方向，可以考慮轉倉</b>；不看了就直接平倉。`);
      else tips.push(`舊部位還有 ${nTxt(dOld)} 個交易日，買方最怕時間價值流失；越接近到期流失越快，一般在剩 1～2 週前就會轉。`);
      tips.push(`轉倉要付 <b>${f0(-net)} 元</b>（另加稅費約 ${f0(feeRoll)} 元）：其中內在價值 ${f0(inNew)} 元不會因時間流失，<b>時間價值 ${f0(tvNew)} 元是你買到 ${nTxt(nw.n)} 個交易日的成本</b>，台指不動的話會慢慢歸零。`);
      if (old.intr > 0) tips.push(`舊部位的內在價值 ${f0(inOld)} 元平倉時會拿回來；${isFinite(realized) ? `這次平倉實現 ${money(realized, 1)}。` : ''}`);
    }
    { const sp = (old.slip + nw.slip) * MU * N, share = tvN > 0 ? (old.slip + nw.slip) / tvN : Infinity; if (bigSlip(old) || bigSlip(nw) || share >= 0.3) tips.unshift(`<span class="down"><b>⚠ 滑價很大</b>：這次轉倉光是兩邊的買賣價差就約 <b>${f0(old.slip + nw.slip, 1)} 點＝${f0(sp)} 元</b>${isFinite(share) && tvN > 0 ? `，吃掉新部位時間價值的 <b>${pct(share, 0)}</b>` : ''}（${[bigSlip(old) ? `舊部位 ${f0(old.slip, 1)} 點` : '', bigSlip(nw) ? `新部位 ${f0(nw.slip, 1)} 點` : ''].filter(Boolean).join('、') || '兩邊合計偏大'}）。深度價內或量少的合約常這樣，建議掛限價單在中價附近慢慢等成交，不要用市價單${daysLeft(Ro.c.expiry) < 1 ? '；舊部位今天到期，也可以不買回、直接讓它在 13:30 結算（用結算價現金交割，沒有買賣價差）' : ''}。</span>`); }
    if (qN.lv === 1) tips.push(`⚠ ${d5(Rt.c)} 成交量很少（${f0(qN.v)} 口），買賣價差大，實際可能成交不到或要讓價，等於先賠滑價。建議改轉到有「推薦」標記的到期日。`);
    if (qO.lv === 1) tips.push(`舊部位的 ${d5(Ro.c)} 量也很少，平倉可能要讓價，建議用限價單。`);
    if (nw.est || old.est) tips.push('部分價格是模型估算（沒有實際委買／委賣報價），實際以下單時報價為準。');
    // 追繳風險（賣方新部位）：下單存入原始保證金；權益（存入＋收到的權利金 − 部位市值）低於維持保證金就會被追繳
    let mcCard = '', mcKey = '';
    if (side === 's' && S.margin && isFinite(mgNew)) {
      const dir = type === 'P' ? -1 : 1, req = (St, w) => (vNew(St, Rt.T) * MU + Math.max(S.margin.A[w] - (type === 'C' ? Math.max((K2 - St) * MU, 0) : Math.max((St - K2) * MU, 0)), S.margin.B[w])) * N;
      let callAt = NaN, cutAt = NaN;
      for (let m = 0; m <= 0.3; m += 0.0025) { const St = S0 * (1 + dir * m); if (!isFinite(callAt) && req(St, 'maint') > mgNew) callAt = St; if (!isFinite(cutAt) && (mgNew - vNew(St, Rt.T) * MU * N) / (req(St, 'maint') - vNew(St, Rt.T) * MU * N) < 0.25) cutAt = St; if (isFinite(callAt) && isFinite(cutAt)) break; }
      mcKey = isFinite(callAt) ? `台指${dir < 0 ? '跌' : '漲'}到 ${f0(callAt)}（${pct(Math.abs(callAt / S0 - 1), 1)}）` : `${dir < 0 ? '跌' : '漲'} 30% 內不會`;
      const need10 = req(S0 * (1 + dir * 0.1), 'maint'), mvTxt = St => `${f0(St)}（${dir < 0 ? '跌' : '漲'} ${f0(Math.abs(St - S0))} 點、${pct(Math.abs(St / S0 - 1), 1)}）`;
      mcCard = `<div class="card"><div class="card-h"><h2>追繳風險（新部位）</h2><span class="muted">${legTxt(Rt.c, K2)}，假設剛好存入原始保證金</span></div>${kv([
        ['下單要準備', `約 <b>${f0(mgNew)}</b> 元（原始保證金，含權利金市值 ${f0(nw.px * MU * N)} 元；賣出收到的權利金會算進帳戶）`],
        ['維持保證金', `約 ${f0(M.shortMargin(type, K2, nw.px, nw.S0, S.margin, 'maint') * N)} 元`],
        ['什麼時候被追繳', isFinite(callAt) ? `台指${dir < 0 ? '跌到' : '漲到'}約 <b class="down">${mvTxt(callAt)}</b>，權益會低於維持保證金，期貨商通知補錢` : `台指${dir < 0 ? '跌' : '漲'} 30% 內都不會被追繳`],
        ['什麼時候可能被砍倉', isFinite(cutAt) ? `台指${dir < 0 ? '跌到' : '漲到'}約 <b class="down">${mvTxt(cutAt)}</b>，風險指標（權益 ÷ 維持保證金）約剩 25%，多數期貨商會<b>直接代為沖銷</b>（各家算法、門檻略不同）` : `台指${dir < 0 ? '跌' : '漲'} 30% 內風險指標不會低於 25%`],
        ['想撐住台指' + (dir < 0 ? '跌' : '漲') + ' 10%', `帳戶建議放約 <b>${f0(need10)}</b> 元以上（比原始保證金多 ${f0(Math.max(need10 - mgNew, 0))} 元）`]])}
        <p class="note" style="padding:0;margin-top:6px">用「今天就急${dir < 0 ? '跌' : '漲'}」估算（新部位還剩 ${nTxt(nw.n)} 個交易日、波動率不變）。實際急${dir < 0 ? '跌' : '漲'}時波動率通常會升高、權利金漲更多，<b>追繳點會比這裡更近</b>。賣方建議保證金使用率控制在三到四成以下。</p></div>`;
    }
    // 舊部位今天到期：直接結算 vs 現在買回（賣出）
    let stCard = '';
    if (daysLeft(Ro.c.expiry) < 1) {
      const ivAtm = (Rt.sm && Rt.sm.atm > 0 ? Rt.sm.atm : Ro.sigA) || 0.2, payNow = pay(K, S0), sd = S0 * ivAtm * Math.sqrt(Math.min(Math.max(Ro.T, 0.1 / 252), 1 / 252));   // 用遠月價平 IV（到期日當天深度價內的 IV 會失真）
      const closeAll = sg * old.px * MU * N - feeLeg(old.px), settleAll = sg * payNow * MU * N - feeSettle(payNow), save = settleAll - closeAll;
      stCard = `<div class="card"><div class="card-h"><h2>舊部位今天到期：${side === 'b' ? '賣掉' : '買回'} vs 直接結算</h2><span class="muted">${legTxt(Ro.c, K)}</span></div>${kv([
        [side === 'b' ? '現在賣掉' : '現在買回', `${money(closeAll, 1)}（${f0(old.px, 1)} 點，含滑價與稅費）`],
        ['讓它結算（以目前指數估）', `${money(settleAll, 1)}（結算價值約 ${f0(payNow, 1)} 點${payNow > 0 ? '，結算差額課 0.1% 期交稅' : '，價外歸零不用付錢'}）`],
        ['差多少', `${money(save, 1)}　${save >= 0 ? '（直接結算比較划算）' : `（現在${side === 'b' ? '賣掉' : '買回'}比較划算）`}`],
        ['結算前還會動多少', `最後結算價是<b>今天 13:00～13:30 加權指數的簡單平均</b>，以價平隱含波動率 ${pct(ivAtm, 0)} 估計，到結算前一般會動 <b>±${f0(sd)} 點</b>（1 個標準差，約 7 成機率在這範圍內），每動 1 點 = ${f0(MU * N)} 元${old.intr > 0 ? '（價內時跟著指數一點一點算）' : ''}`]])}
        <p class="note" style="padding:0;margin-top:6px">直接結算沒有買賣價差，但要承擔到 13:30 前的指數變動；${side === 's' ? '如果是賣方又要轉倉，可以<b>先在新到期日開倉</b>、舊部位讓它結算，但 13:30 前兩口會同時在你帳上（保證金兩份、風險加倍）' : '買方價內會自動履約拿回結算差額'}。結算金額隔天入帳。</p></div>`;
    }
    // 一句話結論＋關鍵數字（給一般使用者先看）
    const verdict = side === 's'
      ? (netAfter < 0 ? `❌ 這樣轉要倒貼 ${f0(-netAfter)} 元，<b>不建議這樣轉</b>；換更遠的到期日或更價外的履約價，讓轉倉變成淨收入。`
        : itm ? `⚠ 舊部位已經價內 ${f0(old.intr)} 點，<b>轉倉只是把虧損延後</b>；這樣轉淨收入 ${f0(netAfter)} 元，要確定還能承受台指續跌再轉。`
        : (dOld > 5 && !(isFinite(left) && left < 0.2)) ? `⏳ 舊部位還有 ${nTxt(dOld)} 個交易日、${f0(old.tv, 1)} 點時間價值沒收完，<b>可以先不急著轉</b>。`
        : `✅ <b>可以考慮轉倉</b>：舊部位剩的時間價值不多，這樣轉淨收入 ${f0(netAfter)} 元。`)
      : (dOld <= 5 ? `⏳ 舊部位只剩 ${nTxt(dOld)} 個交易日，<b>還看同方向就轉、不看了就平倉</b>；轉倉要付 ${f0(-netAfter)} 元（含稅費）。` : `舊部位還有 ${nTxt(dOld)} 個交易日，買方一般在剩 1～2 週前轉；現在轉要付 ${f0(-netAfter)} 元（含稅費）。`);
    const sgWorst = old.sgr.g >= nw.sgr.g ? old.sgr : nw.sgr;
    const sumCard = `<div class="card rlsum"><p class="verdict">${verdict}</p><div class="keys">
      <div>轉倉淨收付（扣稅費）<b class="${cls(netAfter)}">${netAfter >= 0 ? '+' : ''}${f0(netAfter)} 元</b></div>
      <div>新部位損益兩平<b>台指 ${f0(type === 'C' ? K2 + nw.px : K2 - nw.px)}</b></div>
      <div>點差（兩邊較差的）<b><span class="sgt g${sgWorst.g}">${sgWorst.name}</span></b></div>
      ${side === 's' && mcKey ? `<div>新部位追繳點<b>${mcKey}</b></div>` : `<div>新部位到期價外機率<b>${pct(nw.otm, 0)}</b></div>`}
    </div><p class="note" style="padding:0;margin:8px 0 0">下面是細節：兩邊的報價、轉倉結果、情境比較和可以轉去哪。</p></div>`;
    const mixed = !!Ro.live !== !!Rt.live || Math.abs(idxNow(Ro) - idxNow(Rt)) > 1;
    box.innerHTML = (mixed ? `<p class="note warn liqnote" style="margin:0 0 10px">⚠ 舊部位和新部位的報價時間不一樣（${Ro.live ? '舊部位是即時' : '舊部位是收盤'}、${Rt.live ? '新部位是即時' : '新部位是收盤'}），用的指數也不同，<b>轉倉淨收付和情境差別暫時不準</b>。請稍等幾秒讓即時報價更新，或關掉即時重算改用收盤資料比較。</p>` : '') + (ROLL.touched ? '' : '<p class="note warn liqnote" style="margin:0 0 10px">👆 下面是<b>範例部位</b>（賣出 Put），請先在上方改成你手上的選擇權，數字才是你的。</p>') + `
      ${sumCard}<div class="hdgms">${legCard('① 現有部位（平倉）', Ro.c, old, true)}${legCard('② 轉到新部位（開倉）', Rt.c, nw, false)}</div>
      <div class="card"><div class="card-h"><h2>轉倉結果</h2><span class="muted">${legTxt(Ro.c, K)} → ${d5(Rt.c)} ${f0(K2)}</span></div>
        ${kv([['平掉舊部位', `${money(closeCash, 1)}（${side === 'b' ? '賣出拿回' : '買回付出'}）`], ['建立新部位', `${money(openCash, 1)}（${side === 'b' ? '買進付出' : '賣出收到'}）`], ['轉倉淨收付', `${money(net, 1)}　${net >= 0 ? '（淨收入）' : '（淨支出）'}`], ['稅費（估）', `約 −${f0(feeRoll)} 元（兩邊期交稅 0.1%＋手續費每口約 ${FEE_PER_LOT} 元 × 2，依券商而定）`], ['扣稅費後', `${money(netAfter, 1)}　${netAfter >= 0 ? '（淨收入）' : '（淨支出）'}`],
          ['時間價值', `舊 ${f0(tvOld)} 元 → 新 ${f0(tvNew)} 元（${side === 's' ? '可再收' : '要再付'} <b>${f0(tvNew)}</b> 元時間價值，變化 ${tvNew - tvOld >= 0 ? '+' : ''}${f0(tvNew - tvOld)} 元）`],
          ['內在價值', `舊 ${f0(inOld)} 元 → 新 ${f0(inNew)} 元`],
          ...(isFinite(realized) ? [['平倉已實現損益', money(realized, 1)]] : []),
          ['新部位損益兩平', `台指 ${f0(type === 'C' ? K2 + nw.px : K2 - nw.px)}（${type === 'C' ? (side === 'b' ? '漲過才賺' : '漲過才賠') : (side === 'b' ? '跌破才賺' : '跌破才賠')}）${isFinite(realized) ? `；連同這次平倉損益一起算，約台指 ${f0(type === 'C' ? K2 + nw.px - realized / MU / N * sg : K2 - nw.px + realized / MU / N * sg)}` : ''}`]])}
        <div class="rltips">${tips.slice(0, 3).map(t => `<p>${t}</p>`).join('')}${tips.length > 3 ? `<details class="adv"><summary>更多提醒（${tips.length - 3}）</summary>${tips.slice(3).map(t => `<p>${t}</p>`).join('')}</details>` : ''}</div></div>${stCard}${mcCard}
      <div class="card"><div class="card-h"><h2>到期情境：轉倉 vs 不轉倉</h2><span class="muted">總損益（元）${isFinite(entry) ? '，從你的成交均價算' : '，從今天平倉價算（填成交均價會更準）'}</span></div>
        <div class="table-wrap"><table class="cmp hdgtbl"><thead><tr><th>結算時台指</th><th>不轉倉<br><small>${d5(Ro.c)} 結算</small></th><th>轉倉<br><small>${d5(Ro.c)} 當天帳面</small></th><th>轉倉<br><small>${d5(Rt.c)} 結算</small></th><th>差別<br><small>兩個結算比</small></th></tr></thead><tbody>${scen.map(x => `<tr><td>${x.m === 0 ? '持平' : (x.m > 0 ? '漲 ' : '跌 ') + Math.round(Math.abs(x.m) * 100) + '%'}<br><small>${f0(x.St)}</small></td><td class="${cls(x.stay)}">${wan(x.stay, 1)}</td><td class="${cls(x.day)}">${wan(x.day, 1)}</td><td class="${cls(x.roll)}">${wan(x.roll, 1)}</td><td class="${cls(x.roll - x.stay)}">${wan(x.roll - x.stay, 1)}</td></tr>`).join('')}</tbody></table></div>
        <p class="note" style="padding:0;margin-top:6px">怎麼看：<b>「不轉倉」跟「${d5(Ro.c)} 當天帳面」比</b>，是同一天、同一個台指點位；「${d5(Rt.c)} 結算」是一路放到新到期日的結果。已扣估計稅費。</p>${brk}<details class="adv"><summary>欄位怎麼算</summary><p class="note" style="padding:0"><b>「${d5(Ro.c)} 當天帳面」</b>是同一天比較：舊部位結算那天，如果轉倉了，新部位還沒到期、用模型估的市值（波動率不變、用買賣中價，真的平倉還要再扣滑價）。這欄和「不轉倉」才是同一天、同一個台指點位的比較；「${d5(Rt.c)} 結算」則是一路放到新到期日、台指剛好也在同一點位的結果。稅費以期交稅 0.1%、手續費每口約 ${FEE_PER_LOT} 元估計，依券商而定。</p></details><p class="note" style="padding:0">不構成投資建議。</p></div>
      <div class="card"><div class="card-h"><h2>可以轉去哪？</h2><span class="muted">${legTxt(Ro.c, K)} 的轉倉候選（只列成交量普通以上的到期日），點一列套用</span></div>
        <div class="table-wrap"><table class="cmp rlcand"><thead><tr><th>到期</th><th>履約價</th><th>${side === 's' ? '賣出價' : '買進價'}</th><th>轉倉淨收付</th><th>時間價值<br><small>每天</small></th><th>價外機率</th><th>量</th></tr></thead><tbody>${cands.map(x => `<tr data-to="${x.c.code}" data-k="${x.k}" class="${x.on ? 'on' : ''}"><td>${d5(x.c)}${P.rec.has(x.c.code) ? ' <b class="rec">推薦</b>' : ''}<br><small>${daysLeft(x.c.expiry)} 天</small></td><td>${f0(x.k)}${x.k === K ? '<br><small>同履約價</small>' : ''}</td><td>${f0(x.l.px, 1)}<br><small class="sgt g${x.l.sgr.g}">點差${x.l.sgr.name}</small></td><td class="${cls(x.nc)}">${wan(x.nc, 1)}</td><td>${f0(x.l.tv, 1)}<br><small>${f0(x.tvd, 1)}</small></td><td>${pct(x.l.otm, 0)}</td><td>${LIQ_TXT[x.q.lv]}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  $('rlLearn').addEventListener('click', () => { setTab('learn'); requestAnimationFrame(() => { const el = document.getElementById('Lu'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); });
  const rollSet = (k, v) => { ROLL[k] = v; rollSave(); renderRoll(); };
  $('rollIn').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (!b) return; const g = b.parentElement.id; if (g === 'rlSide') rollSet('side', b.dataset.v); else if (g === 'rlType') { ROLL.k = ''; rollSet('type', b.dataset.v); } else if (g === 'rlMode') { if (b.dataset.v === 'pick') ROLL.k2 = $('rlK2').value; rollSet('mode', b.dataset.v); } });
  $('rlCode').addEventListener('change', e => { ROLL.k = ROLL.k; rollSet('code', e.target.value); });
  $('rlK').addEventListener('change', e => rollSet('k', +e.target.value));
  $('rlTo').addEventListener('change', e => rollSet('to', e.target.value));
  $('rlK2').addEventListener('change', e => { ROLL.mode = 'pick'; rollSet('k2', +e.target.value); });
  $('rlQty').addEventListener('input', e => { if (+e.target.value >= 1) rollSet('qty', +e.target.value); });
  $('rlEntry').addEventListener('input', e => rollSet('entry', e.target.value));
  $('rollOut').addEventListener('click', e => { const tr = e.target.closest('tr[data-to]'); if (!tr) return; ROLL.to = tr.dataset.to; ROLL.k2 = +tr.dataset.k; ROLL.mode = 'pick'; rollSave(); renderRoll(); $('rollOut').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  // 對沖分頁內切換：正股對沖／選擇權轉倉
  const hzSet = z => { S.hz = z; document.querySelectorAll('#hzSeg button').forEach(b => b.classList.toggle('on', b.dataset.z === z)); $('hdgZone').hidden = z !== 'hdg'; $('rollZone').hidden = z !== 'roll'; try { localStorage.setItem('hz', z); } catch (_) { } if (z === 'roll') renderRoll(); };
  $('hzSeg').addEventListener('click', e => { const b = e.target.closest('button[data-z]'); if (b) hzSet(b.dataset.z); });
  hzSet(new URLSearchParams(location.search).get('go') === 'roll' ? 'roll' : (() => { try { return localStorage.getItem('hz') || 'hdg'; } catch (_) { return 'hdg'; } })());
  // ---------- 樂透型買方（兼避險） ----------
  let lottoX = -0.05;
  function renderLotto() {
    const el = $('lottoOut'), R = S.R; if (!el || !R) return;
    const down = lottoX < 0, t = down ? 'P' : 'C', St = R.F * (1 + lottoX), COSTP = 1;
    $('lottoSub').textContent = `${R.c.expiry.slice(5).replace('-', '/')} 到期・${R.night ? (R.night.idx ? '已依今天收盤估價' : '已依夜盤調整') : pxWhen(R)}`;
    // 候選：價外、買價 ≥ 1 點、|Delta| ≤ 0.35、在情境價附近（買得到的價格用委賣價）
    const cands = R.rows.filter(r => r.s[t] && (down ? r.k < R.F : r.k > R.F)).map(r => {
      const o = r.s[t], px = down ? r.pb : r.cb, d = Math.abs(o.delta), intr = down ? Math.max(r.k - St, 0) : Math.max(St - r.k, 0);
      const sl = slipOf(o) || {}, cost = px + COSTP;
      return { r, k: r.k, o, px, d, intr, mult: intr / cost, net: intr - cost, be: down ? r.k - px : r.k + px, pM: down ? r.bpM : r.bcM, pW: down ? r.bpW : r.bcW, sl, liq: sl.lv !== 'hi' && o.vol > 0 };
    }).filter(x => x.px >= 1 && x.d <= 0.35 && x.d > 0);
    if (!cands.length) { el.innerHTML = '<p class="muted">這個到期日沒有可用的價外報價（買價至少 1 點、Delta 0.35 以內）。</p>'; return; }
    const show = cands.filter(x => Math.abs(x.k - St) <= Math.max(1200, Math.abs(R.F - St) * 0.6)).sort((a, b) => down ? b.k - a.k : a.k - b.k).slice(0, 10);
    const pool = cands.filter(x => x.liq && x.net > 0), best = pool.sort((a, b) => b.mult - a.mult)[0];
    const row = x => `<tr class="${best && x.k === best.k ? 'sel' : ''}"><td>${best && x.k === best.k ? '⭐ ' : ''}<b>${f0(x.k)}${t}</b><small>Δ ${x.d.toFixed(2)}${x.d <= 0.08 ? '・🎰' : ''}${x.liq ? '' : '・<span class="down">量少/價差大</span>'}</small></td><td>${f0(x.px, 1)}<small>${f0(x.px * M.MULT)} 元</small></td><td class="${cls(x.net)}">${x.net > 0 ? `${f0(x.mult, 1)} 倍` : '歸零'}<small>${sgnTxt(x.net * M.MULT)} 元</small></td><td>${pct(x.pM, 0)}<small>模型 ${pct(x.pW, 0)}</small></td></tr>`;
    // 避險：搭配本站推薦的賣方單腳（同方向），情境價時每口賣方要幾口樂透單才打平
    const sh = down ? R.spC : R.scC; let hedge = '';
    if (sh) {
      const sk = sh.k, cr = down ? sh.ps : sh.cs, loss = (down ? Math.max(sk - St, 0) : Math.max(St - sk, 0)) - cr - COSTP;
      // 避險腳要比賣出腳更價外（否則等於平倉），在情境價能賺錢，選「打平所需總成本」最低的
      const hc = cands.filter(x => x.liq && x.net > 0 && (down ? x.k < sk : x.k > sk)).map(x => ({ x, n: Math.ceil(loss / x.net) })).sort((a, b) => a.n * (a.x.px + COSTP) - b.n * (b.x.px + COSTP))[0];
      if (loss > 0 && !hc) hedge = `<p class="btplain">🛡️ 本站推薦的「賣 ${f0(sk)}${t}」在${down ? '跌' : '漲'}到 ${f0(St)} 時每口賠 ${f0(loss * M.MULT)} 元，但比它更價外、又有成交量的履約價在這個情境都賺不到錢，樂透單擋不住，建議直接做價差單或設停損。</p>`;
      else if (loss > 0) {
        const n = hc.n, h = hc.x, costN = n * (h.px + COSTP), keep = cr - costN;
        hedge = `<p class="btplain">🛡️ <b>拿來避險</b>：本站推薦的「賣 ${f0(sk)}${t}」收 ${f0(cr, 1)} 點，指數${down ? '跌' : '漲'}到 ${f0(St)} 時每口賠 <b class="down">${f0(loss * M.MULT)} 元</b>。每賣 1 口，搭配買 <b>${n} 口 ${f0(h.k)}${t}</b>（最省的組合）就能在這個情境打平；代價是每次花 ${f0(costN, 1)} 點，${keep > 0 ? `權利金淨收剩 <b>${f0(keep, 1)} 點</b>（${pct(keep / cr, 0)}）` : '<b class="down">避險成本比收到的權利金還多，不划算</b>，可改用價差單'}。${down ? '跌得比情境更深時，樂透單賺更多，可以繼續抵銷。' : ''}</p>`;
      } else hedge = `<p class="btplain">🛡️ 本站推薦的「賣 ${f0(sk)}${t}」在${down ? '跌' : '漲'}到 ${f0(St)} 時還不會虧損，這個情境不需要避險；可改選更大的${down ? '跌' : '漲'}幅看看。</p>`;
    }
    el.innerHTML = `<p class="btplain">情境：到期時指數${down ? '跌' : '漲'} ${pct(Math.abs(lottoX), 0)}，約 <b>${f0(St)}</b>（目前遠期價 ${f0(R.F)}）。${best ? `⭐ 這個情境下報酬倍數最高、又有成交量的是 <b>${f0(best.k)}${t}</b>：買價 ${f0(best.px, 1)} 點（${f0(best.px * M.MULT)} 元），${down ? '跌' : '漲'}到 ${f0(St)} 可回收 <b class="up">${f0(best.mult, 1)} 倍</b>；但市場估計到期能賺錢的機率只有 <b>${pct(best.pM, 0)}</b>。` : '這個情境下沒有能賺錢、又有成交量的履約價，試試更大的幅度。'}</p>
      <div class="table-wrap"><table class="cmp lotto"><thead><tr><th>履約價</th><th>買價</th><th>情境到期</th><th>勝率</th></tr></thead><tbody>${show.map(row).join('')}</tbody></table></div>
      ${hedge}
      <p class="note" style="padding:0;margin-top:6px">買價用收盤委賣價（實際要付的價格），倍數＝情境到期價值 ÷（買價＋1 點成本）。「勝率」＝到期越過損益兩平、真的賺錢的機率（大字＝市場隱含、小字＝技術模型）。樂透單<b>大部分時間會歸零</b>，期望值通常是負的；只用輸得起的小錢，當成保險費或彩券，不要重壓。<button class="link" id="lottoBt">看這類買法過去一年的回測 ›</button></p>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#lottoSeg button'); if (b) { lottoX = +b.dataset.x; $('lottoSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderLotto(); return; }
    if (e.target.id === 'lottoBt') { const s = lottoX < 0 ? 'lp' : 'lc'; $('btStrat').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.s === s)); $('btDelta').value = '0.05'; $('btDte').value = '5'; renderHistBt(); $('btCard').scrollIntoView({ block: 'start', behavior: 'instant' }); }
  });
  // 保證金：用期交所「目前」公告的 A/B/C 值，依進場時指數與現在指數的比例縮放（期交所會隨指數與波動調整，歷史值未保存，屬近似）
  function btMargin(r) {
    if (!S.margin || !S.R || !(S.R.idxPx > 0)) return null;
    const base = S.R.idxPx, sc = f => ({ A: { init: S.margin.A.init * f }, B: { init: S.margin.B.init * f }, C: { init: S.margin.C.init * f } });
    const rows = r.trades.map(t => { const mg = M.positionMargin(t.L, t.F, sc(t.F / base), 'init').total; return { t, mg, roi: mg > 0 ? t.pnl * Hist.MULT / mg : NaN, out: t.stop ? t.stop.d : t.e }; });
    const ok = rows.filter(x => x.mg > 0); if (!ok.length) return null;
    // 同時持有：每個交易日加總還沒出場的部位保證金，取最大值＝要準備的資金
    const days = [...new Set(ok.flatMap(x => [x.t.d, x.out]))].sort((a, b) => a - b);
    let peak = 0, peakN = 0; for (const d of days) { const open = ok.filter(x => x.t.d <= d && x.out >= d); const m = open.reduce((a, x) => a + x.mg, 0); if (m > peak) { peak = m; peakN = open.length; } }
    const total = r.total * Hist.MULT, span = Math.max(30, (new Date(Hist.ds(r.to)) - new Date(Hist.ds(ok[0].t.d))) / 864e5);
    const roiS = ok.map(x => x.roi).sort((a, b) => a - b);
    return { rows, byTrade: new Map(rows.map(x => [x.t, x])), avg: ok.reduce((a, x) => a + x.mg, 0) / ok.length, meanRoi: ok.reduce((a, x) => a + x.roi, 0) / ok.length, worstRoi: roiS[0], bestRoi: roiS[roiS.length - 1], peak, peakN, ret: total / peak, annual: total / peak * 365 / span, span, date: S.margin.date };
  }
  let btMetric = 'win';
  const wan = (v, sg) => (sg && v > 0 ? '+' : '') + (Math.abs(v) >= 1e4 ? (v / 1e4).toFixed(1) + '萬' : f0(v));
  const STOP_SHORT = { none: '不停損', x1: '賠 1 倍', x2: '賠 2 倍', x3: '賠 3 倍', touch: '越過賣價' };
  const btParams = () => ({ strat: ($('btStrat').querySelector('.on') || {}).dataset?.s || 'sp', dte: +$('btDte').value, delta: +$('btDelta').value, width: +$('btWidth').value, kind: $('btKind').value, stop: $('btStop').value });
  function renderHistBt() {
    const el = $('btHOut'); if (!el) return;
    if (!Hist.ready()) { el.innerHTML = location.protocol.startsWith('http') ? '<p class="muted">歷史資料載入中…</p>' : '<p class="muted">歷史回測需用雲端網址或 start.bat 開啟。</p>'; return; }
    const p = btParams(), wing = ['bps', 'bcs', 'ic'].includes(p.strat), isLong = ['lp', 'lc'].includes(p.strat); $('btWidth').disabled = !wing;
    $('btStop').disabled = isLong; if (isLong) p.stop = 'none'; $('btDeltaL').textContent = isLong ? '買進腳 Delta' : '賣出腳 Delta';
    const r = Hist.backtest(p);
    if (!r || !r.n) { el.innerHTML = '<p class="muted">這組條件在過去一年找不到符合的交易（可能沒有接近該 Delta 的履約價，或權利金不到 1 點）。</p>'; $('btHSub').textContent = ''; return; }
    $('btHSub').textContent = `${Hist.ds(r.from).slice(2).replace(/-/g, '/')}～${Hist.ds(r.to).slice(2).replace(/-/g, '/')}・${r.n} 筆`;
    const st = (t, v, d, c) => `<div class="bst"><div class="t">${t}</div><div class="v ${c || ''}">${v}</div><div class="d">${d || ''}</div></div>`, y = v => f0(v * Hist.MULT);
    const worst = r.trades.slice().sort((a, b) => a.pnl - b.pnl).slice(0, 5);
    // 勝率熱力圖：顏色＝勝率，下方小字＝平均每筆（元）；點一格就套用該設定
    const g = Hist.grid(p), cells = g.flat().filter(c => c.n), isWin = btMetric === 'win';
    const ws = cells.map(c => c.win), wlo = Math.min(...ws), whi = Math.max(...ws), mx = Math.max(1, ...cells.map(c => Math.abs(c.mean)));
    // 勝率用藍色深淺（避免和漲紅跌綠混淆）；平均損益沿用台股慣例：賺＝紅、賠＝綠
    const bg = c => { if (isWin) { const x = whi > wlo ? (c.win - wlo) / (whi - wlo) : 1; return `rgba(64,128,255,${(0.12 + x * 0.68).toFixed(2)})`; } const a = (0.15 + Math.min(1, Math.abs(c.mean) / mx) * 0.7).toFixed(2); return c.mean >= 0 ? `rgba(246,70,93,${a})` : `rgba(31,191,117,${a})`; };
    const cell = c => `<td data-dte="${c.dte}" data-delta="${c.delta}" class="${c.dte === p.dte && c.delta === p.delta ? 'sel' : ''}" style="background:${bg(c)}" title="${c.n} 筆・勝率 ${pct(c.win, 0)}・平均 ${sgnTxt(c.mean * Hist.MULT)} 元・最慘 ${f0(c.worst * Hist.MULT)} 元">${isWin ? `<b>${pct(c.win, 0)}</b><small>${c.mean < 0 ? '⚠' : ''}${sgnTxt(c.mean * Hist.MULT)}</small>` : `<b>${sgnTxt(c.mean * Hist.MULT)}</b><small>勝 ${pct(c.win, 0)}</small>`}<small>${c.n} 筆</small></td>`;
    const hm = `<div class="bth-h"><h4 class="subh">地圖：Delta × 進場天數<small>（${$('btStrat').querySelector('.on')?.textContent || ''}・${Hist.STOPS[p.stop]}）</small></h4><div class="seg sm" id="btMetric"><button data-m="win" class="${isWin ? 'on' : ''}">看勝率</button><button data-m="mean" class="${isWin ? '' : 'on'}">看平均賺賠</button></div></div>
      <div class="table-wrap"><table class="btmap"><thead><tr><th>進場＼Delta</th>${Hist.DELTAS.map(x => `<th>${x.toFixed(2)}</th>`).join('')}</tr></thead><tbody>${g.map(rw => `<tr><th>前 ${rw[0].dte} 天</th>${rw.map(c => c.n ? cell(c) : '<td class="na">—</td>').join('')}</tr>`).join('')}</tbody></table></div>
      <p class="note" style="padding:0;margin:4px 0 10px">👆 <b>點任一格</b>，下面就顯示那個組合的完整結果（表格可左右滑）。${isWin ? `藍色越深＝勝率越高（${pct(wlo, 0)}～${pct(whi, 0)}）；第二行是平均每筆賺賠（元／組），⚠ 代表<b>勝率高但平均是賠的</b>：小賺多次、大賠一次。` : '紅色＝平均賺錢、綠色＝平均賠錢（顏色越深金額越大），單位：元／組。'}</p>`;
    const row = t => `<tr><td>${Hist.ds(t.e).slice(2).replace(/-/g, '/')}<small>${Hist.ds(t.d).slice(5).replace('-', '/')} 進場・結算 ${f0(t.S)}</small>${t.stop ? `<small class="stp">⛔ ${Hist.ds(t.stop.d).slice(5).replace('-', '/')} 停損出場</small>` : ''}</td><td>${t.legs.replace(/、/g, '<br>')}<small>收 ${f0(t.credit, 1)} 點</small></td><td class="${cls(t.pnl)}">${sgnTxt(t.pnl, 0)} 點<small>${sgnTxt(t.pnl * Hist.MULT)} 元</small>${roiTxt(t)}${t.stop ? `<small class="muted">不停損 ${sgnTxt(t.holdPnl, 0)}</small>` : ''}</td></tr>`;
    const thead = '<thead><tr><th>到期</th><th>組合</th><th>損益</th></tr></thead>';
    const mg = btMargin(r), roiTxt = t => { const x = mg && mg.byTrade.get(t); return x && isFinite(x.roi) ? `<small class="${cls(x.roi)}">保證金報酬 ${sgnTxt(x.roi * 100, 0)}%</small>` : ''; };
    const big = r.trades.filter(t => t.pnl < 0).sort((a, b) => a.pnl - b.pnl), gain = r.trades.filter(t => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
    let k = 0, acc = 0; while (k < big.length && acc < gain) acc += -big[k++].pnl;
    const plain = r.total >= 0 ? `過去一年照這個規則做 ${r.n} 次，賺 ${r.trades.filter(t => t.pnl > 0).length} 次，<b class="up">累計賺 ${f0(r.total * Hist.MULT)} 元</b>（每次 1 組）。最慘一次賠 ${f0(-r.worst * Hist.MULT)} 元，要確定自己扛得住。` : `過去一年照這個規則做 ${r.n} 次，賺 ${r.trades.filter(t => t.pnl > 0).length} 次，但<b class="down">累計賠 ${f0(-r.total * Hist.MULT)} 元</b>${k > 0 && k <= 5 ? `——光是最慘的 ${k} 次就把所有獲利吐光` : ''}。`;
    const cmp = isLong ? '' : Object.keys(Hist.STOPS).map(s => { const x = s === p.stop ? r : Hist.backtest({ ...p, stop: s }); return x && x.n ? `<tr class="${s === p.stop ? 'sel' : ''}" data-stop="${s}"><td>${STOP_SHORT[s]}</td><td>${pct(x.win, 0)}</td><td class="${cls(x.mean)}">${sgnTxt(x.mean * Hist.MULT)}</td><td class="down">${wan(x.worst * Hist.MULT)}</td><td class="${cls(x.total)}">${wan(x.total * Hist.MULT, 1)}</td></tr>` : ''; }).join('');
    el.innerHTML = hm + `<h4 class="subh">選定：進場前 ${p.dte} 天・Delta ${p.delta.toFixed(2)}・${Hist.STOPS[p.stop]}</h4>
      <p class="btplain">${plain}${p.dte >= 7 ? `<br><span class="muted">⚠ 到期前 ${p.dte} 天時這個契約通常還不是主力、成交量很少，回測用的收盤委買委賣價不一定真的成交得到；到期前 1～5 天的結果比較可信。</span>` : ''}</p><div class="bstats">
        ${st('勝率', pct(r.win, 0), `${r.n} 筆中賺錢的比例`, r.win >= 0.5 ? 'up' : 'down')}
        ${st('平均每筆', `${sgnTxt(r.mean, 1)} 點`, `≈ ${sgnTxt(r.mean * Hist.MULT)} 元／組`, cls(r.mean))}
        ${st('累計損益', `${sgnTxt(r.total * Hist.MULT)} 元`, `每次 1 組，共 ${r.n} 次`, cls(r.total))}
        ${st('最慘一筆', `${y(r.worst)} 元`, `最好一筆 ${sgnTxt(r.best * Hist.MULT)} 元`, 'down')}
        ${st('最大回落', `${y(r.mdd)} 元`, '累計損益從高點最多掉多少', 'down')}
        ${isLong ? (() => { const big = r.trades.filter(t => t.pnl >= 4 * -t.credit).length, mx = Math.max(...r.trades.map(t => (t.pnl - t.credit) / -t.credit)); return st('大賺（賺 4 倍以上）', `${big} 次`, `${r.n} 次中；最多一次回收成本的 ${f0(mx, 0)} 倍`, big ? 'up' : ''); })() : p.stop === 'none' ? st('被打穿比例', pct(r.breach, 0), '結算價越過賣出履約價') : st('停損觸發', pct(r.stopped, 0), `停損讓累計${r.saved >= 0 ? '少賠' : '多賠'} ${f0(Math.abs(r.saved) * Hist.MULT)} 元（不停損累計 ${sgnTxt(r.holdTotal * Hist.MULT)} 元）`, r.saved >= 0 ? 'up' : 'down')}
        ${isLong ? st('平均買進成本', `${f0(-r.avgCredit, 1)} 點`, `≈ ${f0(-r.avgCredit * Hist.MULT)} 元／口（扣成本前）`) : st('平均收權利金', `${f0(r.avgCredit, 1)} 點`, `≈ ${f0(r.avgCredit * Hist.MULT)} 元（扣成本前）`)}
        ${isFinite(r.avgWin) && isFinite(r.avgLoss) ? st('賺一次／賠一次', `${f0(r.avgWin * Hist.MULT)}／${f0(r.avgLoss * Hist.MULT)} 元`, `勝率要 ${pct(r.beWin, 0)} 以上才打平，實際 ${pct(r.win, 0)}`, r.win >= r.beWin ? 'up' : 'down') : st('賺一次／賠一次', '—', '沒有同時出現賺和賠，無法比較')}
        ${st('獲利因子', isFinite(r.pf) ? r.pf.toFixed(2) : '—', isFinite(r.pf) ? `每賠 1 元，賺回 ${r.pf.toFixed(2)} 元；大於 1 才是賺` : '這段期間沒有賠過，無法計算', isFinite(r.pf) ? (r.pf >= 1 ? 'up' : 'down') : '')}
        ${st('最長連續虧損', `${r.streak} 次`, '資金和心理都要撐得過')}
      </div>
      ${mg ? `<h4 class="subh">用保證金看報酬<small>（每次 1 組）</small></h4>
      <p class="btplain">照這個規則做，帳戶最多同時押了 <b>${f0(mg.peak)} 元</b>保證金（同時持有 ${mg.peakN} 組），這段期間${r.total >= 0 ? '賺' : '賠'}了 ${f0(Math.abs(r.total * Hist.MULT))} 元，等於準備的資金${mg.ret <= -1 ? `<b class="down">全部賠光還倒貼</b>（${sgnTxt(mg.ret * 100, 0)}%）` : `報酬率 <b class="${cls(mg.ret)}">${sgnTxt(mg.ret * 100, 1)}%</b>，約年化 <b class="${cls(mg.annual)}">${sgnTxt(mg.annual * 100, 1)}%</b>`}。${mg.worstRoi < -1 ? `<br>⚠ 最慘一筆虧掉<b class="down">保證金的 ${f0(-mg.worstRoi * 100)}%</b>，<b>賠的比押的保證金還多</b>，帳戶要另外準備錢，否則會被追繳或砍倉。` : mg.worstRoi < -0.5 ? `<br>⚠ 最慘一筆虧掉保證金的 ${f0(-mg.worstRoi * 100)}%，行情不利時很可能先被追繳保證金。` : ''}</p>
      <div class="bstats">
        ${st('每組保證金', `${wan(mg.avg)} 元`, '進場時原始保證金平均')}
        ${st('要準備的資金', `${wan(mg.peak)} 元`, `重疊持有最多 ${mg.peakN} 組時`)}
        ${st('每筆平均報酬', `${sgnTxt(mg.meanRoi * 100, 1)}%`, '損益 ÷ 該筆保證金', cls(mg.meanRoi))}
        ${st('最慘一筆報酬', `${sgnTxt(mg.worstRoi * 100, 0)}%`, `最好一筆 ${sgnTxt(mg.bestRoi * 100, 0)}%`, 'down')}
        ${st('期間報酬率', `${sgnTxt(mg.ret * 100, 1)}%`, '累計損益 ÷ 要準備的資金', cls(mg.ret))}
        ${st('約年化', mg.ret <= -1 ? '—' : `${sgnTxt(mg.annual * 100, 1)}%`, mg.ret <= -1 ? '已賠超過準備的資金' : `以 ${f0(mg.span)} 天換算`, cls(mg.annual))}
      </div>
      <p class="note" style="padding:0;margin:4px 0 10px">保證金用期交所目前公告的 A/B/C 值（${mg.date}），依當時指數高低等比例換算；期交所歷史上調整過的值沒有保存，所以是近似。只算進場時的原始保證金，持有期間行情不利時保證金會變高（可能被追繳），這裡沒有模擬。</p>` : ''}
      ${isLong ? `<p class="note" style="padding:0">買方樂透單：最多賠掉買進成本（不需保證金、不會被追繳），勝率很低，靠少數大跌／大漲一次賺回好幾倍。持有到結算，不設停損。</p>` : `<h4 class="subh">同一設定、不同停損方式比較<small>（點一列切換）</small></h4>
      <div class="table-wrap"><table class="cmp btstop"><thead><tr><th>停損</th><th>勝率</th><th>平均</th><th>最慘</th><th>累計</th></tr></thead><tbody>${cmp}</tbody></table></div>`}
      <h4 class="subh">資金曲線（元，每次 1 組）<small>（點／滑過圖看每一筆）</small></h4>
      ${(eqCur = equityChart(r, p)).html}
      <h4 class="subh">虧最多的 5 筆</h4>
      <div class="table-wrap"><table class="cmp bth">${thead}<tbody>${worst.map(row).join('')}</tbody></table></div>
      <details class="lq"><summary>全部 ${r.n} 筆交易</summary><div class="table-wrap"><table class="cmp bth">${thead}<tbody>${r.trades.slice().reverse().map(row).join('')}</tbody></table></div></details>
      <p class="note" style="padding:0;margin-top:8px">⚠ 說明：賣出以收盤委買價、買進以委賣價（無合理報價時用結算價），每隻腳扣 1 點成本；履約價取 Delta 最接近設定值者（由當天權利金反推）；停損只在<b>每天收盤</b>檢查（以結算價判斷、以委買委賣價平倉，平倉再扣一次成本），盤中觸價、跳空滑價與保證金追繳都沒有模擬，實際停損常會更早觸發、成交價也可能更差。台指這一年漲跌幅很大，<b>過去結果不代表未來</b>，只用來了解這類策略「通常賺多少、最慘賠多少」。</p>`;
  }
  $('btStrat').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $('btStrat').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderHistBt(); });
  ['btDte', 'btDelta', 'btWidth', 'btKind', 'btStop'].forEach(id => $(id).addEventListener('change', renderHistBt));
  const eqPick = e => { const h = e.target.closest && e.target.closest('.eqhit'); if (!h || !eqCur) return false; const i = +h.dataset.i, w = h.closest('.eqwrap'), c = w.querySelector('.eqcur'), x = eqCur.X(i).toFixed(1); c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('opacity', '.5'); w.querySelector('.eqinfo').innerHTML = eqCur.info(i); return true; };
  $('btHOut').addEventListener('mouseover', eqPick);
  $('btHOut').addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') { const t = document.elementFromPoint(e.clientX, e.clientY); if (t) eqPick({ target: t }); } });
  $('btHOut').addEventListener('click', e => {
    if (eqPick(e)) return;
    const mb = e.target.closest('#btMetric button'); if (mb) { btMetric = mb.dataset.m; renderHistBt(); return; }
    const sr = e.target.closest('tr[data-stop]'); if (sr) { $('btStop').value = sr.dataset.stop; renderHistBt(); return; }
    const td = e.target.closest('td[data-dte]'); if (!td) return; $('btDte').value = td.dataset.dte; $('btDelta').value = String(+td.dataset.delta); renderHistBt(); });
  Hist.load().then(() => { if (S.R) { renderIvHist(S.R); renderRiskAlert(S.R); } renderHistBt(); });
  // 總覽的風控提醒：到期天數、波動率、當日大波動、連假、個人資金設定
  function renderRiskAlert(R) {
    const el = $('riskAlert'); if (!el) return;
    const out = [], days = daysLeft(R.c.expiry), tx = S.ch.taiex, c = riskCfg();
    out.push(days <= 2 ? `<b class="down">${days < 1 ? '今天到期（13:30 收盤結算）' : '剩 ' + days + ' 個交易日'}</b>：Gamma 風險很高，指數小動作就讓損益大幅變化，賣方宜提早平倉或減碼。` : days <= 5 ? `剩 ${days} 個交易日：時間價值流失快，但價平附近的部位對指數變動越來越敏感。` : `剩 ${days} 個交易日：可分批建倉，記得事先設好停損。`);
    if (R.sm.atm > 0 && R.hvA > 0) out.push(R.sm.atm < R.hvA * 0.97 ? `市場 IV ${pct(R.sm.atm, 0)} 低於近 20 日實際波動 ${pct(R.hvA, 0)}：<b>權利金偏便宜</b>，賣方收到的保護較少。` : `市場 IV ${pct(R.sm.atm, 0)}、近 20 日實際波動 ${pct(R.hvA, 0)}：${R.sm.atm > R.hvA * 1.03 ? '權利金偏貴，對賣方較有利，但通常代表市場預期有事件' : '兩者接近，定價大致合理'}。`);
    const ivs = ivStatsNow(R); if (ivs) out.push(`IV 位於過去一年的 <b>${pct(ivs.pctile, 0)} 百分位</b>（${ivs.pctile >= 0.8 ? '偏高：權利金貴，但常伴隨大波動' : ivs.pctile <= 0.2 ? '偏低：權利金便宜，賣方保護少' : '中間'}）。`);
    if (tx && Math.abs(tx.pct) >= 1.5) out.push(`最近一日加權指數 ${sgnTxt(tx.pct, 2)}%，<b>波動放大</b>，隔天跳空的機率較高，建議降低口數。`);
    const t = twNow(), nx = new Date(t); nx.setDate(nx.getDate() + 1); let gap = 0; while (!M.isTradingDay(nx) && gap < 10) { gap++; nx.setDate(nx.getDate() + 1); }
    if (gap >= 2) out.push(`下一個交易日前有 <b>${gap + 1} 天</b>不開盤（週末或連假），賣方要承擔期間國際行情的跳空風險。`);
    out.push(c.cap > 0 ? `依你的設定：單筆最多賠 <b>${f0(c.cap * c.pct)} 元</b>（資金 ${pct(c.pct, 0)}），保證金最多用 <b>${f0(c.cap * c.mg)} 元</b>。` : '到「策略」頁的<b>風控計算機</b>輸入總資金，就能算出每個組合建議最多做幾組。');
    out.push('沒有買進保護的賣方部位（裸賣），虧損可能遠大於收到的權利金；美國 CPI、FOMC 等事件前建議減碼。');
    el.innerHTML = out.map(x => `<li>${x}</li>`).join('');
  }
  function renderOverview() {
    const R = S.R, ts = S.ts, d = R.dist, lab = scoreLabel(ts.score);
    renderRiskAlert(R); renderIvHist(R); if (Hist.ready()) renderHistBt();
    $('gauge').innerHTML = Charts.gauge(ts.score, lab.t);
    $('factorBars').innerHTML = ts.parts.map(p => {
      const w = Math.abs(p.s) * 50, left = p.s >= 0 ? 50 : 50 - w;
      return `<div class="fbar"><span class="lab">${p.name}</span><span class="bar"><i style="left:${left}%;width:${w}%;background:${p.s >= 0 ? 'var(--up)' : 'var(--down)'}"></i></span><span class="v ${cls(p.s)}">${sgnTxt(p.s * 100)}</span></div>`;
    }).join('');
    // 到期區間
    const q = x => d.quant(x), lo = q(0.01), hi = q(0.99), P = v => ((v - lo) / (hi - lo) * 100).toFixed(2) + '%';
    const up = d.above(R.F);
    $('rangeSub').textContent = `${R.c.expiry.slice(5)}・${leftTxt(R.c.expiry)}`;
    const mks = [[R.F, '#fff', '市場預估 ' + f0(R.F), 'top'], [d.median, 'var(--accent)', '', 'top']];
    if (R.spC) mks.push([R.spC.k, 'var(--put)', '賣Put ' + f0(R.spC.k), 'bot']);
    if (R.scC) mks.push([R.scC.k, 'var(--call)', '賣Call ' + f0(R.scC.k), 'bot']);
    $('rangeViz').innerHTML = `
      <div class="probsplit"><div class="pu" style="width:${(up * 100).toFixed(1)}%">漲 ${pct(up)}</div><div class="pd" style="width:${((1 - up) * 100).toFixed(1)}%">跌 ${pct(1 - up)}</div></div>
      <div class="rangebar">
        <div class="r2" style="left:${P(q(0.0228))};width:calc(${P(q(0.9772))} - ${P(q(0.0228))})"></div>
        <div class="r1" style="left:${P(q(0.1587))};width:calc(${P(q(0.8413))} - ${P(q(0.1587))})"></div>
        ${mks.filter(m => m[0] > lo && m[0] < hi).map(m => `<div class="mk ${m[3]}" style="left:${P(m[0])};background:${m[1]}"><span style="color:${m[1]}">${m[2]}</span></div>`).join('')}
      </div>
      <div class="rv-rows">
        <div>7 成機率區間<b>${f0(q(0.1587))}～${f0(q(0.8413))}</b></div><div>95% 機率區間<b>${f0(q(0.0228))}～${f0(q(0.9772))}</b></div>
        <div>一般會動<b>±${f0(d.s * R.F)} 點</b></div><div>模型預估中心<b class="${cls(d.median - R.F)}">${f0(d.median)}</b></div>
        <div>最大痛點<b>${f0(R.maxPain)}</b></div><div>預期波動 IV<b>${pct(R.sm.atm)}</b></div>
      </div>
      <p class="note" style="padding:0;margin:6px 0 0">「市場預估」＝選擇權價格推算的到期中心；「賣Put／賣Call」＝網站推薦的履約價。7 成／95% 機率區間＝到期指數大概率落在的範圍（即 1σ、2σ）；最大痛點＝買方整體最不賺的結算價。</p>`;
    // 波動率
    const vmax = Math.max(R.sm.atm || 0, R.hvA, R.hv60A, R.pkA, 0.1) * 1.1;
    const vb = (name, v, col) => `<div class="vbar"><div class="h"><span>${name}</span><b>${pct(v)}</b></div><div class="t"><i style="width:${(v / vmax * 100).toFixed(1)}%;background:${col}"></i></div></div>`;
    const ivhv = R.sm.atm - R.hvA;
    $('volViz').innerHTML = vb('市場預期波動（IV，選擇權價格反推）', R.sm.atm, 'var(--accent)') + vb('最近 20 天實際波動（HV20）', R.hvA, 'var(--accent2)') +
      `<div class="vtag">${!(R.sm.atm > 0) ? '無法取得隱含波動率' : ivhv > 0.03 ? '🟠 IV 高於最近 20 日實際波動 → <b>權利金偏貴，有利賣方</b>' : ivhv < -0.03 ? '🔵 IV 低於最近 20 日實際波動 → <b>權利金偏便宜，賣方需謹慎</b>' : '⚪ IV 與實際波動接近，定價合理'}</div><p class="note" style="padding:0;margin:4px 0 0">兩個都是年化數字：越高代表市場越不平靜。市場預期（IV）比最近實際波動高，權利金就偏貴、對賣方有利；反過來就偏便宜。</p>` +
      `<details class="adv"><summary>進階數字</summary>${vb('最近 60 天實際波動（HV60）', R.hv60A, '#6b8fd6') + vb('校正後 HV（依回測放大）', R.hvCal, '#8a7bd1') + vb('本站模型採用（IV 75%＋HV 25%）', R.sigA, '#d18a3b') + vb('日盤高低價波動（僅參考）', R.pkA, '#4b5263')}</details>`;
    // 價位階梯：統一換算成「加權指數點位」（TXO 結算標的）。期貨波段高低點 − 當日期現貨基差；選擇權履約價本身即指數點位
    const ix = indexRef(R), c = ix.now, lv = [];
    R.res.slice().reverse().forEach((x, i) => lv.push({ t: '壓力' + (R.res.length - i), p: x.p - ix.basis, cls: 'res' }));
    if (R.callWall) lv.push({ t: 'Call牆', p: R.callWall.k, cls: 'res' });
    lv.push({ t: ix.label, p: c, cls: 'now' });
    if (R.putWall) lv.push({ t: 'Put牆', p: R.putWall.k, cls: 'sup' });
    R.sup.forEach((x, i) => lv.push({ t: '支撐' + (i + 1), p: x.p - ix.basis, cls: 'sup' }));
    lv.sort((a, b) => b.p - a.p);
    $('ladder').innerHTML = `<div class="ladder">${lv.map(x => `<div class="lrow ${x.cls}"><span class="tg">${x.t}</span><span class="p">${f0(x.p)}</span><span class="dist ${cls(x.p - c)}">${x.cls === 'now' ? '' : sgnTxt((x.p / c - 1) * 100, 1) + '%'}</span></div>`).join('')}</div>`;
    // 推薦策略迷你
    const pref = ts.score >= 0.15 ? 'sp' : ts.score <= -0.15 ? 'sc' : 'ic';
    const mini = (key, nm, k, w, sub) => `<div class="smc ${pref === key ? 'fav' : ''}" data-goto="strat"><div class="ring" style="--p:${(w * 100).toFixed(0)};--c:${w >= R.target ? 'var(--accent)' : 'var(--accent2)'}"><b>${Math.round(w * 100)}%</b></div><div><div class="nm">${nm}${pref === key ? ' ★' : ''}</div><div class="k">${k}</div><div class="s">${sub}</div></div></div>`;
    $('stratMini').innerHTML =
      (R.spC ? mini('sp', 'Sell Put', f0(R.spC.k) + ' P', R.spC.spW, `收 ${f0(R.spC.ps, 1)} 點・期望值 ${sgnTxt(R.spC.spEV, 1)}`) : '') +
      (R.scC ? mini('sc', 'Sell Call', f0(R.scC.k) + ' C', R.scC.scW, `收 ${f0(R.scC.cs, 1)} 點・期望值 ${sgnTxt(R.scC.scEV, 1)}`) : '') +
      (R.ic ? mini('ic', '雙賣區間', `${f0(R.ic.put.k)}/${f0(R.ic.call.k)}`, R.ic.win, `收 ${f0(R.ic.credit, 1)} 點・期望值 ${sgnTxt(R.ic.ev, 1)}`) : '') ||
      '<p class="muted">此門檻下無合適履約價，可到 T字報價 調低門檻。</p>';
    $('scoreBadge').className = 'badge ' + lab.c; $('scoreBadge').textContent = `${sgnTxt(ts.score * 100)}｜${lab.t}`;
    const A = analysisText(R);
    $('anaSummary').innerHTML = A.summary;
    renderSettle(R);
    renderVerify(R);
  }

  // ---------- 結算規則（依期交所臺指選擇權契約規格） ----------
  function renderSettle(R) {
    const ix = indexRef(R);
    $('settleSub').textContent = `${R.c.code}・${R.c.expiry.replace(/-/g, '/')}（週${weekday(R.c.expiry)}）`;
    $('settleRule').innerHTML = `<div class="rv-rows">
        <div>結算標的<b>臺灣加權股價指數</b></div><div>履約型態<b>歐式（到期日自動履約）</b></div>
        <div>最後交易日<b>${R.c.expiry.slice(5).replace('-', '/')} 13:30 止</b></div><div>契約乘數<b>每點 50 元</b></div>
        <div>最後結算價<b>13:00～13:30 指數簡單平均</b></div><div>交割方式<b>現金結算</b></div>
        <div>加權指數（${ix.date.slice(5)}）<b>${f0(ix.now, 2)}${ix.exact ? '' : '（估）'}</b></div><div>市場預估到期中心（遠期價）<b>${f0(R.F)}</b></div>
      </div>
      <p class="note" style="padding:0;margin-top:8px">本站所有勝率都以「到期結算的加權指數」計算：Sell Put 以結算價高於損益兩平點為勝、Sell Call 以低於損益兩平點為勝。中心價採用選擇權本身推得的遠期指數（已反映該契約到期前的除息與資金成本），不是期貨價格。到期日若遇休市，依規定順延至次一營業日。</p>`;
  }

  // 台灣時間下「此刻應有的最新資料交易日」
  function expectedDataDate() {
    const tw = new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);
    const d = new Date(tw.getFullYear(), tw.getMonth(), tw.getDate()), mins = tw.getHours() * 60 + tw.getMinutes();
    // 收盤資料改由期交所下載頁、證交所報表取得（收盤後當天即有），雲端約 16:45～21:00 更新；22:00 後要求有當日資料
    if (M.isTradingDay(d) && mins >= 1320) return M.fmtDate(d);
    // 隔天早上仍有補抓（07:07～09:12），10:00 前容許落後一天
    if (mins < 600) d.setDate(d.getDate() - 1);
    do { d.setDate(d.getDate() - 1); } while (!M.isTradingDay(d));
    return M.fmtDate(d);
  }

  // ---------- 資料檢核 ----------
  function renderVerify(R) {
    const out = [], add = (lv, t, d) => out.push({ lv, t, d });
    const b = S.bars, L = b.length - 1, raw = S.raw, dd = S.opts.dataDate;
    // 1. 各來源日期
    const futDayDate = (raw.futDay || [])[0] ? M.ymd(raw.futDay[0].Date) : '-';
    const pcrDate = S.ch.pcr.length ? S.ch.pcr[S.ch.pcr.length - 1].date : '-';
    const instDate = S.ch.foreignFut ? S.ch.foreignFut.date : '-';
    const spotDate = S.ch.spot.length ? S.ch.spot[S.ch.spot.length - 1].date : '-';
    const ds = { '期貨日K': b[L].date, '期貨日報': futDayDate, '選擇權': dd, 'P/C比': pcrDate, '三大法人': instDate, '加權指數': spotDate };
    const allSame = Object.values(ds).every(v => v === dd);
    add(allSame ? 'ok' : 'warn', '各資料來源日期一致', Object.entries(ds).map(([k, v]) => `${k} ${v.slice(5)}`).join('、'));
    // 2. 資料新鮮度：依台灣時間推算「此刻應該已有」的最新交易日（交易日 17:30 後應有當日資料；雲端 15:10/17:10/21:10/隔日 08:30 更新）
    const exp = expectedDataDate(), behind = M.tradingDaysBetween(dd, exp);
    add(behind === 0 ? 'ok' : behind === 1 ? 'warn' : 'bad', '資料新鮮度', behind === 0 ? `最新交易日 ${dd}，已是目前應有的最新資料` : `資料為 ${dd}，目前應已有 ${exp} 的資料（落後 ${behind} 個交易日），雲端排程可能延遲，可按右上 ↻ 重新整理`);
    S.stale = behind;
    $('dataDate').textContent = S.pillText + (behind > 0 ? '・⚠ 資料延遲' : '');
    $('dataDate').classList.toggle('stale', behind > 0);
    if (R.live) add('ok', '盤中即時重算（本機）', `${S.liveStr.nLive} 檔權利金採期交所即時委買賣中價（${S.liveStr.time}），遠期價、IV、勝率皆即時重算；下方平價與重現檢核即以即時報價驗證`);
    // 3. 官方漲跌核對
    const fr = (raw.futDay || []).find(r => r.TradingSession === '一般' && M.ymd(r.Date) === b[L].date && String(r['ContractMonth(Week)']).trim() === b[L].month);
    if (fr) {
      const offC = M.num(fr.Last), offChg = M.num(fr.Change);
      const ok = offC === b[L].c && Math.abs(offChg - b[L].chg) < 0.5;
      add(ok ? 'ok' : 'bad', '近月期貨收盤與漲跌', `期交所 ${f0(offC)}（${sgnTxt(offChg)}、${fr['%']}）／本站 ${f0(b[L].c)}（${sgnTxt(b[L].chg)}）`);
    } else add('warn', '近月期貨收盤與漲跌', '期貨日報未含最新近月資料，無法比對');
    // 4. 基差
    const spot = S.ch.spot.length ? S.ch.spot[S.ch.spot.length - 1] : null;
    if (spot && spot.date === b[L].date) { const bs = (b[L].c - spot.c) / spot.c; add(Math.abs(bs) < 0.02 ? 'ok' : 'warn', '期現貨基差合理', `近月 ${f0(b[L].c)} − 加權 ${f0(spot.c, 2)} = ${sgnTxt(b[L].c - spot.c)}（${(bs * 100).toFixed(2)}%）`); }
    else add('warn', '期現貨基差', '加權指數日期與期貨不同，略過');
    // 5. 買賣權平價
    const near = R.strikes.filter(s => s.C && s.P && s.C.settle > 0 && s.P.settle > 0).sort((a, b2) => Math.abs(a.k - R.F) - Math.abs(b2.k - R.F)).slice(0, 7);
    const resid = near.map(s => Math.abs(s.k + s.C.settle - s.P.settle - R.F));
    const mr = Math.max(...resid);
    if (R.live) {   // 即時中價本身含買賣價差雜訊：容許範圍＝Call、Put 半價差合計 + 15 點
      const tol = Math.max(40, ...near.map(s => ((s.C.ask - s.C.bid) + (s.P.ask - s.P.bid)) / 2 + 15).filter(isFinite));
      add(mr <= tol ? 'ok' : mr <= tol * 2 ? 'warn' : 'bad', '買賣權平價（即時中價）', `價平附近 ${near.length} 檔 K+C−P 與遠期價最大偏差 ${f0(mr, 1)} 點（買賣價差容許 ${f0(tol)} 點）`);
    } else add(mr < 40 ? 'ok' : mr < 100 ? 'warn' : 'bad', '買賣權平價（結算價一致性）', `價平附近 ${near.length} 檔 K+C−P 與遠期價最大偏差 ${f0(mr, 1)} 點`);
    // 5b. 市場隱含分布能否重現期交所結算價（驗證「市場隱含勝率」的計算）
    const repr = near.filter(s => s.C.settle >= 5 && s.P.settle >= 5).map(s => {
      const c = R.mkt.p.reduce((a, v, j) => a + v * Math.max(R.mkt.S[j] - s.k, 0), 0), p = R.mkt.p.reduce((a, v, j) => a + v * Math.max(s.k - R.mkt.S[j], 0), 0);
      const e = Math.max(Math.abs(c - s.C.settle), Math.abs(p - s.P.settle));
      return { e, rel: e / Math.max(s.C.settle, s.P.settle) };
    });
    if (repr.length) {
      const mx = Math.max(...repr.map(x => x.e)), mr = Math.max(...repr.map(x => x.rel));
      const okTol = R.live ? 0.06 : 0.04;   // 即時中價含買賣價差雜訊，容許稍寬
      add(mr < okTol ? 'ok' : mr < okTol * 2 ? 'warn' : 'bad', '市場隱含分布重現權利金', `用市場隱含分布重算價平附近 ${repr.length} 檔 Call/Put，與${R.live ? '即時中價' : '期交所結算價'}最大誤差 ${f0(mx, 1)} 點（${(mr * 100).toFixed(1)}%）`);
    }
    // 6. 結算價單調性
    if (R.live) add('ok', '收盤資料專屬檢核', '即時模式下略過「權利金單調性」（即時中價可在買賣價差內波動）與「官方 Delta 比對」（官方 Delta 為昨日收盤值）');
    else {
    let viol = 0; const ks = R.strikes.filter(s => s.C && s.P);
    for (let i = 1; i < ks.length; i++) { if (ks[i].C.settle > ks[i - 1].C.settle + 0.01) viol++; if (ks[i].P.settle < ks[i - 1].P.settle - 0.01) viol++; }
    add(viol === 0 ? 'ok' : 'warn', '權利金隨履約價單調', viol === 0 ? `${ks.length} 檔履約價 Call 遞減、Put 遞增，無異常` : `發現 ${viol} 處不單調（多為冷門履約價）`);
    }
    // 7. 到期日
    add(S.opts.guessed ? 'warn' : 'ok', '契約到期日', S.opts.guessed ? `${S.opts.guessed} 個契約到期日為推算值` : `${S.opts.list.length} 個契約皆採期交所官方到期日`);
    // 8. Delta 比對
    const dv = R.live ? [] : R.strikes.flatMap(s => [s.C, s.P]).filter(o => o && !o.dEst && isFinite(o.delta) && Math.abs(o.delta) > 0.1 && Math.abs(o.delta) < 0.9);
    if (R.live) { /* 已於上方說明略過 */ }
    else if (dv.length) { const md = dv.reduce((a, o) => a + Math.abs(o.delta - o.mDelta), 0) / dv.length; add(md < 0.05 ? 'ok' : 'warn', '官方 Delta vs 模型 Delta', `${dv.length} 檔平均差 ${md.toFixed(3)}（驗證本站隱含波動率計算）`); }
    else add('warn', '官方 Delta', '未取得官方 Delta，表內 Delta 為模型值');
    // 9. 歷史資料完整性
    // 以日曆天計算：一般週末 3 天、春節等長假最多約 12 天，超過才視為缺漏
    let maxGap = 0, gapAt = '';
    for (let i = 1; i < b.length; i++) { const g = Math.round((M.toDate(b[i].date) - M.toDate(b[i - 1].date)) / 864e5); if (g > maxGap) { maxGap = g; gapAt = b[i - 1].date + '→' + b[i].date; } }
    add(maxGap <= 14 ? 'ok' : 'warn', '期貨歷史資料完整', `${b.length} 個交易日（${b[0].date} ～ ${b[L].date}），最長休市 ${maxGap} 天（${gapAt}${maxGap > 5 ? '，春節/連假' : ''}）${maxGap <= 14 ? '，無缺漏' : '，可能缺資料'}`);
    // 休市日來源
    add(S.holCount > 0 ? 'ok' : 'warn', '休市日（剩餘交易日計算）', S.holCount > 0 ? `已載入證交所官方休市表 ${S.holCount} 天；${remTxt(R)}` : '未取得證交所休市表，改用內建休市日（已含 2026/12/25 與 2027 年公告）');
    // 保證金參數
    const mgp = S.margin;
    add(mgp ? 'ok' : 'warn', '保證金參數（期交所公告）', mgp ? `A 值 ${f0(mgp.A.init)}／B 值 ${f0(mgp.B.init)}／C 值 ${f0(mgp.C.init)}（原始，${mgp.date}）` : '未取得期交所 A/B/C 值，保證金無法試算');
    // 10. 籌碼資料
    const miss = []; if (!S.ch.foreignFut) miss.push('三大法人期貨'); if (!S.ch.foreignOpt) miss.push('三大法人選擇權'); if (!S.ch.pcr.length) miss.push('P/C 比'); if (!S.ch.largeFut) miss.push('大額交易人');
    add(miss.length ? 'warn' : 'ok', '籌碼資料齊全', miss.length ? '缺：' + miss.join('、') : '三大法人、P/C 比、大額交易人皆已取得');
    const nOk = out.filter(x => x.lv === 'ok').length;
    $('verifyBadge').className = 'badge ' + (nOk === out.length ? 'ok' : 'warn'); $('verifyBadge').textContent = `${out.length} 項中 ${nOk} 項通過`;
    $('verify').innerHTML = `<p class="note" style="padding:0;margin:0 0 4px">${nOk === out.length ? '✅ 資料都是最新、彼此一致，可以放心看。' : '⚠ 有項目沒通過，數字可能不準，點開看是哪一項。'}</p><details class="adv" ${nOk === out.length ? '' : 'open'}><summary>看 ${out.length} 項檢核明細</summary><div class="vlist">${out.map(x => `<div class="vitem ${x.lv}"><span class="ic">${x.lv === 'ok' ? '✓' : x.lv === 'warn' ? '!' : '✕'}</span><div>${x.t}<small>${x.d}</small></div></div>`).join('')}</div></details>`;
  }

  // ---------- T 字報價 ----------
  function renderChain() {
    const R = S.R, range = +$('rangeSel').value, stepSel = $('stepSel').value;
    const half = Math.max(600, range * R.dist.s * R.F);
    let rows = R.rows.filter(r => r.k >= R.F - half && r.k <= R.F + half);
    const step = stepSel === 'auto' ? [50, 100, 200, 500].find(st => rows.filter(r => r.k % st === 0).length <= 70) || 500 : +stepSel;
    rows = rows.filter(r => r.k % step === 0);
    const atmK = rows.reduce((b, r) => (!b || Math.abs(r.k - R.F) < Math.abs(b.k - R.F)) ? r : b, null);
    $('tableTitle').textContent = `${R.c.code}・到期 ${R.c.expiry}・遠期價 ${f0(R.F)}・間距 ${step}・${R.def === 'otm' ? '到期價外' : '含權利金'}勝率・權利金＝${pxWhen(R)}委買委賣中價`;
    const adj = R.basisAdj, srK = [...R.res, ...R.sup].map(x => x.p + adj), tgt = R.target;
    const maxOI = Math.max(1, ...rows.flatMap(r => [r.s.C ? r.s.C.oi : 0, r.s.P ? r.s.P.oi : 0]));
    const winCell = (m, mk, tipHtml, dir) => {
      const hi = dir === 'sell' && m >= tgt, col = dir === 'sell' ? (m >= tgt ? 'var(--accent)' : '#a0763f') : 'var(--accent2)';
      return `<td class="win ${hi ? 'hi' : ''} ${m - mk >= 0.03 ? 'edge' : ''}" data-tip="${tipHtml}"><span class="m">${pct(m)}</span><span class="s">市 ${pct(mk)}</span><span class="wb"><i style="width:${(m * 100).toFixed(0)}%;background:${col}"></i></span></td>`;
    };
    const evCell = v => `<td class="ev ${v > 0 ? 'pos' : 'neg'}">${sgnTxt(v, 1)}</td>`;
    const oiCell = (v, side, itm) => `<td class="oi ${side} ${itm}">${f0(v || 0)}<span class="b" style="width:${((v || 0) / maxOI * 85).toFixed(0)}%"></span></td>`;
    const tb = document.querySelector('#chain tbody'), wrap = document.querySelector('.table-wrap');
    const keepTop = S.chainCode === R.c.code ? wrap.scrollTop : null, keepLeft = wrap.scrollLeft;   // 同契約刷新時保留捲動位置
    tb.innerHTML = rows.map(r => {
      const s = r.s, C = s.C || {}, P = s.P || {}, marks = [];
      if (R.callWall && r.k === R.callWall.k) marks.push('<span class="mk cw">C牆</span>');
      if (R.putWall && r.k === R.putWall.k) marks.push('<span class="mk pw">P牆</span>');
      if (r.k === R.maxPain) marks.push('<span class="mk mp">痛點</span>');
      if (srK.some(p => Math.abs(p - r.k) < step / 2)) marks.push('<span class="mk sr">關鍵</span>');
      const srcTxt = (src, o) => src === 'mid' ? `（委買 ${f0(o.bid, 1)}／委賣 ${f0(o.ask, 1)} 的中價）` : src === 'parity' ? `（收盤報價${o.bid > 0 && o.ask > 0 ? ` ${f0(o.bid, 1)}／${f0(o.ask, 1)} 過寬` : '缺邊'}，依買賣權平價校正為 ${f0(o.eb, 1)}／${f0(o.ea, 1)} 的中價）` : src === 'settle' ? '（結算價：收盤時委買委賣價差過大或缺報價）' : '（模型估價：沒有市場報價）';
      // 賣出一口所需原始保證金、權利金報酬率與 Greeks（Theta＝每交易日時間價值）
      const mC = S.margin ? M.shortMargin('C', r.k, r.cs, R.idxPx, S.margin) : NaN, mP = S.margin ? M.shortMargin('P', r.k, r.ps, R.idxPx, S.margin) : NaN;
      const gC = M.greeks(R.F, r.k, R.T, R.sigK(r.k), true), gP = M.greeks(R.F, r.k, R.T, R.sigK(r.k), false);
      const xC = S.margin ? `<br>賣出保證金 ${f0(mC)} 元（報酬率 ${pct(r.cs * M.MULT / mC, 1)}）<br>Theta ${f0(gC.theta, 1)} 點/日・Vega ${f0(gC.vega, 1)} 點/1%IV` : '';
      const xP = S.margin ? `<br>賣出保證金 ${f0(mP)} 元（報酬率 ${pct(r.ps * M.MULT / mP, 1)}）<br>Theta ${f0(gP.theta, 1)} 點/日・Vega ${f0(gP.vega, 1)} 點/1%IV` : '';
      const tC = `<b>${f0(r.k)} Call</b><br>權利金 ${f0(r.cp, 1)}${srcTxt(r.cSrc, C)}<br>賣出${r.cSrc === 'parity' ? '（校正委買）' : '（委買）'}${f0(r.cs, 1)}・買進${r.cSrc === 'parity' ? '（校正委賣）' : '（委賣）'}${f0(r.cb, 1)}<br>${sgTag(C.bid, C.ask)}<br>賣方損益兩平 ${f0(r.k + r.cs)}<br>到期價外機率 ${pct(r.otmC)}<br>賣方勝率 模型 ${pct(r.scW)} / 市場 ${pct(r.scM)}<br>買方勝率 模型 ${pct(r.bcW)} / 市場 ${pct(r.bcM)}<br>賣方期望值 ${sgnTxt(r.scEV, 1)} 點（${sgnTxt(r.scEV * 50)} 元）<br>未平倉 ${f0(C.oi || 0)}・成交 ${f0(C.vol || 0)}${xC}${slipTxt(C) ? '<br><span class=down>⚠ ' + slipTxt(C) + '</span>' : ''}`;
      const tP = `<b>${f0(r.k)} Put</b><br>權利金 ${f0(r.pp, 1)}${srcTxt(r.pSrc, P)}<br>賣出${r.pSrc === 'parity' ? '（校正委買）' : '（委買）'}${f0(r.ps, 1)}・買進${r.pSrc === 'parity' ? '（校正委賣）' : '（委賣）'}${f0(r.pb, 1)}<br>${sgTag(P.bid, P.ask)}<br>賣方損益兩平 ${f0(r.k - r.ps)}<br>到期價外機率 ${pct(r.otmP)}<br>賣方勝率 模型 ${pct(r.spW)} / 市場 ${pct(r.spM)}<br>買方勝率 模型 ${pct(r.bpW)} / 市場 ${pct(r.bpM)}<br>賣方期望值 ${sgnTxt(r.spEV, 1)} 點（${sgnTxt(r.spEV * 50)} 元）<br>未平倉 ${f0(P.oi || 0)}・成交 ${f0(P.vol || 0)}${xP}${slipTxt(P) ? '<br><span class=down>⚠ ' + slipTxt(P) + '</span>' : ''}`;
      const itmC = r.k < R.F ? 'itm' : '', itmP = r.k > R.F ? 'itm' : '';
      const dTxt = (o) => isFinite(o.delta) ? o.delta.toFixed(3) + (o.dEst ? '*' : '') : '-';
      return `<tr class="${r === atmK ? 'atm' : ''}">
        ${oiCell(C.oi, 'c', itmC)}<td class="${itmC} ${C.live ? 'lv' : ''} q-${r.cSrc} sl-${(slipOf(C) || {}).lv || 'na'}">${f0(r.cp, 1)}</td><td class="${itmC}">${dTxt(C)}</td>
        ${winCell(r.bcW, r.bcM, tC, 'buy')}${winCell(r.scW, r.scM, tC, 'sell')}${evCell(r.scEV)}
        <td class="k">${f0(r.k)}${marks.join('')}</td>
        ${evCell(r.spEV)}${winCell(r.spW, r.spM, tP, 'sell')}${winCell(r.bpW, r.bpM, tP, 'buy')}
        <td class="${itmP}">${dTxt(P)}</td><td class="${itmP} ${P.live ? 'lv' : ''} q-${r.pSrc} sl-${(slipOf(P) || {}).lv || 'na'}">${f0(r.pp, 1)}</td>${oiCell(P.oi, 'p', itmP)}
      </tr>`;
    }).join('');
    if (S.chainCode !== R.c.code) { S.chainCode = R.c.code; S.scrolled = false; }   // 只在換契約時自動捲到價平，即時刷新不打斷瀏覽
    else if (keepTop != null) { wrap.scrollTop = keepTop; wrap.scrollLeft = keepLeft; }
  }

  // ---------- 策略 ----------
  // ---------- 各到期日組合排名 ----------
  // 以技術模型的到期分布計算每個候選組合持有到期的勝率、平均賺／賠、期望值，以及「壞情況」＝最慘 1% 的平均虧損。
  // 點差（委賣 − 委買）合理範圍：依點差佔中價的比例分四級；點差在 2 個跳動單位內一律算很好（低價選擇權 % 會被放大）
  // TXO 跳動單位：權利金 <10 點 0.1、10～50 點 0.5、50～500 點 1、500 點以上 5
  const tickOf = p => p < 10 ? 0.1 : p < 50 ? 0.5 : p < 500 ? 1 : 5;
  const SG_NAME = ['', '很好', '可接受', '勉強', '不建議'], SG_HINT = ['', '可以直接成交', '掛中價等一下通常會成交', '一定要掛中價慢慢等，不要直接吃對方的價格', '換別的履約價或到期日'];
  function spreadGrade(bid, ask) {
    if (!(bid > 0 && ask > 0 && ask >= bid)) return { g: 4, sp: NaN, rel: NaN, name: '缺報價', hint: '缺委買或委賣，可能成交不到或成交價很差' };
    const sp = ask - bid, mid = (ask + bid) / 2, rel = sp / mid, g = sp <= 2 * tickOf(mid) + 1e-9 || rel <= 0.02 ? 1 : rel <= 0.05 ? 2 : rel <= 0.1 ? 3 : 4;
    return { g, sp, rel, mid, name: SG_NAME[g], hint: SG_HINT[g] };
  }
  const sgTag = (bid, ask) => { const x = spreadGrade(bid, ask); return `<span class="sg g${x.g}">點差${isFinite(x.sp) ? ` ${f0(x.sp, 1)} 點（${pct(x.rel, 1)}）` : ''}・${x.name}</span>`; };
  // 滑價風險：hi＝點差不建議（>10% 或缺報價）、md＝點差勉強（5～10%）或當日成交 < 10 口、lo＝正常
  const slipOf = o => {
    if (!o) return null;
    const x = spreadGrade(o.bid, o.ask), thin = o.vol !== undefined && !(o.vol >= 10);
    if (!isFinite(x.sp)) return { lv: 'hi', sp: NaN, rel: NaN, cost: NaN, thin: true, g: 4 };
    const lv = x.g >= 4 ? 'hi' : x.g === 3 || thin ? 'md' : 'lo';
    return { lv, sp: x.sp, rel: x.rel, cost: x.sp / 2 * M.MULT, thin, g: x.g };
  };
  const slipName = lv => lv === 'hi' ? '滑價風險高' : '滑價風險中';
  const slipTxt = o => { const s = slipOf(o); if (!s || s.lv === 'lo') return ''; return isFinite(s.sp) ? `${slipName(s.lv)}：點差 ${f0(s.sp, 1)} 點（${pct(s.rel, 1)}，${SG_NAME[s.g]}）${s.thin ? '、成交清淡' : ''}，用市價單約多付 ${f0(s.cost)} 元／口` : `${slipName(s.lv)}：缺委買或委賣報價，可能成交不到或成交價很差`; };
  const slipTag = o => { const s = slipOf(o); return s && s.lv !== 'lo' ? `<span class="slip ${s.lv}">⚠ ${slipName(s.lv)}</span>` : ''; };
  const FEE_PER_LOT = 35;   // 手續費每口估計（元），各券商不同
  // 權利金報價時點：本機即時模式顯示報價時間，否則為資料日收盤
  const pxWhen = R => R.live ? `即時 ${(S.liveStr && S.liveStr.time) || ''} ` : `${String(R.dataDate || '').replace(/.*?(\d{2})-?(\d{2})$/, '$1/$2')} 收盤`;
  const RK_COST = 1;        // 每口成本估計（點）：手續費＋期交稅，持有到期結算不再另計
  const RK_SELLWIN = 0.65, RK_BUYWIN = 0.25;   // 排名的最低模型勝率：賣方／買方（更低的買方屬於樂透卡）
  const RK_MINCR = 10;      // 賣方至少淨收幾點權利金，太少連滑價都不夠付
  const RK_MINEV = 5;       // 期望值至少幾點才算划算
  function riskRank(R) {
    const d = R.dist, X = d.S, p = d.p, G = X.length, lo = d.quant(0.025), hi = d.quant(0.975);
    // 只用價外、收盤時有委買與委賣報價的履約價：賣出以委買價、買進以委賣價成交（結算價在冷門或深價內履約價常互相不一致，會算出假的套利）
    const legs = [];
    for (const r of R.rows) for (const t of ['C', 'P']) {
      const q = r.s[t]; if (!q || (t === 'C' ? r.k < R.F : r.k > R.F) || r.k < lo || r.k > hi) continue;
      if (!(q.bid >= 1 && q.ask >= q.bid && q.ask - q.bid <= Math.max(5, 0.3 * (q.bid + q.ask) / 2))) continue;
      if (!(q.vol > 0)) continue;   // 當日沒有成交的履約價不列入（掛單可能等不到成交）
      const v = new Float64Array(G); for (let j = 0; j < G; j++) v[j] = t === 'C' ? Math.max(X[j] - r.k, 0) : Math.max(r.k - X[j], 0);
      legs.push({ t, k: r.k, bid: q.eb, ask: q.ea, vol: q.vol, v });   // eb/ea＝收盤委買委賣（夜盤時已調整到夜盤價位）
    }
    const px = (l, q) => q < 0 ? l.bid : l.ask;
    const at = (t, k) => legs.find(l => l.t === t && l.k === k);
    const stat = parts => {
      const c = parts.reduce((a, [l, q]) => a + RK_COST * Math.abs(q) + q * px(l, q), 0); let e = 0, g = 0, l = 0, win = 0, lose = 0;
      for (let j = 0; j < G; j++) { let x = -c; for (const [lg, q] of parts) x += q * lg.v[j]; const pj = p[j]; e += pj * x; if (x > 0) { g += pj * x; win += pj; } else if (x < 0) { l -= pj * x; lose += pj; } }
      const aw = win > 0 ? g / win : NaN, al = lose > 0 ? l / lose : NaN;
      return { e, win, aw, al, be: al / (aw + al), pf: l > 1e-9 ? g / l : NaN };   // be＝打平勝率、pf＝獲利因子
    };
    const all = [], mk = (name, parts) => { const s = { name, parts, ...stat(parts) }; all.push(s); return s; };
    const P = legs.filter(l => l.t === 'P'), C = legs.filter(l => l.t === 'C'), W = [100, 200, 300, 500, 1000];
    const shortP = P.map(l => mk('賣 Put', [[l, -1]])), shortC = C.map(l => mk('賣 Call', [[l, -1]]));
    P.forEach(l => mk('買 Put', [[l, 1]])); C.forEach(l => mk('買 Call', [[l, 1]]));
    const bullPut = [], bearCall = [];
    for (const l of P) for (const w of W) { const b = at('P', l.k - w); if (b) { bullPut.push(mk('牛市賣權價差', [[l, -1], [b, 1]])); mk('熊市賣權價差', [[l, 1], [b, -1]]); } }
    for (const l of C) for (const w of W) { const b = at('C', l.k + w); if (b) { bearCall.push(mk('熊市買權價差', [[l, -1], [b, 1]])); mk('牛市買權價差', [[l, 1], [b, -1]]); } }
    const top = (a, n) => a.filter(s => isFinite(s.pf)).sort((x, y) => y.pf - x.pf).slice(0, n);
    const safe = a => a.filter(s => s.win >= 0.75);   // 兩邊合起來勝率會再降，所以先挑單邊勝率夠高的
    for (const a of top(safe(bullPut), 10)) for (const b of top(safe(bearCall), 10)) if (a.parts[0][0].k < b.parts[0][0].k) mk('鐵兀鷹', [...a.parts, ...b.parts]);
    for (const a of top(safe(shortP), 10)) for (const b of top(safe(shortC), 10)) if (a.parts[0][0].k < b.parts[0][0].k) mk('賣勒式', [...a.parts, ...b.parts]);
    // 最大虧損（點，含成本）：淨賣出 Call 或淨賣出 Put 都視為無上限（賣 Put 要到指數歸零才是極限，實務上等同無上限）
    const maxLoss = s => {
      const L = s.parts, c = L.reduce((a, [l, q]) => a + RK_COST * Math.abs(q) + q * px(l, q), 0);
      if (L.reduce((a, [l, q]) => a + (l.t === 'C' ? q : 0), 0) < 0 || L.reduce((a, [l, q]) => a + (l.t === 'P' ? q : 0), 0) < 0) return -Infinity;
      const f = x => L.reduce((a, [l, q]) => a + q * (l.t === 'C' ? Math.max(x - l.k, 0) : Math.max(l.k - x, 0)), 0) - c;
      return Math.min(...[0, ...L.map(x => x[0].k), R.F * 3].map(f));
    };
    // 同一組合在市場隱含分布下的期望值（市場定價下應接近 0，用來看優勢是否只來自模型與市場的看法差異）
    const cost = s => s.parts.reduce((a, [l, q]) => a + RK_COST * Math.abs(q) + q * px(l, q), 0);
    const pay = (s, x) => s.parts.reduce((b, [l, n]) => b + n * (l.t === 'C' ? Math.max(x - l.k, 0) : Math.max(l.k - x, 0)), 0) - cost(s);
    const mktEV = s => R.mkt.p.reduce((a, q, j) => a + q * pay(s, R.mkt.S[j]), 0);
    // 壞情況：把到期結果由差到好排序，取最慘 1% 的平均虧損（點，正數＝賠）
    const tail = s => {
      const v = new Float64Array(G); for (let j = 0; j < G; j++) v[j] = pay(s, X[j]);
      const ix = Array.from(v.keys()).sort((a, b) => v[a] - v[b]); let left = 0.01, sum = 0;
      for (const j of ix) { const w = Math.min(left, p[j]); sum += w * v[j]; left -= w; if (left <= 1e-12) break; }
      return -sum / (0.01 - left);
    };
    // 排名附加資訊：市場分布下的期望值、壓力情境（指數 ±20%）、保證金
    const enrich = a => {
      if (a.mEV !== undefined) return a;
      a.mEV = mktEV(a);
      a.stress = Math.min(pay(a, R.F * 0.8), pay(a, R.F * 1.2));
      const mg = marginFor(a.parts.map(([l, q]) => ({ type: l.t, k: l.k, prem: px(l, q), qty: q })));
      a.margin = mg ? mg.init : NaN; return a;
    };
    // 分三類各挑獲利因子最高的一組：賣方有保護、賣方無保護、買方；期望值不夠也照樣列出，但標示不划算
    const best = (f, minWin) => {
      const a = all.filter(s => s.win >= minWin && isFinite(s.pf) && f(s)).sort((x, y) => y.pf - x.pf)[0]; if (!a) return null;
      a.maxL = maxLoss(a); a.tail = tail(a); enrich(a);
      a.good = a.e < RK_MINEV ? 0 : a.mEV > 0 ? 2 : 1; return a;   // 2＝模型與市場價都看好、1＝只有模型看好、0＝不划算
    };
    const net = s => -s.parts.reduce((a, [l, q]) => a + q * px(l, q), 0);   // 正＝淨收權利金
    const capped = s => maxLoss(s) > -Infinity;
    return { n: all.length, legs: legs.length, safe: best(s => net(s) >= RK_MINCR && capped(s), RK_SELLWIN), naked: best(s => net(s) >= RK_MINCR && !capped(s), RK_SELLWIN), buy: best(s => net(s) < 0 && capped(s), RK_BUYWIN) };
  }
  function renderRank() {
    const el = $('rankBody'); if (!el || !S.R) return;
    const key = [S.opts.dataDate, S.R.def, S.ts.score, S.R.live ? Math.floor(Date.now() / 60000) : 0].join('|');
    if (S.rankKey !== key) {
      S.rankKey = key; S.rank = [];
      for (const c of S.opts.list.slice(0, 8)) { try { const R = c.code === S.R.c.code ? S.R : compute(c.code); S.rank.push({ c, R, r: riskRank(R) }); } catch (e) { console.error(e); } }
    }
    const mode = S.rankMode || 'safe', txt = s => s.parts.map(([l, q]) => `${q < 0 ? '賣' : '買'} ${f0(l.k)}${l.t}`).join('、') + (() => { const lv = s.parts.map(([l]) => (slipOf(l) || {}).lv); return lv.includes('hi') ? ' <span class="slip hi">⚠ 滑價風險高</span>' : lv.includes('md') ? ' <span class="slip md">⚠ 滑價風險中</span>' : ''; })();
    const lotTxt = s => { const lt = lotsFor(Math.max(0, s.maxL === -Infinity ? -s.stress : -s.maxL) * M.MULT, s.margin); return lt ? `<small class="${lt.n > 0 ? '' : 'down'}">依你的資金最多 ${lt.n > 0 && isFinite(lt.n) ? lt.n : 0} 組</small>` : ''; };
    const loss = s => (s.maxL === -Infinity ? `<span class="down">無上限</span><small>${s.stress < 0 ? `指數 ±20% 賠 ${f0(-s.stress * M.MULT / 1e4, 1)} 萬` : '指數 ±20% 內還不會賠'}</small>` : `${f0(-s.maxL * M.MULT)}`)
      + (isFinite(s.margin) && s.margin > 0 ? `<small>保證金 ${f0(s.margin / 1e4, 1)} 萬</small>` : `<small>付權利金，免保證金</small>`) + lotTxt(s);
    const yuan = v => f0(v * M.MULT);
    const row = (s, code) => s ? `<tr><td><b>${s.name}</b> <span class="rkv g${s.good}">${['不划算', '只有模型看好', '划算'][s.good]}</span><small>${txt(s)}</small><button class="btn sm" data-rk="${code}|${mode}">載入</button></td><td data-l="勝率"><b>${pct(s.win, 0)}</b><small>打平需 ${pct(s.be, 0)}</small></td><td data-l="平均每次"><span class="up">賺 ${yuan(s.aw)}</span><br><span class="down">賠 ${yuan(s.al)}</span><small>期望 ${sgnTxt(s.e * M.MULT)}</small><small>市場 ${sgnTxt(s.mEV * M.MULT)}</small></td><td data-l="壞情況（最慘 1%）"><span class="down">賠 ${yuan(s.tail)}</span><small>${mode === 'buy' ? `約 ${f0(1 / s.win, 1)} 次才賺 1 次` : `要賺 ${f0(Math.ceil(s.tail / s.aw))} 次才補回`}</small></td><td data-l="最多賠">${loss(s)}</td></tr>`
      : `<tr><td colspan="5" class="muted">沒有合適的組合（${mode === 'buy' ? '勝率 25% 以上、' : `勝率 65% 以上、淨收 ${RK_MINCR} 點以上、`}當日有成交且報價正常）</td></tr>`;
    let h = '';
    for (const { c, R, r } of S.rank) {
      h += `<tr class="rkh"><td colspan="5">${c.expiry.slice(5).replace('-', '/')}（週${weekday(c.expiry)}・${c.kind}）剩 ${R.n} 個交易日・模型波動 ${pct(R.sigA, 0)}／市場 IV ${pct(R.sm.atm, 0)}・試算 ${f0(r.n)} 種組合</td></tr>` + row(r[mode], c.code);
    }
    const hiVol = S.rank.filter(x => x.R.sm.atm > 0 && x.R.sigA > 1.1 * x.R.sm.atm).length, loVol = S.rank.filter(x => x.R.sm.atm > 0 && x.R.sigA < 0.92 * x.R.sm.atm).length;
    const vnote = hiVol > S.rank.length / 2 ? '<p class="warn">⚠ 目前模型波動率明顯高於市場隱含波動率（IV）（模型最多只採用 IV 的 1.15 倍），所以排序會偏向「買進」價外選擇權；這只代表模型認為市場低估了波動，不是確定的優勢。</p>'
      : loVol > S.rank.length / 2 ? '<p class="warn">⚠ 目前模型波動率明顯低於市場隱含波動率（IV），所以排序會偏向「賣出」選擇權；這只代表模型認為市場高估了波動，極端行情時賣方可能大賠。</p>' : '';
    const good = S.rank.filter(x => x.r[mode] && x.r[mode].good === 2).length, only = S.rank.filter(x => x.r[mode] && x.r[mode].good === 1).length, MODE = { safe: '有保護的賣方', naked: '無保護的賣方', buy: '買方' }[mode];
    const snote = `<p class="btplain">${S.rank.length} 個到期日的「${MODE}」組合：<b>${good} 個划算</b>、${only} 個只有模型看好、${S.rank.length - good - only} 個不划算。${only ? '<br>「只有模型看好」＝用市場價格算並不划算，只是模型和市場看法不同，不是確定的優勢。' : good ? '' : '<br>扣掉成本後期望值都不夠，這時<b>不做也是一種選擇</b>。'}${mode === 'naked' ? '<br>⚠ 無保護的賣方虧損沒有上限，一定要設停損。' : ''}</p><p class="muted">金額都是 1 組、持有到期的估計（元）。先看<b>勝率有沒有高過「打平需」</b>，再看<b>壞情況賠多少</b>。</p>`;
    el.innerHTML = vnote + snote + `<div class="table-wrap"><table class="cmp rk"><thead><tr><th>組合</th><th>勝率</th><th>平均每次</th><th>壞情況<br>（最慘 1%）</th><th>最多賠</th></tr></thead><tbody>${h}</tbody></table></div>`;
  }
  function renderStrat() {
    const R = S.R, pref = S.ts.score >= 0.15 ? 'sp' : S.ts.score <= -0.15 ? 'sc' : 'ic';
    const winName = R.def === 'otm' ? '不被履約' : '獲利機率';
    const rows = arr => `<div class="rows">${arr.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>`;
    const evWarn = ok => ok ? '' : '<p class="warn">⚠ 達門檻的履約價模型期望值皆為負：權利金不足以補償模型估計的波動風險，宜小量或改價差單。</p>';
    const none = `<p class="muted">門檻 ${pct(R.target, 0)} 下沒有權利金 ≥ 1 點的履約價，可在 T字報價 調低門檻或改選較遠到期。</p>`;
    const card = (key, title, w, big, body) => `<div class="strat ${pref === key ? 'fav' : ''}"><div class="top"><div><h3>${title}</h3><div class="big">${big}</div></div>
      ${w != null ? `<div class="ring xl" style="--p:${(w * 100).toFixed(0)};--c:${w >= R.target ? 'var(--accent)' : 'var(--accent2)'}"><b>${pct(w, 0)}</b></div>` : ''}</div>
      <span class="tag ${pref === key ? 'fav' : ''}">${pref === key ? '★ 依技術面優先' : '備選'}</span>${body}</div>`;
    const sp = R.spC, sc = R.scC, ic = R.ic, d = R.dist;
    // 保證金列：原始/維持保證金與「權利金 ÷ 原始保證金」報酬率
    const mgRows = (legs, credit) => {
      const m = marginFor(legs); if (!m) return [];
      return [['原始保證金', `${f0(m.init)} 元（報酬率 <b>${pct(credit * M.MULT / m.init, 1)}</b>）`], ['維持保證金', `${f0(m.maint)} 元`]];
    };
    // 市場報價：收盤委買／委賣與中價；沒有合理報價時說明改用哪種價格
    const qTxt = (o, ref) => (o && o.bid > 0 && o.ask > 0 ? `委買 ${f0(o.bid, 1)}／委賣 ${f0(o.ask, 1)} ${sgTag(o.bid, o.ask)}` : o && o.settle > 0 ? `收盤缺委買或委賣，參考結算價 ${f0(o.settle, 1)}` : `無市場報價，模型估 ${f0(ref, 1)}`)
      + (o ? `<br><small>${pxWhen(R)}・成交 ${f0(o.vol || 0)} 口・未平倉 ${f0(o.oi || 0)} 口</small>${slipTxt(o) ? `<br><small class="down">⚠ ${slipTxt(o)}；建議用限價單掛在中價附近</small>` : ''}` : '');
    // 稅費：期交稅＝權利金 × 50 × 0.1%，手續費依券商不同，以每口約 35 元估
    const costRow = prems => { const fee = prems.reduce((a, p) => a + FEE_PER_LOT + p * M.MULT * 0.001, 0), gross = prems.reduce((a, p) => a + p, 0) * M.MULT;
      return ['稅費（估）', `約 ${f0(fee)} 元（期交稅 0.1%＋手續費每口約 ${FEE_PER_LOT} 元，依券商而定）<br>扣除後實收約 <b>${f0(gross - fee)}</b> 元`]; };
    let h = '';
    h += card('sp', 'Sell Put 賣出賣權', sp && sp.spW, sp ? f0(sp.k) + ' P' : '—', sp ? `<div class="payoff">${Charts.payoff([{ type: 'P', k: sp.k, prem: sp.ps, qty: -1 }], d, { be: [sp.k - sp.ps] })}</div>${rows([
      ['模型' + winName, `<b>${pct(sp.spW)}</b>`], ['市場價格反推', `${pct(sp.spM)}（<span class="${cls(sp.spW - sp.spM)}">${sgnTxt((sp.spW - sp.spM) * 100, 1)}%</span>）`],
      ['可收權利金', `<b>${f0(sp.ps, 1)}</b> 點 ≈ ${f0(sp.ps * 50)} 元`], ['市場報價', qTxt(sp.s.P, sp.pp)], costRow([sp.ps]), ['損益兩平', f0(sp.k - sp.ps, 1)], ['期望值', `<span class="${cls(sp.spEV)}">${sgnTxt(sp.spEV, 1)} 點</span>`],
      ...mgRows([{ type: 'P', k: sp.k, prem: sp.ps, qty: -1 }], sp.ps),
      ['Delta（指數動 1 點、權利金動幾點）／未平倉', `${sp.s.P && isFinite(sp.s.P.delta) ? sp.s.P.delta.toFixed(3) : '-'} / ${f0(sp.s.P ? sp.s.P.oi : 0)}`]])}${evWarn(R.spEVok)}` : none);
    h += card('sc', 'Sell Call 賣出買權', sc && sc.scW, sc ? f0(sc.k) + ' C' : '—', sc ? `<div class="payoff">${Charts.payoff([{ type: 'C', k: sc.k, prem: sc.cs, qty: -1 }], d, { be: [sc.k + sc.cs] })}</div>${rows([
      ['模型' + winName, `<b>${pct(sc.scW)}</b>`], ['市場價格反推', `${pct(sc.scM)}（<span class="${cls(sc.scW - sc.scM)}">${sgnTxt((sc.scW - sc.scM) * 100, 1)}%</span>）`],
      ['可收權利金', `<b>${f0(sc.cs, 1)}</b> 點 ≈ ${f0(sc.cs * 50)} 元`], ['市場報價', qTxt(sc.s.C, sc.cp)], costRow([sc.cs]), ['損益兩平', f0(sc.k + sc.cs, 1)], ['期望值', `<span class="${cls(sc.scEV)}">${sgnTxt(sc.scEV, 1)} 點</span>`],
      ...mgRows([{ type: 'C', k: sc.k, prem: sc.cs, qty: -1 }], sc.cs),
      ['Delta（指數動 1 點、權利金動幾點）／未平倉', `${sc.s.C && isFinite(sc.s.C.delta) ? sc.s.C.delta.toFixed(3) : '-'} / ${f0(sc.s.C ? sc.s.C.oi : 0)}`]])}${evWarn(R.scEVok)}` : none);
    h += card('ic', '雙賣區間（勒式）', ic && ic.win, ic ? `${f0(ic.put.k)}P / ${f0(ic.call.k)}C` : '—', ic ? `<div class="payoff">${Charts.payoff([{ type: 'P', k: ic.put.k, prem: ic.put.ps, qty: -1 }, { type: 'C', k: ic.call.k, prem: ic.call.cs, qty: -1 }], d, { be: [ic.put.k - ic.credit, ic.call.k + ic.credit] })}</div>${rows([
      ['同時' + winName, `<b>${pct(ic.win)}</b>`], ['合計可收權利金', `<b>${f0(ic.credit, 1)}</b> 點 ≈ ${f0(ic.credit * 50)} 元（Put ${f0(ic.put.ps, 1)}＋Call ${f0(ic.call.cs, 1)}，皆以委買價）`], costRow([ic.put.ps, ic.call.cs]),
      ['損益兩平', `${f0(ic.put.k - ic.credit)} ～ ${f0(ic.call.k + ic.credit)}`], ['期望值', `<span class="${cls(ic.ev)}">${sgnTxt(ic.ev, 1)} 點</span>`],
      ...mgRows([{ type: 'P', k: ic.put.k, prem: ic.put.ps, qty: -1 }, { type: 'C', k: ic.call.k, prem: ic.call.cs, qty: -1 }], ic.credit),
      ['建議保護', `買 ${f0(snapK(ic.put.k - 500, -1))}P / ${f0(snapK(ic.call.k + 500, 1))}C 成鐵兀鷹`]])}` : none);
    $('strategies').innerHTML = h;
    $('anaStrat').innerHTML = analysisText(R).strat;
    renderBuilder();
  }

  // ---------- 技術 ----------
  function renderTech() {
    const R = S.R, ind = S.ind, L = S.bars.length - 1, c = S.bars[L].c;
    const short = { trend: '趨勢', macd: 'MACD', rsi: 'RSI', kd: 'KD', bb: '布林', pv: '價量', chip: '籌碼' };
    $('radar').innerHTML = Charts.radar(S.ts.parts.map(p => ({ name: short[p.key] || p.name, s: p.s })));
    const tile = (t, v, d, dc) => `<div class="tile"><div class="t">${t}</div><div class="v">${v}</div><div class="d ${dc || 'muted'}">${d}</div></div>`;
    const r = ind.rsi[L], K = ind.K[L], D = ind.D[L], bias = (c / ind.ma20[L] - 1) * 100;
    $('indTiles').innerHTML =
      tile('MA20', f0(ind.ma20[L]), `乖離 ${sgnTxt(bias, 2)}%`, cls(bias)) + tile('MA60', f0(ind.ma60[L]), `乖離 ${sgnTxt((c / ind.ma60[L] - 1) * 100, 2)}%`, cls(c - ind.ma60[L])) +
      tile('RSI(14)', f0(r, 1), r > 70 ? '超買' : r < 30 ? '超賣' : '中性', r > 70 ? 'up' : r < 30 ? 'down' : '') +
      tile('K / D', `${f0(K, 0)} / ${f0(D, 0)}`, K > D ? 'K>D 偏多' : 'K<D 偏空', K > D ? 'up' : 'down') +
      tile('MACD 柱', f0(ind.hist[L], 0), ind.hist[L] > ind.hist[L - 1] ? '動能增強' : '動能減弱', ind.hist[L] > 0 ? 'up' : 'down') +
      tile('ATR(14)', f0(ind.atr[L]), `約 ${(ind.atr[L] / c * 100).toFixed(2)}%`);
    renderBacktest(R);
    $('anaTech').innerHTML = analysisText(R).tech;
    collapsible('#anaTech');
  }

  // ---------- 保證金與 Greeks 共用 ----------
  // legs：[{type, k, prem, qty(賣出為負)}]；回傳原始/維持保證金（元）與組合明細
  function marginFor(legs) {
    if (!S.margin || !legs.length) return null;
    const i = M.positionMargin(legs, S.R.idxPx, S.margin, 'init'), m = M.positionMargin(legs, S.R.idxPx, S.margin, 'maint');
    return { init: i.total, maint: m.total, parts: i.parts };
  }
  // 部位 Greeks（點）：以各履約價隱含波動率、選定契約遠期價與剩餘時間計算，乘上口數與方向
  function greeksFor(legs) {
    const R = S.R, g = { delta: 0, gamma: 0, theta: 0, vega: 0 };
    for (const l of legs) { const x = M.greeks(R.F, l.k, R.T, R.sigK(l.k), l.type === 'C'); for (const k in g) g[k] += l.qty * x[k]; }
    return g;
  }

  // ---------- 自訂策略試算 ----------
  // 腳位 {side:'S'|'B', type:'C'|'P', k, qty}；權利金：賣出用委買價、買進用委賣價；損益單位：點（1 點 = 50 元）
  function rowAt(k) { return S.R.rows.find(r => r.k === k); }
  function snapK(k, dir) {   // 找最接近且存在的履約價（dir<0 往下、>0 往上、0 最近）
    const ks = S.R.rows.map(r => r.k);
    if (dir < 0) return ks.filter(x => x <= k).pop() ?? ks[0];
    if (dir > 0) return ks.find(x => x >= k) ?? ks[ks.length - 1];
    return ks.reduce((a, x) => Math.abs(x - k) < Math.abs(a - k) ? x : a, ks[0]);
  }
  function preset(name) {
    const R = S.R, w = Math.max(200, Math.round(R.dist.s * R.F * 0.4 / 100) * 100);
    const spK = R.spC ? R.spC.k : snapK(R.F * (1 - R.dist.s), -1), scK = R.scC ? R.scC.k : snapK(R.F * (1 + R.dist.s), 1);
    const L = { bullput: [['S', 'P', spK], ['B', 'P', snapK(spK - w, -1)]], bearcall: [['S', 'C', scK], ['B', 'C', snapK(scK + w, 1)]],
      condor: [['S', 'P', spK], ['B', 'P', snapK(spK - w, -1)], ['S', 'C', scK], ['B', 'C', snapK(scK + w, 1)]], strangle: [['S', 'P', spK], ['S', 'C', scK]], clear: [] }[name] || [];
    S.legs = L.map(([side, type, k]) => ({ side, type, k, qty: 1 }));
  }
  // 腳位成交價：賣出以委買價、買進以委賣價（沒有合理報價時用中價／結算價）
  const legPx = (r, l) => !r ? NaN : l.side === 'S' ? (l.type === 'C' ? r.cs : r.ps) : (l.type === 'C' ? r.cb : r.pb);
  function renderBuilder() {
    const R = S.R;
    if (S.legsCode !== R.c.code || !S.legs) { S.legsCode = R.c.code; preset(S.ts.score >= 0.15 ? 'bullput' : S.ts.score <= -0.15 ? 'bearcall' : 'condor'); }
    const half = 4 * R.dist.s * R.F, ks = R.rows.filter(r => Math.abs(r.k - R.F) <= Math.max(half, 1500)).map(r => r.k);
    $('legs').innerHTML = S.legs.map((l, i) => {
      const r = rowAt(l.k), prem = legPx(r, l);
      const kOpts = (ks.includes(l.k) ? ks : [...ks, l.k].sort((a, b) => a - b)).map(k => `<option value="${k}" ${k === l.k ? 'selected' : ''}>${f0(k)}</option>`).join('');
      return `<div class="leg ${l.side}" data-i="${i}">
        <select class="side" data-f="side"><option value="S" ${l.side === 'S' ? 'selected' : ''}>賣出</option><option value="B" ${l.side === 'B' ? 'selected' : ''}>買進</option></select>
        <select class="typ" data-f="type"><option value="P" ${l.type === 'P' ? 'selected' : ''}>Put</option><option value="C" ${l.type === 'C' ? 'selected' : ''}>Call</option></select>
        <select class="kk" data-f="k">${kOpts}</select>
        <input class="qq" data-f="qty" type="number" min="1" max="50" value="${l.qty}" inputmode="numeric">
        <span class="pm">${l.side === 'S' ? '賣價' : '買價'} ${f0(prem, 1)}</span>${slipTag(r && r.s[l.type])}
        <button class="del" data-del="${i}" title="刪除">✕</button></div>`;
    }).join('') || '<p class="muted">按上方範本或「新增一隻腳」開始組合策略。</p>';
    if (!S.legs.length) { $('bPayoff').innerHTML = ''; $('bStats').innerHTML = ''; renderReview(null); return; }
    const legs = S.legs.map(l => { const r = rowAt(l.k); return { type: l.type, k: l.k, prem: r ? legPx(r, l) : 0, qty: (l.side === 'S' ? -1 : 1) * l.qty }; });
    const pnl = x => legs.reduce((a, l) => a + l.qty * ((l.type === 'C' ? Math.max(x - l.k, 0) : Math.max(l.k - x, 0)) - l.prem), 0);
    const sumP = (dist, f) => dist.p.reduce((a, v, j) => a + v * f(dist.S[j]), 0);
    const winM = sumP(R.dist, x => pnl(x) > 0 ? 1 : 0), winK = sumP(R.mkt, x => pnl(x) > 0 ? 1 : 0), ev = sumP(R.dist, pnl);
    const credit = -legs.reduce((a, l) => a + l.qty * l.prem, 0);
    // 最大損益：在 0 ～ 3 倍遠期價及所有履約價評估；淨賣出 Call 或 Put 時虧損視為無上限
    const pts = [0, ...legs.map(l => l.k), R.F * 3], vals = pts.map(pnl), callNet = legs.filter(l => l.type === 'C').reduce((a, l) => a + l.qty, 0);
    const maxP = callNet > 0 ? Infinity : Math.max(...vals), maxL = callNet < 0 || legs.filter(l => l.type === 'P').reduce((a, l) => a + l.qty, 0) < 0 ? -Infinity : Math.min(...vals);
    const bes = []; for (let x = R.F * 0.6, prev = pnl(R.F * 0.6); x <= R.F * 1.4; x += 5) { const v = pnl(x + 5); if ((prev > 0) !== (v > 0)) bes.push(x + 5 * prev / (prev - v)); prev = v; }
    $('bPayoff').innerHTML = Charts.payoff(legs, R.dist, { be: bes });
    const st = (t, v, d, c) => `<div class="bst"><div class="t">${t}</div><div class="v ${c || ''}">${v}</div><div class="d">${d || ''}</div></div>`;
    const money = v => isFinite(v) ? `${sgnTxt(v, 1)} 點` : (v > 0 ? '無上限' : '無上限虧損');
    $('bStats').innerHTML = `<div class="bstats">
      ${st('模型勝率（到期獲利）', pct(winM), `市場隱含 ${pct(winK)}`, winM >= R.target ? 'up' : '')}
      ${st('期望值（模型）', `${sgnTxt(ev, 1)} 點`, `≈ ${sgnTxt(ev * 50)} 元`, cls(ev))}
      ${st(credit >= 0 ? '淨收權利金' : '淨付權利金', `${f0(Math.abs(credit), 1)} 點`, `≈ ${f0(Math.abs(credit) * 50)} 元`)}
      ${st('損益兩平', bes.length ? bes.map(x => f0(x)).join(' / ') : '—', '到期加權指數結算價')}
      ${st('最大獲利', money(maxP), isFinite(maxP) ? `≈ ${f0(maxP * 50)} 元` : '', 'up')}
      ${st('最大虧損', money(maxL), isFinite(maxL) ? `≈ ${f0(maxL * 50)} 元` : '務必設停損', 'down')}
      ${st('風險報酬比', isFinite(maxP) && isFinite(maxL) && maxL < 0 ? '1 : ' + (maxP / -maxL).toFixed(2) : '—', '最大獲利 ÷ 最大虧損')}
      ${st('口數合計', S.legs.reduce((a, l) => a + l.qty, 0) + ' 口', '未含手續費與交易稅')}
    </div>${builderRisk(legs, credit)}`;
    const putNet = legs.filter(l => l.type === 'P').reduce((a, l) => a + l.qty, 0);
    renderReview({ legs, pnl, maxP, maxL, ev, winM, winK, credit, nakedPut: putNet < 0 });
    renderRiskCalc({ legs, pnl, maxL, credit });
  }
  // ---------- 你的想法 → 策略檢視 ----------
  const viewNow = () => { const n = id => Math.max(0, +$(id).value || 0), t = [n('vLo'), n('vHi')].filter(x => x > 0).sort((a, b) => a - b); return { dir: $('vDir').value, iv: $('vIv').value, loss: n('vLoss'), targets: t }; };
  const sd1 = R => R.F * (R.sm.atm > 0 ? R.sm.atm : R.sigA) * Math.sqrt(R.T);   // 市場隱含 1σ（點）
  // 只挑有報價的履約價（沒有報價的只有模型估價，不適合拿來比較）
  function snapPx(k, type, dir = 0) {
    const ks = S.R.rows.filter(r => r.s[type] && r.s[type].settle > 0).map(r => r.k), c = dir > 0 ? ks.filter(x => x >= k) : dir < 0 ? ks.filter(x => x <= k) : ks;
    return c.length ? c.reduce((a, x) => Math.abs(x - k) < Math.abs(a - k) ? x : a, c[0]) : null;
  }
  // σ 距離 → 實際履約價；有填目標價時，主要履約價改用你的目標
  function structLegs(st, v) {
    const R = S.R, sd = sd1(R), out = [], T = v.targets, kOf = (side, type, z) => {
      if (T.length === 2 && v.dir === 'flat' && side === 'S' && st.length === 4 && z) return type === 'P' ? T[0] : T[1];
      if (T.length === 1 && side === 'S' && ((v.dir === 'notdown' && type === 'P') || (v.dir === 'notup' && type === 'C') || (v.dir === 'up' && type === 'C' && z > 0) || (v.dir === 'down' && type === 'P' && z < 0 && st[0][0] === 'B'))) return T[0];
      return null;
    };
    for (const [side, type, z] of st) {
      let want = kOf(side, type, z);
      if (want == null && side === 'B' && st.length > 1) {   // 保護腳跟著主要履約價平移
        const i = st.findIndex(x => x[0] === 'S' && x[1] === type && Math.sign(x[2]) === Math.sign(z)), w = i >= 0 ? kOf(...st[i]) : null;
        if (w != null && v.dir !== 'up' && v.dir !== 'down') want = w + (z - st[i][2]) * sd;
      }
      const k = snapPx(want ?? R.F + z * sd, type); if (k == null) return null;
      const e = out.find(l => l.side === side && l.type === type && l.k === k); if (e) e.qty++; else out.push({ side, type, k, qty: 1 });
    }
    if (new Set(out.map(l => l.type + l.k)).size !== out.length) return null;   // 履約價重疊就不提供
    return fitLoss(out, v.loss);
  }
  // 有設定可承受虧損時，把收權利金的保護腳往內移，直到最大虧損在範圍內；做不到就維持原樣（表格會標「超過」）
  function fitLoss(legs, loss) {
    const ok = ls => { const q = quick(ls); return q.maxL !== -Infinity && -q.maxL * 50 <= loss && q.maxP > 0; };
    if (!(loss > 0) || ok(legs) || quick(legs).cr <= 0) return legs;
    let cur = legs.map(l => ({ ...l }));
    for (let n = 0; n < 80; n++) {
      let moved = false;
      for (const b of cur.filter(l => l.side === 'B')) {
        const s = cur.find(l => l.side === 'S' && l.type === b.type), dir = Math.sign(s ? s.k - b.k : 0); if (!dir) continue;
        const k = snapPx(b.k + dir, b.type, dir); if (k != null && k !== s.k && Math.sign(s.k - k) === dir) { b.k = k; moved = true; }
      }
      if (ok(cur)) return cur; if (!moved) break;
    }
    return legs;
  }
  // 幫沒有保護的賣出腳加上外側買進腳（距離 0.6σ），供比較
  function addWings(legs) {
    const R = S.R, sd = sd1(R), out = legs.map(l => ({ ...l }));
    for (const type of ['C', 'P']) {
      const net = legs.filter(l => l.type === type).reduce((a, l) => a + (l.side === 'S' ? -1 : 1) * l.qty, 0);
      if (net >= 0) continue;
      const ks = legs.filter(l => l.type === type && l.side === 'S').map(l => l.k), k0 = type === 'C' ? Math.max(...ks) : Math.min(...ks), k = snapPx(k0 + (type === 'C' ? 1 : -1) * .6 * sd, type, type === 'C' ? 1 : -1);
      if (k == null) continue;
      if ((type === 'C' ? k > k0 : k < k0) && !out.some(l => l.type === type && l.k === k)) out.push({ side: 'B', type, k, qty: -net });
    }
    return out.length > legs.length ? fitLoss(out, viewNow().loss) : null;
  }
  function quick(ls) {   // 組合摘要，供比較
    const R = S.R, L = ls.map(l => { const r = rowAt(l.k); return { type: l.type, k: l.k, prem: legPx(r, l), qty: (l.side === 'S' ? -1 : 1) * l.qty }; });
    const p = x => L.reduce((a, l) => a + l.qty * ((l.type === 'C' ? Math.max(x - l.k, 0) : Math.max(l.k - x, 0)) - l.prem), 0), v = [0, ...L.map(l => l.k), R.F * 3].map(p), cn = L.filter(l => l.type === 'C').reduce((a, l) => a + l.qty, 0), m = marginFor(L);
    return { maxP: cn > 0 ? Infinity : Math.max(...v), maxL: cn < 0 || L.filter(l => l.type === 'P').reduce((a, l) => a + l.qty, 0) < 0 ? -Infinity : Math.min(...v), win: R.mkt.p.reduce((a, q, j) => a + (p(R.mkt.S[j]) > 0 ? q : 0), 0), cr: -L.reduce((a, l) => a + l.qty * l.prem, 0), init: m ? m.init : NaN };
  }
  const legTxt = ls => ls.map(l => `${l.side === 'S' ? '賣' : '買'} ${f0(l.k)}${l.type}${l.qty > 1 ? '×' + l.qty : ''}`).join('、');
  function cmpRow(name, desc, ls, key) {
    const q = quick(ls), lim = viewNow().loss, over = lim > 0 && (q.maxL === -Infinity || -q.maxL * 50 > lim);
    return `<tr><td><b>${name}</b><small>${legTxt(ls)}${desc ? '・' + desc : ''}</small>${key === 'cur' ? '' : `<button class="btn sm" data-load="${key}">載入</button>`}</td><td>${q.cr >= 0 ? '收' : '付'} ${f0(Math.abs(q.cr), 1)}</td><td>${isFinite(q.maxP) ? f0(q.maxP, 1) : '無上限'}</td><td class="${over ? 'down' : ''}">${q.maxL === -Infinity ? '無上限' : f0(-q.maxL, 1)}${over ? ' 超過' : ''}</td><td>${pct(q.win, 0)}</td><td>${isFinite(q.init) ? f0(q.init) : '-'}</td></tr>`;
  }
  function renderReview(c) {
    const R = S.R, v = viewNow(); v.conflict = Review.conflict(v, R.F);
    let h = '<h4 class="subh">依你的想法檢視</h4>'; S.cmp = {};
    if (c) {
      const liq = S.legs.map(l => { const r = rowAt(l.k), q = r && r.s[l.type], name = f0(l.k) + l.type; if (!q || !(q.settle > 0)) return { name, why: '沒有可用報價，權利金為模型估計' }; const mid = (q.bid + q.ask) / 2; return { name, why: q.bid > 0 && q.ask > 0 && q.ask - q.bid > Math.max(5, mid * .25) ? `買賣價差 ${f0(q.ask - q.bid, 1)} 點偏大` : !(q.vol > 0) ? '最近一個交易時段沒有成交' : '' }; });
      const res = Review.evaluate({ ...c, F: R.F, sd: sd1(R), g: greeksFor(c.legs), days: daysLeft(R.c.expiry), view: v, liq });
      const ic = { ok: '✓', warn: '!', bad: '✕', info: 'i' };
      h += `<div class="rv">${res.items.map(x => `<div class="rvi ${x.lv}"><span>${ic[x.lv]}</span><div><b>${x.t}</b><small>${x.d}</small></div></div>`).join('')}</div>`;
      const zs = [-10, -5, -3, 0, 3, 5, 10].map(z => { const p = c.pnl(R.F * (1 + z / 100)); return { z, p }; }), mx = Math.max(...zs.map(x => Math.abs(x.p)), 1);
      h += `<h4 class="subh">壓力測試：到期結算損益</h4><div class="stress">${zs.map(x => `<div><div class="sb"><i class="${x.p >= 0 ? 'p' : 'n'}" style="height:${(Math.abs(x.p) / mx * 46).toFixed(1)}px"></i></div><b class="${cls(x.p)}">${sgnTxt(x.p * 50)}</b><small>${x.z > 0 ? '+' : ''}${x.z}%</small></div>`).join('')}</div><p class="note" style="padding:0">以遠期價 ${f0(R.F)} 為基準的到期損益（元），未含手續費與稅。到期前的帳面損益和追繳可能更早發生。${c.maxL < Math.min(...zs.map(x => x.p)) - 1 ? '<b>注意：最大虧損發生在更遠的位置，不在圖上的範圍內。</b>' : ''}</p>`;
    }
    let rows = '';
    if (c) { S.cmp.cur = S.legs.map(l => ({ ...l })); rows += cmpRow('目前組合', '', S.cmp.cur, 'cur'); const w = addWings(S.legs); if (w) { S.cmp.wing = w; rows += cmpRow('加上保護腳', '虧損變有限', w, 'wing'); } }
    (Review.STRUCT[v.dir] || []).forEach(([n, d, st], i) => { const ls = structLegs(st, v); if (ls) { S.cmp['s' + i] = ls; rows += cmpRow(n, d, ls, 's' + i); } });
    if (rows) h += `<h4 class="subh">可比較的結構${v.dir ? `（看法：${Review.DIRS[v.dir]}）` : ''}</h4><div class="table-wrap"><table class="cmp"><thead><tr><th>組合</th><th>權利金</th><th>最多賺</th><th>最多賠</th><th>市場勝率</th><th>保證金(元)</th></tr></thead><tbody>${rows}</tbody></table></div><p class="note" style="padding:0">單位為點。列出的是這類看法常見的結構，履約價依你的目標價與市場 1σ 距離，從有報價的履約價中選取；有填可承受虧損時會嘗試縮小到範圍內，僅供比較，不是推薦。</p>`;
    $('review').innerHTML = h + '<p class="note" style="padding:0">以上依你填的條件與目前價格計算，不了解你的資金、部位與經驗，不是投資建議。</p>';
  }
  Object.entries(Review.DIRS).forEach(([k, n]) => $('vDir').insertAdjacentHTML('beforeend', `<option value="${k}">${n}</option>`));
  const saveView = () => { try { localStorage.setItem('txoView2', JSON.stringify({ t: $('ideaText').value, d: $('vDir').value, i: $('vIv').value, lo: $('vLo').value, hi: $('vHi').value, l: $('vLoss').value })); } catch (_) { } };
  try { const s = JSON.parse(localStorage.getItem('txoView2') || 'null'); if (s) { $('ideaText').value = s.t; $('vDir').value = s.d; $('vIv').value = s.i; $('vLo').value = s.lo; $('vHi').value = s.hi; $('vLoss').value = s.l; } } catch (_) { }
  function readIdea() {
    const p = Review.parse($('ideaText').value);
    $('vDir').value = p.dir; $('vIv').value = p.iv; $('vLoss').value = p.loss || ''; $('vLo').value = p.targets[0] || ''; $('vHi').value = p.targets[1] || '';
    const got = [p.dir && '方向：' + Review.DIRS[p.dir], p.targets.length && '點位：' + p.targets.map(x => f0(x)).join('～'), p.iv && '波動率' + (p.iv === 'up' ? '上升' : '下降'), p.loss && `最多賠 ${f0(p.loss)} 元`].filter(Boolean);
    $('ideaMsg').textContent = (got.length ? '我理解為　' + got.join('、') + '。' : '') + p.notes.join('；') + (got.length ? ' 不對的話直接改下面的欄位。' : ''); $('ideaMsg').className = 'note' + (p.notes.length ? ' warn' : '');
    saveView(); if (S.R) renderBuilder();
  }
  $('ideaGo').addEventListener('click', readIdea);
  $('ideaText').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) readIdea(); });
  ['vDir', 'vIv', 'vLo', 'vHi', 'vLoss'].forEach(id => $(id).addEventListener('change', () => { saveView(); if (S.R) renderBuilder(); }));
  $('review').addEventListener('click', e => { const b = e.target.closest('[data-load]'); if (!b || !S.cmp[b.dataset.load]) return; S.legs = S.cmp[b.dataset.load].map(l => ({ ...l })); renderBuilder(); });

  // 保證金與 Greeks 區塊（自訂策略試算）
  // ---------- 風控計算機 ----------
  const riskCfg = () => { const n = id => Math.max(0, +($(id) && $(id).value) || 0); return { cap: n('rCap'), pct: n('rPct') / 100 || 0.02, mg: n('rMg') / 100 || 0.3 }; };
  try { const s = JSON.parse(localStorage.getItem('txoRisk') || 'null'); if (s) { $('rCap').value = s.cap || ''; $('rPct').value = s.pct || '2'; $('rMg').value = s.mg || '30'; } } catch (_) { }
  ['rCap', 'rPct', 'rMg'].forEach(id => $(id).addEventListener('input', () => {
    try { localStorage.setItem('txoRisk', JSON.stringify({ cap: $('rCap').value, pct: $('rPct').value, mg: $('rMg').value })); } catch (_) { }
    if (S.R) { renderBuilder(); renderRank(); renderOverview(); }
  }));
  // 依資金上限可做幾組：單組風險（元）與單組保證金（元）
  const lotsFor = (riskYuan, marginYuan) => {
    const c = riskCfg(); if (!(c.cap > 0)) return null;
    const byRisk = riskYuan > 0 ? Math.floor(c.cap * c.pct / riskYuan) : Infinity, byMg = marginYuan > 0 ? Math.floor(c.cap * c.mg / marginYuan) : Infinity;
    return { n: Math.min(byRisk, byMg), byRisk, byMg, c };
  };
  // 指數走到哪裡時，賣出腳的 Delta 達到 ±0.35（常見的調整／停損參考）
  function deltaStop(R, l) {
    const call = l.type === 'C', dir = call ? 1 : -1;
    for (let x = R.F; Math.abs(x - R.F) < R.F * 0.3; x += dir * 10) { const d = M.greeks(x, l.k, R.T, R.sigK(l.k), call).delta; if (Math.abs(d) >= 0.35) return x; }
    return null;
  }
  function renderRiskCalc({ legs, pnl, maxL, credit }) {
    const el = $('riskOut'); if (!el) return;
    if (!legs.length) { el.innerHTML = ''; return; }
    const R = S.R, c = riskCfg(), naked = !isFinite(maxL);
    const stress = Math.min(pnl(R.F * 0.8), pnl(R.F * 1.2)), riskPts = naked ? -stress : -maxL, riskYuan = Math.max(0, riskPts) * M.MULT;
    const m = marginFor(legs), mgYuan = m ? m.init : NaN, lot = lotsFor(riskYuan, mgYuan), days = daysLeft(R.c.expiry);
    const st = (t, v, d, cl) => `<div class="bst"><div class="t">${t}</div><div class="v ${cl || ''}">${v}</div><div class="d">${d || ''}</div></div>`;
    let h = '<div class="bstats">';
    h += st('這組的風險', `${f0(riskYuan)} 元`, naked ? '沒有買進保護：用「指數 ±20%（約兩根跌停／漲停）」情境估計' : '最大虧損（持有到期）', 'down');
    h += st('需要保證金', isFinite(mgYuan) && mgYuan > 0 ? `${f0(mgYuan)} 元` : '—', isFinite(mgYuan) && mgYuan > 0 ? '原始保證金' : '買方付權利金即可');
    h += lot ? st('建議最多做', `${lot.n > 0 && isFinite(lot.n) ? lot.n : 0} 組`, `風險限制 ${isFinite(lot.byRisk) ? lot.byRisk : '—'} 組・保證金限制 ${isFinite(lot.byMg) ? lot.byMg : '—'} 組`, lot.n > 0 ? 'up' : 'down')
      : st('建議最多做', '—', '輸入總資金後計算');
    if (credit > 0) {
      h += st('停損參考（權利金）', `買回價 ≥ ${f0(credit * 3, 1)} 點`, `虧損約 ${f0(credit * 2 * M.MULT)} 元／組（收到權利金的 2 倍）`, 'down');
      h += st('停利參考（權利金）', `買回價 ≤ ${f0(credit * 0.4, 1)} 點`, `已賺約 6 成（${f0(credit * 0.6 * M.MULT)} 元／組），提早落袋避開到期 Gamma`, 'up');
    } else if (credit < 0) {
      h += st('停損參考（權利金）', `部位價值 ≤ ${f0(-credit * 0.5, 1)} 點`, '付出的權利金剩一半就出場', 'down');
      h += st('停利參考（權利金）', `部位價值 ≥ ${f0(-credit * 2, 1)} 點`, '權利金翻倍可先出一半', 'up');
    }
    const shorts = legs.filter(l => l.qty < 0), near = t => shorts.filter(l => l.type === t).sort((a, b) => t === 'P' ? b.k - a.k : a.k - b.k)[0];
    const sp = near('P'), sc = near('C'), dp = sp && deltaStop(R, sp), dc = sc && deltaStop(R, sc);
    if (dp || dc) h += st('指數停損參考', [dp ? `跌破 ${f0(dp)}` : '', dc ? `漲破 ${f0(dc)}` : ''].filter(Boolean).join('／'), '賣出腳 Delta 達 0.35（被打到價平附近前先處理）', 'down');
    const sl = legs.map(l => { const r = rowAt(l.k); return { l, s: slipOf(r && r.s[l.type]) }; });
    const slipCost = sl.reduce((a, x) => a + (x.s && isFinite(x.s.cost) ? x.s.cost * Math.abs(x.l.qty) : 0), 0), slipBad = sl.filter(x => x.s && x.s.lv !== 'lo');
    h += st('滑價成本（估）', `約 ${f0(slipCost)} 元`, '用市價單進場約多付（買賣價差的一半）；提前平倉再付一次', slipBad.length ? 'down' : '');
    h += '</div>';
    const warn = [];
    if (slipBad.length) warn.push(`<b>滑價提醒</b>：${slipBad.map(x => `${f0(x.l.k)}${x.l.type}（${slipName(x.s.lv)}${isFinite(x.s.sp) ? `，價差 ${f0(x.s.sp, 1)} 點` : '，缺報價'}）`).join('、')}。建議用限價單掛在中價附近、分批成交，停損時也可能比預期多賠；可改選成交量較大的履約價。`);
    if (lot && lot.n <= 0) warn.push(`依你的設定（單筆最多賠 ${pct(c.pct, 0)}＝${f0(c.cap * c.pct)} 元），這組風險太大，連 1 組都超過，建議改用價差或更遠的履約價。`);
    if (naked) warn.push('這組有<b>沒買保護的賣出部位</b>，實際虧損可能遠超過上面的估計（跳空、夜盤、極端行情），強烈建議加買外側成價差。');
    if (days <= 2) warn.push(`${days < 1 ? '今天到期' : '剩 ' + days + ' 個交易日'}，<b>Gamma 風險很高</b>，指數小動作就會讓損益大幅變化；賣方建議提早平倉或減碼。`);
    if (lot && isFinite(mgYuan) && mgYuan > 0 && lot.n > 0) warn.push(`做 ${lot.n} 組時保證金約 ${f0(mgYuan * lot.n)} 元，佔資金 ${pct(mgYuan * lot.n / c.cap, 0)}；行情不利時保證金會增加，跌破維持保證金會被追繳。`);
    warn.push('遇到美國 CPI、FOMC、長假前等事件，建議減碼；停損要事先設好，不要盤中臨時決定。');
    el.innerHTML = h + `<ul class="rwarn">${warn.map(w => `<li>${w}</li>`).join('')}</ul><p class="note" style="padding:0">以上為一般風控原則的試算，不是投資建議；手續費、稅與實際成交價未計入。</p>`;
  }
  function builderRisk(legs, credit) {
    const R = S.R, m = marginFor(legs), g = greeksFor(legs);
    const st = (t, v, d, c) => `<div class="bst"><div class="t">${t}</div><div class="v ${c || ''}">${v}</div><div class="d">${d || ''}</div></div>`;
    const mg = m ? `
      ${st('原始保證金', `${f0(m.init)} 元`, `維持 ${f0(m.maint)} 元`)}
      ${st('權利金報酬率', credit > 0 && m.init > 0 ? pct(credit * M.MULT / m.init, 1) : '—', credit > 0 ? '淨收權利金 ÷ 原始保證金' : '買方付權利金，無保證金報酬率')}` : st('保證金', '—', '未取得期交所 A/B/C 值');
    const parts = m && m.parts.length ? `<p class="note" style="padding:0;margin:6px 0 0">保證金組合：${m.parts.map(p => `${p.kind}（${p.desc}）${f0(p.amt)} 元`).join('；')}。依期交所公告 A/B/C 值（${S.margin.date.slice(5).replace('-', '/')}）與加權指數 ${f0(R.idxPx, 2)} 計算，實際以期貨商計收為準。</p>` : '';
    return `<h4 class="subh">保證金與風險指標（Greeks）</h4><div class="bstats">${mg}
      ${st('Delta', `${sgnTxt(g.delta, 3)}`, `指數漲 100 點 ≈ ${sgnTxt(g.delta * 100 * M.MULT)} 元`, cls(g.delta))}
      ${st('Theta（每交易日，瞬時）', `${sgnTxt(g.theta, 1)} 點`, `≈ ${sgnTxt(g.theta * M.MULT)} 元／天（時間價值）`, cls(g.theta))}
      ${st('Gamma', `${sgnTxt(g.gamma * 100, 3)}`, '指數每漲 100 點，Delta 的變化', cls(g.gamma))}
      ${st('Vega（IV +1%）', `${sgnTxt(g.vega, 1)} 點`, `≈ ${sgnTxt(g.vega * M.MULT)} 元`, cls(g.vega))}
    </div>${parts}`;
  }
  $('rankSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.rankMode = b.dataset.rk; $('rankSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderRank(); });
  $('rankBody').addEventListener('click', e => {
    const b = e.target.closest('[data-rk]'); if (!b) return;
    const [code, key] = b.dataset.rk.split('|'), it = (S.rank || []).find(x => x.c.code === code), s = it && it.r[key]; if (!s) return;
    S.code = code; setNote(''); renderChips(); render();
    S.legsCode = code; S.legs = s.parts.map(([l, q]) => ({ side: q < 0 ? 'S' : 'B', type: l.t, k: l.k, qty: Math.abs(q) })); renderBuilder();
    $('builder').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.getElementById('presetSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !S.R) return; preset(b.dataset.p); renderBuilder(); });
  document.getElementById('addLeg').addEventListener('click', () => { if (!S.R) return; S.legs = S.legs || []; S.legs.push({ side: 'S', type: 'P', k: snapK(S.R.F * (1 - S.R.dist.s), -1), qty: 1 }); renderBuilder(); });
  document.getElementById('legs').addEventListener('change', e => {
    const row = e.target.closest('.leg'), f = e.target.dataset.f; if (!row || !f) return;
    const l = S.legs[+row.dataset.i]; l[f] = f === 'k' ? +e.target.value : f === 'qty' ? Math.max(1, Math.min(50, Math.round(+e.target.value) || 1)) : e.target.value;
    renderBuilder();
  });
  document.getElementById('legs').addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (!d) return; S.legs.splice(+d.dataset.del, 1); renderBuilder(); });

  // ---------- HV 預估誤差校正（以過去一年資料：實際 h 日報酬 ÷ 當時 HV 預估） ----------
  function hvCalib(h) {
    const key = 'cal' + h; if (S[key]) return S[key];
    const ind = S.ind, L = S.bars.length - 1, wS = Math.min(1, 20 / h), z = [];
    for (let t = 65; t + h <= L; t++) {
      const hv = wS * ind.hv20[t] + (1 - wS) * ind.hvAt(t, 60);
      if (hv > 0) z.push(Math.log(ind.AC[t + h] / ind.AC[t]) / (hv * Math.sqrt(h)));
    }
    const rms = z.length ? Math.sqrt(z.reduce((a, x) => a + x * x, 0) / z.length) : 1;
    const c = z.length >= 60 ? M.clamp(rms, 0.9, 1.5) : 1;
    const cov = k => z.filter(x => Math.abs(x) <= k).length / z.length;
    return (S[key] = { h, n: z.length, rms, c, cov1: cov(1), cov2: cov(2), cov1c: cov(c), cov2c: cov(2 * c) });
  }
  // ---------- 模型可信度回測（以過去一年台指期資料滾動驗證） ----------
  function backtest(h) {
    const key = 'bt' + h; if (S[key]) return S[key];
    const b = S.bars, ind = S.ind, L = b.length - 1, out = { h, n: 0, bull: 0, bullUp: 0, bear: 0, bearDn: 0, up: 0 };
    for (let t = 65; t + h <= L; t++) {
      const r = Math.log(ind.AC[t + h] / ind.AC[t]), sc = M.techScore(b, ind, {}, t).score;
      out.n++; if (r > 0) out.up++;
      if (sc >= 0.15) { out.bull++; if (r > 0) out.bullUp++; }
      if (sc <= -0.15) { out.bear++; if (r < 0) out.bearDn++; }
    }
    return (S[key] = out);
  }
  function renderBacktest(R) {
    const h = Math.min(20, Math.max(1, Math.round(R.n))), bt = backtest(h), cal = R.cal;
    $('btSub').textContent = `${bt.n} 個樣本・持有 ${h} 交易日（同選定契約）`;
    if (bt.n < 30) { $('backtest').innerHTML = '<p class="muted">樣本不足，無法回測。</p>'; return; }
    const r = (x, y) => y ? x / y : NaN, base = r(bt.up, bt.n), bu = r(bt.bullUp, bt.bull), bd = r(bt.bearDn, bt.bear);
    const ring = (v, lab, sub, good) => `<div class="smc"><div class="ring" style="--p:${isFinite(v) ? (v * 100).toFixed(0) : 0};--c:${good ? 'var(--accent)' : 'var(--accent2)'}"><b>${isFinite(v) ? Math.round(v * 100) + '%' : '-'}</b></div><div><div class="nm">${lab}</div><div class="s">${sub}</div></div></div>`;
    const edgeBull = bu - base, edgeBear = bd - (1 - base);
    $('backtest').innerHTML = `<div class="stratmini">
        ${ring(cal.cov1c, '「約 7 成區間」實際命中', `應該約 68%・校正前 ${pct(cal.cov1, 0)}`, Math.abs(cal.cov1c - 0.683) < 0.08)}
        ${ring(cal.cov2c, '「約 95% 區間」實際命中', `應該約 95%・校正前 ${pct(cal.cov2, 0)}`, Math.abs(cal.cov2c - 0.954) < 0.04)}
        ${ring(bu, '偏多訊號後上漲', `${bt.bull} 次・基準上漲率 ${pct(base, 0)}・${isFinite(edgeBull) ? (edgeBull >= 0 ? '+' : '') + (edgeBull * 100).toFixed(0) + '%' : ''}`, edgeBull > 0.05)}
        ${ring(bd, '偏空訊號後下跌', `${bt.bear} 次・基準下跌率 ${pct(1 - base, 0)}・${isFinite(edgeBear) ? (edgeBear >= 0 ? '+' : '') + (edgeBear * 100).toFixed(0) + '%' : ''}`, edgeBear > 0.05)}
      </div>
      <p class="note" style="padding:0;margin-top:10px">白話：前兩個圈越接近 68%、95%，代表網站畫的「機率區間」越準；後兩個圈看技術面偏多／偏空訊號準不準。</p><details class="adv"><summary>怎麼算的</summary><p class="note" style="padding:0"><b>波動率校正</b>：過去一年用當時 HV 預估 ${h} 日波動，實際波動為預估的 <b>${cal.rms.toFixed(2)} 倍</b>（台股肥尾＋波動上升），本站已將 HV 乘上校正係數 <b>×${cal.c.toFixed(2)}</b> 後才與 IV 混合，校正後 1σ/2σ 命中率回到 ${pct(cal.cov1c, 0)} / ${pct(cal.cov2c, 0)}。Parkinson 高低價波動只含日盤、不含夜盤跳空，回測低估約 1.8 倍，故不納入模型。
      方向：統計技術分數 ≥ +15（偏多）或 ≤ −15（偏空）後 ${h} 日的實際漲跌。樣本重疊、僅一年資料，僅供參考。
      ${(edgeBull > 0.05 || edgeBear > 0.05) ? '技術面方向訊號在回測中優於隨機基準。' : '<b>回測顯示技術面方向訊號對 ' + h + ' 日後漲跌的預測力有限</b>，勝率主要由波動率（區間寬度）決定，技術面僅作輕微調整（最多 ±0.35σ）。'}</p></details>`;
  }

  // ---------- 籌碼 ----------
  function renderChip() {
    const ch = S.ch, items = [['外資', ch.foreignFut], ['投信', ch.trustFut], ['自營商', ch.dealerFut]].filter(x => x[1]);
    const m = Math.max(1, ...items.map(x => Math.abs(x[1].netOI)));
    let h = items.map(([n, v]) => {
      const w = Math.abs(v.netOI) / m * 50, left = v.netOI >= 0 ? 50 : 50 - w;
      return `<div class="ibar"><span class="lab">${n}</span><span class="t"><i style="left:${left}%;width:${w}%;background:${v.netOI >= 0 ? 'var(--up)' : 'var(--down)'}"></i></span><span class="v ${cls(v.netOI)}">${sgnTxt(v.netOI)}</span></div>
        <div class="isub">當日增減 <span class="${cls(v.netTrade)}">${sgnTxt(v.netTrade)}</span> 口</div>`;
    }).join('');
    if (ch.foreignOpt) { const fo = ch.foreignOpt; h += `<div class="vtag">外資選擇權淨部位：Call <b class="${cls(fo.callNetOI)}">${sgnTxt(fo.callNetOI)}</b> 口（${sgnTxt(fo.callNetVal / 1e5, 1)} 億）、Put <b class="${cls(fo.putNetOI)}">${sgnTxt(fo.putNetOI)}</b> 口（${sgnTxt(fo.putNetVal / 1e5, 1)} 億）<br><small class="muted">口數＝買進減賣出的口數；億元＝權利金市值。兩者方向可能不同，例如買進很多便宜的價外 Put、同時賣出較貴的 Put。網站以金額判斷偏多偏空。</small></div>`; }
    if (ch.largeFut) h += `<div class="vtag" style="margin-top:6px">大額交易人前十大淨部位 <b class="${cls(ch.largeFut.top10Net)}">${sgnTxt(ch.largeFut.top10Net)}</b> 口（特定法人 ${sgnTxt(ch.largeFut.top10NetInst)}）</div>`;
    if (ch.largeOpt) { const lo = ch.largeOpt; h += `<div class="vtag" style="margin-top:6px">選擇權大額交易人前十大（全部到期）：Call 淨 <b class="${cls(lo.call10)}">${sgnTxt(lo.call10)}</b> 口、Put 淨 <b class="${cls(lo.put10)}">${sgnTxt(lo.put10)}</b> 口<br><small class="muted">其中特定法人 Call ${sgnTxt(lo.call10Inst)}、Put ${sgnTxt(lo.put10Inst)} 口。淨＝買進減賣出的未平倉口數：Call 淨賣（負）＝大戶賣 Call 收租、認為不容易大漲；Put 淨買（正）＝大戶買 Put 避險或看跌；Put 淨賣＝認為跌不深。${largeOptView(lo)}</small></div>`; }
    $('instViz').innerHTML = h || '<p class="muted">未取得法人資料</p>';
    $('pcrViz').innerHTML = Charts.pcrLine(ch.pcr);
    $('anaChip').innerHTML = analysisText(S.R).chip;
    collapsible('#anaChip');
  }

  function collapsible(sel) {
    if (innerWidth >= 760) return;
    document.querySelectorAll(sel + ' .sec').forEach((sec, i) => {
      const h = sec.querySelector('h3'); if (h.querySelector('.tg')) return;
      h.insertAdjacentHTML('beforeend', '<span class="tg">▼</span>');
      const key = h.textContent.replace('▼', '').trim(); S.openSec = S.openSec || {};
      if (!(key in S.openSec ? S.openSec[key] : i === 0)) sec.classList.add('collapsed');
      h.addEventListener('click', () => { sec.classList.toggle('collapsed'); S.openSec[key] = !sec.classList.contains('collapsed'); });   // 記住展開狀態，刷新不重置
    });
  }

  // ---------- 分析文字 ----------
  function analysisText(R) {
    const b = S.bars, ind = S.ind, L = b.length - 1, c = b[L].c, ts = S.ts, ch = S.ch, d = R.dist, lab = scoreLabel(ts.score);
    const ma = k => ind[k][L];
    const bias20 = (c / ma('ma20') - 1) * 100, bias60 = (c / ma('ma60') - 1) * 100, slope20 = ma('ma20') - ind.ma20[L - 5];
    let alignTxt;
    if (ma('ma5') > ma('ma10') && ma('ma10') > ma('ma20') && ma('ma20') > ma('ma60')) alignTxt = '均線呈<b class="up">多頭排列</b>（5>10>20>60）';
    else if (ma('ma5') < ma('ma10') && ma('ma10') < ma('ma20') && ma('ma20') < ma('ma60')) alignTxt = '均線呈<b class="down">空頭排列</b>（5<10<20<60）';
    else if (ma('ma20') > ma('ma60')) alignTxt = '中期均線（MA20 > MA60）偏多，短線均線交錯';
    else alignTxt = '中期均線（MA20 < MA60）偏空，短線均線交錯';
    const h0 = ind.hist[L], h1 = ind.hist[L - 1];
    const crossM = (ind.dif[L] > ind.dea[L]) !== (ind.dif[L - 1] > ind.dea[L - 1]) ? (ind.dif[L] > ind.dea[L] ? '，今日<b class="up">黃金交叉</b>' : '，今日<b class="down">死亡交叉</b>') : '';
    const r = ind.rsi[L], K = ind.K[L], D = ind.D[L];
    const rsiTxt = r > 75 ? '超買區，追價風險升高' : r > 60 ? '強勢區' : r > 40 ? '中性區' : r > 25 ? '弱勢區' : '超賣區，留意跌深反彈';
    const kdCross = (K > D) !== (ind.K[L - 1] > ind.D[L - 1]) ? (K > D ? '剛形成黃金交叉' : '剛形成死亡交叉') : (K > D ? 'K 在 D 之上' : 'K 在 D 之下');
    const bw = (ind.bbU[L] - ind.bbL[L]) / ind.ma20[L] * 100;
    const bwArr = []; for (let i = L - 60; i <= L; i++) bwArr.push((ind.bbU[i] - ind.bbL[i]) / ind.ma20[i] * 100);
    const bwAvg = bwArr.reduce((a, x) => a + x, 0) / bwArr.length;
    const vr = ind.V[L] / ind.volMA20[L], doi1 = ind.OI[L] - ind.OI[L - 1], doi5 = ind.OI[L] - ind.OI[L - 5];
    const dp1 = ind.AC[L] - ind.AC[L - 1], dp5 = ind.AC[L] - ind.AC[L - 5];
    const quad = (dp, doi) => dp > 0 ? (doi > 0 ? '價漲＋未平倉增：<b class="up">新多進場</b>' : '價漲＋未平倉減：<b>空單回補</b>，續航力待觀察')
      : (doi > 0 ? '價跌＋未平倉增：<b class="down">新空進場</b>' : '價跌＋未平倉減：<b>多單了結</b>');
    const ff = ch.foreignFut, fo = ch.foreignOpt, lf = ch.largeFut, pcr = ch.pcr, p0 = pcr[pcr.length - 1], p5 = pcr[Math.max(0, pcr.length - 6)];
    const ivhv = R.sm.atm - R.hvA, adj = R.basisAdj, ix = indexRef(R);
    const volRegime = !(R.sm.atm > 0) ? '無法取得隱含波動率' : ivhv > 0.03 ? `IV 比近 20 日實際波動高 ${(ivhv * 100).toFixed(1)} 個百分點，<b>權利金偏貴，有利賣方收租</b>` : ivhv < -0.03 ? `IV 比近 20 日實際波動低 ${(-ivhv * 100).toFixed(1)} 個百分點，<b>權利金偏便宜，賣方風險報酬較差</b>` : 'IV 與實際波動接近，權利金定價合理';
    const sec = (t, body) => `<div class="sec"><h3>${t}</h3>${body}</div>`;
    const summary = `<p>資料日期 <b>${R.dataDate}</b>，台指期近月（${b[L].month}）收 <b>${f0(c)}</b>，<span class="${cls(b[L].chg)}">${sgnTxt(b[L].chg)} 點（${sgnTxt(b[L].chgPct, 2)}%）</span>，全月份成交量為 20 日均量的 ${vr.toFixed(2)} 倍。七大面向技術分數 <b class="${cls(ts.score)}">${sgnTxt(ts.score * 100)}</b>，判讀「<b>${lab.t}</b>」。</p>
      <p>選定 <b>${R.c.expiry}（${R.c.kind} ${R.c.code}）</b>，選擇權價格推算的到期中心（遠期價）${f0(R.F)}；${remTxt(R)}。模型估計到期中位數 <b>${f0(d.median)}</b>（較遠期 ${sgnTxt(d.median - R.F)}），約 7 成機率落在 <b>${f0(d.quant(0.1587))}～${f0(d.quant(0.8413))}</b>（1σ），上漲機率 ${pct(d.above(R.F))}。${volRegime}。</p>`;
    const tech = sec('① 趨勢結構', `<p>${alignTxt}。MA5 ${f0(ma('ma5'))}、MA20 ${f0(ma('ma20'))}、MA60 ${f0(ma('ma60'))}、MA120 ${f0(ma('ma120'))}。</p><p>相對 MA20 乖離 <span class="${cls(bias20)}">${sgnTxt(bias20, 2)}%</span>、MA60 乖離 <span class="${cls(bias60)}">${sgnTxt(bias60, 2)}%</span>；MA20 近 5 日${slope20 > 0 ? '<b class="up">上揚</b>' : '<b class="down">下彎</b>'} ${sgnTxt(slope20)} 點。${Math.abs(bias20) > 5 ? '乖離已大，易有回歸均線的修正。' : ''}</p>`) +
      sec('② 動能指標', `<p><b>MACD</b>：DIF ${f0(ind.dif[L], 1)}、DEA ${f0(ind.dea[L], 1)}，柱狀 ${f0(h0, 1)}（${h0 >= 0 ? '紅' : '綠'}柱${Math.abs(h0) > Math.abs(h1) ? '放大' : '收斂'}）${crossM}。${ind.dif[L] > 0 ? 'DIF 在零軸上，中期動能偏多。' : 'DIF 在零軸下，中期動能偏空。'}</p><p><b>RSI</b> ${f0(r, 1)}，${rsiTxt}。<b>KD</b> ${f0(K, 1)}/${f0(D, 1)}，${kdCross}${K > 80 ? '，高檔鈍化' : K < 20 ? '，低檔鈍化' : ''}。</p><p><b>布林</b>：上軌 ${f0(ind.bbU[L])}、下軌 ${f0(ind.bbL[L])}，%B ${f0(ts.pb, 2)}；帶寬 ${f0(bw, 1)}%（60 日均 ${f0(bwAvg, 1)}%），${bw < bwAvg * 0.8 ? '<b>收斂醞釀表態</b>' : bw > bwAvg * 1.2 ? '擴張、高波動階段' : '正常'}。</p>`) +
      sec('③ 價量結構', `<p>當日：${quad(dp1, doi1)}（全月份未平倉 ${sgnTxt(doi1)} 口）${vr < 0.8 ? '，<b>但量縮（' + vr.toFixed(2) + ' 倍均量），訊號打折</b>' : vr > 1.3 ? '，爆量（' + vr.toFixed(2) + ' 倍），訊號可信度高' : ''}。</p><p>近 5 日：指數 ${sgnTxt(dp5)} 點、未平倉 ${sgnTxt(doi5)} 口 → ${quad(dp5, doi5)}。</p><p>5 日/20 日均量比 ${(ind.volMA5[L] / ind.volMA20[L]).toFixed(2)}，${ind.volMA5[L] > ind.volMA20[L] * 1.15 ? '量能放大' : ind.volMA5[L] < ind.volMA20[L] * 0.85 ? '量能萎縮、觀望' : '量能持平'}。</p>`) +
      sec('④ 波動率', `<p>HV20 ${pct(R.hvA)}、HV60 ${pct(R.hv60A)}；ATM IV <b>${pct(R.sm.atm)}</b>。${volRegime}。</p><p>模型綜合波動 ${pct(R.sigA)}＝IV 75%＋校正後 HV 25%，並限制在 IV 的 0.9～1.15 倍（HV ${pct(R.hvUse)} × 回測校正係數 ${R.cal.c.toFixed(2)} = ${pct(R.hvCal)}；天期 >20 日逐步改用 HV60），到期 1σ 約 <b>±${f0(d.s * R.F)} 點</b>。</p>`);
    const chip = sec('⑤ 籌碼解讀', `<ul>
        ${ff ? `<li>外資台指期淨未平倉 <b class="${cls(ff.netOI)}">${sgnTxt(ff.netOI)}</b> 口，當日 <span class="${cls(ff.netTrade)}">${sgnTxt(ff.netTrade)}</span>${ff.netOI < -30000 ? '（大量淨空單，部分為現貨避險，仍壓抑上檔）' : ff.netOI > 30000 ? '（淨多單偏高，對盤勢有支撐）' : ''}。</li>` : ''}
        ${fo ? `<li>外資選擇權 Call 淨 ${sgnTxt(fo.callNetVal / 1e5, 1)} 億、Put 淨 ${sgnTxt(fo.putNetVal / 1e5, 1)} 億 → ${fo.callNetVal - fo.putNetVal > 0 ? '<span class="up">偏多</span>' : '<span class="down">偏空</span>'}。</li>` : ''}
        ${p0 ? `<li>P/C 未平倉比 ${p0.oiR.toFixed(1)}%（5 日前 ${p5.oiR.toFixed(1)}%）${p0.oiR > 100 ? '，Put 未平倉多，下檔支撐強' : p0.oiR < 70 ? '，Put 未平倉偏少，下檔籌碼支撐薄弱' : ''}。</li>` : ''}
        ${lf ? `<li>大額交易人前十大淨部位 ${sgnTxt(lf.top10Net)} 口（特定法人 ${sgnTxt(lf.top10NetInst)}）。</li>` : ''}
        ${ch.largeOpt ? `<li>選擇權前十大：Call 淨 ${sgnTxt(ch.largeOpt.call10)} 口、Put 淨 ${sgnTxt(ch.largeOpt.put10)} 口。${largeOptView(ch.largeOpt)}</li>` : ''}</ul>`) +
      sec('⑥ 關鍵價位', `<p class="muted">期貨價格括號內為換算的加權指數點位（扣除期現貨基差 ${sgnTxt(ix.basis)} 點），選擇權結算以加權指數為準。</p><ul><li>壓力：${R.res.length ? R.res.map(x => `${f0(x.p)}（≈指數 ${f0(x.p - ix.basis)}，${x.date.slice(5)} 波段高）`).join('、') : '近 120 日無更高波段高點'}；布林上軌 ${f0(ind.bbU[L])}</li>
        <li>支撐：${R.sup.length ? R.sup.map(x => `${f0(x.p)}（≈指數 ${f0(x.p - ix.basis)}，${x.date.slice(5)} 波段低）`).join('、') : '近 120 日無更低波段低點'}；MA20 ${f0(ma('ma20'))}、布林下軌 ${f0(ind.bbL[L])}</li>
        <li>選擇權（指數點位）：Call 牆 <b>${R.callWall ? f0(R.callWall.k) : '-'}</b>、Put 牆 <b>${R.putWall ? f0(R.putWall.k) : '-'}</b>、最大痛點 ${f0(R.maxPain)}。</li></ul>`);
    const sc = ts.score, pref = sc >= 0.15 ? 'put' : sc <= -0.15 ? 'call' : 'both', winName = R.def === 'otm' ? '不被履約機率' : '獲利機率', tgt = pct(R.target, 0);
    const sp = R.spC, scc = R.scC, ic = R.ic;
    let strat = pref === 'put' ? `<p>技術面偏多（${sgnTxt(sc * 100)}），<b>主策略：賣出價外 Put（或牛市價差）</b>，利用下檔支撐收權利金；不建議逆勢裸賣近價 Call。</p>`
      : pref === 'call' ? `<p>技術面偏空（${sgnTxt(sc * 100)}），<b>主策略：賣出價外 Call（或熊市價差）</b>，利用上檔壓力收權利金；不建議逆勢裸賣近價 Put。</p>`
      : `<p>技術面中性（${sgnTxt(sc * 100)}），<b>主策略：區間收租（勒式 / 鐵兀鷹）</b>，兩側皆設停損。</p>`;
    strat += sp ? `<p>• Sell Put <b>${f0(sp.k)}</b>：可收權利金 ${f0(sp.ps, 1)}（委買價），模型${winName} <b>${pct(sp.spW)}</b>（市場 ${pct(sp.spM)}），期望值 ${sgnTxt(sp.spEV, 1)} 點${R.sup[0] ? (sp.k - adj <= R.sup[0].p ? '，位於第一支撐之下 ✓' : '，<span class="down">仍在第一支撐之上，留意跌破風險</span>') : ''}。</p>` : `<p>• Sell Put：門檻 ${tgt} 下無合適履約價。</p>`;
    strat += scc ? `<p>• Sell Call <b>${f0(scc.k)}</b>：可收權利金 ${f0(scc.cs, 1)}（委買價），模型${winName} <b>${pct(scc.scW)}</b>（市場 ${pct(scc.scM)}），期望值 ${sgnTxt(scc.scEV, 1)} 點${R.res[0] ? (scc.k - adj >= R.res[0].p ? '，位於第一壓力之上 ✓' : '，<span class="up">仍在第一壓力之下，留意突破風險</span>') : ''}。</p>` : `<p>• Sell Call：門檻 ${tgt} 下無合適履約價。</p>`;
    if (ic) strat += `<p>• 雙賣 ${f0(ic.put.k)}P / ${f0(ic.call.k)}C：收 ${f0(ic.credit, 1)} 點，兩側同時${R.def === 'otm' ? '不被履約' : '獲利'} <b>${pct(ic.win)}</b>，建議加買外側成鐵兀鷹鎖住最大虧損。</p>`;
    if ((sp && !R.spEVok) || (scc && !R.scEVok)) strat += `<p class="warn">⚠ 模型估計波動（${pct(R.sigA)}）高於市場隱含（${pct(R.sm.atm)}）：勝率高不等於划算，建議降低口數或改價差單。</p>`;
    strat += `<p><b>風險控管</b>：① 虧損達權利金 2～3 倍或指數有效跌破/突破關鍵價即停損；② ${daysLeft(R.c.expiry) <= 3 ? leftTxt(R.c.expiry) + '，Gamma 風險極高，部位宜小' : leftTxt(R.c.expiry) + '，可分批建倉並隨指數調整'}；③ 保證金使用率建議 < 30～40%；④ 最後結算價＝到期日 13:00～13:30 加權指數簡單平均，最後半小時的大單可能影響結算，留意前一晚美股與重大事件。</p>`;
    return { summary, tech, chip, strat };
  }

  function renderMethod() {
    $('methodText').innerHTML = `
      <h4>資料</h4><p>台指期（TX）近 13 個月日資料取自期交所「期貨每日交易行情下載」，以每日成交量最大的單月契約串成連續月。<b>K 線、均線、指標、支撐壓力皆用實際成交價</b>（與看盤軟體一致）；報酬率與波動率統計則用換月回溯調整價，避免換月價差被誤判為漲跌。漲跌＝收盤 − 同契約前一日結算價（與期交所公告一致）。選擇權行情、官方 Delta 與到期日、P/C 比、三大法人、大額交易人來自期交所 OpenAPI；加權指數來自證交所 OpenAPI。</p>
      <h4>技術綜合分數</h4><p>均線趨勢 25%、MACD 15%、RSI 10%、KD 10%、布林位置 10%、價量/未平倉（全月份）15%、籌碼 15%。RSI/布林在極端區轉為均值回歸訊號。</p>
      <h4>到期價格分布</h4><p>遠期價以買賣權平價推得；波動率＝ATM IV 75%＋校正後 HV 25%，並限制在 IV 的 0.9～1.15 倍之間（IV 反映市場對未來的共識，通常比歷史波動準；HV 乘上過去一年「實際波動 ÷ HV 預估」的 RMS 校正係數，上限 1.5；日盤高低價波動因不含夜盤跳空、回測低估約 1.8 倍，不納入）；市場隱含分布由平滑後的波動率微笑以含 skew 修正的數位選擇權公式推得；分布＝常態 55%（依技術分數漂移最多 ±0.35σ）＋歷史波動標準化報酬 45%（保留台股肥尾與偏態）。</p>
      <h4>結算基準</h4><p>依期交所臺指選擇權契約規格：交易標的為臺灣證券交易所發行量加權股價指數，歐式、每點 50 元、現金結算；最後結算價＝到期日證交所收盤前 30 分鐘（13:00～13:30）指數之簡單算術平均。到期契約最後交易日交易至 13:30；到期日遇休市順延至次一營業日。剩餘交易日依證交所官方休市表計算。</p>
      <h4>保證金</h4><p>依期交所「指數選擇權保證金計收方式」與每日公告之 A／B／C 值：賣出單一部位＝權利金市值＋MAX(A值−價外值, B值)，價外值以加權指數計算；Call 空頭價差／Put 多頭價差（貸方價差）＝履約價差×50；Call 多頭價差／Put 空頭價差（借方價差）免保證金；賣出勒式／跨式＝MAX(Call 保證金, Put 保證金)＋保證金較低方之權利金市值＋C值（適用自然人等身分）；買進部位免保證金。自訂策略會自動配對成最省保證金的合法組合；鐵兀鷹視為兩組貸方價差。報酬率＝淨收權利金÷原始保證金。實際金額以期貨商計收為準。</p>
      <h4>Greeks</h4><p>以 Black-76 模型、各履約價隱含波動率、選定契約遠期價與剩餘交易日計算：Delta＝指數每漲 1 點的權利金變化；Theta＝每過一個交易日的時間價值變化（賣方為正收入）；Gamma＝指數每漲 100 點 Delta 的變化；Vega＝隱含波動率每上升 1% 的權利金變化。部位數值已乘上口數與買賣方向。</p>
      <h4>勝率</h4><p>勝率皆以「到期結算的加權指數」計算。賣方「含權利金」勝率＝到期未越過損益兩平點的機率；「到期價外」＝不被履約機率；買方勝率＝越過損益兩平點的機率。市場隱含勝率以各履約價隱含波動率（波動率微笑）用 Black-76 反推。權利金貼近市場成交價：收盤委買、委賣都有且價差合理時用中價（T 字報價顯示的價格）；賣方勝率與期望值以委買價（實際賣得到的價格）、買方以委賣價計算；價差過大或缺報價時，先用「買賣權平價」（Call − Put ＝ 遠期價 − 履約價）從同履約價另一邊的委買委賣推出合理範圍（T 字中以虛線底標示）；仍不行才用期交所結算價，再沒有才用模型估價（T 字中以灰色／斜體標示）。遠期價也改用報價合理的履約價中價反推（取中位數），比只用結算價更貼近盤面。</p>
      <h4>名詞解釋</h4><ul>
        <li><b>勝率（含權利金）</b>：到期結算時，這筆交易不賠錢的機率。賣方以「結算價沒越過損益兩平點」為勝。</li>
        <li><b>勝率（到期價外）</b>：到期時不被履約的機率，沒有把收到的權利金算進去，數字會比含權利金略低。</li>
        <li><b>模型 vs 市場</b>：模型＝本站技術面與歷史波動的估計；市場＝從選擇權報價反推、交易所價格隱含的機率。模型比市場高，代表技術面認為這筆比市場定價更安全。</li>
        <li><b>期望值（EV）</b>：把所有可能結果依機率加權平均的損益（點），正數長期較有利；勝率高但 EV 為負，代表偶爾一次大賠會吃掉多次小賺。</li>
        <li><b>1σ／2σ 區間</b>：到期結算價約有 68%／95% 機率落在此區間內。</li>
        <li><b>IV／HV</b>：IV 是市場報價隱含的未來波動；HV 是過去實際波動。IV 低於 HV 時權利金相對便宜，對賣方不利。</li>
        <li><b>Delta</b>：指數漲 1 點、權利金約變動幾點；其絕對值也可粗略視為到期價內的機率。</li>
        <li><b>遠期價</b>：由同一到期日 Call/Put 價格推得的「市場預期結算指數中心」，已考慮除息。</li>
        <li><b>Call 牆／Put 牆／最大痛點</b>：未平倉最多的買權／賣權履約價（常被視為壓力／支撐），以及讓買方總價值最小的結算價。</li></ul>
      <h4>免責聲明</h4><p>本工具為統計與技術分析參考，非投資建議。模型無法預測突發事件，賣方策略具虧損遠大於權利金的尾部風險，請務必設定停損並控制部位。</p>`;
  }

  // ---------- 事件 ----------
  ['winDef', 'rangeSel', 'stepSel'].forEach(id => $(id).addEventListener('change', render));
  $('target').addEventListener('input', () => { $('targetVal').textContent = $('target').value + '%'; });
  $('target').addEventListener('change', render);
  $('btnRefresh').addEventListener('click', () => load(true));
  $('btnLive').addEventListener('click', () => { S.liveMode = !S.liveMode; updateLiveBtn(); if (S.liveMode) pollLive(); else render(); });
  $('indSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    S.indMode = b.dataset.i; document.querySelectorAll('#indSeg button').forEach(x => x.classList.toggle('on', x === b));
    Charts.drawInd($('chartInd'), S.bars, S.ind, S.indMode);
  });
  let rt, lastW = innerWidth;
  window.addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rt); rt = setTimeout(render, 200); });
  const isTouch = matchMedia('(hover: none)').matches, tbody = document.querySelector('#chain tbody');
  if (!isTouch) {
    tbody.addEventListener('mousemove', e => { const td = e.target.closest('td[data-tip]'); if (td) Charts.tip(e, td.dataset.tip); else Charts.tip(null); });
    tbody.addEventListener('mouseleave', () => Charts.tip(null));
  }
  document.addEventListener('click', e => {
    const td = e.target.closest('#chain td[data-tip]');
    if (td) { Charts.tip(e, td.dataset.tip); e.stopPropagation(); }
    else if (isTouch && !e.target.closest('canvas')) Charts.tip(null);
  });
  window.addEventListener('scroll', () => { if (isTouch) Charts.tip(null); }, { passive: true });
  const setView = v => {
    $('chain').className = 'v-' + v;
    document.querySelectorAll('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    try { localStorage.setItem('txoView', v); } catch (_) { }
  };
  document.querySelectorAll('#viewSeg button').forEach(b => b.addEventListener('click', () => setView(b.dataset.v)));
  let saved = {}; try { saved = { v: localStorage.getItem('txoView'), t: localStorage.getItem('txoTab') }; } catch (_) { }
  setView(saved.v || (innerWidth < 760 ? 'seller' : 'full'));
  const urlTab = new URLSearchParams(location.search).get('tab'); if (urlTab) saved.t = urlTab;   // 網址指定的分頁優先
  if (saved.t && document.querySelector(`.pane[data-pane="${saved.t}"]`)) { S.tab = saved.t; document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab)); document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.dataset.pane === S.tab)); }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { });
  // 版本檢查：開頁與切回頁面時比對線上 index.html；剛開頁自動換新版，使用中則顯示提示，避免打斷輸入
  const myVer = ((document.querySelector('script[src*="app.js"]') || {}).src || '').split('?v=')[1] || '';
  async function checkVersion(auto) {
    if (!location.protocol.startsWith('http') || !myVer || $('newVer')) return;
    try {
      const h = await (await fetch('index.html?chk=' + Date.now(), { cache: 'no-store' })).text(), v = (h.match(/app\.js\?v=(\d+)/) || [])[1];
      if (!v || +v <= +myVer) return;
      const go = () => { const q = new URLSearchParams(location.search); q.set('v', v); location.replace(location.pathname + '?' + q); };
      let tried = null; try { tried = sessionStorage.getItem('txoVer'); sessionStorage.setItem('txoVer', v); } catch (_) { }
      if (auto && tried !== v) return go();   // 同一版本只自動換一次，避免重複載入
      document.body.insertAdjacentHTML('beforeend', '<button id="newVer" class="newver">有新版本，點這裡更新</button>');
      $('newVer').addEventListener('click', go);
    } catch (_) { }
  }
  checkVersion(true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(false); });
  load(false);
})();

