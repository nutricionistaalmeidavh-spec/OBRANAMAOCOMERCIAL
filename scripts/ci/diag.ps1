param([string]$Version)
$ErrorActionPreference='Stop'
$base=Join-Path $env:RUNNER_TEMP 'diag';$out="$base/out";New-Item -ItemType Directory -Force $out|Out-Null
$file="$env:RUNNER_TEMP/cand/Obra-na-Mao-Desktop-Setup-$Version.exe"
if(-not(Test-Path $file)){$file="$base/setup.exe";Invoke-WebRequest "https://github.com/$env:GITHUB_REPOSITORY/releases/download/desktop-commercial-v$Version/Obra-na-Mao-Desktop-Setup-$Version.exe" -OutFile $file}
$install="$env:ProgramFiles\ObraUpdateCI\app"
$p=Start-Process $file -ArgumentList @('/S','/allusers',"/D=$install") -Wait -PassThru
$exe=(Get-ChildItem $install -Filter 'Obra*Desktop.exe'|Select-Object -First 1).FullName
$pw='Ci!9'+[guid]::NewGuid().ToString('N');Write-Output "::add-mask::$pw"
$sec=ConvertTo-SecureString $pw -AsPlainText -Force
New-LocalUser -Name 'ObraCiStd' -Password $sec|Out-Null
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member 'ObraCiStd'
$cred=[pscredential]::new("$env:COMPUTERNAME\ObraCiStd",$sec)
icacls $base /grant "$env:COMPUTERNAME\ObraCiStd:(OI)(CI)M" /T|Out-Null
$i=0
foreach($case in @(@('admin',''),@('comum',''),@('comum-nosandbox','--no-sandbox'),@('comum-nogpu','--disable-gpu'),@('comum-semsandboxgpu','--disable-gpu-sandbox'))){
  $i++;$port=9300+$i;$n=$case[0];$data="$base/data-$n";New-Item -ItemType Directory -Force $data|Out-Null
  icacls $data /grant "$env:COMPUTERNAME\ObraCiStd:(OI)(CI)M"|Out-Null
  "@echo off`r`nchcp 65001 >nul`r`nset ELECTRON_RUN_AS_NODE=`r`nset OBRA_NA_MAO_DATA_DIR=$data`r`nset ARTISYS_QA=1`r`n`"$exe`" --remote-debugging-port=$port --enable-logging=stderr --v=0 --user-data-dir=`"$base/browser-$n`" $($case[1])"|Set-Content "$base/$n.cmd" -Encoding utf8NoBOM
  $a=@{FilePath=$env:ComSpec;ArgumentList=@('/d','/c',"`"$base/$n.cmd`"");WorkingDirectory=$base;RedirectStandardOutput="$out/$n.log";RedirectStandardError="$out/$n.err"}
  if($n -ne 'admin'){$a.Credential=$cred;$a.LoadUserProfile=$true}
  Start-Process @a|Out-Null
  $ok='NAO ABRIU'
  for($k=0;$k -lt 45;$k++){Start-Sleep 1;try{$t=Invoke-RestMethod "http://127.0.0.1:$port/json/list" -TimeoutSec 3;$pg=@($t|Where-Object {$_.type -eq 'page'});if($pg.Count){$ok="ABRIU em $k s | $($pg[0].title) | $($pg[0].url)";break}}catch{}}
  $pr=@(Get-CimInstance Win32_Process|Where-Object {$_.Name -like 'Obra*Desktop.exe'});$pr|Select-Object ProcessId,CommandLine|ConvertTo-Json|Set-Content "$out/$n-proc.json"
  Write-Output "RESULTADO $Version $n => $ok | processos $($pr.Count)"
  $pr|ForEach-Object{Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue};Start-Sleep 2
  Get-Content "$out/$n.err" -ErrorAction SilentlyContinue|Select-Object -First 12|ForEach-Object{"   $_"}
}
