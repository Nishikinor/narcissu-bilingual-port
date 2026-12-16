@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Narcissu 1st & 2nd 双语移植版

set "NODE_BIN=%~dp0runtime\node.exe"
if not exist "%NODE_BIN%" (
    where node >nul 2>&1
    if %errorlevel% equ 0 (
        set "NODE_BIN=node"
    ) else (
        echo.
        echo [错误] 未找到 runtime\node.exe，且系统未安装 Node.js。
        echo 请下载包含内置运行库的完整版「Narcissu 1st & 2nd 双语移植版.zip」，或先安装 Node.js 后重试。
        echo.
        pause
        exit /b 1
    )
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = '%~dp0'.TrimEnd('\');" ^
  "$nodeBin = '%NODE_BIN%';" ^
  "$portFile = Join-Path $root 'saves\.port';" ^
  "$port = 3742;" ^
  "if (Test-Path $portFile) { try { $p = [int](Get-Content $portFile -Raw).Trim(); if ($p -gt 0) { $port = $p } } catch {} };" ^
  "$alive = $false;" ^
  "try { $r = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $port + '/api/status') -TimeoutSec 1; if ($r.Content -match 'narcissu-modern') { $alive = $true } } catch {};" ^
  "if (-not $alive) {" ^
  "  if (Test-Path $portFile) { Remove-Item $portFile -Force -ErrorAction SilentlyContinue };" ^
  "  Start-Process -FilePath $nodeBin -ArgumentList 'server.js' -WorkingDirectory $root -WindowStyle Hidden;" ^
  "  for ($i = 0; $i -lt 50; $i++) {" ^
  "    Start-Sleep -Milliseconds 150;" ^
  "    if (Test-Path $portFile) {" ^
  "      try { $p = [int](Get-Content $portFile -Raw).Trim(); if ($p -gt 0) { $port = $p } } catch {};" ^
  "      try { $r = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $port + '/api/status') -TimeoutSec 1; if ($r.Content -match 'narcissu-modern') { $alive = $true; break } } catch {}" ^
  "    }" ^
  "  }" ^
  "};" ^
  "$url = 'http://127.0.0.1:' + $port;" ^
  "$edge1 = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe';" ^
  "$edge2 = Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe';" ^
  "$chr1 = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe';" ^
  "$chr2 = Join-Path $env:LocalAppData 'Google\Chrome\Application\chrome.exe';" ^
  "$browser = @($edge1, $edge2, $chr1, $chr2) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1;" ^
  "if ($browser) { Start-Process -FilePath $browser -ArgumentList ('--app=' + $url), '--window-size=1280,820' } else { Start-Process $url }"
exit /b 0
