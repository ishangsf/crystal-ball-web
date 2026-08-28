param(
    [Parameter(Mandatory = $true)]
    [string]$InputBase64,
    [string]$CrystalBallRoot = 'C:\Program Files\Oracle\Crystal Ball'
)

$ErrorActionPreference = 'Stop'

function Convert-ToNullableNumber {
    param([double]$Value)

    # Predictor.Net uses a very large finite sentinel for an unavailable fit.
    if ([double]::IsNaN($Value) -or [double]::IsInfinity($Value) -or [math]::Abs($Value) -gt 1e300) {
        return $null
    }
    return $Value
}

function Get-PropertyValue {
    param(
        [object]$Object,
        [string]$Name
    )

    if ($null -eq $Object) {
        return $null
    }
    $property = $Object.GetType().GetProperty($Name)
    if ($null -eq $property) {
        return $null
    }
    return $property.GetValue($Object)
}

function Add-Method {
    param(
        [System.Collections.IList]$Methods,
        [Reflection.Assembly]$Assembly,
        [string]$TypeName,
        [object]$CustomArimaOrder
    )

    $type = $Assembly.GetType("Decisioneering.OCB.Predictor.$TypeName", $true)
    if ($TypeName -eq 'Algorithms.ARIMA.CustomArimaMethod') {
        if ($null -eq $CustomArimaOrder) {
            throw 'CustomArimaMethod requires customArimaOrder.'
        }
        $modelType = $Assembly.GetType('Decisioneering.OCB.Predictor.Algorithms.ARIMA.ARIMAModel', $true)
        $hasSeasonalOrder = $null -ne $CustomArimaOrder.seasonalP -or $null -ne $CustomArimaOrder.seasonalD -or $null -ne $CustomArimaOrder.seasonalQ
        if ($hasSeasonalOrder) {
            $model = [Activator]::CreateInstance(
                $modelType,
                [int]$CustomArimaOrder.p,
                [int]$CustomArimaOrder.d,
                [int]$CustomArimaOrder.q,
                [int]$CustomArimaOrder.seasonalP,
                [int]$CustomArimaOrder.seasonalD,
                [int]$CustomArimaOrder.seasonalQ
            )
            if ($null -ne $CustomArimaOrder.seasonLength) {
                $model.Seasonality = [int]$CustomArimaOrder.seasonLength
            }
        } else {
            $model = [Activator]::CreateInstance($modelType, [int]$CustomArimaOrder.p, [int]$CustomArimaOrder.d, [int]$CustomArimaOrder.q)
        }
        if ($null -ne $CustomArimaOrder.includeConstant -and [bool]$CustomArimaOrder.includeConstant -ne [bool]$model.IncludeConstant) {
            $setter = $modelType.GetProperty('IncludeConstant').GetSetMethod($true)
            if ($null -eq $setter) {
                throw 'ARIMAModel IncludeConstant is not configurable through the installed public API.'
            }
            $setter.Invoke($model, @([bool]$CustomArimaOrder.includeConstant)) | Out-Null
        }
        $Methods.Add([Activator]::CreateInstance($type, $model)) | Out-Null
        return
    }
    $Methods.Add([Activator]::CreateInstance($type)) | Out-Null
}

function Convert-Coefficients {
    param([object[]]$Coefficients)

    if ($null -eq $Coefficients) {
        return @()
    }
    return @($Coefficients | ForEach-Object {
        [ordered]@{
            coefficient = Convert-ToNullableNumber ([double]$_.Coefficient)
            standardError = Convert-ToNullableNumber ([double]$_.SECoeff)
            tStatistic = Convert-ToNullableNumber ([double]$_.TStatistic)
            pValue = Convert-ToNullableNumber ([double]$_.PValue)
        }
    })
}

function Convert-ForecastData {
    param(
        [object]$Result,
        [int]$Index,
        [object]$ForecastData,
        [object]$ConfidenceLevel
    )

    [ordered]@{
        period = $Index + 1
        value = Convert-ToNullableNumber ([double]$ForecastData.Value)
        originalValue = Convert-ToNullableNumber ([double]$ForecastData.OriginalValue)
        standardDeviation = Convert-ToNullableNumber ([double]$ForecastData.StdDev)
        lower = Convert-ToNullableNumber ([double]$Result.CalcLowerLimit($Index, $ConfidenceLevel))
        upper = Convert-ToNullableNumber ([double]$Result.CalcUpperLimit($Index, $ConfidenceLevel))
    }
}

$payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($InputBase64)) | ConvertFrom-Json
$values = @($payload.values | ForEach-Object { [double]$_ })
if ($values.Count -lt 3) {
    throw 'Predictor.Net requires at least three finite observations.'
}
if (@($values | Where-Object { [double]::IsNaN($_) -or [double]::IsInfinity($_) }).Count -gt 0) {
    throw 'Predictor.Net input contains a non-finite observation.'
}

$binRoot = Join-Path $CrystalBallRoot 'Bin'
$predictorPath = Join-Path $binRoot 'Predictor.Net.dll'
if (-not (Test-Path -LiteralPath $predictorPath)) {
    throw "Predictor.Net.dll not found: $predictorPath"
}

# Load dependencies in memory only; no workbook or private Oracle payload is opened.
Get-ChildItem -LiteralPath $binRoot -Filter '*.dll' -File | ForEach-Object {
    try {
        [Reflection.Assembly]::LoadFrom($_.FullName) | Out-Null
    } catch {
        # Predictor.Net may not require every Crystal Ball assembly.
    }
}
$predictorAssembly = [Reflection.Assembly]::LoadFrom($predictorPath)
$timeSeriesType = $predictorAssembly.GetType('Decisioneering.OCB.Predictor.TimeSeries', $true)
$engineType = $predictorAssembly.GetType('Decisioneering.OCB.Predictor.ForecastEngine', $true)
$variableType = $predictorAssembly.GetType('Decisioneering.OCB.Predictor.VariableType', $true)
$errorMeasureType = $predictorAssembly.GetType('Decisioneering.OCB.Predictor.ErrorMeasureType', $true)
$confidenceType = $predictorAssembly.GetType('Decisioneering.OCB.Predictor.ConfidenceLevelType', $true)
$arimaCriterionType = $predictorAssembly.GetType('Decisioneering.OCB.Predictor.Algorithms.ARIMA.ARIMAModelSelection', $true)

$series = [Activator]::CreateInstance($timeSeriesType)
$series.Name = [string]$payload.name
$series.Data = [double[]]$values
$series.VariableType = [Enum]::Parse($variableType, 'DEPENDENT_VARIABLE')
$series.Forecast = $true

$engine = [Activator]::CreateInstance($engineType)
$historicalData = $engine.HistoricalData
$historicalData.TimeSeriesData.Add($series)
$historicalData.Length = $values.Count
$historicalData.EffectiveLength = $values.Count
$historicalData.NumOfDependents = 1

$settings = $engine.ForecastSettings
$settings.ForecastPeriod = [int]$payload.horizon
$settings.ErrorMeasure = [Enum]::Parse($errorMeasureType, [string]$payload.errorMeasure)
$settings.ARIMAOptions.ModelSelectionCriterion = [Enum]::Parse($arimaCriterionType, [string]$payload.arimaSelectionCriterion)

foreach ($methodName in @($payload.methodSet)) {
    Add-Method -Methods $settings.Methods -Assembly $predictorAssembly -TypeName ([string]$methodName) -CustomArimaOrder $payload.customArimaOrder
}

$engine.Validate()
$engine.ValidateMethods()
$engine.CalcFit()
$engine.CalcForecasts()

$bestMethodType = $series.Results.BestMethodType
$bestMethod = $series.Results.BestMethod
$result = $bestMethod.Result
if ($null -eq $result) {
    $result = $series.Results.GetResult($bestMethodType)
}
if ($null -eq $result) {
    throw "Predictor.Net returned no result for best method $bestMethodType"
}

$confidenceLevel = [Enum]::Parse($confidenceType, [string]$payload.confidenceLevel)
$forecasts = @()
for ($index = 0; $index -lt $result.Forecasts.Count; $index++) {
    $forecasts += Convert-ForecastData -Result $result -Index $index -ForecastData $result.Forecasts[$index] -ConfidenceLevel $confidenceLevel
}

$arimaModel = Get-PropertyValue -Object $bestMethod -Name 'ARIMAModel'
$model = if ($null -ne $arimaModel) {
    [ordered]@{
        nonSeasonalAROrder = $arimaModel.NonSeasonalAROrder
        nonSeasonalDifference = $arimaModel.NonSeasonalDifference
        nonSeasonalMAOrder = $arimaModel.NonSeasonalMAOrder
        seasonalAROrder = $arimaModel.SeasonalAROrder
        seasonalDifference = $arimaModel.SeasonalDifference
        seasonalMAOrder = $arimaModel.SeasonalMAOrder
        seasonality = $arimaModel.Seasonality
        includeConstant = $arimaModel.IncludeConstant
        constant = if ($null -ne $arimaModel.Constant) { [ordered]@{ coefficient = Convert-ToNullableNumber ([double]$arimaModel.Constant.Coefficient); standardError = Convert-ToNullableNumber ([double]$arimaModel.Constant.SECoeff); tStatistic = Convert-ToNullableNumber ([double]$arimaModel.Constant.TStatistic); pValue = Convert-ToNullableNumber ([double]$arimaModel.Constant.PValue) } } else { $null }
        nonSeasonalARCoefficients = Convert-Coefficients $arimaModel.NonSeasonalARCoefficients
        nonSeasonalMACoefficients = Convert-Coefficients $arimaModel.NonSeasonalMACoefficients
        seasonalARCoefficients = Convert-Coefficients $arimaModel.SeasonalARCoefficients
        seasonalMACoefficients = Convert-Coefficients $arimaModel.SeasonalMACoefficients
        advancedProperties = if ($null -ne $arimaModel.AdvancedProperties) {
            [ordered]@{
                logLikelihood = Convert-ToNullableNumber ([double]$arimaModel.AdvancedProperties.LogLikelihood)
                sigmaSquared = Convert-ToNullableNumber ([double]$arimaModel.AdvancedProperties.SigmaSquared)
                unconditionalSumSquared = Convert-ToNullableNumber ([double]$arimaModel.AdvancedProperties.UnconditionalSumSquared)
                coefficientVariances = @($arimaModel.AdvancedProperties.CoeffVariances | ForEach-Object { Convert-ToNullableNumber ([double]$_) })
                isValidModel = [bool]$arimaModel.AdvancedProperties.IsValidModel
            }
        } else { $null }
    }
} else {
    $null
}

$output = [ordered]@{
    schemaVersion = '1.0.0'
    evidenceType = 'predictor-net-public-api-memory-run'
    status = 'captured'
    source = [ordered]@{
        product = 'Oracle Crystal Ball Predictor.Net'
        assemblyPath = [IO.Path]::GetFullPath($predictorPath)
        assemblyVersion = $predictorAssembly.GetName().Version.ToString()
        workbookOpened = $false
        workbookWritten = $false
        macrosExecuted = $false
        externalLinksUpdated = $false
        privatePayloadRead = $false
        privatePayloadInterpreted = $false
    }
    configuration = [ordered]@{
        seriesName = [string]$payload.name
        observations = $values.Count
        horizon = [int]$payload.horizon
        methodSet = @($payload.methodSet)
        errorMeasure = [string]$payload.errorMeasure
        arimaSelectionCriterion = [string]$payload.arimaSelectionCriterion
        confidenceLevel = [string]$payload.confidenceLevel
        bestMethodType = [string]$bestMethodType
        bestMethod = [string]$bestMethod
        modelTryCount = Get-PropertyValue -Object $bestMethod -Name 'ModelTryCount'
        arimaModel = $model
    }
    result = [ordered]@{
        fittedValues = @($result.FittedSeries | ForEach-Object { Convert-ToNullableNumber ([double]$_) })
        residuals = @($result.Residuals | ForEach-Object { Convert-ToNullableNumber ([double]$_) })
        metrics = [ordered]@{
            mad = Convert-ToNullableNumber ([double]$result.MAD)
            mape = Convert-ToNullableNumber ([double]$result.MAPE)
            rmse = Convert-ToNullableNumber ([double]$result.RMSE)
            aic = Convert-ToNullableNumber ([double]$result.AIC)
            aicc = Convert-ToNullableNumber ([double]$result.AICc)
            bic = Convert-ToNullableNumber ([double]$result.BIC)
        }
        forecasts = $forecasts
    }
}

$output | ConvertTo-Json -Depth 30 -Compress
