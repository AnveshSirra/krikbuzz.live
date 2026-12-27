$path = "web/src/components/ScorecardView.tsx"
$lines = Get-Content -Path $path
for ($i = 0; $i -lt $lines.Length; $i++) {
  if ($lines[$i].Trim() -eq ')') { Write-Output (($i + 1).ToString() + ": [)]") }
  if ($lines[$i].Trim() -eq '))}') { Write-Output (($i + 1).ToString() + ": [))]}") }
}