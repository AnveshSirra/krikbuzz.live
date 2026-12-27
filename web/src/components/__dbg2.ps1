$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "            />`n          )))`n      ))}"
Write-Output ("present=" + $content.Contains($old))
$start = $content.IndexOf("            />`n          )))")
Write-Output ("start=" + $start)
if ($start -ge 0) {
  Write-Output ($content.Substring($start, 60))
}