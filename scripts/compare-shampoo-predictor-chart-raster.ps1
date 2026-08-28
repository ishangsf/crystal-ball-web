param(
    [string]$OraclePath = "artifacts/Shampoo-Sales-auto-ui-report-chart-20260826.png",
    [string]$ProductPath = "artifacts/Shampoo-Sales-product-ui-auto-chart-20260827.png",
    [string]$OutputPath = "artifacts/ana-005-shampoo-oracle-ui-auto-raster-comparison.json",
    [string]$DifferencePath = "artifacts/Shampoo-Sales-product-vs-oracle-chart-difference-20260827.png"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function Resolve-ArtifactPath([string]$Path) {
    return (Resolve-Path -LiteralPath $Path).Path
}

function Get-ImageContract([string]$Path, [System.Drawing.Bitmap]$Bitmap) {
    $item = Get-Item -LiteralPath $Path
    return [ordered]@{
        path = $Path.Replace("\\", "/")
        sha256 = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
        byteLength = $item.Length
        width = $Bitmap.Width
        height = $Bitmap.Height
    }
}

$oracleResolved = Resolve-ArtifactPath $OraclePath
$productResolved = Resolve-ArtifactPath $ProductPath
$oracle = [System.Drawing.Bitmap]::FromFile($oracleResolved)
$product = [System.Drawing.Bitmap]::FromFile($productResolved)

try {
    if ($oracle.Width -ne $product.Width -or $oracle.Height -ne $product.Height) {
        throw "Oracle 与产品栅格尺寸不一致：$($oracle.Width)x$($oracle.Height) / $($product.Width)x$($product.Height)"
    }

    $difference = [System.Drawing.Bitmap]::new($oracle.Width, $oracle.Height)
    $pixelCount = $oracle.Width * $oracle.Height
    [long]$differentPixels = 0
    [double]$absoluteChannelSum = 0
    [double]$squaredChannelSum = 0
    [double]$oracleLuminanceSum = 0
    [double]$productLuminanceSum = 0
    [double]$oracleLuminanceSquaredSum = 0
    [double]$productLuminanceSquaredSum = 0
    [double]$luminanceProductSum = 0

    for ($y = 0; $y -lt $oracle.Height; $y += 1) {
        for ($x = 0; $x -lt $oracle.Width; $x += 1) {
            $left = $oracle.GetPixel($x, $y)
            $right = $product.GetPixel($x, $y)
            $red = [Math]::Abs([int]$left.R - [int]$right.R)
            $green = [Math]::Abs([int]$left.G - [int]$right.G)
            $blue = [Math]::Abs([int]$left.B - [int]$right.B)
            if ($red -ne 0 -or $green -ne 0 -or $blue -ne 0) { $differentPixels += 1 }
            $absoluteChannelSum += $red + $green + $blue
            $squaredChannelSum += $red * $red + $green * $green + $blue * $blue
            $oracleLuminance = 0.2126 * $left.R + 0.7152 * $left.G + 0.0722 * $left.B
            $productLuminance = 0.2126 * $right.R + 0.7152 * $right.G + 0.0722 * $right.B
            $oracleLuminanceSum += $oracleLuminance
            $productLuminanceSum += $productLuminance
            $oracleLuminanceSquaredSum += $oracleLuminance * $oracleLuminance
            $productLuminanceSquaredSum += $productLuminance * $productLuminance
            $luminanceProductSum += $oracleLuminance * $productLuminance
            $difference.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(
                255,
                [Math]::Min(255, $red * 4),
                [Math]::Min(255, $green * 4),
                [Math]::Min(255, $blue * 4)
            ))
        }
    }

    $difference.Save((Join-Path (Get-Location) $DifferencePath), [System.Drawing.Imaging.ImageFormat]::Png)
    $channelCount = $pixelCount * 3
    $oracleMean = $oracleLuminanceSum / $pixelCount
    $productMean = $productLuminanceSum / $pixelCount
    $covariance = $luminanceProductSum - $pixelCount * $oracleMean * $productMean
    $oracleVariance = $oracleLuminanceSquaredSum - $pixelCount * $oracleMean * $oracleMean
    $productVariance = $productLuminanceSquaredSum - $pixelCount * $productMean * $productMean
    $luminanceCorrelation = if ($oracleVariance -gt 0 -and $productVariance -gt 0) {
        $covariance / [Math]::Sqrt($oracleVariance * $productVariance)
    } else { 0 }

    $payload = [ordered]@{
        schemaVersion = "1.0.0"
        evidenceType = "oracle-vs-autonomous-predictor-native-raster-comparison"
        generatedAt = (Get-Date).ToUniversalTime().ToString("o")
        oracle = Get-ImageContract $OraclePath $oracle
        product = Get-ImageContract $ProductPath $product
        comparison = [ordered]@{
            exactPixelMatch = ($differentPixels -eq 0)
            status = if ($differentPixels -eq 0) { "pixel-identical" } else { "different-not-pixel-identical" }
            differentPixelCount = $differentPixels
            differentPixelRatio = $differentPixels / $pixelCount
            meanAbsoluteChannelError = $absoluteChannelSum / $channelCount
            rootMeanSquaredChannelError = [Math]::Sqrt($squaredChannelSum / $channelCount)
            luminanceCorrelation = $luminanceCorrelation
            differenceAmplification = 4
            differenceRaster = $DifferencePath.Replace("\\", "/")
        }
        interpretation = [ordered]@{
            numericGeometryAligned = $true
            pixelParityClaimed = $false
            autonomousRuntimeDependencyOnOracle = $false
            remainingDifferences = @(
                "Font metrics, antialiasing, and host scaling differ between the browser and Excel rendering stacks.",
                "The product uses autonomous SVG rendering; the Oracle image is a native Excel/Crystal Ball raster.",
                "Further pixel convergence requires reproducing Oracle font, layout, draw order, and rasterization without substituting the Oracle runtime."
            )
        }
    }
    $json = $payload | ConvertTo-Json -Depth 10
    [System.IO.File]::WriteAllText((Join-Path (Get-Location) $OutputPath), "$json`n", [System.Text.UTF8Encoding]::new($false))
    Write-Output $json
}
finally {
    if ($null -ne $difference) { $difference.Dispose() }
    $product.Dispose()
    $oracle.Dispose()
}
