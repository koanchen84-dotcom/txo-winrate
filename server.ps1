# 台指選擇權勝率分析 - 本機伺服器（Windows PowerShell 5.1 相容）
# 用法：powershell -ExecutionPolicy Bypass -File server.ps1   → 開 http://localhost:8765/
param([int]$Port = 8765)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:CacheDir = Join-Path $Root 'cache'
if (-not (Test-Path $script:CacheDir)) { New-Item -ItemType Directory -Path $script:CacheDir | Out-Null }
. (Join-Path $Root 'taifex-data.ps1')
$Public = Join-Path $Root 'docs'
$DataDir = Join-Path $Public 'data'

# 同步寫一份離線快照（直接雙擊 index.html 時使用）
function Save-Snapshot([string]$json) {
    try {
        if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
        Save-Text (Join-Path $DataDir 'market.json') $json
        Save-Text (Join-Path $DataDir 'market.js') ('window.MARKET_DATA=' + $json + ';')
    } catch { Write-Log "快照寫入失敗: $($_.Exception.Message)" }
}

$Mime = @{ '.html'='text/html; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8';
           '.json'='application/json; charset=utf-8'; '.webmanifest'='application/manifest+json'; '.png'='image/png'; '.svg'='image/svg+xml'; '.ico'='image/x-icon' }

function Send($ctx, [int]$code, [byte[]]$bytes, [string]$type) {
    $res = $ctx.Response
    $res.StatusCode = $code; $res.ContentType = $type
    $res.Headers.Add('Cache-Control', 'no-store')
    $res.ContentLength64 = $bytes.Length
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
    $res.OutputStream.Close()
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch {
    Write-Log "無法監聽 port $Port（可能已有另一個 server.ps1 在執行）。直接開 http://localhost:$Port/ 即可。"
    exit 1
}
Write-Log "伺服器啟動： http://localhost:$Port/   (關閉此視窗即停止)"

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $path = $ctx.Request.Url.AbsolutePath
        try {
            if ($path -eq '/api/liveopt') {
                Send $ctx 200 ($script:Utf8.GetBytes((Get-LiveOptions $ctx.Request.QueryString['c'] $ctx.Request.QueryString['s']))) 'application/json; charset=utf-8'
            } elseif ($path -eq '/api/live') {
                Send $ctx 200 ($script:Utf8.GetBytes((Get-LiveQuotes $ctx.Request.QueryString['s']))) 'application/json; charset=utf-8'
            } elseif ($path -eq '/api/market') {
                $force = $ctx.Request.QueryString['refresh'] -eq '1'
                $fresh = $force -or -not $script:MarketCache -or ((Get-Date) - $script:MarketCacheTime).TotalMinutes -ge 15
                $json = Build-Market -Force:$force
                if ($fresh) { Save-Snapshot $json }
                Send $ctx 200 ($script:Utf8.GetBytes($json)) 'application/json; charset=utf-8'
            } else {
                if ($path -eq '/') { $path = '/index.html' }
                $rel  = [uri]::UnescapeDataString($path.TrimStart('/')) -replace '/', '\'
                $file = [System.IO.Path]::GetFullPath((Join-Path $Public $rel))
                if ($file.StartsWith($Public) -and (Test-Path $file -PathType Leaf)) {
                    $type = $Mime[[System.IO.Path]::GetExtension($file).ToLower()]; if (-not $type) { $type = 'application/octet-stream' }
                    Send $ctx 200 ([System.IO.File]::ReadAllBytes($file)) $type
                } else { Send $ctx 404 ($script:Utf8.GetBytes('Not found')) 'text/plain; charset=utf-8' }
            }
        } catch {
            Write-Log "錯誤 $path : $($_.Exception.Message)"
            try { Send $ctx 500 ($script:Utf8.GetBytes('{"error":' + (To-JsonString $_.Exception.Message) + '}')) 'application/json; charset=utf-8' } catch {}
        }
    }
} finally { $listener.Stop() }
