$lines = Get-Content "web/src/components/ScorecardView.tsx"
for ($i = 0; $i -lt $lines.Length; $i++) {
  $line = $lines[$i]
  $trimmed = $line.Trim()
  if (($trimmed -match '^\)\)\)?\s*$' -or $trimmed -match '^\}\s*$') -and $i -gt 270 -and $i -lt 300) {
    Write-Output (($i + 1).ToString() + ": [" + $line + "]")
  }
}