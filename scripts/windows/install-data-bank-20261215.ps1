[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = 'D:\bareunfund'
$site = Join-Path $root 'site'
$production = Join-Path $site 'scripts\windows\production.ps1'
$manifest = Join-Path $root 'runtime\production-release.txt'
$address = 'http://127.0.0.1:38571'
$expectedRiskVersion = 'BZ-RISK-01.2026-12-15.v1'
$expectedAdminVersion = '20261215.3'
$expectedBudgetKrw = 30000
if (!(Test-Path -LiteralPath $production -PathType Leaf) -or !(Test-Path -LiteralPath $manifest -PathType Leaf)) { throw 'Existing production installation is required.' }

# PowerShell 5.1 returns the JSON array as one pipeline object; do not wrap it in @(...).
$items = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($items.Count -lt 30 -or $items.Count -gt 70) { throw 'Invalid data bank package manifest.' }
$targets = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($item in $items) {
    if ($item.path -isnot [string] -or $item.sha256 -isnot [string] -or $item.sha256 -notmatch '^[0-9a-fA-F]{64}$') { throw 'Invalid package manifest entry.' }
    $target = [IO.Path]::GetFullPath((Join-Path $site $item.path))
    if (!$target.StartsWith($site + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid target path.' }
    # Application source and locked dependencies only. Runtime, secrets and launcher are excluded.
    if (!$target.StartsWith((Join-Path $site 'src') + '\', [StringComparison]::OrdinalIgnoreCase) -and $target -ne (Join-Path $site 'build-static.mjs') -and $target -ne (Join-Path $site 'scripts\import-upload-knowledge.cjs') -and $target -ne (Join-Path $site 'scripts\integrate-data-bank.cjs') -and $target -ne (Join-Path $site 'package.json') -and $target -ne (Join-Path $site 'package-lock.json') -and $target -ne (Join-Path $site 'next.config.ts')) { throw 'Package target is outside the allowed application source files.' }
    if (!$targets.Add($target)) { throw 'Duplicate package target.' }
    $source = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot $item.path))
    if (!$source.StartsWith($PSScriptRoot + '\', [StringComparison]::OrdinalIgnoreCase) -or !(Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Invalid package source path.' }
    if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $item.sha256) { throw 'Package integrity check failed.' }
}

function Assert-PlainFolder {
    param([Parameter(Mandatory)][string]$Path)
    $resolved = [IO.Path]::GetFullPath($Path)
    if (!$resolved.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Dependency path is outside D:\bareunfund.' }
    $check = $resolved
    while ($check -and $check.Length -ge $root.Length) {
        if (Test-Path -LiteralPath $check) {
            if ((Get-Item -LiteralPath $check -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked dependency folders are not allowed.' }
        }
        $check = Split-Path -Parent $check
    }
}

$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$npm = (Get-Command npm.cmd -CommandType Application | Select-Object -First 1).Source
$nodeVersionText = (& $node --version).Trim().TrimStart('v')
if ($LASTEXITCODE -ne 0 -or [version]$nodeVersionText -lt [version]'22.13.0') { throw 'Node.js 22.13 or newer is required for PDF extraction. No server change was made.' }

# Existing locked dependencies must remain exactly the same. Stage npm in a private
# temp folder with npm ci, then move only newly added packages. The running server's
# existing node_modules files and lock metadata are never modified by npm.
function Install-AdditionalDependencies {
    param([Parameter(Mandatory)][string]$Stage)
    Assert-PlainFolder -Path $Stage
    # Windows PowerShell 5.1 cannot represent the lockfile root package key "".
    # The root package is metadata, excluded from dependency checks; remove only that key.
    $oldLock = & $node -e "const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));if(x.packages)delete x.packages[''];process.stdout.write(JSON.stringify(x))" (Join-Path $backup 'package-lock.json') | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Previous dependency lockfile could not be read.' }
    $newLock = & $node -e "const fs=require('node:fs');const x=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));if(x.packages)delete x.packages[''];process.stdout.write(JSON.stringify(x))" (Join-Path $site 'package-lock.json') | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Prepared dependency lockfile could not be read.' }
    if (!$oldLock.packages -or !$newLock.packages -or $oldLock.lockfileVersion -ne $newLock.lockfileVersion) { throw 'Expected compatible versioned npm lock files.' }
    $oldNames = @($oldLock.packages.PSObject.Properties.Name)
    $newNames = @($newLock.packages.PSObject.Properties.Name)
    foreach ($name in $oldNames) {
        if (!$name) { continue }
        if ($newNames -notcontains $name) { throw ('Existing locked dependency would be removed: ' + $name) }
        $previous = $oldLock.packages.PSObject.Properties[$name].Value
        $next = $newLock.packages.PSObject.Properties[$name].Value
        if ($previous.version -cne $next.version -or $previous.integrity -cne $next.integrity -or $previous.resolved -cne $next.resolved) { throw ('Existing locked dependency would change: ' + $name) }
    }
    $additional = @($newNames | Where-Object { $_ -and $oldNames -notcontains $_ })
    foreach ($relative in $additional) {
        if ($relative -notmatch '^node_modules/(?:@napi-rs/canvas(?:-[a-z0-9-]+)?|pdfjs-dist)$') { throw ('Unexpected new dependency: ' + $relative) }
    }
    if ($additional.Count -gt 0) {
        New-Item -ItemType Directory -Path $Stage | Out-Null
        Copy-Item -LiteralPath (Join-Path $site 'package.json') -Destination (Join-Path $Stage 'package.json')
        Copy-Item -LiteralPath (Join-Path $site 'package-lock.json') -Destination (Join-Path $Stage 'package-lock.json')
        $beforeLock = (Get-FileHash -LiteralPath (Join-Path $Stage 'package-lock.json') -Algorithm SHA256).Hash
        $cache = Join-Path $root 'temp\npm-data-bank-cache'
        Assert-PlainFolder -Path $cache
        $temporary = Join-Path $Stage 'tmp'
        New-Item -ItemType Directory -Path $temporary | Out-Null
        $previousTempValue = $env:TEMP
        $previousTmpValue = $env:TMP
        $previousUpdateNotifier = $env:NPM_CONFIG_UPDATE_NOTIFIER
        $env:TEMP = $temporary
        $env:TMP = $temporary
        $env:NPM_CONFIG_UPDATE_NOTIFIER = 'false'
        Push-Location -LiteralPath $Stage
        try {
            & $npm ci --ignore-scripts --no-audit --no-fund --include=dev --include=optional --cache $cache --registry https://registry.npmjs.org
            if ($LASTEXITCODE -ne 0) { throw 'Isolated dependency installation failed.' }
        } finally {
            Pop-Location
            $env:TEMP = $previousTempValue
            $env:TMP = $previousTmpValue
            $env:NPM_CONFIG_UPDATE_NOTIFIER = $previousUpdateNotifier
        }
        if ((Get-FileHash -LiteralPath (Join-Path $Stage 'package-lock.json') -Algorithm SHA256).Hash -ne $beforeLock) { throw 'npm changed the prepared lockfile. No existing dependency was replaced.' }
        foreach ($relative in $additional) {
            $sourcePackage = Join-Path $Stage $relative
            if (!(Test-Path -LiteralPath $sourcePackage -PathType Container)) { continue } # Optional packages for other platforms.
            $targetPackage = Join-Path $site $relative
            Assert-PlainFolder -Path $sourcePackage
            Assert-PlainFolder -Path $targetPackage
            if (Test-Path -LiteralPath $targetPackage) {
                $currentPackage = Get-Content -LiteralPath (Join-Path $targetPackage 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
                $nextPackage = Get-Content -LiteralPath (Join-Path $sourcePackage 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($currentPackage.name -cne $nextPackage.name -or $currentPackage.version -cne $nextPackage.version) { throw ('A different untracked dependency already exists: ' + $relative) }
                # Retry-safe: compare every staged file, never overwrite existing folders.
                foreach ($sourceFile in @(Get-ChildItem -LiteralPath $sourcePackage -Recurse -File)) {
                    $suffix = $sourceFile.FullName.Substring($sourcePackage.Length).TrimStart('\')
                    $existingFile = Join-Path $targetPackage $suffix
                    if (!(Test-Path -LiteralPath $existingFile -PathType Leaf) -or (Get-FileHash -LiteralPath $sourceFile.FullName).Hash -ne (Get-FileHash -LiteralPath $existingFile).Hash) { throw ('An existing dependency differs from the prepared copy: ' + $relative) }
                }
                continue
            }
            New-Item -ItemType Directory -Path (Split-Path -Parent $targetPackage) -Force | Out-Null
            Move-Item -LiteralPath $sourcePackage -Destination $targetPackage -ErrorAction Stop
        }
    }
    & $node -e "import('pdfjs-dist/legacy/build/pdf.mjs').then(m=>{if(m.version!=='6.5.438')throw Error('PDF version mismatch');console.log('PDF extraction library verified: '+m.version)}).catch(e=>{console.error(e.message);process.exitCode=1})"
    if ($LASTEXITCODE -ne 0) { throw 'PDF library validation failed.' }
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
    param([Parameter(Mandatory)]$Status, [switch]$Before)
    $versions = if ($Before) { @('20261215.2','20261215.3') } else { @($expectedAdminVersion) }
    if ($Status.initialized -isnot [bool] -or $Status.initialized -ne $true -or $Status.version -notin $versions) { throw 'The existing initialized administrator account is required.' }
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
Assert-InitializedAdmin -Status $beforeAdmin -Before
Assert-AnonymousAdminDenied

$backup = Join-Path $root ('backups\data-bank-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,6))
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
$dependencyStage = Join-Path $root ('temp\data-bank-deps-' + [guid]::NewGuid().ToString('N'))
$switched = $false
$newRelease = $null
Push-Location -LiteralPath $site
try {
    foreach ($item in $items) {
        $target = Join-Path $site $item.path
        New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item.path) -Destination $target -Force
        if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $item.sha256) { throw 'Copied application file integrity check failed.' }
    }
    Install-AdditionalDependencies -Stage $dependencyStage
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
    if ($adminStatus.dataBankVersion -ne '20261215.1') { throw 'Updated data bank API is unavailable.' }
    Assert-AnonymousAdminDenied

    $result = [ordered]@{
        installed=$true
        package='data-bank-20261215'
        riskVersion=$chatStatus.riskVersion
        knowledgeVersion=$chatStatus.knowledgeVersion
        riskMarkup=$true
        fundingNameSearchMarkup=$true
        provider=$chatStatus.provider
        openaiConfigured=$chatStatus.configured
        budgetKrw=$chatStatus.budgetKrw
        dataBankVersion=$adminStatus.dataBankVersion
        adminVersion=$adminStatus.version
        originalDataImported=$false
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
    Write-Output 'DATA BANK INSTALL COMPLETE. Existing keys, account, data and monthly AI budget were preserved.'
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
    throw "Install failed: $failure. Previous source and release restored. Only newly added dependency folders may remain inactive; no existing package folder was replaced. Backup: $backup"
} finally { Pop-Location }
