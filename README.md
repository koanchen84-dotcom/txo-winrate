# 台指選擇權 履約價勝率分析

輸入到期日 → 自動列出該契約各履約價 **Sell Put / Sell Call / Buy Call / Buy Put** 的勝率、期望值，並根據台指期技術線圖、價量、籌碼與波動率產生專業分析與策略建議。

## 啟動
1. 雙擊 `start.bat`（或在 PowerShell 執行 `powershell -ExecutionPolicy Bypass -File server.ps1`）
2. 瀏覽器開啟 http://localhost:8765/ （首次抓資料約 10–20 秒）
3. 關閉視窗即停止伺服器

不需安裝 Python / Node，只用 Windows 內建 PowerShell。

> ⚠ 不要直接雙擊 `docs/index.html`：那樣只能看到最後一次的離線快照。要最新資料請用 `start.bat` 或雲端網址。

## 手機版 / 雲端部署（GitHub Pages，免費、免開電腦）
GitHub Actions 排定於台灣時間交易日 16:45、18:15、20:45 抓取當日收盤資料（期交所下載頁、證交所報表收盤後當天即有；官方 Delta 約 16:30 公布），並於週二～六 07:07、07:37、09:12 再以期交所 OpenAPI 補抓一次。GitHub 定時可能延遲或略過，可到 Actions 頁手動按 Run workflow。

1. 在 GitHub 建立一個 **Public** 倉庫（例如 `txo-winrate`；私人倉庫需付費方案才能用 Pages）。
2. 用 GitHub Desktop：File → Add local repository → 選本資料夾（提示非 git 倉庫時選 *create a repository*）→ Commit → Publish repository（取消勾選 *Keep this code private*）。
3. 到倉庫 **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。
4. 到 **Actions** 分頁，執行「更新資料並部署網站」（Run workflow），約 1～2 分鐘完成。
5. 手機開 `https://<你的帳號>.github.io/txo-winrate/`，Safari「分享 → 加入主畫面」或 Chrome「加到主畫面」即可像 App 一樣使用。

若 Actions 記錄顯示 `www.taifex.com.tw` 下載失敗（海外 IP 被擋），網站仍可運作：倉庫內已附的歷史月檔會沿用，並每天以 OpenAPI 最新日行情補進歷史。

## 使用
- **到期日**：任選日期；若不是 TXO 到期日（例如 12/3 週四），會自動採用之後最近的契約（12/4 週五週選）並提示。
- **勝率定義**：含權利金（到期獲利機率）或到期價外（不被履約機率）。
- **建議勝率門檻**：策略卡會挑選達門檻、模型期望值為正、權利金最高的履約價。
- 勝率表中大字為技術模型勝率、小字為市場隱含勝率，差距即為技術面相對市場定價的優勢。

## 資料來源
| 資料 | 來源 |
|---|---|
| 台指期 13 個月日 K、量、未平倉 | 期交所 期貨每日交易行情下載 |
| TXO 各履約價結算價/未平倉/委買賣 | 期交所 OpenAPI DailyMarketReportOpt |
| 官方 Delta、契約到期日 | 期交所 OpenAPI DailyOptionsDelta |
| P/C 比、三大法人、大額交易人 | 期交所 OpenAPI |
| 加權指數 | 證交所 OpenAPI |

資料快取於 `cache/`（歷史月份永久、當日資料 15–20 分鐘），網頁右上角「更新資料」可強制重抓。

## 模型
- 技術綜合分數：均線趨勢、MACD、RSI、KD、布林、價量/未平倉、籌碼七面向加權。
- 到期分布：常態（依技術分數漂移）55% ＋ 歷史波動標準化報酬（肥尾）45%；波動率＝ATM IV 50% ＋ 校正後 HV 50%（HV 乘上過去一年預估誤差校正係數）。
- 市場隱含勝率：波動率微笑平滑擬合後，以含 skew 修正的數位選擇權公式推得；網頁「資料檢核」會用它重算權利金與期交所結算價比對。
- 結算基準：加權指數到期日 13:00～13:30 簡單平均（依期交所契約規格）；剩餘交易日依證交所官方休市表。
- 遠期價由買賣權平價推得；市場隱含勝率以各履約價 IV（波動率微笑）Black-76 反推。

> 僅供研究參考，非投資建議。賣方策略具尾部風險，請設停損並控管部位。
