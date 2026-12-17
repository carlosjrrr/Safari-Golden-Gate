[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$releaseRoot = Split-Path -Parent $PSScriptRoot
$metadata = Get-Content -LiteralPath (Join-Path $releaseRoot 'chrome\golden-gate\content\release.js') -Raw
if ($metadata -notmatch 'version:\s*"(\d+\.\d+\.\d+)"') { throw 'Release version is missing.' }
$releaseVersion = $Matches[1]
$releaseDist = Join-Path $releaseRoot 'dist'
$setup = Join-Path $releaseDist 'Safari-Golden-Gate-Setup.exe'
$zipPath = Join-Path $releaseDist ('Safari-Golden-Gate-v' + $releaseVersion + '-chrome.zip')
$checksumPath = Join-Path $releaseDist 'SHA256SUMS.txt'
if (Test-Path -LiteralPath $zipPath) { throw "Release ZIP already exists: $zipPath" }
# The checksum manifest describes the current build; regenerate it alongside
# the new version instead of requiring an automatic copy of the old manifest.
if (!(Test-Path -LiteralPath $setup)) { throw 'Build and test the installer first.' }
if ([Diagnostics.FileVersionInfo]::GetVersionInfo($setup).FileVersion -ne ($releaseVersion + '.0')) { throw 'Installer version does not match the theme.' }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Add-ReleaseFile($Archive, [string]$Source, [string]$Name) {
    $entry = $Archive.CreateEntry($Name, [IO.Compression.CompressionLevel]::Optimal)
    # Create-mode ZIP entries must receive timestamps before their first write.
    $entry.LastWriteTime = [DateTimeOffset]::new(2020,1,1,0,0,0,[TimeSpan]::Zero)
    $input = [IO.File]::OpenRead($Source); $output = $entry.Open()
    try { $input.CopyTo($output) } finally { $output.Dispose(); $input.Dispose() }
}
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
$pendingZip = Join-Path $releaseDist ('golden-gate-package-' + [Guid]::NewGuid().ToString('N') + '.pending')
try {
$archive = [IO.Compression.ZipFile]::Open($pendingZip,[IO.Compression.ZipArchiveMode]::Create)
try {
    $files = @(Get-ChildItem -LiteralPath (Join-Path $releaseRoot 'chrome') -File -Recurse)
    $files += Get-ChildItem -LiteralPath (Join-Path $releaseRoot 'configuration') -File
    foreach ($file in ($files | Sort-Object FullName)) {
        $name = $file.FullName.Substring($releaseRoot.Length+1).Replace('\','/')
        Add-ReleaseFile $archive $file.FullName $name
    }
    foreach ($pair in @(@('LICENSE','LICENSE'),@('installer\MANUAL-INSTALL.md','INSTALL.md'))) {
        Add-ReleaseFile $archive (Join-Path $releaseRoot $pair[0]) $pair[1]
    }
} finally { $archive.Dispose() }
Move-Item -LiteralPath $pendingZip -Destination $zipPath
} finally {
    if ([IO.File]::Exists($pendingZip)) { Remove-Item -LiteralPath $pendingZip }
}
$checksums = @($setup,$zipPath) | ForEach-Object { (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($_) }
[IO.File]::WriteAllLines($checksumPath,$checksums,[Text.UTF8Encoding]::new($false))
Write-Output 'PASS: installer payload matches source; manual ZIP contains runtime files only.'
Get-Item -LiteralPath $setup,$zipPath,$checksumPath | Select-Object Name,Length
