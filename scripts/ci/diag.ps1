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
Add-Type @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public static class W{public delegate bool CB(IntPtr h,IntPtr p);
[DllImport("user32.dll")]public static extern bool EnumWindows(CB c,IntPtr p);
[DllImport("user32.dll")]public static extern bool EnumChildWindows(IntPtr h,CB c,IntPtr p);
[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,StringBuilder l,uint f,uint t,out IntPtr r);
static string T(IntPtr h){var s=new StringBuilder(4000);IntPtr r;SendMessageTimeout(h,13,(IntPtr)4000,s,2,1000,out r);return s.ToString();}
public static string[] All(uint pid){var o=new List<string>();EnumWindows((h,p)=>{uint q;GetWindowThreadProcessId(h,out q);if(q==pid){var t=T(h);if(t!="")o.Add(t);EnumChildWindows(h,(c,z)=>{var u=T(c);if(u!="")o.Add("  "+u);return true;},IntPtr.Zero);}return true;},IntPtr.Zero);return o.ToArray();}}
'@
$prof="$env:SystemDrive\Users\ObraCiStd"
$own="set USERPROFILE=$prof`r`nset APPDATA=$prof\AppData\Roaming`r`nset LOCALAPPDATA=$prof\AppData\Local`r`nset USERNAME=ObraCiStd`r`nset HOMEPATH=\Users\ObraCiStd"
$i=0
foreach($case in @(@('comum-ambiente-admin','',$true),@('comum-ambiente-proprio',$own,$true),@('comum-como-cliente',$own,$false))){
  $i++;$port=9300+$i;$n=$case[0];$data="$base/data-$n";New-Item -ItemType Directory -Force $data|Out-Null
  icacls $data /grant "$env:COMPUTERNAME\ObraCiStd:(OI)(CI)M"|Out-Null
  $extra=if($case[2]){"set OBRA_NA_MAO_DATA_DIR=$data"}else{'set OBRA_NA_MAO_DATA_DIR='}
  $ud=if($case[2]){"--user-data-dir=`"$base/browser-$n`""}else{''}
  "@echo off`r`nchcp 65001 >nul`r`nset ELECTRON_RUN_AS_NODE=`r`n$($case[1])`r`n$extra`r`nset ARTISYS_QA=1`r`n`"$exe`" --remote-debugging-port=$port --enable-logging=stderr $ud"|Set-Content "$base/$n.cmd" -Encoding utf8NoBOM
  Start-Process -FilePath $env:ComSpec -ArgumentList @('/d','/c',"`"$base/$n.cmd`"") -WorkingDirectory $base -RedirectStandardOutput "$out/$n.log" -RedirectStandardError "$out/$n.err" -Credential $cred -LoadUserProfile|Out-Null
  $ok='NAO ABRIU'
  for($k=0;$k -lt 40;$k++){Start-Sleep 1;try{$t=Invoke-RestMethod "http://127.0.0.1:$port/json/list" -TimeoutSec 3;$pg=@($t|Where-Object {$_.type -eq 'page'});if($pg.Count -and $k -gt 5){$ok="ABRIU | $($pg[0].title) | $($pg[0].url)";break}}catch{}}
  $pr=@(Get-CimInstance Win32_Process|Where-Object {$_.Name -like 'Obra*Desktop.exe'})
  Write-Output "RESULTADO $Version $n => $ok | processos $($pr.Count)"
  foreach($x in $pr){[W]::All([uint32]$x.ProcessId)|Select-Object -First 8|ForEach-Object{"   JANELA $_"}}
  if(-not $case[2]){Get-ChildItem "$prof\AppData\Roaming\obra-na-mao-comercial" -ErrorAction SilentlyContinue|ForEach-Object{"   ARQUIVO $($_.Name)"}}
  $pr|ForEach-Object{Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue};Start-Sleep 2
}
