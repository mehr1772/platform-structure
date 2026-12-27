$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$CleanupDir = if ($env:PS_TEMP_CLEANUP) { $env:PS_TEMP_CLEANUP } else { "" }

# 1. Start local backend_worker if Node.js is available
$ServerProc = $null
if (Get-Command node -ErrorAction SilentlyContinue) {
    $ServerScript = Join-Path $Root "backend_worker\src\local_server.js"
    if (Test-Path $ServerScript) {
        $ServerProc = Start-Process -FilePath "node" -ArgumentList "`"$ServerScript`"" -WindowStyle Hidden -PassThru
        Start-Sleep -Milliseconds 700
    }
}

# 2. Install Python dependencies silently if needed
$ReqFile = Join-Path $Root "desktop_client\requirements.txt"
python -m pip install -q -r $ReqFile

# 3. Run desktop_client (windowless with pythonw if available, wait until Alt+M)
$PyExe = if (Get-Command pythonw -ErrorAction SilentlyContinue) { "pythonw" } else { "python" }
$AppScript = Join-Path $Root "desktop_client\app.py"
$ArgsList = @("`"$AppScript`"")
if ($CleanupDir) {
    $ArgsList += @("--cleanup-dir", "`"$CleanupDir`"")
}

$AppProc = Start-Process -FilePath $PyExe -ArgumentList $ArgsList -Wait -PassThru

# 4. Stop background server on exit (Alt+M)
if ($ServerProc -and -not $ServerProc.HasExited) {
    Stop-Process -Id $ServerProc.Id -Force -ErrorAction SilentlyContinue
}
