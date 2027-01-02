# 臺指選擇權歷史資料：IV 歷史（IV 百分位）與賣方策略回測用
# 來源：期交所「選擇權每日交易行情下載」（可一次查詢一個月）與「臺指選擇權最後結算價」
# 每月壓縮成 cache/opthist/YYYYMM.json（過去月份只抓一次並保留在版控）；當月每次重抓
# 輸出 docs/data/hist.json：
#   fsp : { 契約: 最後結算價 }
#   atm : [[日期, 契約, 到期日, 價平履約價, Call 結算價, Put 結算價, 遠期價], ...]
#   q   : [[日期, 契約, 到期日, 距到期交易日, 遠期價, [履約價, 結算價, 委買, 委賣, ...]], ...]（只留已結算契約、距到期 1～20 個交易日，停損逐日檢查用）

$script:OptHistDir = Join-Path $script:CacheDir 'opthist'
$script:Inv = [System.Globalization.CultureInfo]::InvariantCulture
$script:BtDays = 1..20   # 回測進場天數與停損追蹤（每天收盤）

function Get-OptMonthRaw([datetime]$Month) {
    $a = $Month.ToString('yyyy/MM/01'); $b = $Month.AddMonths(1).AddDays(-1).ToString('yyyy/MM/dd')
    $body = "down_type=1&commodity_id=TXO&commodity_id2=&queryStartDate=$a&queryEndDate=$b"
    for ($try = 1; $try -le 3; $try++) {
        try {
            $txt = $script:Big5.GetString((Get-Bytes 'https://www.taifex.com.tw/cht/3/optDataDown' $body))
            if ($txt -notmatch '^\s*\S*交易日期') { throw "內容格式不符（$($txt.Length) chars）" }
            Write-Log "選擇權歷史 $($Month.ToString('yyyy/MM')) 下載 $([math]::Round($txt.Length / 1MB, 1)) MB"
            return $txt
        } catch { Write-Log "選擇權歷史 $($Month.ToString('yyyy/MM')) 第 $try 次失敗：$($_.Exception.Message)"; if (Test-Blocked 'https://www.taifex.com.tw/') { break }; Start-Sleep -Seconds (3 * $try) }
    }
    return ''
}

function ConvertTo-Num([string]$s) { $v = 0.0; if ([double]::TryParse($s.Trim(), [System.Globalization.NumberStyles]::Float, $script:Inv, [ref]$v)) { return $v } return 0.0 }

# 一個月的原始 CSV → 摘要（價平資料＋距到期 35 天內契約的價外報價）
function Convert-OptMonth([string]$Text) {
    $groups = @{}
    foreach ($line in $Text -split "`n") {
        $f = $line.Split(',')
        if ($f.Count -lt 21 -or $f[17].Trim() -ne '一般') { continue }
        $d = $f[0].Trim(); if ($d -notmatch '^\d{4}/\d{2}/\d{2}$') { continue }
        $c = $f[2].Trim(); $e = $f[20].Trim(); if ($e -notmatch '^\d{8}$') { continue }
        $key = $d.Replace('/', '') + '|' + $c + '|' + $e
        if (-not $groups.ContainsKey($key)) { $groups[$key] = @{} }
        $k = [int](ConvertTo-Num $f[3]); $g = $groups[$key]
        if (-not $g.ContainsKey($k)) { $g[$k] = @{ C = $null; P = $null } }
        $g[$k][$(if ($f[4].Trim() -eq '買權') { 'C' } else { 'P' })] = @((ConvertTo-Num $f[10]), (ConvertTo-Num $f[12]), (ConvertTo-Num $f[13]))
    }
    $atm = New-Object System.Collections.Generic.List[string]; $q = New-Object System.Collections.Generic.List[string]
    foreach ($key in ($groups.Keys | Sort-Object)) {
        $p = $key.Split('|'); $d = $p[0]; $c = $p[1]; $e = $p[2]; $g = $groups[$key]
        $cal = ([datetime]::ParseExact($e, 'yyyyMMdd', $null) - [datetime]::ParseExact($d, 'yyyyMMdd', $null)).TotalDays
        if ($cal -le 0 -or $cal -gt 100) { continue }
        # 遠期價：買賣權平價，取 Call、Put 結算價最接近的履約價
        $best = $null; $bd = [double]::MaxValue
        foreach ($k in $g.Keys) { $x = $g[$k]; if ($x.C -and $x.P -and $x.C[0] -gt 0 -and $x.P[0] -gt 0) { $dd = [math]::Abs($x.C[0] - $x.P[0]); if ($dd -lt $bd) { $bd = $dd; $best = $k } } }
        if ($null -eq $best) { continue }
        $F = $best + $g[$best].C[0] - $g[$best].P[0]
        $atm.Add(('[{0},"{1}",{2},{3},{4},{5},{6}]' -f $d, $c, $e, $best, $g[$best].C[0].ToString($script:Inv), $g[$best].P[0].ToString($script:Inv), [math]::Round($F, 1).ToString($script:Inv)))
        if ($cal -gt 35) { continue }
        # 回測用：履約價為 100 的倍數、距遠期價 ±15% 內的價外選擇權（低於遠期價取 Put、以上取 Call）
        $vals = New-Object System.Collections.Generic.List[string]
        foreach ($k in ($g.Keys | Where-Object { $_ % 100 -eq 0 -and [math]::Abs($_ / $F - 1) -le 0.15 } | Sort-Object)) {
            $o = if ($k -lt $F) { $g[$k].P } else { $g[$k].C }
            if (-not $o -or ($o[0] -le 0 -and $o[1] -le 0 -and $o[2] -le 0)) { continue }
            $vals.Add(('{0},{1},{2},{3}' -f $k, $o[0].ToString($script:Inv), $o[1].ToString($script:Inv), $o[2].ToString($script:Inv)))
        }
        if ($vals.Count) { $q.Add(('[{0},"{1}",{2},{3},[{4}]]' -f $d, $c, $e, [math]::Round($F, 1).ToString($script:Inv), ($vals -join ','))) }
    }
    return '{"atm":[' + ($atm -join ',') + '],"q":[' + ($q -join ',') + ']}'
}

# 月下載頁不能用時的備援：把開放資料 API 的每日行情存成 cache/opthist/day_yyyyMMdd.json，逐日累積（到期日取自同一天的官方 Delta 檔）
function Save-OptDay {
    try {
        $api = 'https://openapi.taifex.com.tw/v1/'
        $o = Get-CachedText 'DailyMarketReportOpt' ($api + 'DailyMarketReportOpt') 60
        $dl = Get-CachedText 'DailyOptionsDelta' ($api + 'DailyOptionsDelta') 60 -Expect '(?m)(^TXO,|"Contract":"TXO")'
        if (-not $o -or -not $dl) { return }
        $keys = 'Date','Contract','ContractMonth(Week)','StrikePrice','CallPut','Open','High','Low','Close','Volume','SettlementPrice','OpenInterest','BestBid','BestAsk','HistoricalHigh','HistoricalLow','TradingHalt','TradingSession'
        $rows = @((Normalize-Dataset $o $keys @('"Contract":"TXO"', '"TradingSession":"一般"') { param($f) $f[1] -eq 'TXO' -and $f[17] -eq '一般' }) | ConvertFrom-Json | ForEach-Object { $_ })
        $dr = @((Normalize-Dataset $dl @('Contract','CallPut','ContractMonth(Week)','StrikePrice','Delta','ContractSettlementDay') @('"Contract":"TXO"') { param($f) $f[0] -eq 'TXO' }) | ConvertFrom-Json | ForEach-Object { $_ })
        $exp = @{}; foreach ($r in $dr) { $exp["$($r.'ContractMonth(Week)')".Trim()] = "$($r.ContractSettlementDay)".Trim() }
        $day = "$($rows[0].Date)"; if ($day -notmatch '^\d{8}$') { return }
        $dt = $day.Substring(0, 4) + '/' + $day.Substring(4, 2) + '/' + $day.Substring(6, 2)
        $csv = foreach ($r in $rows) {
            $c = "$($r.'ContractMonth(Week)')".Trim(); $e = $exp[$c]; if (-not $e -or "$($r.Date)" -ne $day) { continue }
            "$dt,TXO,$c,$($r.StrikePrice),$($r.CallPut),,,,,$($r.Volume),$($r.SettlementPrice),,$($r.BestBid),$($r.BestAsk),,,,一般,,,$e"
        }
        if (@($csv).Count -lt 100) { Write-Log "選擇權每日備援：$day 資料不足，略過"; return }
        Save-Text (Join-Path $script:OptHistDir "day_$day.json") (Convert-OptMonth ($csv -join "`n"))
        Write-Log "選擇權每日備援：已存 $day（$(@($csv).Count) 筆）"
    } catch { Write-Log "選擇權每日備援失敗：$($_.Exception.Message)" }
}

# 最後結算價（期交所查詢頁，依年月區間）
function Get-OptFsp([datetime]$From, [datetime]$To) {
    $body = "commodityIds=2&start_year=$($From.Year)&start_month=$($From.Month.ToString('00'))&end_year=$($To.Year)&end_month=$($To.Month.ToString('00'))&button=%E9%80%81%E5%87%BA%E6%9F%A5%E8%A9%A2"
    $map = @{}
    try {
        $html = $script:Utf8.GetString((Get-Bytes 'https://www.taifex.com.tw/cht/5/optIndxFSP' $body))
        foreach ($m in [regex]::Matches($html, '(?is)<tr[^>]*>\s*<td[^>]*>\s*(\d{4}/\d{2}/\d{2})\s*</td>\s*<td[^>]*>\s*(\d{6}(?:[WF]\d)?)\s*</td>\s*<td[^>]*>\s*([\d,.]+)\s*</td>')) {
            $map[$m.Groups[2].Value] = ConvertTo-Num ($m.Groups[3].Value -replace ',', '')
        }
        Write-Log "最後結算價 $($map.Count) 筆（$($From.ToString('yyyy/MM'))～$($To.ToString('yyyy/MM'))）"
    } catch { Write-Log "最後結算價下載失敗：$($_.Exception.Message)" }
    if (-not $map.Count) {   # 備援：開放資料 API 只有最近一次結算，每天抓就能累積
        try {
            $t = Get-CachedText 'FspIndexOpt' 'https://openapi.taifex.com.tw/v1/FinalSettlementPriceIndexOptions' 60
            foreach ($r in ((Normalize-Dataset $t @('TheFinalSettlementDay','Contract','ContractName','ContractDeliveryMonth','TheFinalSettlementPrice') @('"Contract":"TXO"') { param($f) $f[1] -eq 'TXO' }) | ConvertFrom-Json | ForEach-Object { $_ })) {
                $v = ConvertTo-Num "$($r.TheFinalSettlementPrice)"; if ($v -gt 0) { $map["$($r.ContractDeliveryMonth)".Trim()] = $v }
            }
            Write-Log "最後結算價改用開放資料 API：$($map.Count) 筆"
        } catch { Write-Log "最後結算價備援失敗：$($_.Exception.Message)" }
    }
    return $map
}

# 更新歷史快取並輸出網站用的 hist.json；回傳 JSON 字串（失敗回傳空字串，不影響主資料）
function Build-OptHistory([int]$Months = 13) {
    try {
        if (-not (Test-Path $script:OptHistDir)) { New-Item -ItemType Directory -Path $script:OptHistDir | Out-Null }
        $now = Get-TwNow; $cur = Get-Date -Year $now.Year -Month $now.Month -Day 1 -Hour 0 -Minute 0 -Second 0
        Save-OptDay
        $parts = New-Object System.Collections.Generic.List[string]
        for ($i = $Months; $i -ge 0; $i--) {
            $m = $cur.AddMonths(-$i); $f = Join-Path $script:OptHistDir ($m.ToString('yyyyMM') + '.json')
            if ($i -gt 0 -and (Test-Path $f)) { $parts.Add((Read-Text $f)); continue }   # 過去月份：已存檔就不重抓
            $raw = Get-OptMonthRaw $m
            if (-not $raw) { foreach ($x in (Get-ChildItem $script:OptHistDir -Filter "day_$($m.ToString('yyyyMM'))*.json" | Sort-Object Name)) { $parts.Add((Read-Text $x.FullName)) }; continue }
            $sum = Convert-OptMonth $raw
            if ($i -gt 0) { Save-Text $f $sum }   # 當月尚未結束，不存檔（每次重抓）
            $parts.Add($sum)
        }
        # 最後結算價：已存的＋最近三個月重查
        $fspFile = Join-Path $script:OptHistDir 'fsp.json'; $fsp = @{}
        if (Test-Path $fspFile) { (Read-Text $fspFile | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $fsp[$_.Name] = [double]$_.Value } }
        $from = if ($fsp.Count) { $cur.AddMonths(-2) } else { $cur.AddMonths(-$Months) }
        $new = Get-OptFsp $from $cur; foreach ($k in $new.Keys) { $fsp[$k] = $new[$k] }
        $fspJson = '{' + (($fsp.Keys | Sort-Object | ForEach-Object { '"{0}":{1}' -f $_, $fsp[$_].ToString($script:Inv) }) -join ',') + '}'
        if ($fsp.Count) { Save-Text $fspFile $fspJson }

        # 合併：交易日清單取自所有資料日期；只保留已結算契約、回測天數的報價快照
        $atm = New-Object System.Collections.Generic.List[object]; $qs = New-Object System.Collections.Generic.List[object]
        foreach ($p in $parts) { $o = $p | ConvertFrom-Json; foreach ($r in $o.atm) { $atm.Add($r) }; foreach ($r in $o.q) { $qs.Add($r) } }
        $dates = @($atm | ForEach-Object { [int]$_[0] } | Sort-Object -Unique); $idx = @{}; for ($j = 0; $j -lt $dates.Count; $j++) { $idx[$dates[$j]] = $j }
        $qOut = New-Object System.Collections.Generic.List[string]
        foreach ($r in $qs) {
            $d = [int]$r[0]; $c = [string]$r[1]; $e = [int]$r[2]
            if (-not $fsp.ContainsKey($c) -or -not $idx.ContainsKey($e)) { continue }
            $dte = $idx[$e] - $idx[$d]; if ($script:BtDays -notcontains $dte) { continue }
            $qOut.Add(('[{0},"{1}",{2},{3},{4},[{5}]]' -f $d, $c, $e, $dte, ([double]$r[3]).ToString($script:Inv), (($r[4] | ForEach-Object { ([double]$_).ToString($script:Inv) }) -join ',')))
        }
        $atmOut = $atm | ForEach-Object { '[{0},"{1}",{2},{3},{4},{5},{6}]' -f $_[0], $_[1], $_[2], $_[3], ([double]$_[4]).ToString($script:Inv), ([double]$_[5]).ToString($script:Inv), ([double]$_[6]).ToString($script:Inv) }
        Write-Log "選擇權歷史：$($dates.Count) 個交易日、價平 $($atm.Count) 筆、回測快照 $($qOut.Count) 筆、最後結算價 $($fsp.Count) 筆"
        return '{"gen":"' + (Get-TwNow).ToString('yyyy-MM-dd HH:mm') + '","fsp":' + $fspJson + ',"atm":[' + ($atmOut -join ',') + '],"q":[' + ($qOut -join ',') + ']}'
    } catch { Write-Log "選擇權歷史產生失敗：$($_.Exception.Message)"; return '' }
}
