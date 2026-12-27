$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "              onInningsChange={setSelectedInnings}`n            />`n          )))`n      ))}"
Write-Output ("old present: " + $content.Contains($old))
$lines = $content -split "`r?`n"
for ($i = 0; $i -lt $lines.Length; $i++) {
  if ($lines[$i] -match '^\s*\}\)?\)*\s*$') { Write-Output ("line " + ($i + 1) + ": [" + $lines[$i] + "]") }
}