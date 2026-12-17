$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$launcher = (Get-Item -LiteralPath (Join-Path $PSScriptRoot 'open-editor.cjs')).FullName
$destination = Join-Path $project 'Duck Places Editor.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($destination)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$shortcut.WorkingDirectory = $project
$run = "& '" + $node.Replace("'", "''") + "' '" + $launcher.Replace("'", "''") + "'"
$onError = "if (!`$?) { (New-Object -ComObject WScript.Shell).Popup('Unable to open Duck Places Editor. Check Node.js and port 4174.', 0, 'Duck Places Editor', 16) }"
$shortcut.Arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $run + '; ' + $onError + '"'
$shortcut.Description = 'Open the local Duck Places editor'
$shortcut.WindowStyle = 7
$shortcut.Save()
Write-Output $destination
