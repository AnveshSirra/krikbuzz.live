$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$needle = "const activeInningsSnapshot ="
$idx = $content.IndexOf($needle)
$endIdx = $content.IndexOf("if (snapshot.deliveries.length === 0)", $idx)
$block = $content.Substring($idx, $endIdx - $idx)
Write-Output ("[" + $block.Replace("`r", "").Replace("`n", "\\n") + "]")