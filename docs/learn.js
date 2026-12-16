/* 科普頁：圖解選擇權基礎（SVG，不依賴外部套件；數字皆為教學範例，非行情） */
'use strict';
(() => {
  const root = document.getElementById('learn'); if (!root) return;
  const C = { up: '#f6465d', dn: '#1fbf75', tx: '#8b93a3', wh: '#e9ecf1', ac: '#ff8a1f', bl: '#3d8bfd', pu: '#a78bfa', ln: '#3a4150', go: '#ffb72b' };
  const svg = (w, h, s, label) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}" class="lsvg">${s}</svg>`;
  const T = (x, y, t, c = C.tx, a = 'middle', sz = 12, w = 400) => `<text x="${x}" y="${y}" fill="${c}" text-anchor="${a}" font-size="${sz}" font-weight="${w}">${t}</text>`;
  const L = (x1, y1, x2, y2, c = C.ln, w = 1, d = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" ${d ? `stroke-dasharray="${d}"` : ''}/>`;
  const path = (p, c, w = 2.5) => `<path d="${p.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const f0 = (v, d = 0) => Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

  // 到期損益小圖：legs [[方向, 'C'|'P', 履約價, 權利金, 口數]]
  function pay(legs, label, lo = 38000, hi = 42000) {
    const W = 280, H = 140, f = x => legs.reduce((a, [s, t, k, p, q = 1]) => a + (s === 'B' ? 1 : -1) * q * ((t === 'C' ? Math.max(x - k, 0) : Math.max(k - x, 0)) - p), 0);
    const xs = Array.from({ length: 201 }, (_, i) => lo + (hi - lo) * i / 200), ys = xs.map(f), m = Math.max(...ys.map(Math.abs)), X = x => 10 + (x - lo) / (hi - lo) * (W - 20), Y = v => 62 - v / m * 48;
    let s = '';
    for (let i = 0; i < 200; i++) { const a = ys[i], b = ys[i + 1], c = (a + b) / 2 >= 0 ? C.up : C.dn; s += `<polygon points="${X(xs[i])},62 ${X(xs[i])},${Y(a)} ${X(xs[i + 1])},${Y(b)} ${X(xs[i + 1])},62" fill="${c}" opacity=".16"/>` + L(X(xs[i]), Y(a), X(xs[i + 1]), Y(b), c, 2.6); }
    s += L(8, 62, W - 8, 62, C.tx);
    [...new Set(legs.map(l => l[2]))].forEach(k => { s += L(X(k), 10, X(k), 116, C.ln, 1, '3 3') + T(X(k), 130, f0(k), C.tx, 'middle', 10); });
    return svg(W, H, s, label + '到期損益圖');
  }
  const pc = (name, tag, legs, good, bad) => `<div class="lcard"><h4>${name}<span>${tag}</span></h4>${pay(legs, name)}<p><b class="up">賺</b>　${good}</p><p><b class="down">賠</b>　${bad}</p></div>`;
  const sec = (id, n, t, body) => `<section class="card lsec" id="L${id}"><h2><em>${n}</em>${t}</h2>${body}</section>`;

  const basic = `<p>選擇權是一張「<b>約定價格的權利</b>」。買方付權利金買下權利；賣方收權利金，但必須履行義務。台指選每 1 點是 50 元。</p>
    <div class="lgrid">${pc('買 Call', '看漲', [['B', 'C', 40000, 400]], '指數漲超過 40,400（履約價＋權利金）', '最多賠 400 點權利金')}
    ${pc('賣 Call', '看不漲', [['S', 'C', 40000, 400]], '最多賺 400 點權利金', '漲越多賠越多，<b>沒有上限</b>')}
    ${pc('買 Put', '看跌', [['B', 'P', 40000, 400]], '指數跌破 39,600（履約價−權利金）', '最多賠 400 點權利金')}
    ${pc('賣 Put', '看不跌', [['S', 'P', 40000, 400]], '最多賺 400 點權利金', '跌越多賠越多，金額可能<b>非常大</b>')}</div>
    <p class="muted">紅色是獲利、綠色是虧損（台股習慣）。橫軸是到期結算的加權指數。</p>`;

  function itm() {
    const s = `<rect x="20" y="34" width="250" height="30" rx="6" fill="${C.up}" opacity=".22"/><rect x="310" y="34" width="250" height="30" rx="6" fill="#fff" opacity=".07"/><rect x="20" y="78" width="250" height="30" rx="6" fill="#fff" opacity=".07"/><rect x="310" y="78" width="250" height="30" rx="6" fill="${C.dn}" opacity=".22"/>` +
      T(145, 54, 'Call 價內（有內含價值）', C.wh) + T(435, 54, 'Call 價外') + T(145, 98, 'Put 價外') + T(435, 98, 'Put 價內（有內含價值）', C.wh) +
      L(290, 18, 290, 122, C.ac, 2) + T(290, 14, '指數 40,000（價平）', C.ac, 'middle', 12, 700) + T(20, 130, '← 履約價較低', C.tx, 'start') + T(560, 130, '履約價較高 →', C.tx, 'end');
    return svg(580, 140, s, '價內價平價外示意圖');
  }
  function premium() {
    const W = 580, H = 220, b = [[39000, 1000, 180], [39500, 500, 290], [40000, 0, 420], [40500, 0, 250], [41000, 0, 140]], mx = 1250;
    let s = L(40, 180, 570, 180, C.tx);
    b.forEach(([k, i, t], n) => { const x = 70 + n * 104, hi = i / mx * 150, ht = t / mx * 150; s += `<rect x="${x}" y="${180 - hi}" width="56" height="${hi}" fill="${C.bl}"/><rect x="${x}" y="${180 - hi - ht}" width="56" height="${ht}" fill="${C.ac}"/>` + T(x + 28, 172 - hi - ht, f0(i + t), C.wh, 'middle', 12, 700) + T(x + 28, 198, f0(k)); });
    s += T(300, 215, 'Call 履約價（指數 40,000）') + `<rect x="390" y="16" width="12" height="12" fill="${C.bl}"/>` + T(408, 27, '內含價值', C.tx, 'start') + `<rect x="480" y="16" width="12" height="12" fill="${C.ac}"/>` + T(498, 27, '時間價值', C.tx, 'start');
    return svg(W, H, s, '權利金由內含價值與時間價值組成');
  }
  function settle() {
    const x = [30, 190, 350, 470, 560], s = L(30, 60, 560, 60, C.ln, 4) + `<rect x="350" y="46" width="120" height="28" rx="6" fill="${C.ac}" opacity=".85"/>` + T(410, 65, '指數平均', '#111', 'middle', 13, 700) +
      [[30, '08:45', '日盤開始'], [350, '13:00', '開始取樣'], [470, '13:30', '停止交易']].map(([a, t, d]) => `<circle cx="${a}" cy="60" r="5" fill="${C.wh}"/>` + T(a, 34, t, C.wh, a === 30 ? 'start' : 'middle', 13, 700) + T(a, 98, d, C.tx, a === 30 ? 'start' : 'middle')).join('') + T(560, 34, '結算', C.up, 'end', 13, 700) + T(560, 98, '現金交割', C.tx, 'end');
    return svg(590, 112, s, '到期日結算時間軸');
  }
  function ev() {
    const s = T(20, 26, '9 次各賺 10 點', C.tx, 'start') + Array.from({ length: 9 }, (_, i) => `<rect x="${20 + i * 34}" y="38" width="28" height="12" fill="${C.up}"/>`).join('') + T(340, 49, '＝ +90', C.up, 'start', 14, 700) +
      T(20, 82, '1 次賠 150 點', C.tx, 'start') + `<rect x="20" y="94" width="510" height="16" fill="${C.dn}"/>` + T(540, 107, '−150', C.dn, 'start', 14, 700) +
      T(20, 146, '勝率 90%，但 10 次合計 −60 點，平均每次 −6 點', C.ac, 'start', 15, 700);
    return svg(590, 160, s, '高勝率但期望值為負的例子');
  }
  function bell() {
    const W = 580, H = 210, X = z => 290 + z * 80, Y = z => 160 - 130 * Math.exp(-z * z / 2), seg = (a, b, c, o) => { let p = `M${X(a)} 160`; for (let z = a; z <= b + 1e-9; z += .05) p += `L${X(z)} ${Y(z)}`; return `<path d="${p}L${X(b)} 160Z" fill="${c}" opacity="${o}"/>`; };
    let s = seg(-2, 2, C.go, .18) + seg(-1, 1, C.go, .35), p = []; for (let z = -3.3; z <= 3.3; z += .05) p.push([X(z), Y(z)]);
    s += path(p, C.go) + L(20, 160, 560, 160, C.tx);
    [-2, -1, 0, 1, 2].forEach(z => { s += T(X(z), 178, z ? `${z > 0 ? '+' : '−'}${Math.abs(z)}σ` : '中心', z ? C.tx : C.wh); });
    s += T(290, 110, '約 68%', C.wh, 'middle', 15, 700) + T(290, 200, '±2σ 內約 95%（實際市場的極端行情比常態分布更常見）');
    return svg(W, H, s, '常態分布與一個、兩個標準差');
  }
  function theta() {
    const W = 580, H = 190, X = d => 50 + (30 - d) / 30 * 500, Y = v => 150 - v / 110 * 125, p = []; for (let d = 30; d >= 0; d -= .25) p.push([X(d), Y(100 * Math.sqrt(d / 30))]);
    let s = L(50, 150, 550, 150, C.tx) + path(p, C.ac, 3); [30, 20, 10, 5, 0].forEach(d => { s += T(X(d), 168, d ? d + ' 天' : '到期') + `<circle cx="${X(d)}" cy="${Y(100 * Math.sqrt(d / 30))}" r="4" fill="${C.wh}"/>`; });
    s += T(60, 24, '價平選擇權的時間價值', C.wh, 'start') + T(440, 48, '越接近到期，掉得越快', C.ac, 'middle', 13, 700) + T(300, 186, '距到期天數');
    return svg(W, H, s, '時間價值隨到期接近而加速流失');
  }
  function margin() {
    const s = `<rect x="20" y="30" width="120" height="60" rx="8" fill="${C.bl}" opacity=".75"/>` + T(80, 56, '權利金市值', '#fff', 'middle', 13, 700) + T(80, 76, '點數 × 50 元', '#fff') + T(165, 68, '＋', C.wh, 'middle', 22) +
      `<rect x="190" y="14" width="170" height="42" rx="8" fill="${C.ac}" opacity=".85"/>` + T(275, 40, 'A 值 − 價外值', '#111', 'middle', 13, 700) + `<rect x="190" y="66" width="170" height="42" rx="8" fill="${C.pu}" opacity=".85"/>` + T(275, 92, 'B 值（最低門檻）', '#111', 'middle', 13, 700) + T(385, 68, '兩者取大', C.wh, 'start', 13, 700) + T(385, 88, '越價外，A 這邊越小', C.tx, 'start');
    return svg(580, 122, s, '單一賣方保證金組成');
  }
  const hl = [['看漲，想控制虧損', '買 Call／Call 多頭價差'], ['看跌，想控制虧損', '買 Put／Put 空頭價差'], ['覺得不會大跌', 'Put 多頭價差'], ['覺得不會大漲', 'Call 空頭價差'], ['覺得會盤整', '鐵兀鷹／買進蝶式'], ['覺得會大波動', '買跨式／買勒式']];
  const strats = `<div class="lmap">${hl.map(([a, b]) => `<div><span>${a}</span><i>→</i><b>${b}</b></div>`).join('')}</div>
    <div class="lgrid">${pc('Call 多頭價差', '溫和看漲', [['B', 'C', 40000, 400], ['S', 'C', 41000, 120]], '最多 720 點', '最多 280 點')}
    ${pc('Put 多頭價差', '不會大跌', [['S', 'P', 39500, 250], ['B', 'P', 39000, 140]], '最多 110 點', '最多 390 點')}
    ${pc('鐵兀鷹', '盤整', [['B', 'P', 38800, 110], ['S', 'P', 39300, 200], ['S', 'C', 40700, 190], ['B', 'C', 41200, 90]], '最多 190 點', '最多 310 點')}
    ${pc('買跨式', '大波動', [['B', 'C', 40000, 400], ['B', 'P', 40000, 400]], '漲跌超過 800 點', '最多 800 點')}
    ${pc('賣勒式', '盤整（高風險）', [['S', 'P', 39200, 180], ['S', 'C', 40800, 170]], '最多 350 點', '兩側都可能<b>大賠</b>，上檔沒有上限')}
    ${pc('買進蝶式', '停在中間', [['B', 'C', 39400, 760], ['S', 'C', 40000, 400, 2], ['B', 'C', 40600, 170]], '最多 470 點', '最多 130 點')}</div>
    <p class="muted">對照表只說明結構的特性，不代表適合你。到「策略」分頁填入自己的想法，可以檢查實際履約價的結果。</p>`;

  const explorer = `<p>拖拉下面的滑桿，看一口 <b>Call</b> 或 <b>Put</b> 的價格和 Greeks 怎麼變（履約價固定 40,000）。</p>
    <div class="lctl"><div class="seg sm" id="xType"><button data-x="C" class="on">Call</button><button data-x="P">Put</button></div>
      <label>指數 <b id="xFv"></b><input type="range" id="xF" min="38000" max="42000" step="50" value="40000"></label>
      <label>隱含波動率 <b id="xVv"></b><input type="range" id="xV" min="10" max="80" step="1" value="30"></label>
      <label>剩餘交易日 <b id="xNv"></b><input type="range" id="xN" min="1" max="40" step="1" value="10"></label></div>
    <div id="xChart"></div><div class="bstats lx" id="xOut"></div>`;
  const greeks = [['Delta', '指數動 1 點，權利金約動幾點', '方向風險'], ['Gamma', '指數動了之後，Delta 變多快', '越接近到期、越靠近價平越劇烈'], ['Theta', '過一天，時間價值約少幾點', '買方付出、賣方收取'], ['Vega', '隱含波動率升 1%，權利金約動幾點', '到期前的波動率風險']];
  const myths = [['勝率 80% 就代表會賺錢？', '不一定。要看賺的時候賺多少、賠的時候賠多少，也就是期望值。'], ['賣方每天收時間價值很穩？', '平時小賺，遇到跳空可能一次賠掉很多次的獲利。停損單在跳空時也可能成交在很差的價格。'], ['Delta 0.2 就是 20% 會被履約？', '只是粗略近似，不是精確機率。'], ['最大痛點就是結算點位？', '那只是由未平倉推算的參考點，沒有保證。'], ['結算看台指期？', '看的是加權指數，到期日 13:00～13:30 的平均。']];
  const honest = `<ul><li><b>網站勝率是模型估計</b>，會隨波動率假設改變，不是保證。</li><li>過去一年的回測<b>看不出技術面方向訊號有明顯的預測力</b>。</li><li><b>市場隱含勝率</b>由選擇權價格反推，含風險溢酬，深價外的數值較不可靠。</li><li>雲端版是前一交易日收盤資料；本機版在交易時段才有即時報價。</li><li>所有損益未含手續費與交易稅，保證金以期貨商計收為準。</li></ul>`;

  // Sharpe／Sortino 圖解：三種策略各 10 次結果，平均都賺 10 點，但「穩不穩」差很多
  const ratio = () => {
    const S3 = [['A 穩定收租', [5, 8, 12, 15, 10, 9, 11, 7, 13, 10], C.dn], ['B 大起大落', [100, -80, 60, -40, 90, -70, 30, 20, -30, 20], C.go], ['C 買樂透（價外買方）', [-10, -10, -10, -10, -10, -10, -10, -10, -10, 190], C.pu]];
    const W = 360, rowH = 92, H = 40 + S3.length * rowH, lo = -100, hi = 200, X = v => 18 + (v - lo) / (hi - lo) * (W - 36);
    let s = L(X(0), 22, X(0), H - 22, C.ln, 1, '3 3') + T(X(0), 15, '0（不賺不賠）', C.tx, 'middle', 12);
    [-100, 100, 200].forEach(v => { s += T(X(v), H - 6, (v > 0 ? '+' : '') + v + ' 點', C.tx, v === lo ? 'start' : v === hi ? 'end' : 'middle', 12); });
    S3.forEach(([name, xs, col], i) => {
      const y0 = 30 + i * rowH, y = y0 + 52, m = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length), dd = Math.sqrt(xs.reduce((a, b) => a + Math.min(b, 0) ** 2, 0) / xs.length);
      s += T(4, y0 + 8, name, C.wh, 'start', 15, 700) + T(4, y0 + 27, `Sharpe ${f0(m / sd, 2)}・Sortino ${dd > 0 ? f0(m / dd, 2) : '∞（從不賠）'}`, col, 'start', 14, 700) + L(X(lo), y, X(hi), y, C.ln);
      const seen = {}; xs.forEach(v => { const k = seen[v] = (seen[v] || 0) + 1; s += `<circle cx="${X(v).toFixed(1)}" cy="${y - (k - 1) * 3}" r="5" fill="${v < 0 ? C.dn : C.up}" opacity=".85"/>`; });
      s += `<path d="M${X(m).toFixed(1)} ${y + 7}l-6 9h12z" fill="${C.wh}"/>`;
    });
    return svg(W, H, s, 'Sharpe 與 Sortino 比較圖') + '<p class="muted">每顆點＝一次交易的結果（紅＝賺、綠＝賠，台股慣例），白色三角形＝平均。三種策略平均都賺 10 點。</p>';
  };
  const sharpe = ratio() + `<p><b>Sharpe 比率＝平均賺多少 ÷ 結果有多不穩定（標準差）</b>。白話：<b>每承受一分「心臟負擔」，換到多少報酬</b>。上圖 A、B 平均一樣賺 10 點，但 A 每次都差不多，B 忽上忽下、有時一次賠 80 點；A 的 Sharpe 高很多，代表「賺得比較穩」。</p>
    <p><b>Sortino 比率＝平均賺多少 ÷ 只算「賠錢那一側」的波動</b>。白話：<b>大賺不算風險，只有賠錢才算</b>。所以 A 從不賠，Sortino 是無限大；C 九次小賠、一次大賺，Sharpe 很低（結果很分散），Sortino 卻不錯（每次最多只賠 10 點）。</p>
    <h4>為什麼要看這兩個數字</h4><ul>
      <li><b>勝率高不一定好、期望值高也不一定好</b>：期望值可能是靠一次大賭撐起來的。比率把「賺多少」和「冒多少險」放在一起看。</li>
      <li><b>比較不同策略才公平</b>：權利金大小、口數不同的組合，直接比期望值沒意義；比率看的是每單位風險的報酬。</li>
      <li><b>抓出賣方的隱藏風險</b>：賣方常常「小賺很多次、偶爾大賠一次」，勝率看起來很漂亮，Sharpe 會把那次大賠反映出來。</li>
      <li><b>兩個要一起看</b>：Sortino 對買方特別友善（像 C，最多賠權利金，但勝率只有一成）；Sharpe 則對「偶爾大賺」的策略比較嚴格。兩個都高，才比較可能是真的好。</li></ul>
    <h4>使用時要注意</h4><ul>
      <li>本站的比率是<b>單筆、持有到期</b>計算，不是年化，<b>不能拿基金常見的「Sharpe 1、2」標準來比</b>，只適合比較同一個到期日的不同組合。</li>
      <li>比率是用<b>模型的到期分布</b>算的，模型看錯，比率就跟著錯；請同時看「市場」那欄（用市場價格算的期望值），多半接近 0 或為負。</li>
      <li>比率再高也只是統計上的平均，<b>單一次交易仍可能大賠</b>，一定要看「最多賠」與保證金。</li></ul>`;
  // 風控：每筆冒險比例不同，連續賠 10 次後資金剩多少
  const riskBars = () => {
    const rs = [1, 2, 5, 10, 20], W = 360, rowH = 40, H = 24 + rs.length * rowH, X0 = 92, BW = W - X0 - 54;
    let s = T(4, 14, '每筆冒險比例', C.tx, 'start', 12) + T(W - 4, 14, '連賠 10 次後剩', C.tx, 'end', 12);
    rs.forEach((r, i) => {
      const left = Math.pow(1 - r / 100, 10), y = 26 + i * rowH, col = left > 0.75 ? C.dn : left > 0.5 ? C.go : C.up;
      s += T(4, y + 18, r + '%', C.wh, 'start', 15, 700) + `<rect x="${X0}" y="${y + 4}" width="${BW}" height="20" rx="4" fill="${C.ln}" opacity=".5"/><rect x="${X0}" y="${y + 4}" width="${(BW * left).toFixed(1)}" height="20" rx="4" fill="${col}"/>` + T(W - 4, y + 19, Math.round(left * 100) + '%', col, 'end', 14, 700);
    });
    return svg(W, H, s, '每筆冒險比例與連續虧損後資金');
  };
  const riskLesson = riskBars() + `<p class="muted">再好的策略也會連續賠。每筆只冒 1～2% 的資金，連賠 10 次還剩 8 成以上；每筆冒 20%，連賠 10 次只剩約 1 成，幾乎無法翻身。</p>
    <h4>六條基本風控</h4><ul>
      <li><b>先決定最多賠多少，再決定做幾口</b>：單筆最大虧損建議不超過總資金的 1～2%。沒有買保護的賣方，用「指數跌或漲 20%（約兩根跌停）」來估虧損，不能只看收到的權利金。</li>
      <li><b>保證金不要用滿</b>：使用率控制在 30～40% 以下。行情不利時保證金會變多，跌破維持保證金就會被追繳，來不及補就會被砍倉。</li>
      <li><b>能用價差就少裸賣</b>：賣 Put 時多買一個更低的 Put（牛市賣權價差），最大虧損就固定了，權利金少收一點，換來晚上睡得著。</li>
      <li><b>停損事先設好</b>：常見的做法是虧損達收到權利金的 2 倍就出場，或賣出那隻腳的 Delta 到 0.35（快被打到價平）就處理；不要盤中臨時決定。</li>
      <li><b>賺到 5～7 成就先落袋</b>：最後幾天剩下的權利金很少，但 Gamma 風險最大，不值得為最後一點點冒大險。</li>
      <li><b>事件與連假前減碼</b>：美國 CPI、FOMC、台股長假前後最容易跳空，夜盤也可能直接打穿停損。</li></ul>
    <p>網站「策略」頁的<b>風控計算機</b>會依你輸入的資金，算出每個組合建議最多做幾組、停損停利的權利金價位與指數價位；總覽頁的<b>風控提醒</b>會提示到期天數、波動率與連假等風險。</p>`;
  // 正股對沖：持股＋各種保護的損益比較（範例：0050 市值 200 萬、β=1、指數 37,000、1 口小台＝50 元/點）
  function hedgeChart() {
    const W = 600, H = 300, X0 = 52, X1 = 560, Y0 = 24, Y1 = 250, lo = -0.2, hi = 0.2, F = 37000, V = 2e6, put = 0.025, spr = 0.017, cK = 0.035;
    const X = m => X0 + (m - lo) / (hi - lo) * (X1 - X0), mx = 420000, Y = v => (Y0 + Y1) / 2 - v / mx * (Y1 - Y0) / 2;
    const ms = Array.from({ length: 81 }, (_, i) => lo + (hi - lo) * i / 80);
    const lines = [
      ['不避險', C.tx, m => V * m, '6 4'],
      ['買 Put', C.up, m => V * m + V * Math.max(-0.05 - m, 0) - V * put],
      ['Put 價差', C.go, m => V * m + V * (Math.max(-0.05 - m, 0) - Math.max(-0.11 - m, 0)) - V * spr],
      ['領口', C.bl, m => V * m + V * Math.max(-0.05 - m, 0) - V * Math.max(m - cK, 0)],
      ['放空期貨', C.pu, m => 0]];
    let s = L(X0, Y(0), X1, Y(0), C.tx) + L(X(0), Y0, X(0), Y1, C.ln, 1, '3 3');
    [-0.2, -0.1, 0, 0.1, 0.2].forEach(m => { s += T(X(m), Y1 + 18, (m > 0 ? '+' : '') + Math.round(m * 100) + '%', C.tx, 'middle', 13); });
    [-400000, -200000, 200000, 400000].forEach(v => { s += T(X0 - 6, Y(v) + 4, (v > 0 ? '+' : '') + v / 1e4 + '萬', C.tx, 'end', 10) + L(X0, Y(v), X1, Y(v), C.ln, 0.5, '2 4'); });
    lines.forEach(([n, c, f, d], i) => { s += `<path d="${ms.map((m, j) => (j ? 'L' : 'M') + X(m).toFixed(1) + ' ' + Y(f(m)).toFixed(1)).join('')}" fill="none" stroke="${c}" stroke-width="${d ? 1.8 : 2.6}" ${d ? `stroke-dasharray="${d}"` : ''}/>`; s += `<rect x="${X0 + 6 + i * 100}" y="6" width="14" height="4" fill="${c}"/>` + T(X0 + 24 + i * 100, 13, n, c, 'start', 13, 700); });
    s += T((X0 + X1) / 2, H - 4, '到期時台指漲跌（持股市值 200 萬、範例數字）', C.tx, 'middle', 13);
    return svg(W, H, s, '正股對沖四種方式損益比較');
  }
  const hedgeLesson = hedgeChart() + `<p class="muted">灰色虛線是只抱股票：跌多少賠多少。紅線買 Put 在跌破履約價（−5%）後就不再多賠；黃線 Put 價差只保護 −5%～−11% 這一段；藍線領口用「放棄 +3.5% 以上的漲幅」換到幾乎免費的保護；紫線放空期貨則漲跌都被鎖成一條水平線。</p>
    <div class="hsim" id="hsimBox"><h4>🎛️ 動手玩：0050 避險模擬器</h4>
    <p>為什麼有時候「避險後」反而比「不避險」賠更多？拖拉滑桿看看。範例：0050 每股 86 元、台指 37,000 點，假設 0050 漲跌＝台指漲跌，剛好避險 100%（實際下單口數要取整數）。</p>
    <div class="seg sm" id="hsMeth"><button data-h="put" class="on">買 Put</button><button data-h="spr">Put 價差</button><button data-h="col">領口</button><button data-h="fut">放空期貨</button></div>
    <div class="lctl">
      <label>持有 0050 <b id="hsZv"></b><input type="range" id="hsZ" min="1" max="100" step="1" value="20"></label>
      <label>到期時台指漲跌 <b id="hsMv"></b><input type="range" id="hsM" min="-30" max="20" step="1" value="-10"></label>
      <label>保護從跌幾 % 開始 <b id="hsKv"></b><input type="range" id="hsK" min="0" max="15" step="1" value="10"></label>
      <label>剩餘交易日 <b id="hsNv"></b><input type="range" id="hsN" min="5" max="120" step="5" value="60"></label>
      <label>隱含波動率 <b id="hsVv"></b><input type="range" id="hsV" min="10" max="40" step="1" value="22"></label></div>
    <div id="hsChart"></div><div class="bstats lx" id="hsOut"></div><p class="hsverdict" id="hsMsg"></p></div>
    <h4>為什麼避險後有時反而賠更多？</h4><ul>
      <li><b>保險費是一定會付的錢</b>：不管跌不跌，買 Put 那一刻就付出去了；沒出事，這筆錢就沒了，跟車險一樣。</li>
      <li><b>「保護從跌幾 % 開始」就是自負額</b>：Put 履約價設在 −10%，代表跌 10% 以內 Put 到期一毛都不賠你，這段跌幅要自己吞。</li>
      <li><b>要跌超過「自負額＋保險費」才划算</b>：例如自負額 10%、保險費 3%，台指要跌超過約 13%，避險後才會比不避險少賠；只跌 10% 時，反而多賠了 3% 的保險費。</li>
      <li><b>選擇權有滑價，期貨幾乎沒有</b>：選擇權要「買在委賣價、賣在委買價」，遠月或深價外的合約量少、買賣價差可能好幾十點，一進一出就先少一截；近月台指期成交量大，價差通常只有 1 點，滑價可以忽略（期貨要注意的是轉倉價差與保證金）。</li>
      <li><b>到期越遠、波動率越高，保險費越貴</b>：剩 119 個交易日的 Put，保險費可能是部位的 5～7%；自負額設越深越便宜，但要跌更多才賠。</li>
      <li><b>到期前的情況不同</b>：表上是放到到期的結果。如果很快就大跌，Put 還有時間價值，提早賣掉往往比到期好；如果一直沒跌，保險費會慢慢流失。</li></ul>
    <p>想讓「小跌也有保護」：把保護開始點設淺一點（例如 −3%～−5%），保險費會變貴；想便宜：用 Put 價差或領口，但要接受保護有上限或放棄大漲。</p>
    <h4>第一步：把持股換算成「台指曝險」</h4>
    <p>股票和台指漲跌不會一模一樣，所以先算 <b>β（敏感度）</b>：台指漲 1%，你的 ETF 平均漲幾 %。0050 的 β 約 1，0050 正2（00631L）約 2。</p>
    <p class="lformula">台指曝險 ＝ 持股市值 × β × 想保護的比例<br>需要的口數 ＝ 台指曝險 ÷（台指點數 × 每點金額）</p>
    <p>每點金額：大台 200 元、小台 50 元、微台 10 元、台指選擇權 50 元。例如 0050 市值 200 萬、β=1、台指 37,000：200 萬 ÷（37,000×50）≈ 1.1 口小台或 1.1 口台指選擇權。正2 同樣市值要加倍，約 2.2 口。</p>
    <h4>第二步：依你的需求挑方式</h4>
    <div class="hdgms"><div class="hdgm"><div class="hdgt"><h3>買 Put</h3></div><div class="rows"><span>成本</span><span>付保險費</span><span>上漲</span><span>完全保留</span><span>大跌</span><span>跌破履約價後全擋</span><span>適合</span><span>怕股災、想保留上漲；IV 不高時最划算</span></div></div><div class="hdgm"><div class="hdgt"><h3>Put 價差</h3></div><div class="rows"><span>成本</span><span>保險費約省 3～5 成</span><span>上漲</span><span>完全保留</span><span>大跌</span><span>只擋一段，跌太深就沒保護</span><span>適合</span><span>IV 偏高、只想防「修正」而非崩盤</span></div></div><div class="hdgm"><div class="hdgt"><h3>領口</h3></div><div class="rows"><span>成本</span><span>接近 0</span><span>上漲</span><span>漲過 Call 履約價就封頂</span><span>大跌</span><span>跌破 Put 履約價後全擋</span><span>適合</span><span>不想花錢、可以接受少賺大漲</span></div></div><div class="hdgm"><div class="hdgt"><h3>放空期貨</h3></div><div class="rows"><span>成本</span><span>沒有保險費（只有轉倉、基差）</span><span>上漲</span><span>漲多少就抵掉多少</span><span>大跌</span><span>幾乎全擋</span><span>適合</span><span>短期看壞、或暫時不想賣股（例如不想實現獲利）</span></div></div></div>
    <h4>網站怎麼推薦</h4><ul>
      <li><b>IV 偏高（過去一年 70% 百分位以上）</b>：保險費貴，先推 Put 價差（或領口），用賣出的那一腳把貴的權利金賣回去。</li>
      <li><b>IV 不高</b>：推單純買 Put，保護最完整、規則最簡單。</li>
      <li><b>部位太小</b>（不到 1 口選擇權的曝險）：選擇權最少 1 口會過度避險，改推可以精準到微台 10 元/點的期貨。</li>
      <li><b>Put 履約價</b>依你選的「最多能接受跌多少」（3%～12%）；越深越便宜，但自己要先吞掉的跌幅越多。</li></ul>
    <h4>實務 SOP</h4><ul>
      <li><b>長期持股選月選</b>：週選便宜但幾天就到期，要一直滾；月選量大、價差小，每月結算前幾天換到下個月。</li>
      <li><b>市值變了要重算口數</b>：大漲大跌後曝險改變，尤其正2 每天重新調整成 2 倍，波動大時長期會偏離「台指的 2 倍」。</li>
      <li><b>賣出的腳要留保證金</b>：領口的 Call、價差的賣出 Put、放空期貨都需要保證金，急漲急跌時可能被追繳。</li>
      <li><b>放空期貨要放多少錢</b>：下單至少要有<b>原始保證金</b>；台指上漲、期貨帳戶權益掉到<b>維持保證金</b>以下就會被追繳。股票漲的錢在證券戶，不會自動補過來，所以建議期貨戶放「維持保證金＋台指漲 10% 的虧損」，保守一點放到可撐漲 20%。例：放空 1 口小台、台指 37,000，漲 10% 虧 18.5 萬，維持保證金約 13.5 萬，建議放約 32 萬。</li>
      <li><b>避險不是賺錢工具</b>：股票沒跌時保險費就是成本，像車險一樣。目標是讓大跌時睡得著、不用被迫賣在低點。</li>
      <li><b>還有沒算到的</b>：ETF 與台指的追蹤誤差、期貨正逆價差、配息、轉倉成本、手續費與稅。</li></ul>
    <p>網站「<b>正股對沖</b>」頁會依你填的股數，用今天的真實報價算出每種方式要買賣哪個履約價、幾口、花多少錢，以及到期時跌 20%～漲 10% 的結果。</p>`;
  const rollLesson = `<p><b>轉倉（Roll）</b>＝把快到期的選擇權<b>平倉</b>，同時在<b>更遠的到期日</b>建立類似的部位，讓部位「延長」。網站的<b>對沖・轉倉 → 🔁 選擇權轉倉</b>可以用真實報價直接算。</p>
    <table class="hdglt"><thead><tr><th>看什麼</th><th>意思</th></tr></thead><tbody>
      <tr><td>轉倉淨收付</td><td>平掉舊的拿回／付出的錢＋開新的付出／收到的錢。賣方希望是<b>淨收入</b>；買方一定是淨支出。</td></tr>
      <tr><td>內在價值</td><td>現在就結算能拿到的部分（價內才有）。平倉時會一次實現，<b>不會因為轉倉消失</b>。</td></tr>
      <tr><td>時間價值</td><td>權利金扣掉內在價值。賣方轉倉＝<b>再收一段時間價值</b>；買方轉倉＝<b>再買一段時間</b>，台指不動就會慢慢歸零。</td></tr>
      <tr><td>每天時間價值</td><td>時間價值 ÷ 剩餘交易日。越接近到期流失越快（見「時間價值會加速流失」）。</td></tr>
    </tbody></table>
    <ul>
      <li><b>賣方什麼時候轉</b>：價外且時間價值剩兩成以下、或剩 3～5 天時。最後幾天 Gamma 很大，台指一急動價外就變價內，用一點點錢買回換安心通常划算。</li>
      <li><b>賣方被打到價內</b>：轉倉不會讓虧損消失，只是延後。只有能<b>淨收入</b>轉到價外機率夠高的履約價（通常往更價外、更遠月）才合理，否則停損比較乾脆。</li>
      <li><b>買方什麼時候轉</b>：還看同一個方向、但剩不到 1～2 週時。不看了就直接平倉，不要為了「不想認賠」而轉。</li>
      <li><b>同履約價 vs 同距離</b>：台指移動後，「同履約價」的價內外程度會變；「同距離」是依今天指數維持相同的 % 距離，風險比較接近原本的設計。</li>
      <li><b>一定看成交量</b>：轉到量很少的到期日，買賣價差大、可能成交不到，一進一出就先賠滑價。優先選有「推薦」標記的到期日，並掛限價單。</li>
      <li><b>價差部位要兩隻腳一起轉</b>，避免中間變成單邊裸露的風險。網站一次算一隻腳，請分開輸入再相加。</li>
    </ul>`;
  const slipLesson = `<p><b>滑價</b>＝你實際成交的價格，和「合理價」（委買委賣的中間價）差了多少。選擇權每次進出都要付一次，<b>一買一賣就付兩次</b>。</p>
    <div class="lgk"><div><b>委買 4,800／委賣 5,000</b><span>中價 4,900</span><small>買在 5,000 多付 100 點；賣在 4,800 少拿 100 點。一口 100 點＝5,000 元</small></div><div><b>委買 1,330／委賣 1,340</b><span>中價 1,335</span><small>價差只有 10 點，滑價 5 點＝250 元</small></div></div>
    <p><b>點差多少算合理？</b>看「委賣 − 委買」佔中價幾 %：</p>
    <div class="table-wrap"><table class="cmp"><thead><tr><th>點差 ÷ 中價</th><th>評價</th><th>怎麼下單</th></tr></thead><tbody>
      <tr><td>2% 以內</td><td><span class="sg g1">很好</span></td><td>可以直接成交</td></tr>
      <tr><td>2～5%</td><td><span class="sg g2">可接受</span></td><td>掛中價等一下，通常會成交</td></tr>
      <tr><td>5～10%</td><td><span class="sg g3">勉強</span></td><td>一定要掛中價慢慢等，不要直接吃對方的價格</td></tr>
      <tr><td>10% 以上</td><td><span class="sg g4">不建議</span></td><td>換別的履約價或到期日</td></tr></tbody></table></div>
    <p class="muted">例：1,740／1,760 → 點差 20 點、1.1%，很好；1,010／1,090 → 80 點、7.6%，勉強。權利金低的選擇權 % 會被放大，所以點差在 2 個跳動單位以內都算很好（跳動單位：權利金 10 點以下 0.1、10～50 點 0.5、50～500 點 1、500 點以上 5）。</p>
    <p><b>再跟你要賺的錢比</b>：一買一賣大約各付點差的一半，加起來<b>佔淨收入 10% 以內可以做、10～20% 勉強、20% 以上不划算</b>。網站在 T 字報價（點格子）、策略頁和轉倉頁都會標出每個報價的點差等級。</p>
    <ul>
      <li><b>為什麼深度價內特別大</b>：深度價內的權利金幾乎都是內在價值，很少人交易，造市商怕指數一動就賠，掛單掛得很寬（常常差 100～400 點）。量少的週選、遠月也一樣。</li>
      <li><b>掛單量也要看</b>：委賣價看起來不錯，但如果只掛 1～2 口、你要 10 口，剩下 8 口就要用更差的價格成交。電腦本機版盤中會顯示掛單口數。</li>
      <li><b>怎麼減少滑價</b>：① 用<b>限價單</b>掛在中價附近，等一下再慢慢往不利方向調；② 不要用市價單，尤其開盤、收盤前和急漲急跌時；③ 優先交易有「推薦」標記、量大的到期日；④ 快到期的價內部位可以考慮<b>直接讓它結算</b>（用結算價現金交割，沒有買賣價差）。</li>
      <li><b>網站怎麼算</b>：賣出用委買價、買進用委賣價，所以權利金、轉倉淨收付都已經扣掉滑價；轉倉頁會把滑價另外列出來，太大時直接標「⚠ 滑價很大」。</li>
    </ul>`;
  const riskIdxLesson = `<p>賣方帳戶裡的錢要一直夠，否則會被<b>追繳</b>，再不夠就會被<b>砍倉</b>（期貨商代為沖銷）。</p>
    <ul>
      <li><b>原始保證金</b>：下單時帳戶至少要有的錢。賣出選擇權＝權利金市值＋MAX(A 值 − 價外值, B 值)，期交所會調整 A、B 值。</li>
      <li><b>維持保證金</b>：持有時帳戶不能低於的水準，大約是原始保證金的 75～80%。<b>權益數</b>（存的錢＋收到的權利金 ± 部位損益）掉到這以下，期貨商會通知你補到原始保證金。</li>
      <li><b>風險指標</b>：期貨商用來決定砍不砍倉的比率，大致是「權益（含賣方部位市值）÷ 所需保證金」。<b>低於 25%</b> 時多數期貨商會直接代為沖銷，不一定等你補錢；各家算法和門檻略有不同，以你的期貨商契約為準。</li>
      <li><b>為什麼賣方最常卡在這</b>：台指往不利方向急動時，你賣的選擇權權利金暴漲、價外值變小、波動率又升高，三個一起讓「所需保證金」變大、「權益」變小。</li>
      <li><b>怎麼避免</b>：保證金使用率控制在三到四成以下；帳戶放「維持保證金＋台指往不利方向 10% 的虧損」；改用價差（買一口更價外的保護）讓虧損有上限。轉倉頁會估算新部位在台指到哪裡會被追繳、哪裡可能被砍倉。</li>
    </ul>`;
  const list = [['a', '四種基本部位', basic], ['b', '價內、價平、價外', itm()], ['c', '權利金是怎麼組成的', premium() + '<p><b>內含價值</b>是現在就履約能拿到的部分；<b>時間價值</b>是為「未來還可能變有利」付的錢，通常價平最多，到期時歸零。</p>'],
    ['d', '什麼時候、用什麼結算', settle() + '<p>台指選用<b>加權指數</b>結算，不是台指期。到期日取 13:00～13:30 指數的簡單平均，價內自動履約、現金交割。</p>'],
    ['e', '勝率不等於賺錢', ev()], ['s', 'Sharpe 與 Sortino：賺得穩不穩', sharpe], ['f', '波動率與 σ 區間', bell() + '<p><b>IV</b> 是市場價格隱含的未來波動；<b>HV</b> 是過去實際的波動。IV 越高，權利金越貴，區間也越寬。</p>'],
    ['g', '時間價值會加速流失', theta()], ['h', '動手玩：價格與 Greeks', explorer + `<div class="lgk">${greeks.map(g => `<div><b>${g[0]}</b><span>${g[1]}</span><small>${g[2]}</small></div>`).join('')}</div>`],
    ['i', '策略圖鑑', strats], ['j', '賣方為什麼要保證金', margin() + '<p>買方最多賠權利金，不用保證金。賣方虧損可能遠大於權利金，所以要繳保證金；行情不利時還可能被追繳。組成<b>價差</b>後虧損有限，保證金通常也較低。</p>'],
    ['r', '風控怎麼做', riskLesson], ['t', '持股怎麼避險（0050／正2）', hedgeLesson], ['u', '選擇權轉倉怎麼評估', rollLesson], ['v', '滑價是什麼、怎麼掛單', slipLesson], ['w', '追繳、砍倉與風險指標', riskIdxLesson], ['k', '常見誤解', myths.map(m => `<details class="lq"><summary>${m[0]}</summary><p>${m[1]}</p></details>`).join('')], ['l', '怎麼看待這個網站的數字', honest]];
  root.innerHTML = `<nav class="ltoc">${list.map((x, i) => `<button data-l="${x[0]}">${i + 1}. ${x[1]}</button>`).join('')}</nav>` + list.map((x, i) => sec(x[0], i + 1, x[1], x[2])).join('') + '<p class="muted">本頁為投資教育內容，圖中數字都是範例，不是行情，也不是投資建議。</p>';
  root.querySelector('.ltoc').addEventListener('click', e => { const b = e.target.closest('button'); if (b) document.getElementById('L' + b.dataset.l).scrollIntoView({ behavior: 'smooth', block: 'start' }); });

  // 互動圖
  const $ = id => document.getElementById(id); let type = 'C';
  function draw() {
    const F = +$('xF').value, v = +$('xV').value / 100, n = +$('xN').value, K = 40000, t = n / 252, call = type === 'C';
    $('xFv').textContent = f0(F); $('xVv').textContent = (v * 100) + '%'; $('xNv').textContent = n + ' 天';
    const W = 580, H = 230, X = x => 45 + (x - 38000) / 4000 * 520, xs = Array.from({ length: 101 }, (_, i) => 38000 + i * 40), now = xs.map(x => M.black(x, K, t, v, call)), exp = xs.map(x => Math.max(call ? x - K : K - x, 0)), mx = Math.max(...now) * 1.08, Y = y => 190 - y / mx * 165;
    const p = M.black(F, K, t, v, call), g = M.greeks(F, K, t, v, call);
    $('xChart').innerHTML = svg(W, H, L(45, 190, 565, 190, C.tx) + path(xs.map((x, i) => [X(x), Y(exp[i])]), C.tx, 1.6) + path(xs.map((x, i) => [X(x), Y(now[i])]), C.ac, 3) + L(X(K), 20, X(K), 190, C.ln, 1, '3 3') + T(X(K), 206, '履約價 40,000') + `<circle cx="${X(F)}" cy="${Y(p)}" r="6" fill="${C.wh}"/>` + T(Math.min(520, Math.max(90, X(F))), Math.max(18, Y(p) - 12), f0(p, 1) + ' 點', C.wh, 'middle', 13, 700) + T(60, 24, '橘線：現在的價格', C.ac, 'start') + T(60, 42, '灰線：到期時的價值', C.tx, 'start') + T(305, 226, '指數'), '選擇權價格曲線');
    const st = (a, b, c) => `<div class="bst"><div class="t">${a}</div><div class="v">${b}</div><div class="d">${c}</div></div>`, iv = Math.max(call ? F - K : K - F, 0);
    $('xOut').innerHTML = st('權利金', f0(p, 1) + ' 點', `約 ${f0(p * 50)} 元`) + st('內含／時間價值', `${f0(iv)} / ${f0(p - iv, 1)}`, '點') + st('Delta', g.delta.toFixed(3), '指數 +1 點') + st('Gamma', (g.gamma * 100).toFixed(3), '指數 +100 點時 Delta 變化') + st('Theta', g.theta.toFixed(1), '點／交易日') + st('Vega', g.vega.toFixed(1), '點／波動率 +1%');
  }
  ['xF', 'xV', 'xN'].forEach(i => $(i).addEventListener('input', draw));
  $('xType').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.x; $('xType').querySelectorAll('button').forEach(q => q.classList.toggle('on', q === b)); draw(); });
  draw();

  // ---------- 0050 避險模擬器 ----------
  (() => {
    if (!$('hsZ')) return;
    let meth = 'put';
    const F = 37000, PX = 86, name = { put: '買 Put', spr: 'Put 價差', col: '領口', fut: '放空期貨' };
    function hs() {
      const z = +$('hsZ').value, m = +$('hsM').value / 100, k = +$('hsK').value / 100, n = +$('hsN').value, v = +$('hsV').value / 100, t = n / 252;
      $('hsZv').textContent = z + ' 張'; $('hsMv').textContent = (m > 0 ? '+' : '') + Math.round(m * 100) + '%'; $('hsKv').textContent = '−' + Math.round(k * 100) + '%'; $('hsNv').textContent = n + ' 天'; $('hsVv').textContent = Math.round(v * 100) + '%';
      const V = z * 1000 * PX, u = V / F, K = Math.round(F * (1 - k) / 100) * 100, K2 = K - Math.round(F * 0.06 / 100) * 100;
      const P = M.black(F, K, t, v, false), P2 = M.black(F, K2, t, v, false);
      let Kc = Math.round(F / 100) * 100 + 100; while (M.black(F, Kc, t, v, true) > P && Kc < F * 1.6) Kc += 100;
      const Cc = M.black(F, Kc, t, v, true);
      const cost = { put: P, spr: P - P2, col: P - Cc, fut: 0 }[meth] * u;
      const gross = mm => { const St = F * (1 + mm); return u * ({ put: Math.max(K - St, 0), spr: Math.max(K - St, 0) - Math.max(K2 - St, 0), col: Math.max(K - St, 0) - Math.max(St - Kc, 0), fut: F - St }[meth]); };
      const hedge = mm => gross(mm) - cost, stock = mm => V * mm;
      let be = NaN; if (meth !== 'fut') { if (hedge(0) > 0) be = 0; else for (let x = 0; x >= -0.6; x -= 0.0005) if (hedge(x) > 0) { be = -x; break; } }
      // 圖
      const W = 480, H = 300, X0 = 20, X1 = 466, lo = -0.3, hi = 0.2, X = x => X0 + (x - lo) / (hi - lo) * (X1 - X0), ms = Array.from({ length: 101 }, (_, i) => lo + (hi - lo) * i / 100);
      const a = ms.map(stock), b = ms.map(x => stock(x) + hedge(x)), mx = Math.max(...a.map(Math.abs), ...b.map(Math.abs)) * 1.1, Y = y => 125 - y / mx * 100;
      let g = '';
      for (let i = 0; i < 100; i++) { const better = b[i] + b[i + 1] > a[i] + a[i + 1]; g += `<polygon points="${X(ms[i])},${Y(a[i])} ${X(ms[i + 1])},${Y(a[i + 1])} ${X(ms[i + 1])},${Y(b[i + 1])} ${X(ms[i])},${Y(b[i])}" fill="${better ? C.up : C.dn}" opacity=".22"/>`; }
      g += L(X0, Y(0), X1, Y(0), C.tx) + [-0.3, -0.2, -0.1, 0, 0.1, 0.2].map(x => T(Math.min(452, Math.max(30, X(x))), 250, (x > 0 ? '+' : '') + Math.round(x * 100) + '%', C.tx, 'middle', 15)).join('');
      g += path(ms.map((x, i) => [X(x), Y(a[i])]), C.tx, 2) + path(ms.map((x, i) => [X(x), Y(b[i])]), C.ac, 3);
      if (meth !== 'fut') g += L(X(-k), 30, X(-k), 232, C.ln, 1, '3 3') + T(X(-k) + 4, 228, '保護開始', C.tx, 'start', 13);
      if (isFinite(be) && be > 0 && be < 0.3) g += L(X(-be), 26, X(-be), 232, C.go, 1.8, '5 3') + T(Math.max(70, X(-be)), 20, '划算點 −' + (be * 100).toFixed(1) + '%', C.go, 'middle', 15, 700);
      g += L(X(m), 18, X(m), 232, C.wh, 1) + `<circle cx="${X(m)}" cy="${Y(stock(m))}" r="5" fill="${C.tx}"/><circle cx="${X(m)}" cy="${Y(stock(m) + hedge(m))}" r="6" fill="${C.ac}"/>`;
      g += T(X0, 276, '灰線：不避險　橘線：' + name[meth] + '後', C.tx, 'start', 14) + T(X0, 296, '紅底：避險比較好　綠底：避險多付的錢', C.tx, 'start', 14);
      $('hsChart').innerHTML = svg(W, H, g, '0050 避險模擬器損益圖');
      const w = x => (x > 0 ? '+' : x < 0 ? '−' : '') + (Math.abs(x) >= 1e4 ? (Math.abs(x) / 1e4).toFixed(1) + '萬' : f0(Math.abs(x)));
      const c = x => x > 0 ? 'up' : x < 0 ? 'down' : '', st = (t1, v1, d1, cl) => `<div class="bst"><div class="t">${t1}</div><div class="v ${cl}">${v1}</div><div class="d">${d1}</div></div>`;
      const s0 = stock(m), gr = gross(m), tot = s0 + gr - cost, diff = tot - s0;
      $('hsOut').innerHTML = st('① 股票本身', w(s0) + ' 元', `市值 ${w(V).replace('+', '')} 元 × ${(m * 100).toFixed(0)}%`, c(s0))
        + st(meth === 'fut' ? '② 期貨賺賠' : '② 選擇權到期價值', w(gr) + ' 元', meth === 'fut' ? '空單：跌賺漲賠' : (gr === 0 ? '沒跌破履約價，<b>理賠 0</b>' : `履約價 ${f0(K)}`), c(gr))
        + st('③ 保險費（淨）', meth === 'fut' ? '0 元' : w(-cost) + ' 元', meth === 'fut' ? '期貨沒有保險費' : cost < 0 ? '倒收權利金' : `部位的 ${(cost / V * 100).toFixed(2)}%`, c(-cost))
        + st('避險後合計', w(tot) + ' 元', `不避險 ${w(s0)} 元`, c(tot));
      let msg;
      if (meth === 'fut') msg = `放空期貨把漲跌都鎖住：這次${m < 0 ? '跌' : '漲'} ${Math.abs(Math.round(m * 100))}%，股票${m < 0 ? '賠' : '賺'}的錢被期貨${m < 0 ? '賺' : '賠'}回來，合計接近 0。代價是<b>上漲也賺不到</b>。`;
      else if (meth === 'col' && m > Kc / F - 1) msg = `這次台指漲 ${Math.round(m * 100)}%，超過賣出的 Call 履約價 ${f0(Kc)}（+${((Kc / F - 1) * 100).toFixed(1)}%），以上的漲幅被 Call 吃掉，所以比不避險<b class="down">少賺 ${w(-diff).replace('+', '')} 元</b>——領口就是用「放棄大漲」換便宜的保護。`;
      else if (diff < -1) msg = `這次台指${m < 0 ? '跌' : m > 0 ? '漲' : '持平'} ${Math.abs(Math.round(m * 100))}%，${!isFinite(be) ? '這個組合的保險費比最多能理賠的還多' : `沒有跌超過<b>划算點 −${(be * 100).toFixed(1)}%</b>（保護開始 −${Math.round(k * 100)}% ＋ 保險費約 ${(cost / V * 100).toFixed(1)}%）`}，所以避險後<b class="down">反而多賠 ${w(-diff).replace('+', '')} 元</b>——這就是保險費，像車險沒出險一樣是成本，不是虧錯。`;
      else if (diff > 1) msg = `這次台指跌 ${Math.abs(Math.round(m * 100))}%，超過了划算點 −${(be * 100).toFixed(1)}%，避險<b class="up">幫你少賠 ${w(diff).replace('+', '')} 元</b>。${meth === 'spr' && m < (K2 / F - 1) ? '但已跌破賣出的 Put，再跌就不會多賠你了（價差保護有上限）。' : ''}`;
      else msg = '避險後和不避險差不多。';
      $('hsMsg').innerHTML = msg;
    }
    ['hsZ', 'hsM', 'hsK', 'hsN', 'hsV'].forEach(i => $(i).addEventListener('input', hs));
    $('hsMeth').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; meth = b.dataset.h; $('hsMeth').querySelectorAll('button').forEach(q => q.classList.toggle('on', q === b)); hs(); });
    hs();
  })();
})();
