$ErrorActionPreference = "Continue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Show-ErrorPopup($Message) {
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
        [System.Windows.Forms.MessageBox]::Show($Message, "Platform Client", "OK", "Error") | Out-Null
    } catch {
        Write-Error $Message
    }
}

$TempDir = Join-Path $env:TEMP ("ps_" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$ZipFile = "$TempDir.zip"

try {
    Invoke-RestMethod -Uri "https://github.com/mehr1772/platform-structure/archive/refs/heads/main.zip" -OutFile $ZipFile
    Expand-Archive -Path $ZipFile -DestinationPath $TempDir -Force
    Remove-Item -Path $ZipFile -Force -ErrorAction SilentlyContinue

    $env:PS_TEMP_CLEANUP = $TempDir
    $Runner = Join-Path $TempDir "platform-structure-main\run_temp.ps1"
    if (-not (Test-Path $Runner)) {
        throw "Runner topilmadi: $Runner"
    }
    & $Runner
} catch {
    Show-ErrorPopup ("Ishga tushirishda xatolik:`n" + $_.Exception.Message)
} finally {
    if (Test-Path $ZipFile) { Remove-Item -Path $ZipFile -Force -ErrorAction SilentlyContinue }
    if (Test-Path $TempDir) { Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue }
}
