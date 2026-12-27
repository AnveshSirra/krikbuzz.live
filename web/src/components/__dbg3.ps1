$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "  const activeInningsSnapshot =`n    snapshot.innings.find((entry) => entry.innings === activeInnings) ?? snapshot.innings[0]!;"
Write-Output ("present=" + $content.Contains($old))
$old2 = "  const activeInningsSnapshot ="
$idx = $content.IndexOf($old2)
Write-Output ("idx=" + $idx)