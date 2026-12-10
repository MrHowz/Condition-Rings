Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot '../public/badges/v2'
$destination = Join-Path $PSScriptRoot '../public/badges/framed'
$conditionsPath = [Uri]::new((Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../src/conditions.js')).Path).AbsoluteUri
$colorsJson = node --input-type=module -e 'const { conditions } = await import(process.argv[1]); console.log(JSON.stringify(Object.fromEntries(conditions.map(({ id, color }) => [id, color]))));' $conditionsPath
if ($LASTEXITCODE -ne 0) { throw 'Could not read the condition colors.' }
$colors = $colorsJson | ConvertFrom-Json -AsHashtable
New-Item -ItemType Directory -Path $destination -Force | Out-Null

foreach ($file in Get-ChildItem -LiteralPath $source -Filter '*.png' -File) {
    $id = $file.BaseName -replace '^exhaustion-[1-6]$', 'exhaustion'
    $color = $colors[$id]
    if (!$color) { throw "Missing border color for $($file.Name)." }

    $icon = [Drawing.Image]::FromFile($file.FullName)
    $badge = [Drawing.Bitmap]::new(150, 150)
    $graphics = [Drawing.Graphics]::FromImage($badge)
    $background = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(22, 27, 37))
    $border = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($color), 5)
    try {
        $graphics.SmoothingMode = 'AntiAlias'
        $graphics.InterpolationMode = 'HighQualityBicubic'
        $graphics.FillEllipse($background, 5, 5, 140, 140)
        $graphics.DrawEllipse($border, 5, 5, 140, 140)
        $graphics.DrawImage($icon, [Drawing.Rectangle]::new(28, 28, 94, 94))
        $badge.Save((Join-Path $destination $file.Name), [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        foreach ($resource in $border, $background, $graphics, $badge, $icon) { $resource.Dispose() }
    }
}
