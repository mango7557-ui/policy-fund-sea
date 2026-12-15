[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$installer = 'D:\정책자금바다\.ops-publish\scripts\windows\install-data-bank-20261215.ps1'
$tokens = $null
$parseErrors = $null
$tree = [Management.Automation.Language.Parser]::ParseFile($installer,[ref]$tokens,[ref]$parseErrors)
if (@($parseErrors).Count) { throw 'Installer parser errors.' }
# Import only the two isolated dependency helper definitions. Never execute the
# production installer, its startup checks, service actions, or remote commands.
foreach ($name in @('Assert-PlainFolder','Install-AdditionalDependencies')) {
    $definition = $tree.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name}, $true)
    if (!$definition) { throw ('Missing helper: ' + $name) }
    . ([ScriptBlock]::Create($definition.Extent.Text))
}
$root = Join-Path 'D:\정책자금바다\tmp' ('data-bank-installer-test-' + [guid]::NewGuid().ToString('N'))
$site = Join-Path $root 'site'
$backup = Join-Path $root 'backups\test'
foreach ($directory in @($site,$backup,(Join-Path $site 'node_modules\react'))) { New-Item -ItemType Directory -Path $directory -Force | Out-Null }
$oldLock = @{lockfileVersion=3;packages=@{'node_modules/react'=@{version='19.0.0';integrity='sha512-old';resolved='https://registry.npmjs.org/react/-/react-19.0.0.tgz'}}}
$newLock = @{lockfileVersion=3;packages=@{'node_modules/react'=@{version='19.0.0';integrity='sha512-old';resolved='https://registry.npmjs.org/react/-/react-19.0.0.tgz'};'node_modules/pdfjs-dist'=@{version='6.5.438';integrity='sha512-new';resolved='https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz'}}}
$oldLock.packages['']=@{name='test';version='1.0.0'}
$newLock.packages['']=@{name='test';version='1.0.0'}
$oldLock | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $backup 'package-lock.json') -Encoding UTF8
$newLock | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $site 'package-lock.json') -Encoding UTF8
'{"name":"test","private":true}' | Set-Content -LiteralPath (Join-Path $site 'package.json') -Encoding UTF8
$existingMarker = Join-Path $site 'node_modules\react\preserve.txt'
[IO.File]::WriteAllText($existingMarker,'unchanged existing dependency')
$markerHash = (Get-FileHash -LiteralPath $existingMarker).Hash
$script:npmCalls = 0
function Mock-DataBankNpm {
    $script:npmCalls++
    if ($args[0] -ne 'ci') { throw 'Isolated installation must honor the prepared lockfile with npm ci.' }
    if ($args -notcontains '--ignore-scripts' -or $args -notcontains '--no-audit' -or $args -notcontains '--no-fund') { throw 'Required safe npm flags missing.' }
    if (!$env:TEMP.StartsWith($root + '\') -or !$env:TMP.StartsWith($root + '\') -or $env:NPM_CONFIG_UPDATE_NOTIFIER -ne 'false') { throw 'npm temporary files escaped the task root.' }
    $cacheIndex = [Array]::IndexOf($args,'--cache')
    if ($cacheIndex -lt 0 -or !$args[$cacheIndex+1].StartsWith($root + '\')) { throw 'npm cache escaped the task root.' }
    $folder = Join-Path (Get-Location).Path 'node_modules\pdfjs-dist'
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    '{"name":"pdfjs-dist","version":"6.5.438"}' | Set-Content -LiteralPath (Join-Path $folder 'package.json') -Encoding UTF8
    'new library' | Set-Content -LiteralPath (Join-Path $folder 'library.txt') -Encoding UTF8
    $global:LASTEXITCODE = 0
}
$realNode = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
function Mock-DataBankNode {
    if ($args[0] -eq '-e' -and $args[1] -like '*JSON.parse*') { & $realNode @args; return }
    $global:LASTEXITCODE = 0
}
$npm = 'Mock-DataBankNpm'
$node = 'Mock-DataBankNode'
$originalTemp = $env:TEMP
$originalTmp = $env:TMP
$originalNotifier = $env:NPM_CONFIG_UPDATE_NOTIFIER
Install-AdditionalDependencies -Stage (Join-Path $root 'temp\first')
if ((Get-FileHash -LiteralPath $existingMarker).Hash -ne $markerHash) { throw 'An existing dependency changed.' }
if (!(Test-Path -LiteralPath (Join-Path $site 'node_modules\pdfjs-dist\library.txt'))) { throw 'New dependency was not installed.' }
if ($env:TEMP -cne $originalTemp -or $env:TMP -cne $originalTmp -or $env:NPM_CONFIG_UPDATE_NOTIFIER -cne $originalNotifier) { throw 'Temporary environment was not restored.' }
# Re-run is safe and compares existing additions instead of overwriting them.
Install-AdditionalDependencies -Stage (Join-Path $root 'temp\retry')
if ($script:npmCalls -ne 2 -or (Get-FileHash -LiteralPath $existingMarker).Hash -ne $markerHash) { throw 'Retry safety check failed.' }
$newLock.packages['node_modules/react'].version='20.0.0'
$newLock | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $site 'package-lock.json') -Encoding UTF8
$blocked = $false
try { Install-AdditionalDependencies -Stage (Join-Path $root 'temp\blocked') } catch { if ($_.Exception.Message -like '*Existing locked dependency would change*') { $blocked=$true } else { throw } }
if (!$blocked -or $script:npmCalls -ne 2) { throw 'Existing dependency version change was not blocked before npm.' }
$newLock.packages['node_modules/react'].version='19.0.0'
$newLock.packages['node_modules/unexpected-package']=@{version='1.0.0'}
$newLock | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $site 'package-lock.json') -Encoding UTF8
$blocked = $false
try { Install-AdditionalDependencies -Stage (Join-Path $root 'temp\unexpected') } catch { if ($_.Exception.Message -like '*Unexpected new dependency*') { $blocked=$true } else { throw } }
if (!$blocked -or $script:npmCalls -ne 2) { throw 'Unexpected new package was not blocked before npm.' }
# Exercise the actual installer's manifest assignment in Windows PowerShell 5.1.
# Wrapping ConvertFrom-Json in @() would incorrectly produce one nested array.
$manifestFixture = Join-Path $root 'manifest'
New-Item -ItemType Directory -Path $manifestFixture | Out-Null
$expectedManifest = @(1..37 | ForEach-Object { [ordered]@{path=('src/자료-' + $_ + '.ts');sha256=('a' * 64)} })
[IO.File]::WriteAllText((Join-Path $manifestFixture 'files.json'),($expectedManifest | ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
$manifestAssignment = $tree.Find({param($node) $node -is [Management.Automation.Language.AssignmentStatementAst] -and $node.Left.Extent.Text -eq '$items'}, $true)
if (!$manifestAssignment) { throw 'Actual installer manifest assignment was not found.' }
. ([ScriptBlock]::Create($manifestAssignment.Extent.Text.Replace('$PSScriptRoot','$manifestFixture')))
if ($items.Count -ne 37) { throw ('Manifest reader returned nested or missing entries: ' + $items.Count) }
for ($position=0; $position -lt 37; $position++) {
    if ($items[$position] -is [array] -or $items[$position].path -cne $expectedManifest[$position].path -or $items[$position].sha256 -cne $expectedManifest[$position].sha256) { throw 'Manifest content or UTF-8 filename did not survive the actual installer reader.' }
}
# Read the real, complete repository lockfile using the actual installer's statement.
$originalSite = $site
$site = 'D:\정책자금바다\.ops-publish'
$node = $realNode
$lockAssignment = $tree.Find({param($statement) $statement -is [Management.Automation.Language.AssignmentStatementAst] -and $statement.Left.Extent.Text -eq '$newLock'}, $true)
. ([ScriptBlock]::Create($lockAssignment.Extent.Text))
if ($LASTEXITCODE -ne 0 -or !$newLock.packages -or $newLock.packages.PSObject.Properties.Name -contains '') { throw 'Actual lockfile parsing failed in PowerShell 5.' }
$actualPackageCount = @($newLock.packages.PSObject.Properties).Count
$expectedPackageCount = [int](& $realNode -e "const fs=require('fs');const x=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));console.log(Object.keys(x.packages).filter(Boolean).length)" (Join-Path $site 'package-lock.json'))
if ($LASTEXITCODE -ne 0 -or $actualPackageCount -ne $expectedPackageCount -or !$newLock.packages.'node_modules/pdfjs-dist') { throw 'Real dependency entries were lost during lockfile parsing.' }
$site=$originalSite
[pscustomobject]@{PowerShell=$PSVersionTable.PSVersion.ToString();Checks=8;Passed=$true;ManifestEntries=$items.Count;RealLockPackages=$actualPackageCount;Fixture=$root}
