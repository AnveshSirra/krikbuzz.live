$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "            />`n          ))}`n      )}"
$new = "            />`n          )))`n      )}"
if ($content.Contains($old)) {
  $content = $content.Replace($old, $new)
  Set-Content -Path $path -Value $content -NoNewline -Encoding utf8
  Write-Output "replaced"
} else {
  Write-Output "not found"
}