$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "            <InningsCard"
$idx = $content.IndexOf($old)
if ($idx -lt 0) { Write-Output "not found"; return }
$endIdx = $content.IndexOf("`n", $idx + $old.Length)
$next = $content.IndexOf("))", $idx)
Write-Output ("start=" + $idx + " nextClose=" + $next)
Write-Output $content.Substring($idx, $next - $idx + 20)