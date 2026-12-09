Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$destination = Join-Path $PSScriptRoot '../public/badges'
New-Item -ItemType Directory -Path $destination -Force | Out-Null

# A 24 by 24 drawing grid. Each path represents a single continuous stroke.
$icons = [ordered]@{
    ring          = @('#98e4e1', '6,12 7,8 10,6 14,6 17,8 18,12 17,16 14,18 10,18 7,16 6,12', '10,12 12,10 14,12 12,14 10,12')
    blinded       = @('#8ebcf8', '5,12 8,9 12,8 16,9 19,12 16,15 12,16 8,15 5,12', '6,6 18,18')
    charmed       = @('#f6a3ba', '12,17 6,11 6,8 8,7 10,7 12,9 14,7 16,7 18,8 18,11 12,17')
    deafened      = @('#b6bff2', '8,11 8,8 10,6 14,6 16,8 16,11 14,13 13,16 11,18 9,17', '6,6 18,18')
    exhaustion    = @('#ffb66d', '13,5 7,13 11,13 10,19 17,10 13,10 13,5')
    frightened    = @('#e3a6f3', '6,16 6,10 8,7 12,5 16,7 18,10 18,17 15,15 12,18 9,15 6,17', '10,10 10,11', '14,10 14,11')
    grappled      = @('#f8bf82', '6,10 6,8 8,6 10,6 13,9 13,11 11,13 9,13 6,10', '11,15 11,13 13,11 15,11 18,14 18,16 16,18 14,18 11,15')
    incapacitated = @('#ff9f91', '7,7 17,7 17,17 7,17 7,7', '10,12 14,12')
    invisible     = @('#8eddec', '5,11 7,8 9,7', '11,7 13,7', '15,7 17,8 19,11', '19,13 17,16 15,17', '13,17 11,17', '9,17 7,16 5,13')
    paralyzed     = @('#f2a3b6', '10,6 14,6 14,9 10,9 10,6', '6,11 18,11', '10,11 10,15 8,18', '14,11 14,15 16,18')
    petrified     = @('#b5c4cf', '6,17 7,11 10,6 15,7 18,12 18,17 6,17', '10,6 12,11 15,13 12,17')
    poisoned      = @('#aee3a2', '12,5 8,11 7,14 8,17 12,19 16,17 17,14 16,11 12,5', '10,14 11,16 13,16')
    prone         = @('#f5ca88', '5,17 19,17', '7,13 10,13 13,13 17,10', '8,9 8,10')
    restrained    = @('#f2b292', '7,9 17,9 17,18 7,18 7,9', '9,9 9,7 10,5 14,5 15,7 15,9', '12,12 12,15')
    stunned       = @('#f5df8c', '12,5 13,10 18,12 13,13 12,18 10,13 6,12 10,10 12,5', '7,7 7,8', '17,7 17,8')
    unconscious   = @('#c0b6ff', '7,7 14,7 7,14 14,14', '14,15 18,15 14,19 18,19')
    concentration = @('#88e9d4', '7,12 12,7 17,12 12,17 7,12', '12,5 12,6', '12,18 12,19', '5,12 6,12', '18,12 19,12', '11,12 13,12')
}

function Save-Badge($id, $definition, $level) {
    $bitmap = [Drawing.Bitmap]::new(96, 96)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $accent = [Drawing.ColorTranslator]::FromHtml($definition[0])
    $pen = [Drawing.Pen]::new($accent, 1.35)
    $border = [Drawing.Pen]::new($accent, 1.05)
    $ink = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(255, 19, 27, 41))
    $fill = [Drawing.SolidBrush]::new($accent)
    $font = [Drawing.Font]::new('Arial', 6.4, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $format = [Drawing.StringFormat]::new()
    try {
        $graphics.SmoothingMode = 'AntiAlias'
        $graphics.TextRenderingHint = 'AntiAliasGridFit'
        $graphics.ScaleTransform(4, 4)
        $graphics.FillEllipse($ink, 1.25, 1.25, 21.5, 21.5)
        $graphics.DrawEllipse($border, 1.8, 1.8, 20.4, 20.4)
        $pen.StartCap = 'Round'
        $pen.EndCap = 'Round'
        $pen.LineJoin = 'Round'
        if ($level) {
            $graphics.TranslateTransform(-0.3, -0.2)
            $graphics.ScaleTransform(0.86, 0.86)
        }
        foreach ($path in $definition[1..($definition.Length - 1)]) {
            [Drawing.PointF[]] $points = foreach ($pair in $path.Split(' ')) {
                $coordinates = $pair.Split(',')
                [Drawing.PointF]::new([float]$coordinates[0], [float]$coordinates[1])
            }
            $graphics.DrawLines($pen, $points)
        }
        if ($level) {
            $graphics.ResetTransform()
            $graphics.ScaleTransform(4, 4)
            $graphics.FillEllipse($fill, 12.75, 12.75, 9, 9)
            $format.Alignment = 'Center'
            $format.LineAlignment = 'Center'
            $rectangle = [Drawing.RectangleF]::new(12.75, 12.45, 9, 9)
            $graphics.DrawString([string]$level, $font, $ink, $rectangle, $format)
        }
        $bitmap.Save([IO.Path]::GetFullPath((Join-Path $destination "$id.png")), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        foreach ($resource in $format, $font, $fill, $ink, $border, $pen, $graphics, $bitmap) { $resource.Dispose() }
    }
}

foreach ($id in $icons.Keys) { Save-Badge $id $icons[$id] 0 }
foreach ($level in 1..6) { Save-Badge "exhaustion-$level" $icons.exhaustion $level }
