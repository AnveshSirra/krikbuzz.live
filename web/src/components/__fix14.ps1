$path = "web/src/components/ScorecardView.tsx"
$lines = Get-Content -Path $path
$lines[287] = "            />"
$lines[288] = "          ))"
$lines[289] = "      ))}"
Set-Content -Path $path -Value $lines -Encoding utf8
Write-Output ("L288=[" + $lines[287] + "]")
Write-Output ("L289=[" + $lines[288] + "]")
Write-Output ("L290=[" + $lines[289] + "]")