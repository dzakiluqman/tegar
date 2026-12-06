param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("baseline", "optimized")]
  [string]$BranchLabel,

  [string]$TargetUrl = "http://127.0.0.1:4173",
  [string]$OutputDir = "benchmarks/lighthouse-reports"
)

# Pastikan direktori output tersedia
if (-not (Test-Path $OutputDir)) {
  New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

$Timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$MobileOut = Join-Path $OutputDir "lh-$BranchLabel-mobile-$Timestamp"
$DesktopOut = Join-Path $OutputDir "lh-$BranchLabel-desktop-$Timestamp"

Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host " TEGAR Lighthouse Audit [$BranchLabel] -> $TargetUrl" -ForegroundColor Cyan
Write-Host "=========================================================" -ForegroundColor Cyan

Write-Host "`n[1/2] Menjalankan Lighthouse MOBILE (Simulated Throttling)..." -ForegroundColor Yellow
npx --yes lighthouse $TargetUrl `
  --only-categories=performance,accessibility,best-practices,seo `
  --form-factor=mobile `
  --output=html,json `
  --output-path="$MobileOut" `
  --chrome-flags="--headless=new --incognito --no-sandbox"

Write-Host "`n[2/2] Menjalankan Lighthouse DESKTOP..." -ForegroundColor Yellow
npx --yes lighthouse $TargetUrl `
  --preset=desktop `
  --only-categories=performance,accessibility,best-practices,seo `
  --output=html,json `
  --output-path="$DesktopOut" `
  --chrome-flags="--headless=new --incognito --no-sandbox"

Write-Host "`nSelesai! Laporan tersimpan di:" -ForegroundColor Green
Write-Host " - $MobileOut.report.html"
Write-Host " - $DesktopOut.report.html"
