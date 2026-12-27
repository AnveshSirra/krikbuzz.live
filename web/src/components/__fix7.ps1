$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "            />`n          ))}`n      )}"
$idx = $content.IndexOf($old)
Write-Output ("idx=" + $idx + " len=" + $old.Length)
if ($idx -ge 0) {
  $new = "            />`n          )))`n      )}"
  $content = $content.Substring(0, $idx) + $new + $content.Substring($idx + $old.Length)
  Set-Content -Path $path -Value $content -NoNewline -Encoding utf8
  Write-Output "replaced"
} else {
  Write-Output "not found"
}