param(
    [string]$WindowsShortcutKey = "CTRL+ALT+M"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$LaunchScript = Join-Path $RepoRoot "scripts\launch_minimote.ps1"

if (-not (Test-Path $LaunchScript)) {
    throw "Launch script not found at $LaunchScript."
}

$Desktop = [Environment]::GetFolderPath("Desktop")
$ShortcutPath = Join-Path $Desktop "MiniMote Web App.lnk"

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = "powershell.exe"
$Shortcut.Arguments = "-ExecutionPolicy Bypass -File `"$LaunchScript`""
$Shortcut.WorkingDirectory = $RepoRoot
$Shortcut.Description = "Launch MiniMote Meeting Intelligence Web App in Browser"
$Shortcut.Hotkey = $WindowsShortcutKey
$Shortcut.Save()

Write-Host "Created shortcut: $ShortcutPath"
Write-Host "Press $WindowsShortcutKey anytime to start MiniMote and open it in your browser!"
