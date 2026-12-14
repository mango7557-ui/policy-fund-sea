[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root='D:\bareunfund'
$site=Join-Path $root 'site'
$settings=Join-Path $site '.env.local'
$extra=Join-Path $site '.env.integrations.local'
$production=Join-Path $site 'scripts\windows\production.ps1'
$keyFile=Join-Path $root 'temp\gov-api-20261214\.env.gov-key.txt'
if(!(Test-Path -LiteralPath $settings)){throw 'Existing server settings not found.'}
function Read-Setting([string]$text,[string]$name){
 $matches=[regex]::Matches($text,('(?m)^\s*(?:export\s+)?'+[regex]::Escape($name)+'\s*=\s*(.*?)\s*$'))
 if(!$matches.Count){return ''}
 return $matches[$matches.Count-1].Groups[1].Value.Trim().Trim('"').Trim("'")
}
$main=[IO.File]::ReadAllText($settings)
$integration=if(Test-Path -LiteralPath $extra){[IO.File]::ReadAllText($extra)}else{''}
$shared=if(Test-Path -LiteralPath $keyFile){[IO.File]::ReadAllText($keyFile).Trim().Trim([char]0xFEFF)}else{''}
$selected=@{}
foreach($provider in @('BIZINFO','KSTARTUP')){
 $value=Read-Setting $integration ($provider+'_API_KEY')
 if(!$value){$value=Read-Setting $main ($provider+'_API_KEY')}
 if(!$value){$value=$shared}
 if($value -match '%[0-9a-fA-F]{2}'){$value=[Uri]::UnescapeDataString($value)}
 if($value -notmatch '^[A-Za-z0-9+/=_-]{40,300}$'){throw ('Approved key not found for '+$provider+'. No settings changed. Use the existing government-key file; do not post the key in chat.')}
 $selected[$provider]=$value
}
$backup=Join-Path $root ('backups\notice-connection-'+(Get-Date -Format 'yyyyMMddHHmmss'))
New-Item -ItemType Directory -Path $backup -Force | Out-Null
Copy-Item -LiteralPath $settings -Destination (Join-Path $backup '.env.local')
if(Test-Path -LiteralPath $extra){Copy-Item -LiteralPath $extra -Destination (Join-Path $backup '.env.integrations.local')}
foreach($provider in @('BIZINFO','KSTARTUP')){
 $pattern='(?m)^\s*(?:'+$provider+'_API_KEY|BAREUN_'+$provider+'_ENABLED)\s*=.*\r?\n?'
 $main=[regex]::Replace($main,$pattern,'')
 $integration=[regex]::Replace($integration,$pattern,'')
 $append="`r`n"+$provider+'_API_KEY='+$selected[$provider]+"`r`nBAREUN_"+$provider+"_ENABLED=true`r`n"
 $main+=$append;$integration+=$append
}
[IO.File]::WriteAllText($settings,$main,[Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText($extra,$integration,[Text.UTF8Encoding]::new($false))
Push-Location -LiteralPath $site
try {
 $listeners=@(Get-NetTCPConnection -LocalPort 38571 -State Listen -ErrorAction SilentlyContinue)
 if($listeners.Count -ne 1){throw 'Expected one running site listener.'}
 $listener=$listeners[0]
 $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
 if($listener.LocalAddress -ne '127.0.0.1' -or $proc.Name -ne 'node.exe' -or $proc.CommandLine -notlike '*D:\bareunfund\site\.bareun-production\*' -or $proc.CommandLine -notmatch '\bstart\b'){throw 'Server ownership check failed. No process stopped.'}
 Stop-Process -Id $proc.ProcessId
 Start-Sleep -Seconds 2
 # Set the same approved values for the child process; never print keys.
 foreach($provider in @('BIZINFO','KSTARTUP')){
  [Environment]::SetEnvironmentVariable($provider+'_API_KEY',$selected[$provider],'Process')
  [Environment]::SetEnvironmentVariable('BAREUN_'+$provider+'_ENABLED','true','Process')
 }
 # Invalidate only cached connection status; retain every notice record.
 $store=Join-Path $site '.data\notices\collected.json'
 if(Test-Path -LiteralPath $store){
  Copy-Item -LiteralPath $store -Destination (Join-Path $backup 'collected.json')
  $data=[IO.File]::ReadAllText($store)|ConvertFrom-Json
  $data.sources=[pscustomobject]@{}
  [IO.File]::WriteAllText($store,($data|ConvertTo-Json -Depth 20 -Compress),[Text.UTF8Encoding]::new($false))
 }
 & $production -Action Start
 & $production -Action Check
 $env:BAREUN_DATA_DIR=Join-Path $site '.data'
 & node.exe '--env-file=.env.local' (Join-Path $root 'temp\notice-server-20261214\verify.mjs')
 if($LASTEXITCODE -ne 0){throw 'Live notice verification failed.'}
 Write-Output ('Backup: '+$backup)
} catch {
 if(!(Get-NetTCPConnection -LocalPort 38571 -State Listen -ErrorAction SilentlyContinue)){
  Copy-Item -LiteralPath (Join-Path $backup '.env.local') -Destination $settings -Force
  if(Test-Path -LiteralPath (Join-Path $backup '.env.integrations.local')){Copy-Item -LiteralPath (Join-Path $backup '.env.integrations.local') -Destination $extra -Force}
  & $production -Action Start
 }
 throw
} finally {Pop-Location}