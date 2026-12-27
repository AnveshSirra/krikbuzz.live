$path = "web/src/components/ScorecardView.tsx"
$lines = Get-Content -Path $path
$lines[64] = "          ))"
$lines[65] = "      )}"
Set-Content -Path $path -Value $lines -Encoding utf8
Write-Output ("65=[" + $lines[64] + "]")
Write-Output ("66=[" + $lines[65] + "]")