<#
.SYNOPSIS
  Generates a Google Drive OAuth token JSON using rclone for CineVault cloud setup.
.DESCRIPTION
  Runs `rclone authorize "drive"` locally in your Windows browser so you never need
  to enter your Google password on the remote VPS. Paste the printed JSON token into
  `deploy/setup-oracle-ubuntu.sh`.
#>

$ErrorActionPreference = "Stop"

$rclone = Get-Command rclone -ErrorAction SilentlyContinue
if (-not $rclone) {
    Write-Host "rclone is not installed on this PC." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        $ans = Read-Host "Install rclone now with winget? (Y/n)"
        if ($ans -eq "" -or $ans -match "^[yYsS]") {
            winget install --id Rclone.Rclone -e --accept-source-agreements --accept-package-agreements
            $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
            $rclone = Get-Command rclone -ErrorAction SilentlyContinue
        }
    }
}

if (-not $rclone) {
    Write-Host "Please install rclone from https://rclone.org/downloads/ and re-run this script." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "Your browser will open so you can authorize Google Drive for rclone." -ForegroundColor Cyan
Write-Host "After authorizing, copy the single-line JSON block printed below" -ForegroundColor Cyan
Write-Host "and paste it when setup-oracle-ubuntu.sh asks for the OAuth token." -ForegroundColor Cyan
Write-Host ""

& $rclone.Source authorize "drive"
