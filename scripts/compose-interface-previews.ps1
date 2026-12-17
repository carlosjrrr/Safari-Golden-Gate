param(
    [Parameter(Mandatory = $true)][string]$ScreenshotDirectory
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$outputDirectory = Join-Path (Split-Path $PSScriptRoot -Parent) 'assets\readtest'
$pairs = @(
    @('imagens1-safari-focus.png', '1-safari-focus-escuro.png', 'interface-focus-safari-light-dark.png'),
    @('imagens2-horizon-lock-screen-perfil.png', '2-horizon-lockscreen-perfil-escuro.png', 'interface-horizon-lock-light-dark.png'),
    @('imagens3-cuprtino-lockscreen-total.png', '3-cupertino-lockscreentotal-escuro.png', 'interface-cupertino-lock-shortcuts-light-dark.png')
)
foreach ($pair in $pairs) {
    $light = [System.Drawing.Bitmap]::new((Join-Path $ScreenshotDirectory $pair[0]))
    $dark = [System.Drawing.Bitmap]::new((Join-Path $ScreenshotDirectory $pair[1]))
    $result = $null; $graphics = $null; $left = $null; $right = $null
    try {
        if ($light.Size -ne $dark.Size) { throw "Screenshots must have the same dimensions: $($pair[2])" }
        $split = [int][Math]::Floor($light.Width / 2)
        $format = [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
        $left = $light.Clone([System.Drawing.Rectangle]::new(0, 0, $split, $light.Height), $format)
        $right = $dark.Clone([System.Drawing.Rectangle]::new($split, 0, $dark.Width - $split, $dark.Height), $format)
        $result = [System.Drawing.Bitmap]::new($light.Width, $light.Height, $format)
        $graphics = [System.Drawing.Graphics]::FromImage($result)
        $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
        $graphics.DrawImageUnscaled($left, 0, 0)
        $graphics.DrawImageUnscaled($right, $split, 0)
        $result.Save((Join-Path $outputDirectory $pair[2]), [System.Drawing.Imaging.ImageFormat]::Png)
        Write-Output "Created $($pair[2]) ($($light.Width) x $($light.Height)); exact crop, no resizing."
    } finally {
        foreach ($resource in @($graphics, $left, $right, $result, $light, $dark)) {
            if ($null -ne $resource) { $resource.Dispose() }
        }
    }
}
