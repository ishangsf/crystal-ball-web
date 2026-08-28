param(
    [string]$CrystalBallRoot = 'C:\Program Files\Oracle\Crystal Ball',
    [string]$OutputPath = 'artifacts/crystal-ball-public-api-inspection.json',
    [string]$ObjectEvidencePath = 'artifacts/crystal-ball-object-query-cell-phone-v2.json'
)

$ErrorActionPreference = 'Stop'

function Get-AssemblyRecord {
    param([string]$Path)

    $resolvedPath = [IO.Path]::GetFullPath($Path)
    if (-not (Test-Path -LiteralPath $resolvedPath)) {
        return [ordered]@{ path = $resolvedPath; status = 'missing' }
    }

    $assembly = [Reflection.Assembly]::LoadFrom($resolvedPath)
    [ordered]@{
        path = $resolvedPath
        status = 'loaded'
        fullName = $assembly.FullName
        version = $assembly.GetName().Version.ToString()
    }
}

function Get-TypeSurface {
    param(
        [Reflection.Assembly]$Assembly,
        [string[]]$TypeNames
    )

    $result = [ordered]@{}
    foreach ($typeName in $TypeNames) {
        $type = $Assembly.GetType($typeName, $false)
        if ($null -eq $type) {
            $result[$typeName] = [ordered]@{ status = 'missing' }
            continue
        }

        $properties = @($type.GetProperties([Reflection.BindingFlags]'Public,Instance,Static') | ForEach-Object {
            [ordered]@{
                name = $_.Name
                type = $_.PropertyType.FullName
                canRead = $_.CanRead
                canWrite = $_.CanWrite
            }
        })
        $methods = @($type.GetMethods([Reflection.BindingFlags]'Public,Instance,Static,DeclaredOnly') |
            Where-Object { $_.Name -notmatch '^(get_|set_|add_|remove_)' } |
            ForEach-Object {
                [ordered]@{
                    name = $_.Name
                    returnType = $_.ReturnType.FullName
                    parameters = @($_.GetParameters() | ForEach-Object {
                        [ordered]@{ name = $_.Name; type = $_.ParameterType.FullName }
                    })
                }
            })

        $result[$typeName] = [ordered]@{
            status = 'available'
            properties = $properties
            methods = $methods
        }
    }
    $result
}

function Get-EnumSurface {
    param(
        [Reflection.Assembly]$Assembly,
        [string[]]$TypeNames
    )

    $result = [ordered]@{}
    foreach ($typeName in $TypeNames) {
        $type = $Assembly.GetType($typeName, $false)
        if ($null -eq $type -or -not $type.IsEnum) {
            $result[$typeName] = [ordered]@{ status = 'missing' }
            continue
        }
        $values = [ordered]@{}
        foreach ($value in [Enum]::GetValues($type)) {
            $values[$value.ToString()] = [Convert]::ToInt32($value)
        }
        $result[$typeName] = [ordered]@{ status = 'available'; values = $values }
    }
    $result
}

$binRoot = Join-Path $CrystalBallRoot 'Bin'
$cbComPath = Join-Path $binRoot 'CBCOMDevKit.dll'
$devKitPath = Join-Path $binRoot 'DevKit.dll'
$cbComRecord = Get-AssemblyRecord $cbComPath
$devKitRecord = Get-AssemblyRecord $devKitPath

$cbComAssembly = if ($cbComRecord.status -eq 'loaded') { [Reflection.Assembly]::LoadFrom($cbComRecord.path) } else { $null }
$devKitAssembly = if ($devKitRecord.status -eq 'loaded') { [Reflection.Assembly]::LoadFrom($devKitRecord.path) } else { $null }

$surfaces = [ordered]@{}
$enums = [ordered]@{}
if ($null -ne $cbComAssembly) {
    $surfaces.CBCOMDevKit = Get-TypeSurface -Assembly $cbComAssembly -TypeNames @(
        'Decisioneering.CB.CBCOMDevKit.Simulation.Assumption',
        'Decisioneering.CB.CBCOMDevKit.Simulation.Forecast',
        'Decisioneering.CB.CBCOMDevKit.Simulation.ForecastStatistics',
        'Decisioneering.CB.CBCOMDevKit.Simulation.SimRuntime',
        'Decisioneering.CB.CBCOMDevKit.Simulation.SimSetup',
        'Decisioneering.CB.CBCOMDevKit.Simulation.SimRunOptions'
    )
    $enums.CBCOMDevKit = Get-EnumSurface -Assembly $cbComAssembly -TypeNames @(
        'Decisioneering.CB.CBCOMDevKit.Simulation.DistributionTypes'
    )
}
if ($null -ne $devKitAssembly) {
    $surfaces.DevKit = Get-TypeSurface -Assembly $devKitAssembly -TypeNames @(
        'Decisioneering.CB.CBDevKit.CBDevKit'
    )
}

$assumptionSurface = $surfaces.CBCOMDevKit.'Decisioneering.CB.CBCOMDevKit.Simulation.Assumption'
$forecastStatisticsSurface = $surfaces.CBCOMDevKit.'Decisioneering.CB.CBCOMDevKit.Simulation.ForecastStatistics'
$simRunOptionsSurface = $surfaces.CBCOMDevKit.'Decisioneering.CB.CBCOMDevKit.Simulation.SimRunOptions'
$devKitSurface = $surfaces.DevKit.'Decisioneering.CB.CBDevKit.CBDevKit'

$assumptionPropertyNames = @($assumptionSurface.properties | ForEach-Object { $_.name })
$forecastStatisticPropertyNames = @($forecastStatisticsSurface.properties | ForEach-Object { $_.name })
$simRunOptionPropertyNames = @($simRunOptionsSurface.properties | ForEach-Object { $_.name })
$devKitMethodNames = @($devKitSurface.methods | ForEach-Object { $_.name })
$distributionTypes = $enums.CBCOMDevKit.'Decisioneering.CB.CBCOMDevKit.Simulation.DistributionTypes'
$distributionValues = $distributionTypes.values

$crossChecks = @()
$resolvedObjectEvidencePath = [IO.Path]::GetFullPath($ObjectEvidencePath)
if ((Test-Path -LiteralPath $resolvedObjectEvidencePath) -and $distributionTypes.status -eq 'available') {
    $objectEvidence = Get-Content -LiteralPath $resolvedObjectEvidencePath -Raw | ConvertFrom-Json
    $assumptions = $objectEvidence.assumptions
    $d11Code = $assumptions.'Model!D11'.'2'
    $d12Code = $assumptions.'Model!D12'.'2'
    $crossChecks = @(
        [ordered]@{
            reference = 'Model!D11'
            observedTypeCode = $d11Code
            expectedType = 'Normal'
            expectedTypeCode = $distributionValues.Normal
            status = if ([string]$d11Code -eq [string]$distributionValues.Normal) { 'matched' } else { 'mismatch' }
        },
        [ordered]@{
            reference = 'Model!D12'
            observedTypeCode = $d12Code
            expectedType = 'Triangular'
            expectedTypeCode = $distributionValues.Triangular
            status = if ([string]$d12Code -eq [string]$distributionValues.Triangular) { 'matched' } else { 'mismatch' }
        }
    )
}

$findings = @(
    [ordered]@{
        id = 'API-DISTRIBUTION-TYPES'
        status = if ($distributionValues.Normal -eq 0 -and $distributionValues.Triangular -eq 1) { 'available' } else { 'partial' }
        message = '公开 DistributionTypes 枚举明确给出 Normal=0、Triangular=1；可用于解释 GetAssum 原始类型码，但不包含参数或 RNG 合同。'
    },
    [ordered]@{
        id = 'API-ASSUMPTION-TRIAL-VALUES'
        status = if ($assumptionPropertyNames -contains 'Values' -or $assumptionPropertyNames -contains 'TrialValues') { 'candidate' } else { 'not-exposed' }
        message = 'CBCOMDevKit.Simulation.Assumption 未公开逐试验值属性；当前只看到对象标识、单元格和 VSS 引用。'
    },
    [ordered]@{
        id = 'API-FORECAST-AGGREGATES'
        status = if (($forecastStatisticPropertyNames -contains 'RawCount') -and ($forecastStatisticPropertyNames -contains 'Mean')) { 'available' } else { 'partial' }
        message = 'ForecastStatistics 公开聚合统计字段，但没有逐试验序列或分箱集合属性。'
    },
    [ordered]@{
        id = 'API-SAVE-ASSUMPTION-VALUES'
        status = if ($simRunOptionPropertyNames -contains 'SaveAssumptionValues') { 'configuration-only' } else { 'not-exposed' }
        message = 'SimRunOptions.SaveAssumptionValues 只表示运行配置，不构成只读逐试验值读取接口。'
    },
    [ordered]@{
        id = 'API-ASSUM-DATA'
        status = if ($devKitMethodNames -contains 'GetAssumData') { 'available' } else { 'not-in-managed-surface' }
        message = '托管 DevKit 类型表面未发现 GetAssumData 方法；工作簿 XLA 宏调用失败时不能据此解释私有数据。'
    },
    [ordered]@{
        id = 'API-CHART-BINS'
        status = if ($devKitMethodNames -contains 'ExtractDataND') { 'export-command-only' } else { 'not-exposed' }
        message = 'DevKit 暴露 ExtractDataND 命令以及 cbExtChartBins 枚举，但未暴露可直接读取的 Chart Bins 属性；调用导出命令前需另行确认写入副作用。'
    }
)

$evidence = [ordered]@{
    schemaVersion = '1.0.0'
    evidenceType = 'crystal-ball-public-api-reflection'
    capturedAt = (Get-Date).ToUniversalTime().ToString('o')
    source = [ordered]@{
        product = 'Oracle Crystal Ball'
        root = [IO.Path]::GetFullPath($CrystalBallRoot)
        reflectionOnly = $true
        workbookOpened = $false
        macrosExecuted = $false
        workbookWritten = $false
        privatePayloadRead = $false
    }
    assemblies = [ordered]@{ CBCOMDevKit = $cbComRecord; DevKit = $devKitRecord }
    surfaces = $surfaces
    enums = $enums
    crossChecks = [ordered]@{
        source = if ($crossChecks.Count) { $resolvedObjectEvidencePath } else { $null }
        privatePayloadInterpreted = $false
        values = $crossChecks
    }
    findings = $findings
    conclusion = '公开托管类型表面不足以取得 Oracle 假设逐试验输入或直接读取 Chart Bins；继续保持 Q-001 阻塞，不猜测 RNG/CB_DATA_，不执行导出命令。'
}

$json = $evidence | ConvertTo-Json -Depth 30
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
$directory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $directory)) { New-Item -ItemType Directory -Path $directory | Out-Null }
[IO.File]::WriteAllText($resolvedOutput, $json, [Text.UTF8Encoding]::new($false))
Write-Output $resolvedOutput
