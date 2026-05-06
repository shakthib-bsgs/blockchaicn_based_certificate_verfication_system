$line = Get-Content 'C:\Users\Sakthi\.gemini\antigravity\brain\67c21455-b8c7-40ca-bb44-d997406e87a6\.system_generated\logs\overview.txt' | Select-Object -Index 205
$json = $line | ConvertFrom-Json
$json.tool_calls[0].args.CodeContent | Out-File -FilePath 'e:\AcadPro\student_prev.js' -Encoding utf8
