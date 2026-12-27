$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "  const activeInningsSnapshot =`n    snapshot.innings.find((entry) => entry.innings === activeInnings) ?? snapshot.innings[0]!;"
$needle = "const activeInningsSnapshot ="
$idx = $content.IndexOf($needle)
if ($idx -lt 0) { Write-Output "not found"; return }
Write-Output ("[" + $content.Substring($idx, 220) + "]")