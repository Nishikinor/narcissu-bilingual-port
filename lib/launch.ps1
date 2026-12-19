$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$mode = if ($env:NARCISSU_MODE) { $env:NARCISSU_MODE } else { 'app' }
$root = Split-Path -Parent $PSScriptRoot

function Test-NarcissuServer {
    param([int]$Port)
    try {
        $req = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$Port/api/status")
        $req.Proxy = $null
        $req.Timeout = 1000
        $req.ReadWriteTimeout = 1000
        $resp = $req.GetResponse()
        try {
            $reader = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
            $body = $reader.ReadToEnd()
            $reader.Close()
            return ($body -match '"narcissu-modern"')
        } finally {
            $resp.Close()
        }
    } catch {
        return $false
    }
}

function Find-NodeBinary {
    $bundled = Join-Path $root 'runtime\node.exe'
    if (Test-Path -LiteralPath $bundled) {
        return $bundled
    }
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $cmd) { $cmd = Get-Command node -ErrorAction SilentlyContinue }
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
        return $cmd.Source
    }
    $fallbacks = @(
        (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe')
    )
    foreach ($p in $fallbacks) {
        if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
    return $null
}

$nodeBin = Find-NodeBinary
if (-not $nodeBin) {
    Write-Host ''
    Write-Host '[错误] 未找到 runtime\node.exe，且系统未安装 Node.js。' -ForegroundColor Red
    Write-Host '请下载包含内置运行库的完整便携版压缩包，或先安装 Node.js 后重试。'
    Write-Host ''
    exit 1
}

$portFile = Join-Path $root 'saves\.port'
$port = 3742
if (Test-Path -LiteralPath $portFile) {
    try {
        $parsed = [int](Get-Content -LiteralPath $portFile -Raw).Trim()
        if ($parsed -gt 0) { $port = $parsed }
    } catch {}
}

$alive = Test-NarcissuServer -Port $port
if (-not $alive -and $port -ne 3742) {
    if (Test-NarcissuServer -Port 3742) {
        $port = 3742
        $alive = $true
    }
}

if (-not $alive) {
    if (Test-Path -LiteralPath $portFile) {
        Remove-Item -LiteralPath $portFile -Force -ErrorAction SilentlyContinue
    }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodeBin
    $psi.Arguments = 'server.js'
    $psi.WorkingDirectory = $root
    $psi.UseShellExecute = $true
    $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
    $proc = [System.Diagnostics.Process]::Start($psi)

    for ($i = 0; $i -lt 100; $i++) {
        Start-Sleep -Milliseconds 150
        if ($proc -and $proc.HasExited) {
            Write-Host ''
            Write-Host ("[错误] 本地服务启动失败（退出码 {0}）。" -f $proc.ExitCode) -ForegroundColor Red
            Write-Host '请确认文件完整，或在此目录终端中运行 "node server.js" 查看详细报错。'
            Write-Host ''
            exit 1
        }
        if (Test-Path -LiteralPath $portFile) {
            try {
                $parsed = [int](Get-Content -LiteralPath $portFile -Raw).Trim()
                if ($parsed -gt 0) { $port = $parsed }
            } catch {}
            if (Test-NarcissuServer -Port $port) {
                $alive = $true
                break
            }
        }
    }
}

if (-not $alive) {
    Write-Host ''
    Write-Host '[错误] 等待本地服务响应超时。请检查防火墙或端口占用，或运行 "node server.js" 排查。' -ForegroundColor Red
    Write-Host ''
    exit 1
}

$url = "http://127.0.0.1:$port"
if ($env:NARCISSU_NO_OPEN -eq '1') {
    Write-Output "READY:$url"
    exit 0
}

if ($mode -eq 'browser') {
    $bpsi = New-Object System.Diagnostics.ProcessStartInfo
    $bpsi.FileName = $url
    $bpsi.UseShellExecute = $true
    [System.Diagnostics.Process]::Start($bpsi) | Out-Null
    exit 0
}

$browserCandidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)
$browser = $null
foreach ($cand in $browserCandidates) {
    if ($cand -and (Test-Path -LiteralPath $cand)) {
        $browser = $cand
        break
    }
}

$bpsi = New-Object System.Diagnostics.ProcessStartInfo
$bpsi.UseShellExecute = $true
if ($browser) {
    $bpsi.FileName = $browser
    $bpsi.Arguments = "--app=$url --window-size=1280,820"
} else {
    $bpsi.FileName = $url
}
[System.Diagnostics.Process]::Start($bpsi) | Out-Null
exit 0
