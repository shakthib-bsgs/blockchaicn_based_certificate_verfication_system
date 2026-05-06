$logPath = 'C:\Users\Sakthi\.gemini\antigravity\brain\67c21455-b8c7-40ca-bb44-d997406e87a6\.system_generated\logs\overview.txt'
$files = @('App.js', 'Issuer.js', 'Verify.js', 'Landing.js', 'Login.js', 'index.css')

foreach ($file in $files) {
    # Find the last line before step_index 723
    $line = Get-Content $logPath | Where-Object { 
        $j = $_ | ConvertFrom-Json
        if ($j.tool_calls -and $j.tool_calls.Count -gt 0) {
            $target = $j.tool_calls[0].args.TargetFile
            return ($j.step_index -lt 723 -and $target -like "*$file" -and ($_ -match 'write_to_file' -or $_ -match 'replace_file_content'))
        }
        return $false
    } | Select-Object -Last 1
    
    if ($line) {
        $json = $line | ConvertFrom-Json
        $content = ""
        if ($json.tool_calls[0].name -eq 'write_to_file') {
            $content = $json.tool_calls[0].args.CodeContent
        } else {
            # For replace_file_content, we might need to be more careful, but usually it was a full replace for these files
            $content = $json.tool_calls[0].args.ReplacementContent
        }
        $content | Out-File -FilePath "e:\AcadPro\${file}_prev.txt" -Encoding utf8
    }
}
