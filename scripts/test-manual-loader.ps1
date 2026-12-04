# Isolated transaction tests: only fake Firefox folders under a fresh temp root.
[CmdletBinding()]
param([string]$FirefoxExe = (Join-Path $env:ProgramFiles 'Mozilla Firefox\firefox.exe'))
$ErrorActionPreference = 'Stop'
$helper = Join-Path (Split-Path -Parent $PSScriptRoot) 'configuration\install-settings-windows.ps1'
$qaRoot = Join-Path ([IO.Path]::GetTempPath()) ('golden-gate-manual-loader-qa-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $qaRoot | Out-Null
$originalLocalAppData = $env:LOCALAPPDATA
$env:LOCALAPPDATA = Join-Path $qaRoot 'LocalAppData'
$global:GoldenGateLoaderQARunning = $false
# Never inspect or terminate the user's Firefox. Shadow process discovery only
# inside this test process; the shipped helper still uses real Get-Process.
function Get-Process { [CmdletBinding()] param([string]$Name) if ($global:GoldenGateLoaderQARunning) { [pscustomobject]@{ Name = $Name } } }
function New-Fixture {
    $folder = Join-Path $qaRoot ([Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path (Join-Path $folder 'defaults\pref') | Out-Null
    Copy-Item -LiteralPath $FirefoxExe -Destination (Join-Path $folder 'firefox.exe')
    return $folder
}
function Assert-Check([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Assert-Rejected([scriptblock]$Action) {
    $rejected = $false
    try { & $Action | Out-Null } catch { $rejected = $true }
    Assert-Check $rejected 'Expected helper to reject unsafe installation.'
}
try {
    $fresh = New-Fixture
    & $helper -FirefoxRoot $fresh | Out-Null
    Assert-Check ([IO.File]::ReadAllText((Join-Path $fresh 'firefox.cfg')).Contains('Safari Golden Gate')) 'Fresh loader is missing.'
    & $helper -FirefoxRoot $fresh | Out-Null
    $conflict = New-Fixture
    [IO.File]::WriteAllText((Join-Path $conflict 'defaults\pref\corporate.js'), 'pref("general.config.filename", "managed.cfg");')
    Assert-Rejected { & $helper -FirefoxRoot $conflict }
    Assert-Check (-not [IO.File]::Exists((Join-Path $conflict 'firefox.cfg'))) 'Foreign-loader conflict changed files.'
    $running = New-Fixture
    $global:GoldenGateLoaderQARunning = $true
    Assert-Rejected { & $helper -FirefoxRoot $running }
    $global:GoldenGateLoaderQARunning = $false
    Assert-Check (-not [IO.File]::Exists((Join-Path $running 'firefox.cfg'))) 'Running-browser guard changed files.'
    $failed = New-Fixture
    $locked = Join-Path $failed 'defaults\pref\autoconfig.js'
    [IO.File]::WriteAllText($locked, '// Safari Golden Gate previous loader')
    [IO.File]::SetAttributes($locked, [IO.FileAttributes]::ReadOnly)
    try { Assert-Rejected { & $helper -FirefoxRoot $failed } }
    finally { [IO.File]::SetAttributes($locked, [IO.FileAttributes]::Normal) }
    Assert-Check (-not [IO.File]::Exists((Join-Path $failed 'firefox.cfg'))) 'Rollback left a new controller installed.'
    Assert-Check ([IO.File]::ReadAllText($locked).Contains('previous loader')) 'Rollback lost the original loader.'
    Assert-Check (-not (Get-ChildItem -LiteralPath $failed -Recurse -File | Where-Object Name -Like '*.golden-gate-*')) 'Staging files leaked.'
    Write-Output 'PASS manual loader: fresh install, repeat install, foreign-loader conflict, running-browser guard and partial-failure rollback.'
} finally {
    $env:LOCALAPPDATA = $originalLocalAppData
    Remove-Variable -Name GoldenGateLoaderQARunning -Scope Global
    Write-Output "QA fixtures retained outside project: $qaRoot"
}
