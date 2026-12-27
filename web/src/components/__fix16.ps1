$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$start = $content.IndexOf("const activeInningsSnapshot =")
$endIdx = $content.IndexOf("if (snapshot.deliveries.length === 0)", $start)
$block = $content.Substring($start, $endIdx - $start)
$replacement = "const inningsSnapshot = snapshot.innings.find((entry) => entry.innings === activeInnings) ?? snapshot.innings[0]!`n`n  "
$updated = $content.Substring(0, $idx) + $replacement + $content.Substring($endIdx)
Set-Content -Path $path -Value $updated -NoNewline -Encoding utf8
Write-Output "replaced"