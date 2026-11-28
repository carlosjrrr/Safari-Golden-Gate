[CmdletBinding()]
param([switch]$SkipTests)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { throw 'The Windows .NET Framework C# compiler was not found.' }
$framework = Split-Path -Parent $compiler
$source = Join-Path $projectRoot 'installer\Installer.cs'
$manifest = Join-Path $projectRoot 'installer\app.manifest'
$dist = Join-Path $projectRoot 'dist'
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('golden-gate-build-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.Drawing
try {
    # Format conversion only: retain the approved artwork, embed a compact 256px
    # PNG and a multi-resolution Windows icon instead of the full design export.
    $logoSource = Join-Path $projectRoot 'assets\branding\safari-golden-gate-fox-v1.png'
    $logo = Join-Path $scratch 'logo.png'
    $icon = Join-Path $scratch 'app.ico'
    $artwork = [Drawing.Image]::FromFile($logoSource)
    $iconImages = @()
    try {
        foreach ($size in @(16,24,32,48,64,128,256)) {
            $bitmap = [Drawing.Bitmap]::new($size,$size,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
            $graphics = [Drawing.Graphics]::FromImage($bitmap)
            $stream = [IO.MemoryStream]::new()
            try {
                $graphics.CompositingMode = [Drawing.Drawing2D.CompositingMode]::SourceCopy
                $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                $graphics.DrawImage($artwork,[Drawing.Rectangle]::new(0,0,$size,$size))
                $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
                $iconImages += [PSCustomObject]@{ Size=$size; Bytes=$stream.ToArray() }
                if ($size -eq 256) { $bitmap.Save($logo,[Drawing.Imaging.ImageFormat]::Png) }
            } finally { $stream.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
        }
    } finally { $artwork.Dispose() }
    $iconStream = [IO.File]::Create($icon)
    $writer = [IO.BinaryWriter]::new($iconStream)
    try {
        $writer.Write([UInt16]0); $writer.Write([UInt16]1); $writer.Write([UInt16]$iconImages.Count)
        $offset = 6 + 16 * $iconImages.Count
        foreach ($part in $iconImages) {
            $dimension = if ($part.Size -eq 256) { 0 } else { $part.Size }
            $writer.Write([byte]$dimension); $writer.Write([byte]$dimension)
            $writer.Write([byte]0); $writer.Write([byte]0)
            $writer.Write([UInt16]1); $writer.Write([UInt16]32)
            $writer.Write([UInt32]$part.Bytes.Length); $writer.Write([UInt32]$offset)
            $offset += $part.Bytes.Length
        }
        foreach ($part in $iconImages) { $writer.Write([byte[]]$part.Bytes) }
    } finally { $writer.Dispose() }
    $payload = Join-Path $scratch 'payload.zip'
    $archive = [IO.Compression.ZipFile]::Open($payload, [IO.Compression.ZipArchiveMode]::Create)
    try {
        # Only runtime chrome, loader configuration and required license notices.
        # Optional profile-local SF Pro faces come from the supplied font pack.
        # No profiles, wallpapers, screenshots, SDKs or development data.
        $entries = @()
        Get-ChildItem -LiteralPath (Join-Path $projectRoot 'chrome') -Recurse -File | ForEach-Object {
            $entries += [PSCustomObject]@{ Source=$_.FullName; Name=$_.FullName.Substring($projectRoot.Length+1).Replace('\','/') }
        }
        foreach ($file in @('configuration/user.js','configuration/firefox.cfg','configuration/autoconfig.js','LICENSE')) {
            $entries += [PSCustomObject]@{ Source=(Join-Path $projectRoot $file); Name=$file }
        }
        $entries += [PSCustomObject]@{ Source=(Join-Path $projectRoot 'LICENSE'); Name='chrome/GoldenGate.LICENSE' }
        foreach ($face in @('Light','LightItalic','Semibold','SemiboldItalic','Bold','BoldItalic','Heavy','HeavyItalic')) {
            $name = 'SF-Pro-Text-' + $face + '.otf'
            $fontFile = Join-Path $projectRoot ('installer\fonts\' + $name)
            if (!(Test-Path -LiteralPath $fontFile)) { throw "Missing optional font: $name" }
            $entries += [PSCustomObject]@{ Source=$fontFile; Name=('optional-fonts/' + $name) }
        }
        $entries += [PSCustomObject]@{ Source=(Join-Path $projectRoot 'installer\fonts\SF-Pro-License.rtf'); Name='optional-fonts/SF-Pro-License.rtf' }
        foreach ($entry in ($entries | Sort-Object Name)) {
            $zipEntry = $archive.CreateEntry($entry.Name, [IO.Compression.CompressionLevel]::Optimal)
            $zipEntry.LastWriteTime = [DateTimeOffset]::new(2020,1,1,0,0,0,[TimeSpan]::Zero)
            $input = [IO.File]::OpenRead($entry.Source); $output = $zipEntry.Open()
            try { $input.CopyTo($output) } finally { $output.Dispose(); $input.Dispose() }
        }
    } finally { $archive.Dispose() }
    $refs = @('System.dll','System.Core.dll','System.Drawing.dll','System.Windows.Forms.dll','System.IO.Compression.dll') | ForEach-Object { '/reference:' + (Join-Path $framework $_) }
    $common = @('/nologo','/optimize+','/platform:anycpu','/utf8output','/codepage:65001',('/resource:'+$payload+',GoldenGate.Payload.zip'),('/resource:'+$logo+',GoldenGate.Logo.png'),('/resource:'+$icon+',GoldenGate.Icon.ico'),('/win32icon:'+$icon)) + $refs
    $pendingExe = Join-Path $scratch 'Safari-Golden-Gate-Setup.exe'
    & $compiler @common '/target:winexe' "/win32manifest:$manifest" "/out:$pendingExe" $source
    if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }
    if (!$SkipTests) {
        $testExe = Join-Path $scratch 'InstallerTests.exe'
        & $compiler @common '/target:exe' '/define:INSTALLER_TESTS' '/main:InstallerTests' "/win32manifest:$manifest" "/out:$testExe" $source (Join-Path $projectRoot 'installer\InstallerTests.cs')
        if ($LASTEXITCODE -ne 0) { throw 'Test compilation failed.' }
        $firefox = @((Join-Path $env:ProgramFiles 'Mozilla Firefox\firefox.exe'), (Join-Path ${env:ProgramFiles(x86)} 'Mozilla Firefox\firefox.exe')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
        if (!$firefox) { throw 'Install Firefox desktop locally to run sandbox installation tests, or explicitly use -SkipTests.' }
        & $testExe $firefox $scratch
        if ($LASTEXITCODE -ne 0) { throw 'Installer tests failed; no executable was published to dist.' }
    }
    New-Item -ItemType Directory -Path $dist -Force | Out-Null
    $destination = Join-Path $dist 'Safari-Golden-Gate-Setup.exe'
    # Preserve a prior build in the external build scratch area before replacement.
    if (Test-Path -LiteralPath $destination) { Copy-Item -LiteralPath $destination -Destination (Join-Path $scratch 'previous-setup.exe') }
    Copy-Item -LiteralPath $pendingExe -Destination $destination
    Write-Output "Executable: $destination"
    Write-Output ('Size: {0:N0} bytes' -f (Get-Item -LiteralPath $destination).Length)
    Write-Output ('SHA256: ' + (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash)
    Write-Output "Build/test files retained outside the project: $scratch"
} catch {
    Write-Output "Diagnostic files retained at: $scratch"
    throw
}
