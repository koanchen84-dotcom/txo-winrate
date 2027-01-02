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

# 網站要求真人驗證（Cloudflare challenge）時不繞過、不重試：30 分鐘內不再連該主機，改用期交所開放資料 API
$script:Blocked = @{}
$script:NetErrors = New-Object System.Collections.Generic.List[string]   # 供排程失敗時回報原因
function Test-Blocked([string]$Url) { $h = ([uri]$Url).Host; return $script:Blocked.ContainsKey($h) -and ((Get-Date) - $script:Blocked[$h]).TotalMinutes -lt 30 }

function Get-Bytes([string]$Url, [string]$PostBody = $null) {
    $h = ([uri]$Url).Host
    if (Test-Blocked $Url) { throw "$h 要求真人驗證，暫停連線" }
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
    } catch {
        $e = $_.Exception; while ($e -and $e -isnot [System.Net.WebException]) { $e = $e.InnerException }
        $code = ''; $cf = ''
        if ($e -and $e.Response) { $code = [int]$e.Response.StatusCode; $cf = "$($e.Response.Headers['cf-mitigated'])" }
        $msg = "$h HTTP $code $cf $(if (-not $code) { $_.Exception.Message })".Trim()
        if (-not $script:NetErrors.Contains($msg)) { $script:NetErrors.Add($msg) }
        if ($cf -eq 'challenge') { $script:Blocked[$h] = Get-Date; Write-Log "$h 要求真人驗證（HTTP $code），改用其他來源" }
        throw
    } finally { $wc.Dispose() }
}

# 期交所行情資訊網（MIS）盤中即時報價：臺指現貨＋各月台指期。僅供本機 server.ps1 個人使用（公開網站轉載即時行情需交易所授權）
# 日盤 MarketType=0；夜盤 MarketType=1（兩者是不同行情，查錯會拿到已收盤的舊報價）
$script:LiveCache = @{}
function Get-Mis([string]$Key, [string]$Session, [string]$Type, [string]$Cid, [string]$Month, [int]$MaxAgeSec) {
    $c = $script:LiveCache[$Key]
    if ($c -and ((Get-Date) - $c.t).TotalSeconds -lt $MaxAgeSec) { return $c.txt }
    $mt = if ($Session -eq 'night') { '1' } else { '0' }
    $body = '{"MarketType":"' + $mt + '","SymbolType":"' + $Type + '","KindID":"1","CID":"' + $Cid + '","ExpireMonth":"' + $Month + '","RowSize":"全部","PageNo":"","SortColumn":"","AscDesc":"A"}'
    $wc = New-Object System.Net.WebClient
    try {
        $wc.Headers.Add('User-Agent', 'Mozilla/5.0 TXO-Analyzer'); $wc.Headers.Add('Content-Type', 'application/json')
        $txt = $script:Utf8.GetString($wc.UploadData('https://mis.taifex.com.tw/futures/api/getQuoteList', 'POST', $script:Utf8.GetBytes($body)))
        if ($txt -notmatch '"QuoteList"') { throw '回應格式不符' }
        $script:LiveCache[$Key] = @{ t = Get-Date; txt = $txt }
        return $txt
    } catch {
        Write-Log "盤中報價失敗 $Key : $($_.Exception.Message)"
        return '{"error":"live unavailable"}'   # 失敗時不回傳舊報價
    } finally { $wc.Dispose() }
}
function Get-LiveQuotes([string]$Session) { return Get-Mis "fut-$Session" $Session 'F' 'TXF' '' 5 }
function Get-LiveOptions([string]$Code, [string]$Session) {
    if ($Code -notmatch '^\d{6}([WF]\d)?$') { return '{"error":"bad contract"}' }
    return Get-Mis "opt-$Session-$Code" $Session 'O' 'TXO' $Code 10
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
            if ($txt -notmatch $Expect) { $script:NetErrors.Add("$Name 回應不是資料（$($txt.Length) chars）：$(([regex]::Match($txt, '(?is)<title>(.*?)</title>')).Groups[1].Value)"); throw "內容格式不符（$($txt.Length) chars）: $($txt.Substring(0, [math]::Min(80, $txt.Length)) -replace '\s+', ' ')" }
            Save-Text $f $txt
            Write-Log "下載 $Name ($($txt.Length) chars)"
            return $txt
        } catch {
            Write-Log "下載失敗 $Name 第 $try 次 : $($_.Exception.Message)"
            if (Test-Blocked $Url) { break }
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

# ---------- 當日收盤資料（期交所下載頁 / 證交所報表）----------
# 期交所 OpenAPI 要到隔日清晨約 06:36 才有前一交易日資料；下載頁與證交所報表收盤後當天就有，因此優先使用，抓不到再退回 OpenAPI

# 期交所下載頁 CSV（Big5）。$Days=0 表示當日資料，快取 20 分鐘；過去日期驗證通過後永久快取
function Get-DownCsv([string]$Name, [string]$Url, [string]$Body, [int]$MaxAgeMin = 20, [string]$Expect = '^\s*\S*日期') {
    $f = Join-Path $script:CacheDir "dl_$Name.csv"
    if ((Test-Path $f) -and ((Get-Date) - (Get-Item $f).LastWriteTime).TotalMinutes -lt $MaxAgeMin) { $c = Read-Text $f; if ($c -match '(?m)^\s*\d{4}/\d{2}/\d{2},') { return $c } }
    for ($try = 1; $try -le 3; $try++) {
        try {
            Start-Sleep -Milliseconds (600 * $try)
            $bytes = Get-Bytes $Url $Body
            $txt = $script:Big5.GetString($bytes)
            if ($txt -notmatch $Expect) { throw "內容格式不符（$($txt.Length) chars）" }
            Save-Text $f $txt
            Write-Log "下載 $Name ($($txt.Length) chars)"
            return $txt
        } catch {
            Write-Log "下載失敗 $Name 第 $try 次 : $($_.Exception.Message)"
            if (Test-Blocked $Url) { break }
            if ($try -lt 3) { Start-Sleep -Seconds (2 * $try) }
        }
    }
    return ''
}
function Get-WebText([string]$Name, [string]$Url, [string]$Expect, [int]$MaxAgeMin = 20, [switch]$Big5) {
    $f = Join-Path $script:CacheDir "dl_$Name.txt"
    if ((Test-Path $f) -and ((Get-Date) - (Get-Item $f).LastWriteTime).TotalMinutes -lt $MaxAgeMin) { return Read-Text $f }
    for ($try = 1; $try -le 3; $try++) {
        try {
            Start-Sleep -Milliseconds (600 * $try)
            $b = Get-Bytes $Url
            $txt = if ($Big5) { $script:Big5.GetString($b) } else { $script:Utf8.GetString($b) }
            if ($txt -notmatch $Expect) { throw "內容不符（$($txt.Length) chars）" }
            Save-Text $f $txt
            Write-Log "下載 $Name ($($txt.Length) chars)"
            return $txt
        } catch {
            Write-Log "下載失敗 $Name 第 $try 次 : $($_.Exception.Message)"
            if (Test-Blocked $Url) { break }
            if ($try -lt 3) { Start-Sleep -Seconds (2 * $try) }
        }
    }
    return ''
}
# 下載頁 CSV → 與 OpenAPI 相同欄位名的 JSON；日期 yyyy/MM/dd 統一成 yyyyMMdd
function Convert-DownCsv([string]$Text, [string[]]$Keys, [scriptblock]$Keep) {
    if (-not $Text) { return '[]' }
    $j = Normalize-Dataset ($Text -replace '^[^\r\n]*?(?=\S*日期)', '') $Keys @() $Keep
    return [regex]::Replace($j, '"Date":"(\d{4})/(\d{2})/(\d{2})"', '"Date":"$1$2$3"')
}
function Has-Rows([string]$Json, [int]$Min = 1) { return ([regex]::Matches($Json, '"(?:Date|日期)":"').Count -ge $Min) }

# 找出下載頁上最新、且已有結算價的選擇權交易日（當日需 15:00 後）
function Get-SameDayOpt([string[]]$KOpt) {
    $now = Get-TwNow
    for ($i = 0; $i -le 7; $i++) {
        if (Test-Blocked 'https://www.taifex.com.tw/') { return $null }
        $d = $now.Date.AddDays(-$i)
        if ($d.DayOfWeek -in 'Saturday', 'Sunday') { continue }
        if ($i -eq 0 -and ($now.Hour * 60 + $now.Minute) -lt 900) { continue }
        $tag = $d.ToString('yyyyMMdd'); $q = [uri]::EscapeDataString($d.ToString('yyyy/MM/dd'))
        $txt = Get-DownCsv "opt_$tag" 'https://www.taifex.com.tw/cht/3/optDataDown' "down_type=1&commodity_id=TXO&commodity_id2=&queryStartDate=$q&queryEndDate=$q" $(if ($i -eq 0) { 20 } else { 100000 })
        $json = Convert-DownCsv $txt $KOpt { param($f) $f.Count -ge 18 -and $f[1].Trim() -eq 'TXO' -and $f[17].Trim() -eq '一般' }
        $settled = [regex]::Matches($json, '"SettlementPrice":"\d').Count
        if ($settled -ge 100) { return @{ date = $d; opt = $json } }
        # 沒資料（休市或尚未公布）的檔案不要長期快取
        $f = Join-Path $script:CacheDir "dl_opt_$tag.csv"; if (Test-Path $f) { Remove-Item $f -Force }
    }
    return $null
}

function Get-SameDay([string[]]$KOpt, [string[]]$KFut, [string[]]$KInst) {
    $o = Get-SameDayOpt $KOpt
    if (-not $o) { Write-Log '下載頁沒有可用的選擇權收盤資料'; return $null }
    $d = $o.date; $tag = $d.ToString('yyyyMMdd'); $q = [uri]::EscapeDataString($d.ToString('yyyy/MM/dd'))
    $old = $d -lt (Get-TwNow).Date; $age = $(if ($old) { 100000 } else { 20 })
    $r = @{ date = $tag; opt = $o.opt }
    $t = 'https://www.taifex.com.tw/cht/3/'
    $r.futDay = Convert-DownCsv (Get-DownCsv "fut_$tag" ($t + 'futDataDown') "down_type=1&commodity_id=TX&commodity_id2=&queryStartDate=$q&queryEndDate=$q" $age) $KFut { param($f) $f.Count -ge 18 -and $f[1].Trim() -eq 'TX' }
    $r.instFut = Convert-DownCsv (Get-DownCsv "instfut_$tag" ($t + 'futContractsDateDown') "queryStartDate=$q&queryEndDate=$q&commodityId=TXF" $age) (@('Date', 'ContractCode', 'Item') + $KInst) { param($f) $f[1].Trim() -eq '臺股期貨' }
    $r.instOpt = Convert-DownCsv (Get-DownCsv "instopt_$tag" ($t + 'callsAndPutsDateDown') "queryStartDate=$q&queryEndDate=$q&commodityId=TXO" $age) (@('Date', 'ContractCode', 'CallPut', 'Item') + $KInst) { param($f) $f[1].Trim() -eq '臺指選擇權' }
    $q0 = [uri]::EscapeDataString($d.AddDays(-29).ToString('yyyy/MM/dd'))
    $r.pcr = Convert-DownCsv (Get-DownCsv "pcr_$tag" ($t + 'pcRatioDown') "queryStartDate=$q0&queryEndDate=$q" $age) @('Date', 'PutVolume', 'CallVolume', 'PutCallVolumeRatio%', 'PutOI', 'CallOI', 'PutCallOIRatio%') { param($f) $f[0] -match '^\d{4}/\d{2}/\d{2}$' }
    $r.largeFut = Convert-DownCsv (Get-DownCsv "largefut_$tag" ($t + 'largeTraderFutDown') "queryStartDate=$q&queryEndDate=$q" $age) @('Date', 'Contract', 'ContractName', 'SettlementMonth', 'TypeOfTraders', 'Top5Buy', 'Top5Sell', 'Top10Buy', 'Top10Sell', 'OIOfMarket') { param($f) $f.Count -ge 10 -and $f[1].Trim() -eq 'TX' }
    $r.largeOpt = Convert-DownCsv (Get-DownCsv "largeopt_$tag" ($t + 'largeTraderOptDown') "queryStartDate=$q&queryEndDate=$q" $age) @('Date', 'Contract', 'ContractName', 'CallPut', 'SettlementMonth', 'TypeOfTraders', 'Top5Buy', 'Top5Sell', 'Top10Buy', 'Top10Sell', 'OIOfMarket') { param($f) $f.Count -ge 11 -and $f[1].Trim() -eq 'TXO' }
    # 官方 Delta（收盤後約 16:30 公布）：轉成網頁使用的「TXO,買賣權,到期月份,履約價,Delta,到期日」
    $dt = Get-WebText "delta_$tag" "https://www.taifex.com.tw/file/taifex/Dailydownload/delta/chinese/Delta_$tag.csv" '(?m)^TXO\s*,' $age -Big5
    $r.delta = (($dt -split "`r?`n") | Where-Object { $_ -match '^TXO\s*,' } | ForEach-Object { ($_.Split(',') | ForEach-Object { $_.Trim() }) -join ',' }) -join "`n"
    $tw = Get-TwseDay $d $age; $r.taiexDay = $tw.taiexDay; $r.twseIndex = $tw.twseIndex
    return $r
}

# 證交所：加權指數當日收盤與漲跌、當月每日開高低收（欄位轉成 OpenAPI 格式）；證交所約 13:35 後即公布，不必等期交所
function Get-TwseDay([datetime]$d, [int]$age) {
    $r = @{}; $tag = $d.ToString('yyyyMMdd')
    $roc = '{0}{1}' -f ($d.Year - 1911), $d.ToString('MMdd')
    try {
        $mi = (Get-WebText "twsemi_$tag" "https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=$tag&type=IND" '發行量加權股價指數' $age) | ConvertFrom-Json
        $title = ($mi.tables | Where-Object { $_.title -like '*價格指數*' } | Select-Object -First 1)
        if ($title.title -notlike ('*' + ($d.Year - 1911) + '年' + $d.ToString('MM') + '月' + $d.ToString('dd') + '日*')) { throw "日期不符：$($title.title)" }
        $row = $title.data | Where-Object { $_[0] -eq '發行量加權股價指數' } | Select-Object -First 1
        $sign = $(if ("$($row[2])" -match '-') { '-' } else { '+' })
        $r.taiexDay = '[{"日期":"' + $roc + '","指數":"發行量加權股價指數","收盤指數":"' + ($row[1] -replace ',', '') + '","漲跌":"' + $sign + '","漲跌點數":"' + ($row[3] -replace ',', '') + '","漲跌百分比":"' + ($row[4] -replace '[,+-]', '') + '","特殊處理註記":""}]'
    } catch { Write-Log "證交所當日指數失敗: $($_.Exception.Message)" }
    try {
        $h = (Get-WebText "twsehist_$tag" "https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date=$tag&response=json" '"stat":"OK"' $age) | ConvertFrom-Json
        $rows = foreach ($x in $h.data) { '{"Date":"' + ($x[0] -replace '/', '') + '","OpeningIndex":"' + ($x[1] -replace ',', '') + '","HighestIndex":"' + ($x[2] -replace ',', '') + '","LowestIndex":"' + ($x[3] -replace ',', '') + '","ClosingIndex":"' + ($x[4] -replace ',', '') + '"}' }
        if (@($rows) -match ('"Date":"' + $roc + '"')) { $r.twseIndex = '[' + (@($rows) -join ',') + ']' } else { throw '沒有當日資料' }
    } catch { Write-Log "證交所指數歷史失敗: $($_.Exception.Message)" }
    return $r
}

# JSON 中最新的日期（yyyyMMdd；民國 7 碼日期換成西元）
function Max-Date([string]$Json) {
    $m = 0; foreach ($x in [regex]::Matches("$Json", '"(?:Date|日期)":"(\d{7,8})"')) { $v = [int]$x.Groups[1].Value; if ($v -lt 10000000) { $v += 19110000 }; if ($v -gt $m) { $m = $v } }; return $m
}
# 當日來源比 OpenAPI 新（或同一天）就用當日來源
function Pick-Newer([string]$Same, [string]$Api) { if ($Same -and (Has-Rows $Same) -and (Max-Date $Same) -ge (Max-Date $Api)) { return $Same } return $Api }

# 正股對沖專區：0050、00631L（元大台灣50正2）近 6 個月每日收盤（證交所個股日成交資訊）
# 輸出 {"0050":[[yyyyMMdd,收盤],...],"00631L":[...]}；過去月份快取不重抓，當月 20 分鐘
function Get-EtfHistory([int]$Months = 6) {
    $out = New-Object System.Collections.Generic.List[string]
    $now = Get-TwNow; $m0 = $now.Date.AddDays(1 - $now.Day)
    foreach ($code in '0050', '00631L') {
        $rows = New-Object System.Collections.Generic.List[string]
        for ($i = $Months - 1; $i -ge 0; $i--) {
            $m = $m0.AddMonths(-$i); $tag = $m.ToString('yyyyMM')
            try {
                $txt = Get-WebText "etf_${code}_$tag" "https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=$($m.ToString('yyyyMMdd'))&stockNo=$code&response=json" '"stat":"OK"' $(if ($i -gt 0) { 100000 } else { 20 })
                if (-not $txt) { continue }
                foreach ($r in ($txt | ConvertFrom-Json).data) {
                    $d = "$($r[0])".Split('/'); if ($d.Count -ne 3) { continue }
                    $c = "$($r[6])" -replace ',', ''; $v = 0.0
                    if (-not [double]::TryParse($c, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$v) -or $v -le 0) { continue }
                    $rows.Add('[' + ([int]$d[0] + 1911) + $d[1] + $d[2] + ',' + $v.ToString([System.Globalization.CultureInfo]::InvariantCulture) + ']')
                }
            } catch { Write-Log "ETF $code $tag 解析失敗: $($_.Exception.Message)" }
        }
        $out.Add('"' + $code + '":[' + ($rows -join ',') + ']')
    }
    return '{' + ($out -join ',') + '}'
}

function Build-Market([switch]$Force) {
    if (-not $Force -and $script:MarketCache -and ((Get-Date) - $script:MarketCacheTime).TotalMinutes -lt 15) { return $script:MarketCache }
    Write-Log '組合市場資料...'
    $api = 'https://openapi.taifex.com.tw/v1/'

    # 期交所 OpenAPI 同一端點有時回 JSON、有時回 CSV（2026/12/02 起多數改為 CSV），一律經 Normalize-Dataset 轉成同一種 JSON
    $kFut = 'Date','Contract','ContractMonth(Week)','Open','High','Low','Last','Change','%','Volume','SettlementPrice','OpenInterest','BestBid','BestAsk','HistoricalHigh','HistoricalLow','TradingHalt','TradingSession','Volume(ExecutionsAmongSpreadOrderAndSingleOrderOnly)'
    $futDayTxt = Get-CachedText 'DailyMarketReportFut' ($api + 'DailyMarketReportFut') 20 -Force:$Force
    $futDay = Normalize-Dataset $futDayTxt $kFut @('"Contract":"TX"') { param($f) $f[1] -eq 'TX' }
    $kOpt = 'Date','Contract','ContractMonth(Week)','StrikePrice','CallPut','Open','High','Low','Close','Volume','SettlementPrice','OpenInterest','BestBid','BestAsk','HistoricalHigh','HistoricalLow','TradingHalt','TradingSession'
    $kInst = 'TradingVolume(Long)','TradingValue(Long)(Thousands)','TradingVolume(Short)','TradingValue(Short)(Thousands)','TradingVolume(Net)','TradingValue(Net)(Thousands)','OpenInterest(Long)','ContractValueofOpenInterest(Long)(Thousands)','OpenInterest(Short)','ContractValueofOpenInterest(Short)(Thousands)','OpenInterest(Net)','ContractValueofOpenInterest(Net)(Thousands)'
    $sd = $null
    try { $sd = Get-SameDay $kOpt $kFut $kInst } catch { Write-Log "當日資料失敗: $($_.Exception.Message)" }
    if ($sd) { $futDay = Pick-Newer $sd.futDay $futDay }

    $m0 = (Get-TwNow).Date.AddDays(1 - (Get-TwNow).Day)
    $futParts = @()
    for ($i = 12; $i -ge 0; $i--) { $futParts += (Get-FutMonth $m0.AddMonths(-$i) -Force:$Force) }
    Merge-FutDay $futDay
    $futParts[$futParts.Count - 1] = Get-FutMonth $m0       # 重新讀取（含剛補進的資料）
    $futCsv = ($futParts | Where-Object { $_ }) -join "`n"
    $nf = Join-Path $script:CacheDir ("night_TX_" + $m0.ToString('yyyyMM') + ".csv")
    $futNight = if (Test-Path $nf) { Read-Text $nf } else { '' }

    $optTxt = Get-CachedText 'DailyMarketReportOpt' ($api + 'DailyMarketReportOpt') 20 -Force:$Force
    $opt = Normalize-Dataset $optTxt $kOpt @('"Contract":"TXO"', '"TradingSession":"一般"') { param($f) $f[1] -eq 'TXO' -and $f[17] -eq '一般' }
    $useSame = $sd -and (Max-Date $sd.opt) -ge (Max-Date $opt)
    if ($useSame) { $opt = $sd.opt; Write-Log "選擇權採用當日下載頁資料 $($sd.date)" } else { Write-Log '選擇權採用 OpenAPI 資料' }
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
    # OpenAPI 的 Delta 沒有日期；選擇權改用當日資料時，Delta 也只用同一天的檔案（沒有就讓網頁以模型推算並標示）
    if ($useSame) { $delta = $sd.delta }

    $pcr      = Normalize-Dataset (Get-CachedText 'PutCallRatio' ($api + 'PutCallRatio') 20 -Force:$Force) @('Date','PutVolume','CallVolume','PutCallVolumeRatio%','PutOI','CallOI','PutCallOIRatio%') @('"Date"') { param($f) $f[0] -match '^\d{8}$' }
    $instFut  = Normalize-Dataset (Get-CachedText 'InstFut' ($api + 'MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate') 20 -Force:$Force) (@('Date','ContractCode','Item') + $kInst) @('"ContractCode":"臺股期貨"') { param($f) $f[1] -eq '臺股期貨' }
    $instOpt  = Normalize-Dataset (Get-CachedText 'InstOpt' ($api + 'MarketDataOfMajorInstitutionalTradersDetailsOfCallsAndPutsBytheDate') 20 -Force:$Force) (@('Date','ContractCode','CallPut','Item') + $kInst) @('"ContractCode":"臺指選擇權"') { param($f) $f[1] -eq '臺指選擇權' }
    $largeFut = Normalize-Dataset (Get-CachedText 'LargeFut' ($api + 'OpenInterestOfLargeTradersFutures') 20 -Force:$Force) @('Date','Contract','ContractName','SettlementMonth','TypeOfTraders','Top5Buy','Top5Sell','Top10Buy','Top10Sell','OIOfMarket') @('"Contract":"TX"') { param($f) $f[1] -eq 'TX' }
    $largeOpt = Normalize-Dataset (Get-CachedText 'LargeOpt' ($api + 'OpenInterestOfLargeTradersOptions') 20 -Force:$Force) @('Date','Contract','ContractName','CallPut','SettlementMonth','TypeOfTraders','Top5Buy','Top5Sell','Top10Buy','Top10Sell','OIOfMarket') @('"Contract":"TXO"') { param($f) $f[1] -eq 'TXO' }
    $twse     = Ensure-Array (Get-CachedText 'TwseIndex' 'https://openapi.twse.com.tw/v1/indicesReport/MI_5MINS_HIST' 20 -Force:$Force)
    # 期交所公告之臺指選擇權風險保證金 A/B/C 值（原始/維持/結算），用於賣方保證金試算
    $optMargin = Normalize-Dataset (Get-CachedText 'IndexMargin' ($api + 'IndexFuturesAndOptionsMargining') 60 -Force:$Force) @('Contract','ClearingMargin','MaintenanceMargin','InitialMargin','Date') @('"Contract":"臺指選擇權風險保證金') { param($f) $f[0] -like '臺指選擇權風險保證金*' }
    # 臺股期貨／小型臺指／微型臺指原始保證金（正股對沖專區用）
    $futMargin = Normalize-Dataset (Get-CachedText 'IndexMargin' ($api + 'IndexFuturesAndOptionsMargining') 60) @('Contract','ClearingMargin','MaintenanceMargin','InitialMargin','Date') @('"InitialMargin"') { param($f) $f[0] -in @('臺股期貨', '小型臺指', '微型臺指期貨') }
    $etf = '{}'; try { $etf = Get-EtfHistory 6 } catch { Write-Log "ETF 歷史失敗: $($_.Exception.Message)" }
    # 證交所每日收盤行情：加權指數收盤與官方漲跌（TXO 結算標的）
    $taiexDay = Filter-JsonLines (Get-CachedText 'TwseMiIndex' 'https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX' 20 -Force:$Force) @('"指數":"發行量加權股價指數"')
    if ($sd) {
        $pcr = Pick-Newer $sd.pcr $pcr; $instFut = Pick-Newer $sd.instFut $instFut; $instOpt = Pick-Newer $sd.instOpt $instOpt
        $largeFut = Pick-Newer $sd.largeFut $largeFut; $largeOpt = Pick-Newer $sd.largeOpt $largeOpt
        $twse = Pick-Newer $sd.twseIndex $twse; $taiexDay = Pick-Newer $sd.taiexDay $taiexDay
    }
    # 選擇權當日資料還沒出來（收盤後～約 15:00），加權指數先用證交所今天的收盤
    $now = Get-TwNow
    if ($now.DayOfWeek -notin 'Saturday', 'Sunday' -and ($now.Hour * 60 + $now.Minute) -ge 815 -and (-not $sd -or $sd.date -ne $now.ToString('yyyyMMdd'))) {
        try { $tw = Get-TwseDay $now.Date 10; $twse = Pick-Newer $tw.twseIndex $twse; $taiexDay = Pick-Newer $tw.taiexDay $taiexDay } catch { Write-Log "證交所今日指數失敗: $($_.Exception.Message)" }
    }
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
        ',"largeFut":' + $largeFut + ',"largeOpt":' + $largeOpt + ',"twseIndex":' + $twse + ',"taiexDay":' + $taiexDay + ',"futNight":' + (To-JsonString $futNight) + ',"optMargin":' + $optMargin + ',"futMargin":' + $futMargin + ',"etf":' + $etf + ',"holidays":' + $holidays + '}'
    $script:MarketCache = $json
    $script:MarketCacheTime = Get-Date
    Write-Log "市場資料完成 ($([math]::Round($json.Length/1024)) KB)"
    return $json
}
