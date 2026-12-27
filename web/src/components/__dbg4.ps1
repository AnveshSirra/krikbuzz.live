$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$start = $content.IndexOf("  const activeInningsSnapshot =")
Write-Output $content.Substring($start, 240)