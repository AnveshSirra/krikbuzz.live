$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "              onInningsChange={setSelectedInnings}`n            />`n          )))`n      ))}"
$new = "              onInningsChange={setSelectedInnings}`n            />`n          )))`n      ))}"
if ($content.Contains($old)) {
  Set-Content -Path $path -Value ($content.Replace($old, $new)) -NoNewline -Encoding utf8
  Write-Output "replaced"
} else {
  Write-Output "not found"
}