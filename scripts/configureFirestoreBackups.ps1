<#
.SYNOPSIS
  Configures automated daily (7-day retention) and weekly (28-day / 4-week retention)
  Cloud Firestore scheduled backups on PayWaka production (`vtu-site-43118`) via Firebase CLI.

.NOTES
  Run manually by the project owner during production deployment.
#>

param(
  [string]$ProjectId = "vtu-site-43118",
  [string]$Database = "(default)"
)

$ErrorActionPreference = "Stop"

Write-Host "Configuring Cloud Firestore backup schedules on project=$ProjectId database=$Database..."

# Daily backup retained for 7 days
npx firebase-tools@latest firestore:backups:schedules:create `
  --project="$ProjectId" `
  --database="$Database" `
  --recurrence=DAILY `
  --retention=7d `
  --non-interactive
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Weekly backup (Sundays) retained for 28 days (4 weeks)
npx firebase-tools@latest firestore:backups:schedules:create `
  --project="$ProjectId" `
  --database="$Database" `
  --recurrence=WEEKLY `
  --day-of-week=SUNDAY `
  --retention=28d `
  --non-interactive
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Listing active Firestore backup schedules:"
npx firebase-tools@latest firestore:backups:schedules:list `
  --project="$ProjectId" `
  --database="$Database" `
  --non-interactive
