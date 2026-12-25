# Creates CineVault shortcuts on the Desktop and Start Menu
$exePath = Join-Path $PSScriptRoot "..\dist\windows\CineVault.exe"
$resolvedExe = (Resolve-Path $exePath -ErrorAction Stop).Path
$workDir = Split-Path $resolvedExe -Parent

$shell = New-Object -ComObject WScript.Shell
$targets = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "CineVault.lnk"),
    (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\CineVault.lnk")
)

foreach ($lnkPath in $targets) {
    $shortcut = $shell.CreateShortcut($lnkPath)
    $shortcut.TargetPath = $resolvedExe
    $shortcut.WorkingDirectory = $workDir
    $shortcut.IconLocation = "$resolvedExe,0"
    $shortcut.Description = "CineVault — Personal Media Server"
    $shortcut.Save()
    Write-Output "Shortcut created: $lnkPath"
}
