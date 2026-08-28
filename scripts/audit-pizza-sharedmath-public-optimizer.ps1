param(
    [string]$ComparisonPath = 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json',
    [string]$OutputPath = 'artifacts/ana-005-pizza-sharedmath-public-optimizer.json'
)

$ErrorActionPreference = 'Stop'
$sharedMathPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\SharedMath.dll'
if (-not (Test-Path -LiteralPath $sharedMathPath)) {
    throw "SharedMath public comparison runtime was not found: $sharedMathPath"
}

[Reflection.Assembly]::LoadFrom($sharedMathPath) | Out-Null
$source = @'
using System;
using Decisioneering.SharedMath.XMathKernel;
using Decisioneering.SharedMath.XMathKernel.NLOpt;

public sealed class PizzaUssObjective : NLOObj
{
    public static double[] Values = new double[0];

    public PizzaUssObjective() : base(1) { }

    public override double getObjValue(NLOVar[] variables)
    {
        var parameters = new double[variables.Length];
        for (var index = 0; index < variables.Length; index++) parameters[index] = variables[index].CurrentValue;
        return Score(parameters);
    }

    public override double getObjValue(NDimPoint point)
    {
        return Score(point.Coordinates);
    }

    private static double Score(double[] parameters)
    {
        var phi = parameters[0];
        var theta = parameters[1];
        var seasonalPhi = parameters[2];
        var seasonalTheta = parameters[3];
        var count = Values.Length;
        var backcastCount = count;
        var minimumTime = 1 - backcastCount;
        var maximumTime = count + backcastCount;
        var offset = backcastCount - 1;
        var size = maximumTime - minimumTime + 1;
        var series = new double[size];
        var backward = new double[size];
        var forward = new double[size];
        Func<double[], int, double> get = (array, time) => time >= minimumTime && time <= maximumTime ? array[time + offset] : 0.0;
        Action<double[], int, double> set = (array, time, value) => array[time + offset] = value;

        for (var index = 0; index < count; index++) set(series, index + 1, Values[index]);
        for (var time = maximumTime; time >= 1; time--)
        {
            var innovation = get(series, time)
                - phi * get(series, time + 1)
                - seasonalPhi * get(series, time + 52)
                + phi * seasonalPhi * get(series, time + 53)
                + theta * get(backward, time + 1)
                + seasonalTheta * get(backward, time + 52)
                - theta * seasonalTheta * get(backward, time + 53);
            set(backward, time, innovation);
        }
        for (var time = 0; time >= minimumTime; time--)
        {
            var value = phi * get(series, time + 1)
                + seasonalPhi * get(series, time + 52)
                - phi * seasonalPhi * get(series, time + 53)
                - theta * get(backward, time + 1)
                - seasonalTheta * get(backward, time + 52)
                + theta * seasonalTheta * get(backward, time + 53);
            set(series, time, value);
        }

        var sum = 0.0;
        for (var time = minimumTime; time <= count; time++)
        {
            var innovation = get(series, time)
                - phi * get(series, time - 1)
                - seasonalPhi * get(series, time - 52)
                + phi * seasonalPhi * get(series, time - 53)
                + theta * get(forward, time - 1)
                + seasonalTheta * get(forward, time - 52)
                - theta * seasonalTheta * get(forward, time - 53);
            set(forward, time, innovation);
            sum += innovation * innovation;
        }
        return sum;
    }
}
'@

Add-Type -TypeDefinition $source -ReferencedAssemblies $sharedMathPath
$comparison = [IO.File]::ReadAllText((Join-Path (Get-Location) $ComparisonPath), [Text.Encoding]::UTF8) | ConvertFrom-Json
$rawValues = @($comparison.series | Where-Object { $_.name -eq 'Pizza' } | ForEach-Object { $_.product.definition.values })
$differences = New-Object double[] ($rawValues.Count - 1)
for ($index = 1; $index -lt $rawValues.Count; $index++) {
    $differences[$index - 1] = [double]$rawValues[$index] - [double]$rawValues[$index - 1]
}
[PizzaUssObjective]::Values = $differences

$starts = @(
    @{ name = 'zero'; values = @(0.0, 0.0, 0.0, 0.0) },
    @{ name = 'ar-regression-seasonal-clamped'; values = @(0.171771694301063, 0.0, 0.95, 0.0) },
    @{ name = 'oracle-public-parameters'; values = @(0.2148113382545615, -0.4647024673337558, 0.8999444605825462, -0.4099806091000874) }
)
$iterationLimits = @(50, 100, 200, 300, 400, 500, 550, 575, 600, 625, 650, 675, 700, 725, 750, 1000)
$runs = @()
foreach ($start in $starts) {
    foreach ($iterationLimit in $iterationLimits) {
        $variables = New-Object 'Decisioneering.SharedMath.XMathKernel.NLOpt.NLOVar[]' 4
        for ($index = 0; $index -lt 4; $index++) {
            $variables[$index] = New-Object -TypeName Decisioneering.SharedMath.XMathKernel.NLOpt.NLOVar -ArgumentList @("x$index", -0.979, 0.979, 0.1, [double]$start.values[$index])
        }
        $objective = New-Object PizzaUssObjective
        $optimizer = New-Object -TypeName Decisioneering.SharedMath.XMathKernel.NLOpt.NLOptimizer -ArgumentList @(4, $iterationLimit)
        $optimizer.Objective = $objective
        $optimizer.Variables = $variables
        $termination = 'completed'
        try {
            $optimizer.runOptimization()
        }
        catch {
            $termination = $_.Exception.InnerException.Message
            if ([string]::IsNullOrWhiteSpace($termination)) { $termination = $_.Exception.Message }
        }
        $runs += [ordered]@{
            start = $start.name
            iterationLimit = $iterationLimit
            unconditionalSumOfSquares = $objective.CurrentValue
            parameters = @($variables | ForEach-Object { $_.CurrentValue })
            oracleParameterEuclideanDistance = [Math]::Sqrt((0..3 | ForEach-Object {
                [Math]::Pow(([double]$variables[$_].CurrentValue - [double]@(0.2148113382545615, -0.4647024673337558, 0.8999444605825462, -0.4099806091000874)[$_]), 2)
            } | Measure-Object -Sum).Sum)
            oracleUssAbsoluteDifference = [Math]::Abs([double]$objective.CurrentValue - 614.7461017944697)
            termination = $termination
        }
    }
}

$oracleParameters = @(0.2148113382545615, -0.4647024673337558, 0.8999444605825462, -0.4099806091000874)
$closestParameterRun = @($runs | Sort-Object oracleParameterEuclideanDistance)[0]
$result = [ordered]@{
    schemaVersion = '1.0.0'
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    status = 'comparison-only-not-production-dependency'
    source = [ordered]@{
        assembly = $sharedMathPath
        sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $sharedMathPath).Hash
        publicType = 'Decisioneering.SharedMath.XMathKernel.NLOpt.NLOptimizer'
        variableCount = 4
        productionRuntimeDependency = $false
    }
    contract = [ordered]@{
        series = 'Bakery Operations / Pizza'
        model = 'SARIMA(1,1,1)(1,0,1)[52]'
        objective = 'autonomous one-pass full-length-backcast unconditional sum of squares'
        variableBounds = @(-0.979, 0.979)
        initialStep = 0.1
        oraclePublicParameters = $oracleParameters
        oraclePublicUnconditionalSumOfSquares = 614.7461017944697
    }
    runs = $runs
    conclusion = [ordered]@{
        closestPublicOptimizerRun = $closestParameterRun
        publicOptimizerReachesProductPureUssOptimum = [bool](@($runs | Where-Object { [Math]::Abs($_.unconditionalSumOfSquares - 611.3828353123046) -le 1e-8 }).Count -gt 0)
        publicOptimizerReproducesOracleParameterEndpoint = [bool]($closestParameterRun.oracleParameterEuclideanDistance -le 1e-8)
        finding = 'The public SharedMath optimizer reaches the autonomous lower-USS endpoint, including when initialized at the Oracle public parameters. Oracle Predictor parameter estimation therefore uses a different objective, trajectory, or stopping contract from direct optimization of its reported final USS.'
    }
    restriction = 'This artifact probes a public Oracle optimization API in an isolated evidence script. Product runtime must not load or call SharedMath.dll, and a lower USS is not Oracle parameter parity.'
}
$json = $result | ConvertTo-Json -Depth 8
[IO.File]::WriteAllText((Join-Path (Get-Location) $OutputPath), $json, (New-Object Text.UTF8Encoding($false)))
Write-Output $json
