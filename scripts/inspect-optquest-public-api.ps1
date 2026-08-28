param(
    [string]$CrystalBallRoot = 'C:\Program Files\Oracle\Crystal Ball',
    [string]$SourceEvidencePath = 'artifacts/futura-optquest-visible-formula-container-audit.json',
    [string]$OutputPath = 'artifacts/futura-optquest-public-api-blocker.json'
)

$ErrorActionPreference = 'Stop'

function Get-Sha256 {
    param([string]$Path)
    (Get-FileHash -LiteralPath ([IO.Path]::GetFullPath($Path)) -Algorithm SHA256).Hash.ToUpperInvariant()
}

function Get-TypeSurface {
    param(
        [Reflection.Assembly]$Assembly,
        [string]$TypeName
    )
    $type = $Assembly.GetType($TypeName, $false)
    if ($null -eq $type) {
        return [ordered]@{ status = 'missing'; typeName = $TypeName }
    }
    [ordered]@{
        status = 'available'
        typeName = $TypeName
        constructors = @($type.GetConstructors([Reflection.BindingFlags]'Public,Instance,Static') | ForEach-Object { $_.ToString() })
        methods = @($type.GetMethods([Reflection.BindingFlags]'Public,Instance,Static,DeclaredOnly') |
            Where-Object { $_.Name -notmatch '^(get_|set_|add_|remove_)' } |
            Sort-Object Name |
            ForEach-Object {
                [ordered]@{
                    name = $_.Name
                    returnType = $_.ReturnType.FullName
                    parameters = @($_.GetParameters() | ForEach-Object { [ordered]@{ name = $_.Name; type = $_.ParameterType.FullName } })
                }
            })
    }
}

$sourcePath = [IO.Path]::GetFullPath($SourceEvidencePath)
if (-not (Test-Path -LiteralPath $sourcePath)) { throw "Source evidence not found: $sourcePath" }
$sourceEvidence = [IO.File]::ReadAllText($sourcePath, [Text.Encoding]::UTF8) | ConvertFrom-Json
$binRoot = Join-Path $CrystalBallRoot 'Bin'
$optQuestPath = Join-Path $binRoot 'OptQuestNET.dll'
$excelOptQuestPath = Join-Path $binRoot 'ExcelOptQuest.dll'
if (-not (Test-Path -LiteralPath $optQuestPath)) { throw "OptQuestNET.dll not found: $optQuestPath" }

# Reflection only. No constructors, COM calls, workbook access, or optimization methods are invoked.
$optQuestAssembly = [Reflection.Assembly]::LoadFrom([IO.Path]::GetFullPath($optQuestPath))
$excelOptQuestAssembly = if (Test-Path -LiteralPath $excelOptQuestPath) { [Reflection.Assembly]::LoadFrom([IO.Path]::GetFullPath($excelOptQuestPath)) } else { $null }
$typeNames = @(
    'com.opttek.optquest.COptQuestOptimization',
    'com.opttek.optquest.COptQuestSearchParameters',
    'com.opttek.optquest.COptQuestSolution',
    'com.opttek.optquest.COptQuestSolutionSet',
    'com.opttek.optquest.COptQuestVariable',
    'com.opttek.optquest.COptQuestObjective',
    'com.opttek.optquest.COptQuestRequirement',
    'com.opttek.optquest.COptQuestFrontierMultiObjective',
    'com.opttek.optquest.COptQuestMultiObjective'
)
$surfaces = [ordered]@{}
foreach ($typeName in $typeNames) { $surfaces[$typeName] = Get-TypeSurface -Assembly $optQuestAssembly -TypeName $typeName }
$optimizationSurface = $surfaces.'com.opttek.optquest.COptQuestOptimization'
$methodNames = @($optimizationSurface.methods | ForEach-Object { $_.name })
$keyMethods = @($methodNames | Where-Object { $_ -in @('AddVariable', 'AddObjective', 'AddConstraint', 'AddRequirement', 'SetMaximumIterations', 'SetMaximumTime', 'SetRandomSeed', 'SetAutoStop', 'Optimize', 'GetTerminationReason', 'GetBestSolution', 'GetNumberOfFeasibleSolutions', 'GetNumberOfInfeasibleSolutions', 'GetPatternFrontier', 'GetTargetFrontier') } | Sort-Object -Unique)

$output = [ordered]@{
    schemaVersion = '1.0.0'
    evidenceType = 'futura-optquest-public-api-and-source-contract-audit'
    generatedAt = (Get-Date).ToUniversalTime().ToString('o')
    status = 'blocked'
    sourceContract = [ordered]@{
        evidenceArtifact = $sourcePath
        workbookPath = $sourceEvidence.source.workbookPath
        workbookSha256 = $sourceEvidence.source.workbookSha256
        workbookBytes = $sourceEvidence.source.workbookBytes
        visibleStandardFormulaCount = $sourceEvidence.visibleFormulaAudit.visibleStandardFormulaCount
        visibleFormulaMatchedCount = $sourceEvidence.visibleFormulaAudit.statusCounts.matched
        visibleFormulaMismatchCount = $sourceEvidence.visibleFormulaAudit.statusCounts.mismatch
        visibleSemanticCandidateCount = $sourceEvidence.semanticCandidates.count
        privateDataBlockMetadataCount = $sourceEvidence.privateContainer.privateDataBlockCount
        correlationReferenceCount = $sourceEvidence.privateContainer.correlationReferenceCount
        sourceEvidenceStatus = $sourceEvidence.status
    }
    scope = [ordered]@{
        reflectionOnly = $true
        oracleProgramInvoked = $false
        workbookOpened = $false
        workbookReadOnly = $true
        workbookWritten = $false
        macrosExecuted = $false
        externalLinksUpdated = $false
        privateOraclePayloadRead = $false
        privateOraclePayloadInterpreted = $false
        apiConstructorsInvoked = $false
        apiMethodsInvoked = $false
        optimizationStarted = $false
        dataPolicy = 'Only existing visible-contract evidence and assembly metadata were inspected; private CB_DATA_/CBCR payloads were not read or interpreted.'
    }
    assemblies = [ordered]@{
        optQuestNet = [ordered]@{ path = [IO.Path]::GetFullPath($optQuestPath); sha256 = Get-Sha256 $optQuestPath; version = $optQuestAssembly.GetName().Version.ToString(); exportedTypeCount = $optQuestAssembly.GetExportedTypes().Count }
        excelOptQuest = [ordered]@{ path = [IO.Path]::GetFullPath($excelOptQuestPath); status = if ($null -ne $excelOptQuestAssembly) { 'loaded-reflection-only' } else { 'missing' }; sha256 = if ($null -ne $excelOptQuestAssembly) { Get-Sha256 $excelOptQuestPath } else { $null }; version = if ($null -ne $excelOptQuestAssembly) { $excelOptQuestAssembly.GetName().Version.ToString() } else { $null }; exportedTypeCount = if ($null -ne $excelOptQuestAssembly) { $excelOptQuestAssembly.GetExportedTypes().Count } else { 0 } }
    }
    publicApi = [ordered]@{ surfaces = $surfaces; keyOptimizationMethods = $keyMethods; constructorsOrMethodsInvoked = @() }
    findings = @(
        [ordered]@{ id = 'OPTQUEST-API-CONFIGURATION'; status = if (($keyMethods -contains 'AddVariable') -and ($keyMethods -contains 'AddObjective') -and ($keyMethods -contains 'AddConstraint')) { 'surface-available' } else { 'partial' }; message = 'Managed surface exposes variable, objective, and constraint registration, but Futura semantics are not recoverable from the visible contract.' }
        [ordered]@{ id = 'OPTQUEST-API-RUN'; status = if (($keyMethods -contains 'Optimize') -and ($keyMethods -contains 'GetTerminationReason')) { 'surface-available-not-invoked' } else { 'partial' }; message = 'Managed surface exposes optimization and termination methods; this audit did not invoke them.' }
        [ordered]@{ id = 'OPTQUEST-API-RESULT'; status = if (($keyMethods -contains 'GetBestSolution') -and ($keyMethods -contains 'GetNumberOfFeasibleSolutions')) { 'surface-available-not-captured' } else { 'partial' }; message = 'Managed surface exposes solution and feasibility accessors, but no real Futura run was captured.' }
        [ordered]@{ id = 'OPTQUEST-API-PARETO'; status = if (($keyMethods -contains 'GetPatternFrontier') -and ($keyMethods -contains 'GetTargetFrontier')) { 'surface-available-not-captured' } else { 'partial' }; message = 'Managed surface exposes frontier accessors, but Futura objectives, points, axes, and chart evidence are absent.' }
        [ordered]@{ id = 'OPTQUEST-EXCEL-BRIDGE'; status = if ($null -eq $excelOptQuestAssembly -or $excelOptQuestAssembly.GetExportedTypes().Count -eq 0) { 'no-public-managed-surface' } else { 'surface-available' }; message = 'ExcelOptQuest managed export surface was not used for workbook or COM operations.' }
    )
    missingOracleOptQuestEvidence = @(
        'Futura public decision-variable names, ranges, steps, or enumeration order.',
        'Futura public objective names, direction, units, and objective binding.',
        'Futura public constraints, requirements, feasibility rules, and tolerances.',
        'OptQuest search algorithm, candidate generation, budget, stopping, convergence, and randomization settings.',
        'OptQuest run status, evaluation counts, feasible/infeasible counts, and termination reason.',
        'OptQuest best solution, tie-breaking, Pattern/Target Frontier or Pareto points, and axis semantics.',
        'OptQuest chart SVG/snapshot, report export, and failure/cancel/reset states.'
    )
    blockers = @(
        [ordered]@{ id = 'FUTURA-INPUT-001'; category = 'INPUT'; message = 'Visible formula/object audit does not recover OptQuest variables, objectives, constraints, or requirements; do not infer private semantics.' }
        [ordered]@{ id = 'FUTURA-ALG-001'; category = 'ALG/STAT'; message = 'No OptQuest search, stopping, evaluation, best-solution, or Pareto numeric gold is available.' }
        [ordered]@{ id = 'FUTURA-LINEAGE-001'; category = 'LINEAGE'; message = 'No real OptQuest runId, version/config snapshot, termination reason, or fixed two-run replay exists.' }
        [ordered]@{ id = 'FUTURA-RENDER-001'; category = 'RENDER'; message = 'No OptQuest best-solution/Pareto chart structure, SVG, or snapshot gold exists.' }
    )
    recovery = [ordered]@{
        preconditions = @('Obtain authorization and confirm public result reading will not write the source, execute macros, or update links.', 'Fix workbook hash, Oracle/OptQuest version, public variables/objectives/constraints, stopping conditions, and seed if applicable.')
        capture = @('Use public UI/report/standard visible Excel results to capture status, evaluation/feasibility counts, termination, best solution, and frontier fields.', 'Save chart/report hashes and repeat the fixed configuration at least twice.', 'Compare Oracle fields with a product optimizationRunId/modelHash/config/evaluation set before changing status.')
        nextCommand = 'powershell -NoProfile -ExecutionPolicy Bypass -File scripts/inspect-optquest-public-api.ps1'
    }
    prohibition = 'Do not invoke Optimize, Excel/COM, VBA, private CB_DATA_/CBCR payloads, inferred variable/objective/constraint semantics, or label product grid-search/static values as OptQuest gold.'
}

$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
$directory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $directory)) { New-Item -ItemType Directory -Path $directory | Out-Null }
$output | ConvertTo-Json -Depth 50 | Set-Content -LiteralPath $resolvedOutput -Encoding utf8
Write-Output $resolvedOutput
