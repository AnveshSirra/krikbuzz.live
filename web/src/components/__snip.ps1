$content = Get-Content -Raw -Path "web/src/components/ScorecardView.tsx"
$i = $content.IndexOf("snapshot.innings")
Write-Output $content.Substring($i, 320)