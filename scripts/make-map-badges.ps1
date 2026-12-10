Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot '../public/badges/v2'
$destination = Join-Path $PSScriptRoot '../public/badges/framed'
$badgePixels = 384
$center = $badgePixels / 2.0
$artRadius = $badgePixels * 70.0 / 150 * 0.92
New-Item -ItemType Directory -Path $destination -Force | Out-Null

function Get-IconPlacement([Drawing.Bitmap]$icon) {
    $left = $icon.Width
    $top = $icon.Height
    $right = -1
    $bottom = -1
    $mass = 0.0
    $sumX = 0.0
    $sumY = 0.0
    $rows = [Collections.Generic.List[Drawing.Rectangle]]::new()
    for ($y = 0; $y -lt $icon.Height; $y++) {
        $rowLeft = $icon.Width
        $rowRight = -1
        for ($x = 0; $x -lt $icon.Width; $x++) {
            $alpha = $icon.GetPixel($x, $y).A
            if ($alpha -lt 16) { continue }
            $rowLeft = [Math]::Min($rowLeft, $x)
            $rowRight = $x
            $mass += $alpha
            $sumX += ($x + 0.5) * $alpha
            $sumY += ($y + 0.5) * $alpha
        }
        if ($rowRight -lt 0) { continue }
        $rows.Add([Drawing.Rectangle]::FromLTRB($rowLeft, $y, $rowRight + 1, $y + 1))
        $left = [Math]::Min($left, $rowLeft)
        $top = [Math]::Min($top, $y)
        $right = [Math]::Max($right, $rowRight + 1)
        $bottom = $y + 1
    }
    if ($mass -eq 0) { throw 'The icon has no visible pixels.' }

    # Bias the bounds center slightly toward the visual mass of asymmetric artwork.
    $artX = 0.75 * (($left + $right) / 2.0) + 0.25 * ($sumX / $mass)
    $artY = 0.75 * (($top + $bottom) / 2.0) + 0.25 * ($sumY / $mass)

    # Keep the visible artwork within the same radius regardless of its shape.
    $extentSquared = 0.0
    foreach ($row in $rows) {
        $dx = [Math]::Max([Math]::Abs($row.Left - $artX), [Math]::Abs($row.Right - $artX))
        $dy = [Math]::Max([Math]::Abs($row.Top - $artY), [Math]::Abs($row.Bottom - $artY))
        $extentSquared = [Math]::Max($extentSquared, $dx * $dx + $dy * $dy)
    }
    $scale = $artRadius / [Math]::Sqrt($extentSquared)
    [Drawing.RectangleF]::new($center - $artX * $scale, $center - $artY * $scale, $icon.Width * $scale, $icon.Height * $scale)
}

foreach ($file in Get-ChildItem -LiteralPath $source -Filter '*.png' -File) {
    $icon = [Drawing.Bitmap]::new($file.FullName)
    $badge = [Drawing.Bitmap]::new($badgePixels, $badgePixels)
    $graphics = [Drawing.Graphics]::FromImage($badge)
    try {
        $placement = Get-IconPlacement $icon
        $graphics.PixelOffsetMode = 'HighQuality'
        $graphics.InterpolationMode = 'HighQualityBicubic'
        $graphics.DrawImage($icon, $placement)
        $badge.Save((Join-Path $destination $file.Name), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        foreach ($resource in $graphics, $badge, $icon) { $resource.Dispose() }
    }
}
