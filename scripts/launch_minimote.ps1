param(
    [switch]$Restart
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
$Url = "http://127.0.0.1:8000"

function Test-MiniMoteHealth {
    try {
        $res = Invoke-RestMethod -Uri "$Url/health" -TimeoutSec 2
        return ($res.status -eq "ok")
    } catch {
        return $false
    }
}

if ($Restart) {
    $conns = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
    if ($conns) {
        $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
            Write-Host "[MiniMote] Stopping existing server PID $_ on port 8000..."
            Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
        }
        Start-Sleep -Milliseconds 400
    }
}

if (-not (Test-MiniMoteHealth)) {
    if (-not (Test-Path $PythonExe)) {
        throw "Virtual environment not found at $PythonExe."
    }
    Write-Host "[MiniMote] Starting web app server at $Url ..."
    Start-Process -FilePath $PythonExe `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--app-dir", $BackendDir, "--host", "127.0.0.1", "--port", "8000" `
        -WorkingDirectory $BackendDir `
        -WindowStyle Minimized | Out-Null

    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        if (Test-MiniMoteHealth) {
            $ready = $true
            break
        }
        Start-Sleep -Milliseconds 300
    }
    if (-not $ready) {
        throw "MiniMote server did not start in time at $Url."
    }
}

Write-Host "[MiniMote] Opening browser -> $Url"
Start-Process $Url
