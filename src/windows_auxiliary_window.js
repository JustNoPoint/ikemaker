'use strict';

const childProcess = require('child_process');

function resizeScript(delta, title) {
  // A Code.exe foreground window is not enough: require an owned auxiliary
  // window with the exact companion title, or leave native sizing to VS Code.
  const encodedTitle = Buffer.from(title, 'utf16le').toString('base64');
  const amount = Math.max(-2000, Math.min(2000, Math.round(Number(delta) || 0)));
  return `$ErrorActionPreference='Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class IKEMakerWindow {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr handle, uint relation);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr handle, System.Text.StringBuilder title, int length);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int width, int height, uint flags);
}
'@
$handle=[IKEMakerWindow]::GetForegroundWindow()
if($handle -eq [IntPtr]::Zero){exit 2}
[uint32]$processId=0
[void][IKEMakerWindow]::GetWindowThreadProcessId($handle,[ref]$processId)
$process=Get-Process -Id $processId -ErrorAction Stop
if([IO.Path]::GetFileName($process.Path) -ine 'Code.exe'){exit 3}
$owner=[IKEMakerWindow]::GetWindow($handle,4)
if($owner -eq [IntPtr]::Zero -or $owner -eq $handle){exit 7}
[uint32]$ownerId=0
[void][IKEMakerWindow]::GetWindowThreadProcessId($owner,[ref]$ownerId)
if($ownerId -ne $processId){exit 7}
$expected=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encodedTitle}'))
$title=[Text.StringBuilder]::new(1024)
if([IKEMakerWindow]::GetWindowText($handle,$title,$title.Capacity) -le 0){exit 8}
$actual=$title.ToString()
if(-not $actual.Equals($expected,[StringComparison]::Ordinal) -and -not $actual.StartsWith($expected+' - ',[StringComparison]::Ordinal)){exit 8}
if([IKEMakerWindow]::IsIconic($handle) -or [IKEMakerWindow]::IsZoomed($handle)){exit 4}
$rect=[IKEMakerWindow+RECT]::new()
if(-not [IKEMakerWindow]::GetWindowRect($handle,[ref]$rect)){exit 5}
$width=[Math]::Max(360,($rect.Right-$rect.Left)+(${amount}))
$height=[Math]::Max(300,$rect.Bottom-$rect.Top)
if([IKEMakerWindow]::GetForegroundWindow() -ne $handle -or [IKEMakerWindow]::GetWindow($handle,4) -ne $owner){exit 9}
if(-not [IKEMakerWindow]::SetWindowPos($handle,[IntPtr]::Zero,0,0,$width,$height,0x0016)){exit 6}`;
}

function resizeActiveAuxiliaryWindowBy(delta, options = {}) {
  if (process.platform !== 'win32' || !Number.isFinite(Number(delta)) || Math.abs(Number(delta)) < 1) return Promise.resolve(false);
  const title = options.title;
  if (typeof title !== 'string' || !title.trim() || title.length > 512) return Promise.resolve(false);
  const execute = options.execFile || childProcess.execFile;
  return new Promise(resolve => {
    execute('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', resizeScript(delta, title)], { windowsHide: true, timeout: 5000 }, error => resolve(!error));
  });
}

module.exports = { resizeScript, resizeActiveAuxiliaryWindowBy };
