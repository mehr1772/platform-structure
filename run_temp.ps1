$ErrorActionPreference = "Continue"

function Show-ErrorPopup($Message) {
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
        [System.Windows.Forms.MessageBox]::Show($Message, "Platform Client", "OK", "Error") | Out-Null
    } catch {
        Write-Error $Message
    }
}

function Find-RealPython {
    $candidates = @()

    foreach ($cmd in (Get-Command python -All -ErrorAction SilentlyContinue)) {
        if ($cmd.Source -and $cmd.Source -notmatch "WindowsApps") {
            $candidates += $cmd.Source
        }
    }

    $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        $resolved = & $pyLauncher.Source -3 -c "import sys; print(sys.executable)" 2>$null
        if ($LASTEXITCODE -eq 0 -and $resolved) {
            $candidates += $resolved.Trim()
        }
    }

    $searchGlobs = @(
        "$env:LOCALAPPDATA\Programs\Python\Python*\python.exe",
        "C:\Python*\python.exe",
        "$env:ProgramFiles\Python*\python.exe"
    )
    foreach ($glob in $searchGlobs) {
        Get-ChildItem -Path $glob -ErrorAction SilentlyContinue | ForEach-Object {
            $candidates += $_.FullName
        }
    }

    foreach ($exe in ($candidates | Select-Object -Unique)) {
        if (Test-Path $exe) {
            $ver = (& $exe -c "import sys; print(sys.version_info[0])" 2>$null | Out-String).Trim()
            if ($LASTEXITCODE -eq 0 -and $ver -eq "3") {
                return $exe
            }
        }
    }
    return $null
}

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$CleanupDir = if ($env:PS_TEMP_CLEANUP) { $env:PS_TEMP_CLEANUP } else { "" }

if (-not $env:BACKEND_BASE_URL) {
    $env:BACKEND_BASE_URL = "https://platform-backend.mehr1772.workers.dev"
}

$PyExe = Find-RealPython
if (-not $PyExe) {
    Show-ErrorPopup "Kompyuterda Python 3 topilmadi.`nIltimos python.org saytidan Python 3 o'rnating ('Add Python to PATH' ni belgilab)."
    exit 1
}

# 1. Start local backend_worker only if BACKEND_BASE_URL points to localhost/127.0.0.1
$ServerProc = $null
if ($env:BACKEND_BASE_URL -match "127\.0\.0\.1|localhost") {
    if (Get-Command node -ErrorAction SilentlyContinue) {
        $ServerScript = Join-Path $Root "backend_worker\src\local_server.js"
        if (Test-Path $ServerScript) {
            $ServerProc = Start-Process -FilePath "node" -ArgumentList "`"$ServerScript`"" -WindowStyle Hidden -PassThru
            Start-Sleep -Milliseconds 700
        }
    }
}

# 2. Check / install Python dependencies without failing on pip stderr warnings
$ReqFile = Join-Path $Root "desktop_client\requirements.txt"
& $PyExe -c "import mss, PIL, pynput, requests" 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    & $PyExe -m pip install --disable-pip-version-check -q -r $ReqFile 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        & $PyExe -m pip install --disable-pip-version-check --user -q -r $ReqFile 2>$null | Out-Null
    }
    & $PyExe -c "import mss, PIL, pynput, requests" 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Show-ErrorPopup "Python kutubxonalarini (mss, pillow, pynput, requests) o'rnatib bo'lmadi."
        exit 1
    }
}

# 3. Run desktop_client hidden with pythonw.exe if present
$PyDir = Split-Path -Parent $PyExe
$PyW = Join-Path $PyDir "pythonw.exe"
$LaunchExe = if (Test-Path $PyW) { $PyW } else { $PyExe }

$AppScript = Join-Path $Root "desktop_client\app.py"
$ErrLog = Join-Path $env:TEMP "ps_client_error.log"
if (Test-Path $ErrLog) { Remove-Item $ErrLog -Force -ErrorAction SilentlyContinue }

$ArgsList = @("`"$AppScript`"")
if ($CleanupDir) {
    $ArgsList += @("--cleanup-dir", "`"$CleanupDir`"")
}

$AppProc = Start-Process -FilePath $LaunchExe -ArgumentList $ArgsList -WindowStyle Hidden -Wait -PassThru

if ($AppProc.ExitCode -ne 0 -and (Test-Path $ErrLog)) {
    $errText = Get-Content $ErrLog -Raw -ErrorAction SilentlyContinue
    Remove-Item $ErrLog -Force -ErrorAction SilentlyContinue
    if ($errText) {
        Show-ErrorPopup ("Dastur xatolik bilan to'xtadi:`n" + $errText.Substring(0, [Math]::Min(600, $errText.Length)))
    }
}

# 4. Stop background server on exit (Alt+M)
if ($ServerProc -and -not $ServerProc.HasExited) {
    Stop-Process -Id $ServerProc.Id -Force -ErrorAction SilentlyContinue
}
