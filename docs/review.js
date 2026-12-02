/* 想法解析與策略檢視（純函式）：只依使用者設定的條件與部位數字做檢查，不產生買賣推薦 */
'use strict';
const Review = (() => {
  const DIRS = { up: '上漲', down: '下跌', flat: '盤整', notdown: '不會大跌', notup: '不會大漲', big: '大波動（方向不定）' };
  const f0 = (v, d = 0) => Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const yuan = pts => `${f0(Math.abs(pts) * 50)} 元`;

  // 一句話 → 條件。看不懂或互相矛盾時 dir 留空並說明，不硬猜
  function parse(text) {
    let t = String(text || '').replace(/[，,](?=\d{3})/g, '').replace(/\s+/g, '');
    const v = { dir: '', iv: '', loss: 0, targets: [], notes: [] };
    if (!t) return v;
    // 先取出並移除可承受虧損，避免金額被當成點位
    const m = /(?:賠|虧|損失|虧損|風險)(?:錢)?(?:不超過|不要超過|最多|上限|控制在|在|是|為)*(\d+(?:\.\d+)?)(萬|千|元|塊)?/.exec(t) || /(\d+(?:\.\d+)?)(萬|千|元|塊)(?:以內|以下)?(?:的)?(?:虧損|損失|風險)/.exec(t);
    if (m) { v.loss = +m[1] * (m[2] === '萬' ? 1e4 : m[2] === '千' ? 1e3 : 1); t = t.replace(m[0], ''); }
    if (/(波動率?|IV|iv)(會|可能|應該|將|要)*(上升|升高|變高|變大|放大|擴大|增加|上漲|漲|升)/.test(t)) v.iv = 'up';
    else if (/(波動率?|IV|iv)(會|可能|應該|將|要)*(下降|降低|變低|變小|收斂|縮小|減少|下跌|跌|降)/.test(t)) v.iv = 'down';
    t = t.replace(/(波動率?|IV|iv)(會|可能|應該|將|要)*(上升|升高|變高|變大|放大|擴大|增加|上漲|漲|升|下降|降低|變低|變小|收斂|縮小|減少|下跌|跌|降)/g, '');
    const hit = new Set();
    const take = (re, d) => { if (re.test(t)) { hit.add(d); t = t.replace(new RegExp(re.source, 'g'), ''); } };
    take(/大波動|大幅波動|劇烈波動|大漲或大跌|大跌或大漲|大漲大跌|方向不(確定|明)|不知道(會)?(漲|往哪)/, 'big');
    take(/(不會|不太會|應該不會|不至於|守得住|不)(大跌|跌破|跌太多|跌)|跌不下去|有撐|守住/, 'notdown');
    take(/(不會|不太會|應該不會|不至於|不)(大漲|漲破|突破|漲太多|漲)|漲不上去|有壓/, 'notup');
    if (/不確定|不知道|不清楚|沒把握/.test(t)) v.notes.push('你提到不確定方向，請用選單選一個');
    // 其他否定說法（不看漲、沒有上漲空間…）一律先於「漲／跌」判斷，避免讀成相反
    take(/[不沒無別](?:[^，。,；但卻而不沒無]{0,4})(?:看漲|看多|上漲|大漲|反彈|突破|漲|多)/, 'notup');
    take(/[不沒無別](?:[^，。,；但卻而不沒無]{0,4})(?:看跌|看空|下跌|大跌|回檔|崩|跌破|跌|空)/, 'notdown');
    take(/盤整|區間|橫盤|震盪|不動|持平|整理/, 'flat');
    take(/上漲|大漲|看漲|看多|偏多|反彈|突破|往上|漲/, 'up');
    take(/下跌|大跌|看跌|看空|偏空|回檔|崩|跌破|往下|跌/, 'down');
    if (hit.has('notup') && hit.has('notdown')) { hit.delete('notup'); hit.delete('notdown'); hit.add('flat'); }
    if (hit.size === 1 && !v.notes.length) v.dir = [...hit][0];
    else if (hit.size > 1) v.notes.push(`同時讀到「${[...hit].map(d => DIRS[d]).join('」「')}」，無法判斷，請用選單選一個`);
    v.targets = [...t.matchAll(/(?<!\d)(\d{5})(?!\d)/g)].map(x => +x[1]).filter(x => x >= 10000 && x <= 99999).slice(0, 2).sort((a, b) => a - b);
    if (!v.dir && v.targets.length === 2 && !v.notes.length) v.dir = 'flat';
    if (!v.dir && !v.notes.length) v.notes.push('讀不出方向，請用選單選一個');
    return v;
  }

  // 「看法成真」時要檢查的結算價；沒填目標就用市場 1σ 推
  function scenarios(view, F, sd) {
    const T = view.targets || [];
    if (T.length === 2) return [[T[0], '區間下緣'], [(T[0] + T[1]) / 2, '區間中間'], [T[1], '區間上緣']];
    if (T.length === 1) return [[T[0], '你的目標價']];
    const z = { up: [.5, 1], down: [-.5, -1], flat: [-.5, 0, .5], notdown: [-.25, 0, 1], notup: [.25, 0, -1], big: [-1.5, 1.5] }[view.dir] || [];
    return z.map(x => [F + x * sd, x === 0 ? '原地不動' : `${x > 0 ? '漲' : '跌'} ${Math.abs(x)}σ`]);
  }
  // 「看錯」時的結算價
  function wrongs(view, F, sd) {
    const z = { up: [-1, -2, 2], down: [1, 2, -2], flat: [-2, 2], notdown: [-1, -2, 2], notup: [1, 2, -2], big: [-.5, 0, .5] }[view.dir] || [-2, 2];
    return z.map(x => [F + x * sd, x === 0 ? '原地不動' : `${x > 0 ? '漲' : '跌'} ${Math.abs(x)}σ`]);
  }

  // c：{legs, pnl, F, sd, g, maxP, maxL, floorL, ev, evMkt, winM, winK, credit, days, view, liq}
  function evaluate(c) {
    const items = [], add = (lv, t, d) => items.push({ lv, t, d }), v = c.view, sc = scenarios(v, c.F, c.sd).map(([S, n]) => ({ S, n, p: c.pnl(S) })), wr = wrongs(v, c.F, c.sd).map(([S, n]) => ({ S, n, p: c.pnl(S) }));
    const mv = s => `${s.n}（${f0(s.S)}）${s.p >= 0 ? '賺' : '賠'} ${f0(Math.abs(s.p), 1)} 點`;
    // 1 方向與看法
    if (!v.dir) add('warn', '還沒設定看法', '先寫一句話或用選單選方向，才能檢查組合是否符合你的想法。');
    else if (v.conflict) add('bad', '看法與目標價互相矛盾', v.conflict);
    else {
      const win = sc.filter(s => s.p > 0).length;
      add(win === sc.length ? 'ok' : win ? 'warn' : 'bad', `看法「${DIRS[v.dir]}」${win === sc.length ? '成真時會獲利' : win ? '成真時只有部分情況獲利' : '成真時反而虧損'}`, sc.map(mv).join('；'));
      const best = Math.max(...sc.map(s => s.p));
      if (win && isFinite(c.maxP) && c.maxP > 0 && c.maxP < c.F * .2 && best < c.maxP * .4) add('warn', '看對了也只拿到少部分獲利', `看法成真時最多賺 ${f0(best, 1)} 點，組合的最大獲利是 ${f0(c.maxP, 1)} 點，代表行情要走得比你預期更遠才划算。`);
      add(wr.every(s => s.p >= 0) ? 'ok' : 'warn', '如果看錯，或走得比預期遠', wr.map(s => mv(s) + (s.p < 0 ? `（${yuan(s.p)}）` : '')).join('；'));
    }
    // 找出第一個會虧損的大幅行情，避免顯示「約賠 0 元」而誤以為安全
    const far = s => { for (const z of [5, 10, 15, 20, 30]) { const p = c.pnl(c.F * (1 + s * z / 100)); if (p < 0) return `例如${s > 0 ? '漲' : '跌'} ${z}% 約賠 ${yuan(p)}。`; } return ''; };
    // 2 最大虧損
    if (c.maxL === -Infinity) add('bad', '虧損沒有上限', `賣出的 Call 沒有足夠的買進 Call 保護，指數漲越多賠越多。${far(1)}`);
    if (c.nakedPut) add('bad', '下檔虧損非常大', `賣出的 Put 沒有足夠的買進 Put 保護。${far(-1)}理論上指數歸零時約賠 ${yuan(c.pnl(0))}。`);
    if (c.maxL !== -Infinity && !c.nakedPut && c.maxL < 0) add('ok', '最大虧損是固定的', `最多賠 ${f0(-c.maxL, 1)} 點，約 ${yuan(c.maxL)}（未含手續費與稅）。`);
    if (v.loss > 0) {
      if (c.maxL === -Infinity || -c.maxL * 50 > v.loss) add('bad', `超過你設定的可承受虧損 ${f0(v.loss)} 元`, c.maxL === -Infinity ? '這個組合的虧損沒有上限。' : `最大虧損約 ${yuan(c.maxL)}。`);
      else add('ok', `在你設定的可承受虧損 ${f0(v.loss)} 元以內`, `最大虧損約 ${yuan(c.maxL)}。`);
    } else add('info', '還沒設定可承受虧損', '填入金額後，會幫你檢查這個組合有沒有超過。');
    // 3 波動率
    if (v.iv && Math.abs(c.g.vega) > .05) {
      const ok = (v.iv === 'up') === (c.g.vega > 0);
      add(ok ? 'ok' : 'warn', ok ? '波動率看法一致' : '波動率看法相反', `你認為波動率會${v.iv === 'up' ? '上升' : '下降'}；隱含波動率每上升 1%，這個組合${c.g.vega > 0 ? '賺' : '賠'} ${f0(Math.abs(c.g.vega), 1)} 點。這只影響到期前的價格，持有到期就沒有影響。`);
    }
    // 4 時間
    add('info', c.g.theta >= 0 ? '時間站在你這邊' : '時間對你不利', `指數和波動率不變時，每過一天約${c.g.theta >= 0 ? '賺' : '賠'} ${f0(Math.abs(c.g.theta), 1)} 點。`);
    if (c.days <= 2 && c.g.gamma < 0) add('warn', '快到期且 Gamma 為負', `只剩 ${c.days} 個交易日以內，指數稍微跳動，損益就會快速改變。`);
    // 5 勝率與期望值
    const gap = c.winM - c.winK;
    add(c.winK >= .7 && c.ev < 0 ? 'warn' : 'info', '勝率與期望值', `市場隱含勝率 ${(c.winK * 100).toFixed(0)}%、模型勝率 ${(c.winM * 100).toFixed(0)}%；模型期望值 ${c.ev >= 0 ? '+' : '−'}${f0(Math.abs(c.ev), 1)} 點。${c.winK >= .7 && c.ev < 0 ? '勝率高但期望值為負：常小賺，偶爾大賠。' : ''}${Math.abs(gap) > .08 ? '兩個勝率差很多，代表模型假設的波動與市場不同，請不要只看其中一個。' : ''}`);
    if (isFinite(c.maxP) && c.maxP > 0 && isFinite(c.maxL) && c.maxL < 0 && -c.maxL / c.maxP >= 5) add('warn', '賺小賠大', `最多賺 ${f0(c.maxP, 1)} 點、最多賠 ${f0(-c.maxL, 1)} 點；賠一次要賺 ${f0(-c.maxL / c.maxP, 1)} 次才補得回來。`);
    // 6 流動性
    const bad = (c.liq || []).filter(x => x.why);
    if (bad.length) add('warn', '部分履約價可能不好成交', bad.map(x => `${x.name}：${x.why}`).join('；'));
    const rank = { bad: 0, warn: 1, ok: 2, info: 3 };
    items.sort((a, b) => rank[a.lv] - rank[b.lv]);
    return { items, sc, wr };
  }
  // 目標價與方向是否矛盾
  function conflict(v, F) {
    const T = v.targets || [];
    if (T.length !== 1) return '';
    if (v.dir === 'up' && T[0] <= F) return `看法是上漲，但目標 ${f0(T[0])} 沒有高於目前的遠期價 ${f0(F)}。`;
    if (v.dir === 'down' && T[0] >= F) return `看法是下跌，但目標 ${f0(T[0])} 沒有低於目前的遠期價 ${f0(F)}。`;
    return '';
  }
  // 各看法常見的「虧損有限」結構：[名稱, 說明, [[買賣, C/P, 距遠期價幾σ]...]]
  const STRUCT = {
    up: [['買 Call', '虧損限權利金，漲越多賺越多', [['B', 'C', 0]]], ['Call 多頭價差', '成本較低，獲利有上限', [['B', 'C', 0], ['S', 'C', 1]]], ['Put 多頭價差', '先收權利金，不跌就賺', [['S', 'P', -.5], ['B', 'P', -1]]]],
    down: [['買 Put', '虧損限權利金，跌越多賺越多', [['B', 'P', 0]]], ['Put 空頭價差', '成本較低，獲利有上限', [['B', 'P', 0], ['S', 'P', -1]]], ['Call 空頭價差', '先收權利金，不漲就賺', [['S', 'C', .5], ['B', 'C', 1]]]],
    flat: [['鐵兀鷹', '兩側都有保護，留在區間內賺', [['S', 'P', -1], ['B', 'P', -1.6], ['S', 'C', 1], ['B', 'C', 1.6]]], ['買進蝶式', '成本低，越接近中間賺越多', [['B', 'C', -.8], ['S', 'C', 0], ['S', 'C', 0], ['B', 'C', .8]]]],
    notdown: [['Put 多頭價差', '不跌破就賺，虧損有限', [['S', 'P', -1], ['B', 'P', -1.6]]]],
    notup: [['Call 空頭價差', '不漲破就賺，虧損有限', [['S', 'C', 1], ['B', 'C', 1.6]]]],
    big: [['買跨式', '成本高，大漲大跌都賺', [['B', 'C', 0], ['B', 'P', 0]]], ['買勒式', '成本較低，要走得更遠', [['B', 'C', .5], ['B', 'P', -.5]]]]
  };
  return { DIRS, STRUCT, parse, evaluate, scenarios, conflict };
})();
