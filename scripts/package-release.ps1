[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$releaseRoot = Split-Path -Parent $PSScriptRoot
$metadata = Get-Content -LiteralPath (Join-Path $releaseRoot 'chrome\golden-gate\content\release.js') -Raw
if ($metadata -notmatch 'version:\s*"(\d+\.\d+\.\d+)"') { throw 'Release version is missing.' }
$releaseVersion = $Matches[1]
$releaseDist = Join-Path $releaseRoot 'dist'
$setup = Join-Path $releaseDist 'Safari-Golden-Gate-Setup.exe'
if (!(Test-Path -LiteralPath $setup)) { throw 'Build and test the installer first.' }
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($setup).FileVersion -ne ($releaseVersion + '.0')) { throw 'Installer version does not match the theme.' }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
# Confirm that the shipped EXE contains the exact current runtime sources.
$assembly = [Reflection.Assembly]::LoadFile($setup)
$embedded = $assembly.GetManifestResourceStream('GoldenGate.Payload.zip')
$payload = [IO.Compression.ZipArchive]::new($embedded,[IO.Compression.ZipArchiveMode]::Read)
$sourceEntries = @(Get-ChildItem -LiteralPath (Join-Path $releaseRoot 'chrome') -File -Recurse | ForEach-Object { $_.FullName.Substring($releaseRoot.Length+1).Replace('\','/') })
$sourceEntries += @('configuration/user.js','configuration/firefox.cfg','configuration/autoconfig.js')
$sha = [Security.Cryptography.SHA256]::Create()
try {
    foreach ($name in $sourceEntries) {
        $entry = $payload.GetEntry($name)
        if (!$entry) { throw "Installer payload is missing $name" }
        $input = $entry.Open(); $source = [IO.File]::OpenRead((Join-Path $releaseRoot $name))
        try {
            $actual = [Convert]::ToBase64String($sha.ComputeHash($input))
            $expected = [Convert]::ToBase64String($sha.ComputeHash($source))
            if ($actual -ne $expected) { throw "Rebuild installer: source changed: $name" }
        } finally { $input.Dispose(); $source.Dispose() }
    }
} finally { $sha.Dispose(); $payload.Dispose(); $embedded.Dispose() }
$zipPath = Join-Path $releaseDist ('Safari-Golden-Gate-v' + $releaseVersion + '-chrome.zip')
if (Test-Path -LiteralPath $zipPath) { throw 'Release ZIP already exists; preserve it or move it before packaging again.' }
$archive = [IO.Compression.ZipFile]::Open($zipPath,[IO.Compression.ZipArchiveMode]::Create)
try {
    $files = @(Get-ChildItem -LiteralPath (Join-Path $releaseRoot 'chrome') -File -Recurse)
    $files += Get-ChildItem -LiteralPath (Join-Path $releaseRoot 'configuration') -File
    foreach ($file in ($files | Sort-Object FullName)) {
        $name = $file.FullName.Substring($releaseRoot.Length+1).Replace('\','/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$name,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
    foreach ($pair in @(@('LICENSE','LICENSE'),@('installer\MANUAL-INSTALL.md','INSTALL.md'))) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $releaseRoot $pair[0]),$pair[1],[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally { $archive.Dispose() }
$checksums = @($setup,$zipPath) | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($_) }
$checksumPath = Join-Path $releaseDist 'SHA256SUMS.txt'
if (Test-Path -LiteralPath $checksumPath) { throw 'Checksum manifest already exists; preserve the previous manifest first.' }
[IO.File]::WriteAllLines($checksumPath,$checksums,[Text.UTF8Encoding]::new($false))
Write-Output 'PASS: installer payload matches source; manual ZIP contains runtime files only.'
Get-Item -LiteralPath $setup,$zipPath,$checksumPath | Select-Object Name,Length
