$path = "web/src/components/ScorecardView.tsx"
$content = Get-Content -Raw -Path $path
$old = "          .map((innings) => (`n            <InningsCard`n              key={innings.innings}`n              innings={innings}`n              snapshot={snapshot}`n              onInningsChange={setSelectedInnings}`n            />`n          )`n      ))}"
$new = "          .map((innings) => (`n            <InningsCard`n              key={innings.innings}`n              innings={innings}`n              snapshot={snapshot}`n              onInningsChange={setSelectedInnings}`n            />`n          )`n      ))}"
Write-Output ("present=" + $content.Contains($old))
$idx = $content.IndexOf("onInningsChange={setSelectedInnings}")
Write-Output ("idx=" + $idx + " [" + $content.Substring($idx, 120) + "]")