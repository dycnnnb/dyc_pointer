param([string]$Exe = 'Anywhere.exe', [switch]$Source, [switch]$EdgeSearch, [ValidateRange(1, 4)][int]$Runs = 1, [switch]$RequireWarm)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -Name ChatOrder -Namespace AnywhereTest -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetWindowLongW(System.IntPtr hwnd, int index);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetPhysicalCursorPos(int x, int y);
'@
$project = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$root = [Windows.Automation.AutomationElement]::RootElement
$descendants = [Windows.Automation.TreeScope]::Descendants
$children = [Windows.Automation.TreeScope]::Children
$nameProperty = [Windows.Automation.AutomationElement]::NameProperty
$processProperty = [Windows.Automation.AutomationElement]::ProcessIdProperty

function Find-Named($element, [string]$name) {
    $element.FindFirst($descendants, [Windows.Automation.PropertyCondition]::new($nameProperty, $name))
}

function Wait-For($probe, [int]$seconds, [string]$description) {
    $deadline = (Get-Date).AddSeconds($seconds)
    do {
        $found = & $probe
        if ($found) { return $found }
        Start-Sleep -Milliseconds 220
    } until ((Get-Date) -gt $deadline)
    throw "Timed out: $description"
}

function Invoke-WorkflowTest($window, [int]$run) {
    $hwnd = [IntPtr]$window.Current.NativeWindowHandle
    [void][AnywhereTest.ChatOrder]::SetForegroundWindow($hwnd)
    $inputBox = Find-Named $window '消息'
    $inputBox.SetFocus()
    $instruction = if ($EdgeSearch) { '打开edge并搜索hello' } else { 'Open Calculator.' }
    $stepCount = if ($EdgeSearch) { 7 } else { 4 }
    $expectedResult = if ($EdgeSearch) { '已在 Edge 的新标签页搜索「hello」。' } else { '已核验 Calculator 窗口。' }
    $inputBox.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($instruction)
    $send = Wait-For {
        $button = Find-Named $window '发送'
        if ($button -and $button.Current.IsEnabled) { $button }
    } 8 'send button'
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $send.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    $confirm = Wait-For { Find-Named $window '开始实机执行' } 45 'Qwen plan'
    $planningSeconds = $watch.Elapsed.TotalSeconds
    if (-not (Find-Named $window '实际执行步骤')) { throw 'The execution table is missing' }
    $null = Wait-For {
        if ([AnywhereTest.ChatOrder]::GetForegroundWindow() -ne $hwnd) {
            [void][AnywhereTest.ChatOrder]::SetForegroundWindow($hwnd)
        }
        if ([AnywhereTest.ChatOrder]::GetForegroundWindow() -eq $hwnd) { $true }
    } 5 'test chat in the foreground'
    if (-not ([AnywhereTest.ChatOrder]::GetWindowLongW($hwnd, -20) -band 0x8)) { throw 'The chat is not topmost before the action.' }
    # UI Automation invokes without moving the pointer, unlike pressing the actual confirmation button.
    # Start on the chat header to avoid a stale pointer from the previous run hovering over a result.
    $bounds = $window.Current.BoundingRectangle
    if (-not [AnywhereTest.ChatOrder]::SetPhysicalCursorPos([int]($bounds.Right - 26), [int]($bounds.Top + 12))) {
        throw 'Could not position the pointer on the test chat.'
    }
    $actionStarted = Get-Date
    $watch.Restart()
    $confirm.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    $placement = Wait-For {
        foreach ($file in Get-ChildItem -LiteralPath (Join-Path $project 'backend/runtime/logs') -Filter '*.jsonl' | Where-Object LastWriteTime -ge $actionStarted) {
            $rows = @(Get-Content -LiteralPath $file.FullName | ForEach-Object { $_ | ConvertFrom-Json })
            $failure = $rows | Where-Object { $_.node -eq 'windows_search_step' -and $_.status -eq 'fail' } | Select-Object -First 1
            if ($failure) { throw ('Actual Windows step ' + $failure.step + ': ' + $failure.reason + ' | ' + $file.Name) }
            if ($row = $rows | Where-Object node -eq 'chat_overlay' | Select-Object -First 1) { return $row.reason }
        }
    } 15 'window placement while grounding'
    if ($placement -ne 'lowered' -and -not ([AnywhereTest.ChatOrder]::GetWindowLongW($hwnd, -20) -band 0x8)) {
        throw "Window placement $placement did not keep the chat above other apps."
    }
    Write-Host "Window placement during grounding: $placement"
    $completedLog = Wait-For {
        foreach ($log in Get-ChildItem -LiteralPath (Join-Path $project 'backend/runtime/logs') -Filter '*.jsonl' | Where-Object LastWriteTime -ge $actionStarted) {
            $steps = @(Get-Content -LiteralPath $log.FullName | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object node -eq 'windows_search_step')
            $failed = $steps | Where-Object status -in @('fail', 'unknown') | Select-Object -First 1
            if ($failed) { throw ('Actual Windows step ' + $failed.step + ': ' + $failed.reason + ' | ' + $log.Name) }
            if ($steps.Count -eq $stepCount -and -not ($steps | Where-Object status -ne 'pass')) {
                Write-Host ($log.Name + ': ' + ($steps.reason -join ' / '))
                return $log
            }
        }
    } 110 'real desktop workflow completed and verified'
    $null = Wait-For { Find-Named $window $expectedResult } 8 'terminal UI result'
    $executionSeconds = $watch.Elapsed.TotalSeconds
    if (-not ([AnywhereTest.ChatOrder]::GetWindowLongW($hwnd, -20) -band 0x8)) { throw 'The chat did not restore topmost after the click.' }
    $point = Get-Content -LiteralPath $completedLog.FullName | ForEach-Object { $_ | ConvertFrom-Json } |
        Where-Object { $_.node -eq 'best_v6_point' -and $_.status -eq 'pass' } | Select-Object -Last 1
    $inference = Get-Content -LiteralPath (Join-Path $completedLog.DirectoryName $point.details.inference_log) |
        ForEach-Object { $_ | ConvertFrom-Json } | Where-Object node -eq 'generate' | Select-Object -Last 1
    if ($RequireWarm -and $inference.details.reused_engine -ne $true) {
        throw "Run $run did not reuse the Qwen engine for best-v6."
    }
    Write-Host ('Run {0}: plan {1:N2}s, execute {2:N2}s, total {3:N2}s; locator reused={4}, startup={5:N0}ms' -f
        $run, $planningSeconds, $executionSeconds, ($planningSeconds + $executionSeconds),
        $inference.details.reused_engine, $inference.details.startup_ms)
    "All $stepCount actual Windows steps passed; topmost was restored."
}

$started = Get-Date
if ($Source) {
    $path = (Get-Command python.exe).Source
    $app = Start-Process -FilePath $path -ArgumentList @('-B', ('"' + (Join-Path $project 'Anywhere.pyw') + '"')) -WorkingDirectory $project -WindowStyle Hidden -PassThru
} else {
    $path = (Resolve-Path -LiteralPath $Exe).Path
    $app = Start-Process -FilePath $path -WorkingDirectory $project -PassThru
}
$window = $null
try {
    $window = Wait-For {
        $name = [IO.Path]::GetFileNameWithoutExtension($path)
        foreach ($candidate in @(Get-Process -Name $name -ErrorAction SilentlyContinue)) {
            if ($candidate.Path -ne $path -or $candidate.StartTime -lt $started.AddSeconds(-1)) { continue }
            $filter = [Windows.Automation.AndCondition]::new(
                [Windows.Automation.PropertyCondition]::new($processProperty, [int]$candidate.Id),
                [Windows.Automation.PropertyCondition]::new($nameProperty, 'Anywhere')
            )
            $found = $root.FindFirst($children, $filter)
            if ($found) { return $found }
        }
    } 30 'Anywhere window'
    $null = Wait-For { Find-Named $window '本地后端已连接' } 15 'local backend ready'
    for ($run = 1; $run -le $Runs; $run++) { Invoke-WorkflowTest $window $run }
} finally {
    if ($window) { try { $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close() } catch {} }
    if (-not $app.HasExited) { [void]$app.WaitForExit(10000) }
}
