# 共用資料抓取函式庫：期交所(TAIFEX) / 證交所 OpenAPI
# 相容 Windows PowerShell 5.1（本機）與 PowerShell 7（GitHub Actions / Linux）
# 使用前請先設定 $script:CacheDir

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try { [System.Text.Encoding]::RegisterProvider([System.Text.CodePagesEncodingProvider]::Instance) } catch { }
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)
$script:Big5 = [System.Text.Encoding]::GetEncoding(950)
$script:MarketCache = $null
$script:MarketCacheTime = [datetime]::MinValue

function Write-Log($msg) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $msg) }

function Get-TwNow { [System.TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([datetime]::UtcNow, $(if ($IsLinux -or $IsMacOS) { 'Asia/Taipei' } else { 'Taipei Standard Time' })) }

function Get-Bytes([string]$Url, [string]$PostBody = $null) {
    $wc = New-Object System.Net.WebClient
    $wc.Headers.Add('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TXO-Analyzer')
    try {
        if ($PostBody) {
            $wc.Headers.Add('Content-Type', 'application/x-www-form-urlencoded')
            $wc.Headers.Add('Referer', 'https://www.taifex.com.tw/cht/3/futDailyMarketView')
            return $wc.UploadData($Url, 'POST', [System.Text.Encoding]::ASCII.GetBytes($PostBody))
        }
        if ($Url -like '*openapi.taifex*') { $wc.Headers.Add('Accept', 'application/json, text/csv;q=0.9, */*;q=0.5') }
        return $wc.DownloadData($Url)
    } finally { $wc.Dispose() }
}

# 期交所行情資訊網（MIS）盤中即時報價：臺指現貨＋各月台指期。僅供本機 server.ps1 個人使用（公開網站轉載即時行情需交易所授權）
$script:LiveCache = $null; $script:LiveTime = [datetime]::MinValue
function Get-LiveQuotes {
    if ($script:LiveCache -and ((Get-Date) - $script:LiveTime).TotalSeconds -lt 5) { return $script:LiveCache }
    $body = '{"MarketType":"0","SymbolType":"F","KindID":"1","CID":"TXF","ExpireMonth":"","RowSize":"","PageNo":"","SortColumn":"","AscDesc":"A"}'
    $wc = New-Object System.Net.WebClient
    try {
        $wc.Headers.Add('User-Agent', 'Mozilla/5.0 TXO-Analyzer'); $wc.Headers.Add('Content-Type', 'application/json')
        $txt = $script:Utf8.GetString($wc.UploadData('https://mis.taifex.com.tw/futures/api/getQuoteList', 'POST', $script:Utf8.GetBytes($body)))
        if ($txt -notmatch '"QuoteList"') { throw '回應格式不符' }
        $script:LiveCache = $txt; $script:LiveTime = Get-Date
        return $txt
    } catch {
        Write-Log "盤中報價失敗: $($_.Exception.Message)"
        if ($script:LiveCache) { return $script:LiveCache }
        return '{"error":"live unavailable"}'
    } finally { $wc.Dispose() }
}

# 期交所 MIS 盤中 TXO 報價（指定契約全部履約價），本機個人使用，每契約快取 10 秒
$script:LiveOpt = @{}
function Get-LiveOptions([string]$Code) {
    if ($Code -notmatch '^\d{6}([WF]\d)?$') { return '{"error":"bad contract"}' }
    $c = $script:LiveOpt[$Code]
    if ($c -and ((Get-Date) - $c.t).TotalSeconds -lt 10) { return $c.txt }
    $body = '{"MarketType":"0","SymbolType":"O","KindID":"1","CID":"TXO","ExpireMonth":"' + $Code + '","RowSize":"全部","PageNo":"","SortColumn":"","AscDesc":"A"}'
    $wc = New-Object System.Net.WebClient
    try {
        $wc.Headers.Add('User-Agent', 'Mozilla/5.0 TXO-Analyzer'); $wc.Headers.Add('Content-Type', 'application/json')
        $txt = $script:Utf8.GetString($wc.UploadData('https://mis.taifex.com.tw/futures/api/getQuoteList', 'POST', $script:Utf8.GetBytes($body)))
        if ($txt -notmatch '"QuoteList"') { throw '回應格式不符' }
        $script:LiveOpt[$Code] = @{ t = Get-Date; txt = $txt }
        return $txt
    } catch {
        Write-Log "盤中選擇權報價失敗 $Code : $($_.Exception.Message)"
        if ($c) { return $c.txt }
        return '{"error":"live unavailable"}'
    } finally { $wc.Dispose() }
}

function Read-Text([string]$f) { return [System.IO.File]::ReadAllText($f, $script:Utf8) }
function Save-Text([string]$f, [string]$t) { [System.IO.File]::WriteAllText($f, $t, $script:Utf8) }

# OpenAPI 文字（UTF-8），檔案快取 N 分鐘；失敗時退回舊快取
function Get-CachedText([string]$Name, [string]$Url, [int]$MaxAgeMin = 20, [switch]$Force, [string]$Expect = '^\s*(\[|[^<\s][^\r\n]*,)') {   # JSON 陣列或 CSV（擋掉 HTML 阻擋頁）
    $f = Join-Path $script:CacheDir "$Name.txt"
    if (-not $Force -and (Test-Path $f) -and ((Get-Date) - (Get-Item $f).LastWriteTime).TotalMinutes -lt $MaxAgeMin) { return Read-Text $f }
    # 期交所 OpenAPI 連續快速請求時會回傳阻擋頁（約 1.8KB 的 HTML），因此驗證內容並重試
    for ($try = 1; $try -le 4; $try++) {
        try {
            Start-Sleep -Milliseconds (800 * $try)
            $txt = $script:Utf8.GetString((Get-Bytes $Url))
            if ($txt.Length -gt 0 -and $txt[0] -eq [char]0xFEFF) { $txt = $txt.Substring(1) }
            if ($txt -notmatch $Expect) { throw "內容格式不符（$($txt.Length) chars）: $($txt.Substring(0, [math]::Min(80, $txt.Length)) -replace '\s+', ' ')" }
            Save-Text $f $txt
            Write-Log "下載 $Name ($($txt.Length) chars)"
            return $txt
        } catch {
            Write-Log "下載失敗 $Name 第 $try 次 : $($_.Exception.Message)"
            if ($try -lt 4) { Start-Sleep -Seconds (3 * $try) }
        }
    }
    if (Test-Path $f) { $old = Read-Text $f; if ($old -match $Expect) { return $old } }
    return ''
}

# 台指期(TX) 每日行情 CSV（一次一個月）。歷史月份永久快取，近期月份 60 分鐘
function Get-FutMonth([datetime]$MonthStart, [switch]$Force) {
    $tag = $MonthStart.ToString('yyyyMM')
    $f = Join-Path $script:CacheDir "fut_TX_$tag.csv"
    $now = Get-TwNow
    $isRecent = ($tag -eq $now.ToString('yyyyMM')) -or ($tag -eq $now.AddDays(-7).ToString('yyyyMM'))
    if (Test-Path $f) {
        $age = ((Get-Date) - (Get-Item $f).LastWriteTime).TotalMinutes
        if (-not $isRecent) { return Read-Text $f }
        if (-not $Force -and $age -lt 60) { return Read-Text $f }
    }
    $end = $MonthStart.AddMonths(1).AddDays(-1)
    if ($end -gt $now.Date) { $end = $now.Date }
    $body = 'down_type=1&commodity_id=TX&commodity_id2=&queryStartDate={0}&queryEndDate={1}' -f `
        [uri]::EscapeDataString($MonthStart.ToString('yyyy/MM/dd')), [uri]::EscapeDataString($end.ToString('yyyy/MM/dd'))
    try {
        $txt = $script:Big5.GetString((Get-Bytes 'https://www.taifex.com.tw/cht/3/futDataDown' $body))
        if ($txt -notmatch '交易日期') { throw '回傳非 CSV' }
        $lines = @($txt -split "`r?`n" | Where-Object { $_ -match ',一般,' -and $_ -notmatch '/\d{6}' })
        # 盤中（14:30 前）下載會含當日未收盤的半日資料，不寫入快取
        if ($now.Hour * 60 + $now.Minute -lt 870) { $todayTag = $now.ToString('yyyy/MM/dd'); $lines = @($lines | Where-Object { -not $_.StartsWith($todayTag) }) }
        # 盤後（夜盤）另存：期交所下載頁在夜盤結束（05:00）後即有資料，比 OpenAPI 早
        $night = @($txt -split "`r?`n" | Where-Object { $_ -match ',盤後,' -and $_ -notmatch '/\d{6}' })
        if ($night.Count) { Save-Text (Join-Path $script:CacheDir "night_TX_$tag.csv") ($night -join "`n") }
        # 保留舊檔中（由 OpenAPI 補進、下載檔尚未包含）的日期
        if (Test-Path $f) {
            $have = @{}; foreach ($l in $lines) { $have[($l -split ',')[0] + '|' + ($l -split ',')[2].Trim()] = 1 }
            foreach ($l in ((Read-Text $f) -split "`n")) { if ($l -and -not $have.ContainsKey(($l -split ',')[0] + '|' + ($l -split ',')[2].Trim())) { $lines += $l } }
        }
        $out = ($lines -join "`n")
        Save-Text $f $out
        Write-Log "下載 TX 期貨 $tag ($($lines.Count) 筆)"
        return $out
    } catch {
        Write-Log "TX 期貨 $tag 失敗: $($_.Exception.Message)"
        if (Test-Path $f) { return Read-Text $f }
        return ''
    }
}

# 把 OpenAPI 最新一日 TX 行情補進月檔（即使期交所下載頁被擋，歷史仍會逐日累積）
function Merge-FutDay([string]$FutDayJson) {
    if (-not $FutDayJson -or $FutDayJson -eq '[]') { return }
    try { $rows = $FutDayJson | ConvertFrom-Json } catch { return }
    foreach ($r in $rows) {
        $m = "$($r.'ContractMonth(Week)')".Trim()
        if ($r.TradingSession -ne '一般' -or $m -notmatch '^\d{6}$' -or $r.Open -eq '-') { continue }
        $d = "$($r.Date)"; $date = $d.Substring(0, 4) + '/' + $d.Substring(4, 2) + '/' + $d.Substring(6, 2)
        $f = Join-Path $script:CacheDir ("fut_TX_" + $d.Substring(0, 6) + ".csv")
        $txt = if (Test-Path $f) { Read-Text $f } else { '' }
        if ($txt -match [regex]::Escape("$date,TX,$m")) { continue }
        $line = "$date,TX,$m,$($r.Open),$($r.High),$($r.Low),$($r.Last),$($r.Change),$($r.'%'),$($r.Volume),$($r.SettlementPrice),$($r.OpenInterest),$($r.BestBid),$($r.BestAsk),,,,一般,,"
        Save-Text $f ($(if ($txt) { $txt + "`n" } else { '' }) + $line)
    }
}

function Filter-JsonLines([string]$Text, [string[]]$MustContain) {
    if (-not $Text) { return '[]' }
    $keep = New-Object System.Collections.Generic.List[string]
    foreach ($line in ($Text -split "`n")) {
        $ok = $true
        foreach ($m in $MustContain) { if ($line.IndexOf($m) -lt 0) { $ok = $false; break } }
        if (-not $ok) { continue }
        $s = $line.Trim().TrimStart('[').TrimEnd(']').TrimEnd(',').Trim()
        if ($s.StartsWith('{') -and $s.EndsWith('}')) { $keep.Add($s) }
    }
    return '[' + ($keep -join ',') + ']'
}

# 期交所 OpenAPI 回應正規化：JSON（每列一筆）直接過濾；CSV 則依欄位順序對應到 JSON 欄位名（CSV 欄位順序與 JSON 相同）
function Normalize-Dataset([string]$Text, [string[]]$Keys, [string[]]$JsonMust, [scriptblock]$CsvKeep) {
    if (-not $Text) { return '[]' }
    $t = $Text.TrimStart([char]0xFEFF).TrimStart()
    if ($t.StartsWith('[')) { return Filter-JsonLines $t $JsonMust }
    $out = New-Object System.Collections.Generic.List[string]
    $lines = $t -split "`r?`n"
    for ($i = 1; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]; if (-not $line) { continue }
        $f = $line.Split(',')
        if ($f.Count -lt [Math]::Min($Keys.Count, 5)) { continue }
        if ($CsvKeep -and -not (& $CsvKeep $f)) { continue }
        $parts = for ($j = 0; $j -lt $Keys.Count; $j++) { $v = if ($j -lt $f.Count) { $f[$j].Trim() } else { '' }; '"' + $Keys[$j] + '":' + (To-JsonString $v) }
        $out.Add('{' + ($parts -join ',') + '}')
    }
    return '[' + ($out -join ',') + ']'
}

function To-JsonString([string]$s) {
    if ($null -eq $s) { $s = '' }
    return '"' + $s.Replace('\', '\\').Replace('"', '\"').Replace("`r", '').Replace("`n", '\n').Replace("`t", '\t') + '"'
}
function Ensure-Array([string]$t) { if ($t -and $t.TrimStart().StartsWith('[')) { return $t } return '[]' }

function Build-Market([switch]$Force) {
    if (-not $Force -and $script:MarketCache -and ((Get-Date) - $script:MarketCacheTime).TotalMinutes -lt 15) { return $script:MarketCache }
    Write-Log '組合市場資料...'
    $api = 'https://openapi.taifex.com.tw/v1/'

    # 期交所 OpenAPI 同一端點有時回 JSON、有時回 CSV（2026/12/02 起多數改為 CSV），一律經 Normalize-Dataset 轉成同一種 JSON
    $kFut = 'Date','Contract','ContractMonth(Week)','Open','High','Low','Last','Change','%','Volume','SettlementPrice','OpenInterest','BestBid','BestAsk','HistoricalHigh','HistoricalLow','TradingHalt','TradingSession','Volume(ExecutionsAmongSpreadOrderAndSingleOrderOnly)'
    $futDayTxt = Get-CachedText 'DailyMarketReportFut' ($api + 'DailyMarketReportFut') 20 -Force:$Force
    $futDay = Normalize-Dataset $futDayTxt $kFut @('"Contract":"TX"') { param($f) $f[1] -eq 'TX' }

    $m0 = (Get-TwNow).Date.AddDays(1 - (Get-TwNow).Day)
    $futParts = @()
    for ($i = 12; $i -ge 0; $i--) { $futParts += (Get-FutMonth $m0.AddMonths(-$i) -Force:$Force) }
    Merge-FutDay $futDay
    $futParts[$futParts.Count - 1] = Get-FutMonth $m0       # 重新讀取（含剛補進的資料）
    $futCsv = ($futParts | Where-Object { $_ }) -join "`n"
    $nf = Join-Path $script:CacheDir ("night_TX_" + $m0.ToString('yyyyMM') + ".csv")
    $futNight = if (Test-Path $nf) { Read-Text $nf } else { '' }

    $kOpt = 'Date','Contract','ContractMonth(Week)','StrikePrice','CallPut','Open','High','Low','Close','Volume','SettlementPrice','OpenInterest','BestBid','BestAsk','HistoricalHigh','HistoricalLow','TradingHalt','TradingSession'
    $optTxt = Get-CachedText 'DailyMarketReportOpt' ($api + 'DailyMarketReportOpt') 20 -Force:$Force
    $opt = Normalize-Dataset $optTxt $kOpt @('"Contract":"TXO"', '"TradingSession":"一般"') { param($f) $f[1] -eq 'TXO' -and $f[17] -eq '一般' }
    # 移除網頁用不到的欄位，縮小手機下載量（約 -40%）
    $opt = [regex]::Replace($opt, '"(Open|High|Low|HistoricalHigh|HistoricalLow|TradingHalt)":"[^"]*",', '')
    # Delta：網頁使用 CSV 列「TXO,買賣權,到期月份,履約價,Delta,到期日」；若 API 回 JSON 則轉成此格式
    $deltaTxt = Get-CachedText 'DailyOptionsDelta' ($api + 'DailyOptionsDelta') 20 -Force:$Force -Expect '(?m)(^TXO,|"Contract":"TXO")'
    if ($deltaTxt.TrimStart().StartsWith('[')) {
        $dj = Filter-JsonLines $deltaTxt @('"Contract":"TXO"')
        $delta = (($dj | ConvertFrom-Json) | ForEach-Object { 'TXO,{0},{1},{2},{3},{4}' -f $_.CallPut, $_.'ContractMonth(Week)', $_.StrikePrice, $_.Delta, $_.ContractSettlementDay }) -join "`n"
    } else {
        $delta = (($deltaTxt -split "`r?`n") | Where-Object { $_ -like 'TXO,*' }) -join "`n"
    }

    $kInst = 'TradingVolume(Long)','TradingValue(Long)(Thousands)','TradingVolume(Short)','TradingValue(Short)(Thousands)','TradingVolume(Net)','TradingValue(Net)(Thousands)','OpenInterest(Long)','ContractValueofOpenInterest(Long)(Thousands)','OpenInterest(Short)','ContractValueofOpenInterest(Short)(Thousands)','OpenInterest(Net)','ContractValueofOpenInterest(Net)(Thousands)'
    $pcr      = Normalize-Dataset (Get-CachedText 'PutCallRatio' ($api + 'PutCallRatio') 20 -Force:$Force) @('Date','PutVolume','CallVolume','PutCallVolumeRatio%','PutOI','CallOI','PutCallOIRatio%') @('"Date"') { param($f) $f[0] -match '^\d{8}$' }
    $instFut  = Normalize-Dataset (Get-CachedText 'InstFut' ($api + 'MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate') 20 -Force:$Force) (@('Date','ContractCode','Item') + $kInst) @('"ContractCode":"臺股期貨"') { param($f) $f[1] -eq '臺股期貨' }
    $instOpt  = Normalize-Dataset (Get-CachedText 'InstOpt' ($api + 'MarketDataOfMajorInstitutionalTradersDetailsOfCallsAndPutsBytheDate') 20 -Force:$Force) (@('Date','ContractCode','CallPut','Item') + $kInst) @('"ContractCode":"臺指選擇權"') { param($f) $f[1] -eq '臺指選擇權' }
    $largeFut = Normalize-Dataset (Get-CachedText 'LargeFut' ($api + 'OpenInterestOfLargeTradersFutures') 20 -Force:$Force) @('Date','Contract','ContractName','SettlementMonth','TypeOfTraders','Top5Buy','Top5Sell','Top10Buy','Top10Sell','OIOfMarket') @('"Contract":"TX"') { param($f) $f[1] -eq 'TX' }
    $largeOpt = Normalize-Dataset (Get-CachedText 'LargeOpt' ($api + 'OpenInterestOfLargeTradersOptions') 20 -Force:$Force) @('Date','Contract','ContractName','CallPut','SettlementMonth','TypeOfTraders','Top5Buy','Top5Sell','Top10Buy','Top10Sell','OIOfMarket') @('"Contract":"TXO"') { param($f) $f[1] -eq 'TXO' }
    $twse     = Ensure-Array (Get-CachedText 'TwseIndex' 'https://openapi.twse.com.tw/v1/indicesReport/MI_5MINS_HIST' 20 -Force:$Force)
    # 期交所公告之臺指選擇權風險保證金 A/B/C 值（原始/維持/結算），用於賣方保證金試算
    $optMargin = Normalize-Dataset (Get-CachedText 'IndexMargin' ($api + 'IndexFuturesAndOptionsMargining') 60 -Force:$Force) @('Contract','ClearingMargin','MaintenanceMargin','InitialMargin','Date') @('"Contract":"臺指選擇權風險保證金') { param($f) $f[0] -like '臺指選擇權風險保證金*' }
    # 證交所每日收盤行情：加權指數收盤與官方漲跌（TXO 結算標的）
    $taiexDay = Filter-JsonLines (Get-CachedText 'TwseMiIndex' 'https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX' 20 -Force:$Force) @('"指數":"發行量加權股價指數"')
    # 證交所官方休市日（TXO 交易日與證交所相同），用於計算剩餘交易日
    $holTxt = Get-CachedText 'TwseHoliday' 'https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule' 720 -Force:$Force
    $hol = New-Object System.Collections.Generic.List[string]
    try {
        foreach ($h in ($holTxt | ConvertFrom-Json)) {
            if ("$($h.Name)" -match '開始交易日|最後交易日' -or "$($h.Weekday)" -match '六|日') { continue }
            $d = "$($h.Date)"; $y = [int]$d.Substring(0, $d.Length - 4) + 1911
            $hol.Add('"' + $y + '-' + $d.Substring($d.Length - 4, 2) + '-' + $d.Substring($d.Length - 2) + '"')
        }
    } catch { Write-Log "休市日解析失敗: $($_.Exception.Message)" }
    $holidays = '[' + ($hol -join ',') + ']'

    $json = '{' +
        '"generatedAt":' + (To-JsonString ((Get-TwNow).ToString('yyyy-MM-dd HH:mm:ss'))) + ',' +
        '"futCsv":' + (To-JsonString $futCsv) + ',' +
        '"deltaCsv":' + (To-JsonString $delta) + ',' +
        '"opt":' + $opt + ',"futDay":' + $futDay + ',"pcr":' + $pcr + ',"instFut":' + $instFut + ',"instOpt":' + $instOpt +
        ',"largeFut":' + $largeFut + ',"largeOpt":' + $largeOpt + ',"twseIndex":' + $twse + ',"taiexDay":' + $taiexDay + ',"futNight":' + (To-JsonString $futNight) + ',"optMargin":' + $optMargin + ',"holidays":' + $holidays + '}'
    $script:MarketCache = $json
    $script:MarketCacheTime = Get-Date
    Write-Log "市場資料完成 ($([math]::Round($json.Length/1024)) KB)"
    return $json
}
