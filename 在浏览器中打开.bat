@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Narcissu 双语移植版 (浏览器模式)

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
  "Start-Process ('http://127.0.0.1:' + $port)"
exit /b 0
