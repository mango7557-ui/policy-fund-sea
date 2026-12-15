[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = 'D:\bareunfund'
$site = Join-Path $root 'site'
$production = Join-Path $site 'scripts\windows\production.ps1'
$manifest = Join-Path $root 'runtime\production-release.txt'
if (!(Test-Path -LiteralPath $production) -or !(Test-Path -LiteralPath $manifest)) { throw 'Existing production installation is required.' }
$items = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
if (!$items -or $items.Count -lt 10 -or $items.Count -gt 40) { throw 'Invalid admin package manifest.' }
foreach ($item in $items) {
    if ($item.path -isnot [string] -or $item.sha256 -isnot [string]) { throw 'Invalid package manifest entry.' }
    $target = [IO.Path]::GetFullPath((Join-Path $site $item.path))
    if (!$target.StartsWith($site + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid target path.' }
    $source = Join-Path $PSScriptRoot $item.path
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
$owner = Get-OwnedListener
$oldRelease = [IO.File]::ReadAllText($manifest).Trim()
if ($oldRelease -notmatch '^[0-9a-f]{32}$') { throw 'Invalid current release identifier.' }
$backup = Join-Path $root ('backups\admin-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,6))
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
Push-Location -LiteralPath $site
try {
    foreach ($item in $items) {
        $target = Join-Path $site $item.path
        New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item.path) -Destination $target -Force
    }
    & $production -Action Build
    if (!$?) { throw 'Build failed.' }
    $fresh = Get-OwnedListener
    if ($fresh.ProcessId -ne $owner.ProcessId -or $fresh.CreationDate -ne $owner.CreationDate -or $fresh.CommandLine -cne $owner.CommandLine) { throw 'Server process changed during build. No process stopped.' }
    $switched = $true
    Stop-Process -Id $fresh.ProcessId -ErrorAction Stop
    Start-Sleep -Seconds 2
    & $production -Action Start
    if (!$?) { throw 'Start failed.' }
    & $production -Action Check
    if (!$?) { throw 'Health check failed.' }
    $homeResponse = Invoke-WebRequest 'http://127.0.0.1:38571/' -UseBasicParsing -TimeoutSec 20
    if ($homeResponse.Content -notmatch 'fc-hero' -or $homeResponse.Content -notmatch 'bareun-figcraft-hero') { throw 'New homepage markup not found.' }
    $briefings = Invoke-WebRequest 'http://127.0.0.1:38571/api/chat?resource=briefings' -UseBasicParsing -TimeoutSec 20
    $notices = Invoke-WebRequest 'http://127.0.0.1:38571/api/chat?resource=notices' -UseBasicParsing -TimeoutSec 20
    if ($briefings.StatusCode -ne 200 -or $notices.StatusCode -ne 200) { throw 'Content endpoint check failed.' }
    $adminPage = Invoke-WebRequest 'http://127.0.0.1:38571/admin' -UseBasicParsing -TimeoutSec 20
    if ($adminPage.StatusCode -ne 200 -or $adminPage.Content -notmatch 'ma-login') { throw 'New admin page not found.' }
    $adminStatus = Invoke-RestMethod 'http://127.0.0.1:38571/api/chat?resource=admin' -TimeoutSec 20
    if ($adminStatus.initialized -isnot [bool] -or $adminStatus.version -ne '20261215.2') { throw 'Updated admin account endpoint unavailable.' }
    try {
        $null = Invoke-WebRequest 'http://127.0.0.1:38571/api/chat?resource=admin' -Method Post -ContentType 'application/json' -Body '{"action":"dashboard.list"}' -UseBasicParsing -TimeoutSec 20
        throw 'Unauthenticated administrator access was accepted.'
    } catch {
        if (!$_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 401) { throw }
    }
    if (!$adminStatus.initialized) {
        $adminFolder = Join-Path $site '.data\admin'
        $codeFile = Join-Path $adminFolder 'setup-code.txt'
        New-Item -ItemType Directory -Path $adminFolder -Force | Out-Null
        if (!(Test-Path -LiteralPath $codeFile)) {
            $random = [Security.Cryptography.RandomNumberGenerator]::Create()
            try { $bytes = New-Object byte[] 32; $random.GetBytes($bytes) } finally { $random.Dispose() }
            $registrationCode = ([BitConverter]::ToString($bytes)).Replace('-','').ToLowerInvariant()
            [IO.File]::WriteAllText($codeFile,$registrationCode,[Text.UTF8Encoding]::new($false))
        }
        Write-Output "First account setup code file: $codeFile (do not share its contents in chat)."
    }
    $result = [ordered]@{installed=$true;adminVersion='20261215.2';adminPage=200;anonymousAccess=401;homepage=200;briefings=200;notices=200;backup=$backup;checkedAt=(Get-Date -Format o)}
    $result | ConvertTo-Json | Tee-Object -FilePath (Join-Path $backup 'result.json')
    Write-Output 'ADMIN INSTALL COMPLETE. Existing keys, account and stored data were preserved.'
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
            if ($current.CommandLine -like ('*' + $oldRelease + '*')) { throw "Install failed: $failure. Previous release remains active. Backup: $backup" }
            Stop-Process -Id $current.ProcessId -ErrorAction Stop
            Start-Sleep -Seconds 2
        }
        & $production -Action Start
        if (!$?) { throw "Install failed: $failure. Automatic recovery also failed. Backup: $backup" }
    }
    throw "Install failed: $failure. Previous source and release restored. Backup: $backup"
} finally { Pop-Location }

