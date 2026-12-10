Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot '../public/badges/v2'
$destination = Join-Path $PSScriptRoot '../public/badges/framed'
New-Item -ItemType Directory -Path $destination -Force | Out-Null

function Get-IconBounds([Drawing.Bitmap]$icon) {
    $left = $icon.Width
    $top = $icon.Height
    $right = -1
    $bottom = -1
    for ($y = 0; $y -lt $icon.Height; $y++) {
        for ($x = 0; $x -lt $icon.Width; $x++) {
            if ($icon.GetPixel($x, $y).A -lt 32) { continue }
            $left = [Math]::Min($left, $x)
            $top = [Math]::Min($top, $y)
            $right = [Math]::Max($right, $x)
            $bottom = [Math]::Max($bottom, $y)
        }
    }
    if ($right -lt 0) { throw 'The icon has no visible pixels.' }
    [Drawing.Rectangle]::FromLTRB($left, $top, $right + 1, $bottom + 1)
}

foreach ($file in Get-ChildItem -LiteralPath $source -Filter '*.png' -File) {
    $icon = [Drawing.Bitmap]::new($file.FullName)
    $badge = [Drawing.Bitmap]::new(150, 150)
    $graphics = [Drawing.Graphics]::FromImage($badge)
    $background = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(22, 27, 37))
    try {
        $bounds = Get-IconBounds $icon
        $scale = 94.0 / [Math]::Max($bounds.Width, $bounds.Height)
        $width = $bounds.Width * $scale
        $height = $bounds.Height * $scale
        $placement = [Drawing.RectangleF]::new((150 - $width) / 2, (150 - $height) / 2, $width, $height)

        $graphics.SmoothingMode = 'AntiAlias'
        $graphics.InterpolationMode = 'HighQualityBicubic'
        $graphics.FillEllipse($background, 5, 5, 140, 140)
        $graphics.DrawImage($icon, $placement, [Drawing.RectangleF]$bounds, [Drawing.GraphicsUnit]::Pixel)
        $badge.Save((Join-Path $destination $file.Name), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        foreach ($resource in $background, $graphics, $badge, $icon) { $resource.Dispose() }
    }
}
