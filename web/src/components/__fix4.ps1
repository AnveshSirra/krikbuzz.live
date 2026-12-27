$path = "web/src/components/ScorecardView.tsx"
$lines = Get-Content -Path $path
$lines[285] = "              snapshot={snapshot}"
$lines[286] = "              onInningsChange={setSelectedInnings}"
$lines[287] = "            />"
$lines[288] = "          ))}"
$lines[289] = "      )}"
Set-Content -Path $path -Value $lines -Encoding utf8
Write-Output "done"