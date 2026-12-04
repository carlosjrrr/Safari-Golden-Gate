param(
    [string]$FirefoxRoot = "C:\Program Files\Mozilla Firefox"
)

$ErrorActionPreference = "Stop"
$resolvedRoot = [IO.Path]::GetFullPath($FirefoxRoot).TrimEnd('\')
function Assert-NoLoaderLinks([string]$Target) {
    $cursor = [IO.Path]::GetFullPath($Target)
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            if ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Links and junctions are not supported: $cursor"
            }
        }
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
}
function Write-LoaderAtomic([string]$Target, [byte[]]$Bytes) {
    Assert-NoLoaderLinks $Target
    $pending = $Target + '.golden-gate-' + [Guid]::NewGuid().ToString('N')
    try {
        [IO.File]::WriteAllBytes($pending, $Bytes)
        if ([IO.File]::Exists($Target)) { [IO.File]::Replace($pending, $Target, [System.Management.Automation.Language.NullString]::Value) }
        else { [IO.File]::Move($pending, $Target) }
    } finally {
        if ([IO.File]::Exists($pending)) { Remove-Item -LiteralPath $pending }
    }
}
$executable = Join-Path $resolvedRoot 'firefox.exe'
if (-not [IO.File]::Exists($executable) -or
    [Diagnostics.FileVersionInfo]::GetVersionInfo($executable).ProductName -notmatch 'Firefox' -or
    $resolvedRoot -match 'WindowsApps') {
    throw "Firefox not found in $resolvedRoot"
}
if (Get-Process -Name firefox -ErrorAction SilentlyContinue) { throw 'Close Firefox before installing the settings loader.' }
Assert-NoLoaderLinks $resolvedRoot
$bootstrapDestination = Join-Path $resolvedRoot "defaults\pref\autoconfig.js"
$controllerDestination = Join-Path $resolvedRoot "firefox.cfg"
if (-not [IO.Directory]::Exists((Split-Path -Parent $bootstrapDestination))) { throw 'Firefox defaults/pref folder is missing.' }
foreach ($existing in @($bootstrapDestination, $controllerDestination)) {
    Assert-NoLoaderLinks $existing
    if ([IO.Directory]::Exists($existing)) { throw "A directory occupies the loader path: $existing" }
    if ((Test-Path -LiteralPath $existing) -and
        -not (Select-String -LiteralPath $existing -SimpleMatch "Safari Golden Gate" -Quiet)) {
        throw "Existing third-party AutoConfig found: $existing. Merge it before installation."
    }
}
foreach ($js in Get-ChildItem -LiteralPath (Split-Path -Parent $bootstrapDestination) -Filter '*.js' -File) {
    $text = [IO.File]::ReadAllText($js.FullName)
    if ($text.Contains('general.config.filename') -and -not $text.Contains('Safari Golden Gate')) {
        throw "Existing third-party AutoConfig found: $($js.FullName). Merge it before installation."
    }
}
$backupRoot = Join-Path $env:LOCALAPPDATA ("SafariGoldenGate\backups\autoconfig-" + (Get-Date -Format "yyyyMMdd-HHmmss") + '-' + [Guid]::NewGuid().ToString('N'))
Assert-NoLoaderLinks $backupRoot
$targets = @($controllerDestination, $bootstrapDestination)
$names = @('firefox.cfg', 'autoconfig.js')
$before = [object[]]::new($targets.Count); $replacement = [object[]]::new($targets.Count)
for ($i = 0; $i -lt $targets.Count; $i++) {
    if ([IO.File]::Exists($targets[$i])) { $before[$i] = [IO.File]::ReadAllBytes($targets[$i]) }
    $replacement[$i] = [IO.File]::ReadAllBytes((Join-Path $PSScriptRoot $names[$i]))
}
New-Item -ItemType Directory -Path $backupRoot | Out-Null
for ($i = 0; $i -lt $targets.Count; $i++) {
    if ($null -ne $before[$i]) { [IO.File]::WriteAllBytes((Join-Path $backupRoot $names[$i]), $before[$i]) }
}
[IO.File]::WriteAllLines((Join-Path $backupRoot 'RESTORE.txt'), @(
    'Close Firefox before restoring these loader files. The loader is shared by all profiles.',
    "firefox.cfg -> $controllerDestination", "autoconfig.js -> $bootstrapDestination",
    'A missing backup file means the target did not exist before installation.'
))
$changed = [Collections.Generic.List[int]]::new()
try {
    if (Get-Process -Name firefox -ErrorAction SilentlyContinue) { throw 'Firefox was opened during setup. Close it and try again.' }
    for ($i = 0; $i -lt $targets.Count; $i++) {
        Write-LoaderAtomic $targets[$i] $replacement[$i]
        $changed.Add($i)
    }
} catch {
    $installError = $_
    try {
        for ($index = $changed.Count - 1; $index -ge 0; $index--) {
            $i = $changed[$index]
            if ($null -ne $before[$i]) { Write-LoaderAtomic $targets[$i] $before[$i] }
            elseif ([IO.File]::Exists($targets[$i])) { Remove-Item -LiteralPath $targets[$i] }
        }
    } catch { throw "Loader setup and rollback failed. Previous files: $backupRoot. $($_.Exception.Message)" }
    throw "Loader setup failed; changes were rolled back. Backup: $backupRoot. $($installError.Exception.Message)"
}
Write-Output "Safari Golden Gate settings loader installed. Backup: $backupRoot"
