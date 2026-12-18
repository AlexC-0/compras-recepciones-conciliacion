param([ValidateSet('TAB','SHIFT+TAB','ENTER','ESC','SPACE','CTRL+A','TEXT','SELECT-NEXT')][string]$Key,[string]$Text='',[ValidateRange(1,30)][int]$Count=1)
$ErrorActionPreference='Stop'
Add-Type @"
using System;using System.Text;using System.Runtime.InteropServices;
public class RecoveryInput {
 public delegate bool EnumProc(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]public static extern bool EnumWindows(EnumProc p,IntPtr l);
 [DllImport("user32.dll")]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint id);
 [DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr handle);
 [DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr handle,int command);
 [DllImport("user32.dll")]public static extern bool IsIconic(IntPtr handle);
 [StructLayout(LayoutKind.Sequential)]public struct Keyboard {public ushort vk;public ushort scan;public uint flags;public uint time;public UIntPtr extra;}
 [StructLayout(LayoutKind.Explicit,Size=32)]public struct Union {[FieldOffset(0)]public Keyboard key;}
 [StructLayout(LayoutKind.Sequential)]public struct Input {public uint type;public Union data;}
 [DllImport("user32.dll",SetLastError=true)]public static extern uint SendInput(uint count,Input[] inputs,int size);
 public static void Key(ushort vk,bool up){var i=new Input();i.type=1;i.data.key.vk=vk;i.data.key.flags=up?2u:0u;if(SendInput(1,new[]{i},Marshal.SizeOf(typeof(Input)))!=1)throw new Exception("SendInput rechazado");}
 public static void Tap(ushort vk){Key(vk,false);Key(vk,true);}
 public static void Type(string text){foreach(char ch in text){var i=new Input();i.type=1;i.data.key.scan=ch;i.data.key.flags=4;if(SendInput(1,new[]{i},Marshal.SizeOf(typeof(Input)))!=1)throw new Exception("SendInput rechazado");i.data.key.flags=6;SendInput(1,new[]{i},Marshal.SizeOf(typeof(Input)));}}
}
"@
$recoveryWindows=New-Object System.Collections.Generic.List[System.IntPtr]
[RecoveryInput]::EnumWindows({param($handle,$unused) $caption=New-Object System.Text.StringBuilder 512;[void][RecoveryInput]::GetWindowText($handle,$caption,512);if($caption.ToString() -ceq 'Compras, recepciones y conciliación - Google Chrome'){[uint32]$ownerProcess=0;[void][RecoveryInput]::GetWindowThreadProcessId($handle,[ref]$ownerProcess);$owner=Get-CimInstance Win32_Process -Filter "ProcessId=$ownerProcess";if($owner.ExecutablePath -ceq 'C:\Program Files\Google\Chrome\Application\chrome.exe'){$recoveryWindows.Add($handle)}};return $true},[IntPtr]::Zero)|Out-Null
if($recoveryWindows.Count -ne 1){throw 'No se identifica una única ventana autorizada'}
if([RecoveryInput]::GetForegroundWindow() -ne $recoveryWindows[0]){if([RecoveryInput]::IsIconic($recoveryWindows[0])){[void][RecoveryInput]::ShowWindow($recoveryWindows[0],9)};[void][RecoveryInput]::SetForegroundWindow($recoveryWindows[0])}
$handle=[RecoveryInput]::GetForegroundWindow();$title=New-Object System.Text.StringBuilder 512;[void][RecoveryInput]::GetWindowText($handle,$title,512);[uint32]$windowProcess=0;[void][RecoveryInput]::GetWindowThreadProcessId($handle,[ref]$windowProcess);$process=Get-CimInstance Win32_Process -Filter "ProcessId=$windowProcess"
if($title.ToString() -cne 'Compras, recepciones y conciliación - Google Chrome' -or $process.ExecutablePath -cne 'C:\Program Files\Google\Chrome\Application\chrome.exe'){throw 'La ventana en primer plano no es la ventana autorizada'}
for($index=0;$index -lt $Count;$index++){
 switch($Key){
 'TAB'{[RecoveryInput]::Tap(9)}
 'SHIFT+TAB'{[RecoveryInput]::Key(16,$false);[RecoveryInput]::Tap(9);[RecoveryInput]::Key(16,$true)}
 'ENTER'{[RecoveryInput]::Tap(13)}
 'ESC'{[RecoveryInput]::Tap(27)}
 'SPACE'{[RecoveryInput]::Tap(32)}
 'CTRL+A'{[RecoveryInput]::Key(17,$false);[RecoveryInput]::Tap(65);[RecoveryInput]::Key(17,$true)}
 'TEXT'{[RecoveryInput]::Type($Text)}
 'SELECT-NEXT'{[RecoveryInput]::Tap(32);[RecoveryInput]::Tap(36);[RecoveryInput]::Tap(40);[RecoveryInput]::Tap(13)}
 }
}
@{key=$Key;count=$Count;windowVerified=$true;pid=$windowProcess;method='Windows SendInput'}|ConvertTo-Json -Compress
