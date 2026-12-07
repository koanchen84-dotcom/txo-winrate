# 產生靜態資料檔 docs/data/market.json（GitHub Actions 排程與手動更新用）
# 用法：pwsh ./build-data.ps1   或   powershell -ExecutionPolicy Bypass -File build-data.ps1
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:CacheDir = Join-Path $Root 'cache'
if (-not (Test-Path $script:CacheDir)) { New-Item -ItemType Directory -Path $script:CacheDir | Out-Null }
. (Join-Path $Root 'taifex-data.ps1')

$json = Build-Market -Force
$out = Join-Path (Join-Path $Root 'docs') 'data'
if (-not (Test-Path $out)) { New-Item -ItemType Directory -Path $out | Out-Null }
Save-Text (Join-Path $out 'market.json') $json
Save-Text (Join-Path $out 'market.js') ('window.MARKET_DATA=' + $json + ';')

# 選擇權歷史（IV 百分位、賣方策略回測）：失敗時不影響主資料
. (Join-Path $Root 'opt-history.ps1')
$hist = Build-OptHistory 13
if ($hist) { Save-Text (Join-Path $out 'hist.json') $hist }

# 基本檢查：選擇權與期貨資料都必須存在，否則讓排程失敗（保留上一版網站）
$optCount = ([regex]::Matches($json, '"Contract":"TXO"')).Count
$futCount = ([regex]::Matches($json, ',TX,')).Count
Write-Log "TXO 筆數 $optCount、TX 日資料筆數 $futCount"
foreach ($k in 'deltaCsv":"TXO', 'instOpt":[{', 'largeOpt":[{', 'instFut":[{', 'pcr":[') { if ($json.IndexOf($k) -lt 0) { Write-Log "警告：$($k.Split('"')[0]) 資料缺漏（網頁將以推算值替代）" } }
if ($optCount -lt 100 -or $futCount -lt 70) { throw '資料不足，停止發佈' }
