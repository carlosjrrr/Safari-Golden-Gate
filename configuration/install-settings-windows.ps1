param(
    [string]$FirefoxRoot = "C:\Program Files\Mozilla Firefox"
)

$ErrorActionPreference = "Stop"
$resolvedRoot = [IO.Path]::GetFullPath($FirefoxRoot).TrimEnd('\')
if (-not (Test-Path -LiteralPath (Join-Path $resolvedRoot "firefox.exe"))) {
    throw "Firefox not found in $resolvedRoot"
}
$bootstrapDestination = Join-Path $resolvedRoot "defaults\pref\autoconfig.js"
$controllerDestination = Join-Path $resolvedRoot "firefox.cfg"
foreach ($existing in @($bootstrapDestination, $controllerDestination)) {
    if ((Test-Path -LiteralPath $existing) -and
        -not (Select-String -LiteralPath $existing -SimpleMatch "Safari Golden Gate" -Quiet)) {
        throw "Existing third-party AutoConfig found: $existing. Merge it before installation."
    }
}
$backupRoot = Join-Path $env:LOCALAPPDATA ("SafariGoldenGate\backups\autoconfig-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
if (Test-Path -LiteralPath $bootstrapDestination) {
    Copy-Item -LiteralPath $bootstrapDestination -Destination (Join-Path $backupRoot "autoconfig.js")
}
if (Test-Path -LiteralPath $controllerDestination) {
    Copy-Item -LiteralPath $controllerDestination -Destination (Join-Path $backupRoot "firefox.cfg")
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "autoconfig.js") -Destination $bootstrapDestination -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "firefox.cfg") -Destination $controllerDestination -Force
Write-Output "Safari Golden Gate settings loader installed. Backup: $backupRoot"
