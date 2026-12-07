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
  const list = [['a', '四種基本部位', basic], ['b', '價內、價平、價外', itm()], ['c', '權利金是怎麼組成的', premium() + '<p><b>內含價值</b>是現在就履約能拿到的部分；<b>時間價值</b>是為「未來還可能變有利」付的錢，通常價平最多，到期時歸零。</p>'],
    ['d', '什麼時候、用什麼結算', settle() + '<p>台指選用<b>加權指數</b>結算，不是台指期。到期日取 13:00～13:30 指數的簡單平均，價內自動履約、現金交割。</p>'],
    ['e', '勝率不等於賺錢', ev()], ['s', 'Sharpe 與 Sortino：賺得穩不穩', sharpe], ['f', '波動率與 σ 區間', bell() + '<p><b>IV</b> 是市場價格隱含的未來波動；<b>HV</b> 是過去實際的波動。IV 越高，權利金越貴，區間也越寬。</p>'],
    ['g', '時間價值會加速流失', theta()], ['h', '動手玩：價格與 Greeks', explorer + `<div class="lgk">${greeks.map(g => `<div><b>${g[0]}</b><span>${g[1]}</span><small>${g[2]}</small></div>`).join('')}</div>`],
    ['i', '策略圖鑑', strats], ['j', '賣方為什麼要保證金', margin() + '<p>買方最多賠權利金，不用保證金。賣方虧損可能遠大於權利金，所以要繳保證金；行情不利時還可能被追繳。組成<b>價差</b>後虧損有限，保證金通常也較低。</p>'],
    ['r', '風控怎麼做', riskLesson], ['k', '常見誤解', myths.map(m => `<details class="lq"><summary>${m[0]}</summary><p>${m[1]}</p></details>`).join('')], ['l', '怎麼看待這個網站的數字', honest]];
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
})();
