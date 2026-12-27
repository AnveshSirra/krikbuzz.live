$content = Get-Content -Raw -Path "web/src/components/ScorecardView.tsx"
$i = $content.IndexOf(".map((innings) => (")
if ($i -lt 0) { $i = $content.IndexOf("snapshot.innings") }
Write-Output $content.Substring([Math]::Max(0, $i - 80), 420)