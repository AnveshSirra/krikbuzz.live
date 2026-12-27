$path = "web/src/components/ScorecardView.tsx"
$lines = Get-Content -Path $path
$lines[288] = "          )"
$lines[289] = "      ))}"
Set-Content -Path $path -Value $lines -Encoding utf8
Write-Output ("289=[" + $lines[288] + "]")
Write-Output ("290=[" + $lines[289] + "]")