$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$start = $content.IndexOf("const inningsSnapshot =")
$endIdx = $content.IndexOf("if (snapshot.deliveries.length === 0)", $start)
$replacement = "export function ScorecardView({ snapshot }: ScorecardViewProps) {`n  const [selectedInnings, setSelectedInnings] = useState<number | undefined>(undefined);`n  const inningsOptions = snapshot.innings.map((entry) => entry.innings);`n  const activeInnings = selectedInnings && inningsOptions.includes(selectedInnings) ? selectedInnings : inningsOptions[inningsOptions.length - 1];`n  const inningsSnapshot = snapshot.innings.find((entry) => entry.innings === activeInnings) ?? snapshot.innings[0]!;`n`n"
$updated = $content.Substring(0, $start) + $replacement + $content.Substring($endIdx)
Set-Content -Path $path -Value $updated -NoNewline -Encoding utf8
Write-Output "done"