[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = 'D:\bareunfund'
$site = Join-Path $root 'site'
$production = Join-Path $site 'scripts\windows\production.ps1'
$manifest = Join-Path $root 'runtime\production-release.txt'
$address = 'http://127.0.0.1:38571'
$expectedRiskVersion = 'BZ-RISK-01.2026-12-15.v1'
$expectedAdminVersion = '20261215.2'
$expectedBudgetKrw = 30000
if (!(Test-Path -LiteralPath $production -PathType Leaf) -or !(Test-Path -LiteralPath $manifest -PathType Leaf)) { throw 'Existing production installation is required.' }

$items = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json)
if ($items.Count -lt 10 -or $items.Count -gt 40) { throw 'Invalid risk and accessibility package manifest.' }
$targets = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($item in $items) {
    if ($item.path -isnot [string] -or $item.sha256 -isnot [string] -or $item.sha256 -notmatch '^[0-9a-fA-F]{64}$') { throw 'Invalid package manifest entry.' }
    $target = [IO.Path]::GetFullPath((Join-Path $site $item.path))
    if (!$target.StartsWith($site + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid target path.' }
    # This package updates application source only. Runtime, secrets and the production launcher are excluded.
    if (!$target.StartsWith((Join-Path $site 'src') + '\', [StringComparison]::OrdinalIgnoreCase) -and $target -ne (Join-Path $site 'build-static.mjs') -and $target -ne (Join-Path $site 'scripts\import-upload-knowledge.cjs')) { throw 'Package target is outside the allowed application source files.' }
    if (!$targets.Add($target)) { throw 'Duplicate package target.' }
    $source = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot $item.path))
    if (!$source.StartsWith($PSScriptRoot + '\', [StringComparison]::OrdinalIgnoreCase) -or !(Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Invalid package source path.' }
    if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $item.sha256) { throw 'Package integrity check failed.' }
}

function Get-OwnedListener {
    $listeners = @(Get-NetTCPConnection -LocalPort 38571 -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -ne 1) { throw 'Expected one active Bareun Fund listener.' }
    $listener = $listeners[0]
    $record = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if ($listener.LocalAddress -ne '127.0.0.1' -or $record.Name -ne 'node.exe' -or $record.CommandLine -notlike '*D:\bareunfund\site\.bareun-production\*' -or $record.CommandLine -notmatch '\bstart\b') { throw 'Server ownership check failed.' }
    return $record
}

function Assert-OpenAIConfiguration {
    param([Parameter(Mandatory)]$Status)
    if ($Status.provider -ne 'openai' -or $Status.configured -isnot [bool] -or $Status.configured -ne $true) { throw 'Existing OpenAI configuration is not available.' }
    if ($Status.budgetKrw -ne $expectedBudgetKrw) { throw 'Monthly AI budget must remain 30000 KRW.' }
}

function Assert-InitializedAdmin {
    param([Parameter(Mandatory)]$Status)
    if ($Status.initialized -isnot [bool] -or $Status.initialized -ne $true -or $Status.version -ne $expectedAdminVersion) { throw 'The existing initialized administrator account is required.' }
}

function Assert-AnonymousAdminDenied {
    try {
        $null = Invoke-WebRequest "$address/api/chat?resource=admin" -Method Post -ContentType 'application/json' -Body '{"action":"dashboard.list"}' -UseBasicParsing -TimeoutSec 20
        throw 'Unauthenticated administrator access was accepted.'
    } catch {
        if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 401) { throw }
    }
}

$owner = Get-OwnedListener
$oldRelease = [IO.File]::ReadAllText($manifest).Trim()
if ($oldRelease -notmatch '^[0-9a-f]{32}$') { throw 'Invalid current release identifier.' }
if ($owner.CommandLine -notlike ('*D:\bareunfund\site\.bareun-production\' + $oldRelease + '*')) { throw 'Active process does not match the recorded production release.' }
# Read metadata only. Do not request a paid model response or read account/key files.
$beforeChat = Invoke-RestMethod "$address/api/chat" -TimeoutSec 20
Assert-OpenAIConfiguration -Status $beforeChat
$beforeAdmin = Invoke-RestMethod "$address/api/chat?resource=admin" -TimeoutSec 20
Assert-InitializedAdmin -Status $beforeAdmin
Assert-AnonymousAdminDenied

$backup = Join-Path $root ('backups\risk-accessibility-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,6))
New-Item -ItemType Directory -Path $backup | Out-Null
Copy-Item -LiteralPath $manifest -Destination (Join-Path $backup 'production-release.txt')
$existing = @()
foreach ($item in $items) {
    $target = Join-Path $site $item.path
    if (Test-Path -LiteralPath $target) {
        $saved = Join-Path $backup $item.path
        New-Item -ItemType Directory -Path (Split-Path $saved) -Force | Out-Null
        Copy-Item -LiteralPath $target -Destination $saved
        $existing += $item.path
    }
}
$existing | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'existing-files.json') -Encoding UTF8
$switched = $false
$newRelease = $null
Push-Location -LiteralPath $site
try {
    foreach ($item in $items) {
        $target = Join-Path $site $item.path
        New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item.path) -Destination $target -Force
    }
    & $production -Action Build
    if (!$?) { throw 'Build failed.' }
    $newRelease = [IO.File]::ReadAllText($manifest).Trim()
    if ($newRelease -notmatch '^[0-9a-f]{32}$' -or $newRelease -eq $oldRelease) { throw 'A new valid production release was not prepared.' }
    $fresh = Get-OwnedListener
    if ($fresh.ProcessId -ne $owner.ProcessId -or $fresh.CreationDate -ne $owner.CreationDate -or $fresh.CommandLine -cne $owner.CommandLine) { throw 'Server process changed during build. No process stopped.' }
    $switched = $true
    Stop-Process -Id $fresh.ProcessId -ErrorAction Stop
    Start-Sleep -Seconds 2
    & $production -Action Start
    if (!$?) { throw 'Start failed.' }
    $started = Get-OwnedListener
    if ($started.CommandLine -notlike ('*D:\bareunfund\site\.bareun-production\' + $newRelease + '*')) { throw 'Started process does not match the new production release.' }
    & $production -Action Check
    if (!$?) { throw 'Health check failed.' }

    $homeResponse = Invoke-WebRequest "$address/" -UseBasicParsing -TimeoutSec 20
    if ($homeResponse.StatusCode -ne 200 -or $homeResponse.Content -notmatch 'fc-hero' -or $homeResponse.Content -notmatch 'bareun-figcraft-hero' -or $homeResponse.Content -notmatch 'class="responsibility-risk-check"' -or $homeResponse.Content -notmatch 'class="notice-alias-search"') { throw 'New risk and notice-name search homepage markup not found.' }
    $chatStatus = Invoke-RestMethod "$address/api/chat" -TimeoutSec 20
    if ($chatStatus.riskVersion -ne $expectedRiskVersion) { throw 'Updated risk rules version is unavailable.' }
    if ($chatStatus.knowledgeVersion -ne '20261215.1') { throw 'Updated private knowledge search is unavailable.' }
    Assert-OpenAIConfiguration -Status $chatStatus
    if ($chatStatus.provider -ne $beforeChat.provider -or $chatStatus.budgetKrw -ne $beforeChat.budgetKrw) { throw 'Existing AI provider or monthly budget changed.' }
    $briefings = Invoke-WebRequest "$address/api/chat?resource=briefings" -UseBasicParsing -TimeoutSec 20
    $notices = Invoke-WebRequest "$address/api/chat?resource=notices" -UseBasicParsing -TimeoutSec 20
    if ($briefings.StatusCode -ne 200 -or $notices.StatusCode -ne 200) { throw 'Content endpoint check failed.' }
    $adminPage = Invoke-WebRequest "$address/admin" -UseBasicParsing -TimeoutSec 20
    if ($adminPage.StatusCode -ne 200 -or $adminPage.Content -notmatch 'ma-login') { throw 'Existing administrator page is unavailable.' }
    $adminStatus = Invoke-RestMethod "$address/api/chat?resource=admin" -TimeoutSec 20
    Assert-InitializedAdmin -Status $adminStatus
    Assert-AnonymousAdminDenied

    $result = [ordered]@{
        installed=$true
        package='risk-accessibility-20261215'
        riskVersion=$chatStatus.riskVersion
        knowledgeVersion=$chatStatus.knowledgeVersion
        riskMarkup=$true
        fundingNameSearchMarkup=$true
        provider=$chatStatus.provider
        openaiConfigured=$chatStatus.configured
        budgetKrw=$chatStatus.budgetKrw
        adminVersion=$adminStatus.version
        adminInitialized=$adminStatus.initialized
        adminPage=200
        anonymousAccess=401
        homepage=200
        briefings=200
        notices=200
        previousRelease=$oldRelease
        release=$newRelease
        backup=$backup
        checkedAt=(Get-Date -Format o)
    }
    $result | ConvertTo-Json | Tee-Object -FilePath (Join-Path $backup 'result.json')
    Write-Output 'RISK AND ACCESSIBILITY INSTALL COMPLETE. Existing keys, account, data and monthly AI budget were preserved.'
} catch {
    $failure = $_.Exception.Message
    foreach ($path in $existing) { Copy-Item -LiteralPath (Join-Path $backup $path) -Destination (Join-Path $site $path) -Force }
    foreach ($item in $items) {
        if ($existing -contains $item.path) { continue }
        $addedFile = [IO.Path]::GetFullPath((Join-Path $site $item.path))
        if (!$addedFile.StartsWith($site + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Recovery target is outside the site folder.' }
        if ((Test-Path -LiteralPath $addedFile -PathType Leaf) -and (Get-FileHash -LiteralPath $addedFile -Algorithm SHA256).Hash -eq $item.sha256) {
            Remove-Item -LiteralPath $addedFile -Force
        }
    }
    Copy-Item -LiteralPath (Join-Path $backup 'production-release.txt') -Destination $manifest -Force
    if ($switched) {
        $listeners = @(Get-NetTCPConnection -LocalPort 38571 -State Listen -ErrorAction SilentlyContinue)
        if ($listeners.Count) {
            $current = Get-OwnedListener
            if ($current.CommandLine -like ('*D:\bareunfund\site\.bareun-production\' + $oldRelease + '*')) { throw "Install failed: $failure. Previous release remains active. Backup: $backup" }
            if (!$newRelease -or $current.CommandLine -notlike ('*D:\bareunfund\site\.bareun-production\' + $newRelease + '*')) { throw "Install failed: $failure. Recovery stopped because the active release is not owned by this update. Backup: $backup" }
            Stop-Process -Id $current.ProcessId -ErrorAction Stop
            Start-Sleep -Seconds 2
        }
        & $production -Action Start
        if (!$?) { throw "Install failed: $failure. Automatic recovery also failed. Backup: $backup" }
    }
    throw "Install failed: $failure. Previous source and release restored. Backup: $backup"
} finally { Pop-Location }
