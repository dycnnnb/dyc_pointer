param([string]$Exe = 'Anywhere.exe', [switch]$Source, [string]$Preview, [string]$SourceLog, [switch]$RequireBlur, [switch]$PlanPreview, [switch]$DragResize, [switch]$DragMove, [switch]$StartupOnly)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing,UIAutomationClient,UIAutomationTypes
Add-Type -Name GlassNative -Namespace AnywhereTest -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr hwnd, System.IntPtr insertAfter, int x, int y, int cx, int cy, uint flags);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetWindowLongW(System.IntPtr hwnd, int index);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetDpiForWindow(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, System.IntPtr extra);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetWindowDisplayAffinity(System.IntPtr hwnd, out uint affinity);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(System.IntPtr hwnd, out uint color, out byte alpha, out uint flags);
public static int Opacity(System.IntPtr hwnd) { return GetLayeredWindowAttributes(hwnd, out _, out var alpha, out var flags) && (flags & 2) != 0 ? alpha : -1; }
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr WindowFromPoint(System.Drawing.Point point);
[System.Runtime.InteropServices.DllImport("user32.dll")] static extern System.IntPtr GetAncestor(System.IntPtr hwnd, uint flags);
public static bool OwnsPoint(System.IntPtr hwnd, int x, int y) { return GetAncestor(WindowFromPoint(new System.Drawing.Point(x, y)), 2) == hwnd; }
'@
$project = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$root = [Windows.Automation.AutomationElement]::RootElement
$back = [Windows.Forms.Form]::new()
$back.Text = 'Anywhere glass test backdrop'
$back.FormBorderStyle = 'None'
$back.StartPosition = 'Manual'
$back.Bounds = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$back.ShowInTaskbar = $false
$warm = [Drawing.Color]::FromArgb(250, 130, 100)
$cool = [Drawing.Color]::FromArgb(75, 130, 245)
$back.BackColor = $warm
$band = [Windows.Forms.Panel]::new()
$band.Bounds = [Drawing.Rectangle]::new(0, 0, [int]($back.Width / 2), $back.Height)
$band.BackColor = $cool
$back.Controls.Add($band)

function Wait-For($probe, [string]$description) {
    $deadline = (Get-Date).AddSeconds(25)
    do {
        [Windows.Forms.Application]::DoEvents()
        if ($found = & $probe) { return $found }
        Start-Sleep -Milliseconds 100
    } until ((Get-Date) -gt $deadline)
    throw "Timed out: $description"
}

function Read-GlassFrame($rect) {
    $bitmap = [Drawing.Bitmap]::new([int]$rect.Width, [int]$rect.Height)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.CopyFromScreen([int]$rect.Left, [int]$rect.Top, 0, 0, $bitmap.Size)
        return $bitmap
    } catch { $bitmap.Dispose(); throw } finally { $graphics.Dispose() }
}

function Read-GlassPixel($bitmap, [double]$x, [double]$y) {
    $bitmap.GetPixel([int]($bitmap.Width * $x), [int]($bitmap.Height * $y))
}

function Color-Difference($a, $b) {
    [Math]::Abs([int]$a.R - $b.R) + [Math]::Abs([int]$a.G - $b.G) + [Math]::Abs([int]$a.B - $b.B)
}

function Find-Named($element, [string]$name) {
    $element.FindFirst([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $name))
}

function Confirm-DragMove($window, $hwnd, $rect, $dpi) {
    [void][AnywhereTest.GlassNative]::SetForegroundWindow($hwnd)
    Start-Sleep -Milliseconds 420
    $opacity = [AnywhereTest.GlassNative]::Opacity($hwnd)
    if ($opacity -lt 210 -or $opacity -gt 225) { throw "Expected real window alpha around 86%; got $opacity/255." }
    $x = [int]($rect.Left + $rect.Width * 0.4)
    $y = [int]($rect.Top + 16 * $dpi / 96)
    if (-not [AnywhereTest.GlassNative]::OwnsPoint($hwnd, $x, $y)) { throw 'The chat drag strip is covered.' }
    [void][AnywhereTest.GlassNative]::SetCursorPos($x, $y)
    Start-Sleep -Milliseconds 100
    $direction = if ($back.Right - $rect.Right -gt 160) { 1 } else { -1 }
    $advanced = 0
    [AnywhereTest.GlassNative]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero)
    try {
        Start-Sleep -Milliseconds 100
        for ($step = 1; $step -le 12; $step++) {
            [void][AnywhereTest.GlassNative]::SetCursorPos($x + 12 * $step * $direction, $y + 2 * $step)
            Start-Sleep -Milliseconds 45
            $moved = $window.Current.BoundingRectangle
            if ([Math]::Abs($moved.Left - ($rect.Left + 12 * $step * $direction)) -le 2) { $advanced++ }
            if ($moved.Width -ne $rect.Width -or $moved.Height -ne $rect.Height) { throw 'Moving the chat unexpectedly resized it.' }
            if ($step -in @(4, 8)) {
                for ($sample = 0; $sample -lt 12; $sample++) {
                    [uint32]$affinity = 0
                    if (-not [AnywhereTest.GlassNative]::GetWindowDisplayAffinity($hwnd, [ref]$affinity) -or $affinity -ne 0 -or
                        [AnywhereTest.GlassNative]::Opacity($hwnd) -ne $opacity) {
                        throw 'The window capture or opacity state changed while the mouse was held.'
                    }
                    Start-Sleep -Milliseconds 43
                }
            }
        }
    } finally { [AnywhereTest.GlassNative]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) }
    $null = Wait-For {
        $moved = $window.Current.BoundingRectangle
        [Math]::Abs($moved.Left - ($rect.Left + 144 * $direction)) -le 2 -and [Math]::Abs($moved.Top - ($rect.Top + 24)) -le 2
    } 'the final drag position'
    if ($advanced -lt 10) { throw "The chat kept up with only $advanced of 12 movement samples." }
    "Native drag followed $advanced/12 samples; capture and alpha ($opacity/255) stayed stable through two held pauses."
}

function Confirm-DragResize($window, $hwnd, $rect, $dpi, $prefs) {
    [void][AnywhereTest.GlassNative]::SetForegroundWindow($hwnd)
    $offset = [int](12 * $dpi / 96)
    $x = [int]$rect.Right - $offset
    $y = [int]$rect.Bottom - $offset
    if (-not [AnywhereTest.GlassNative]::OwnsPoint($hwnd, $x, $y)) { throw 'The resize grip is covered.' }
    [void][AnywhereTest.GlassNative]::SetCursorPos($x, $y)
    Start-Sleep -Milliseconds 120
    $dragX = [int]($rect.Width - 240 * $dpi / 96)
    $dragY = [int]($rect.Height - 220 * $dpi / 96)
    [AnywhereTest.GlassNative]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero)
    try {
        Start-Sleep -Milliseconds 100
        for ($step = 1; $step -le 20; $step++) {
            [void][AnywhereTest.GlassNative]::SetCursorPos($x - [int]($dragX * $step / 20), $y - [int]($dragY * $step / 20))
            Start-Sleep -Milliseconds 18
        }
    } finally { [AnywhereTest.GlassNative]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) }
    $bounds = $window.Current.BoundingRectangle
    Write-Host "After physical corner drag: $($bounds.Width) x $($bounds.Height)."
    $null = Wait-For {
        $bounds = $window.Current.BoundingRectangle
        [Math]::Abs($bounds.Width - 280 * $dpi / 96) -le 1 -and [Math]::Abs($bounds.Height - 260 * $dpi / 96) -le 1
    } 'actual drag to minimum size'
    if (-not (Find-Named $window '消息')) { throw 'The composer disappeared at minimum size.' }
    $written = Get-ItemPropertyValue -LiteralPath $prefs -Name ClientSize
    if ([BitConverter]::ToUInt32($written, 0) -ne 280 -or [BitConverter]::ToUInt32($written, 4) -ne 260) {
        throw 'The resized dimensions were not saved.'
    }
    'Actual corner drag reached 280 x 260; the composer is present and the dimensions were saved.'
}

$window = $null
$app = $null
$prefs = 'HKCU:\Software\Anywhere\ChatWindow'
$stored = Get-ItemProperty -LiteralPath $prefs -Name ClientSize -ErrorAction SilentlyContinue
$storedKind = if ($null -ne $stored) { (Get-Item -LiteralPath $prefs).GetValueKind('ClientSize') }
$size = @(360, 328)
if ($stored.ClientSize -is [byte[]] -and $stored.ClientSize.Length -eq 8) {
    $candidate = @([BitConverter]::ToUInt32($stored.ClientSize, 0), [BitConverter]::ToUInt32($stored.ClientSize, 4))
    if ($candidate[0] -ge 280 -and $candidate[1] -ge 260 -and $candidate[0] -le 8192 -and $candidate[1] -le 8192) { $size = $candidate }
}
try {
    $back.Show()
    $back.Activate()
    [Windows.Forms.Application]::DoEvents()
    $start = Get-Date
    if ($Source) {
        $path = (Get-Command python.exe).Source
        $options = @{}
        if ($SourceLog) { $options.RedirectStandardError = $SourceLog }
        $app = Start-Process -FilePath $path -ArgumentList @('-B', ('"' + (Join-Path $project 'Anywhere.pyw') + '"')) -WorkingDirectory $project -WindowStyle Hidden -PassThru @options
    } else {
        $path = (Resolve-Path -LiteralPath $Exe).Path
        $app = Start-Process -FilePath $path -WorkingDirectory $project -PassThru
    }
    $window = Wait-For {
        foreach ($candidate in @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($path)) -ErrorAction SilentlyContinue)) {
            if ($candidate.Path -ne $path -or $candidate.StartTime -lt $start.AddSeconds(-1)) { continue }
            $condition = [Windows.Automation.AndCondition]::new(
                [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, 'Anywhere'),
                [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$candidate.Id)
            )
            $found = $root.FindFirst([Windows.Automation.TreeScope]::Children, $condition)
            if ($found) { return $found }
        }
    } 'Anywhere window'
    $null = Wait-For { Find-Named $window '本地后端已连接' } 'local backend connected'
    $rect = $window.Current.BoundingRectangle
    if ($rect.Left -lt $back.Left -or $rect.Right -gt $back.Right -or $rect.Top -lt $back.Top -or $rect.Bottom -gt $back.Bottom) {
        throw 'The primary display backdrop does not cover the whole app.'
    }
    $band.Width = [int]($rect.Left + $rect.Width * 0.50 - $back.Left)
    $hwnd = [IntPtr]$window.Current.NativeWindowHandle
    if (-not ([AnywhereTest.GlassNative]::GetWindowLongW($hwnd, -20) -band 0x8)) { throw 'The chat did not start topmost.' }
    $dpi = [AnywhereTest.GlassNative]::GetDpiForWindow($hwnd)
    $expectedWidth = [Math]::Min($back.Width, $size[0] * $dpi / 96)
    $expectedHeight = [Math]::Min($back.Height, $size[1] * $dpi / 96)
    if ([Math]::Abs($rect.Width - $expectedWidth) -gt 1 -or [Math]::Abs($rect.Height - $expectedHeight) -gt 1) {
        throw "Unexpected chat dimensions: $($rect.Width) x $($rect.Height) at $dpi DPI."
    }
    Write-Host "Chat started at $($size[0]) x $($size[1]) with native topmost at $dpi DPI."
    if ($StartupOnly) { return }
    if ($DragResize) {
        Confirm-DragResize $window $hwnd $rect $dpi $prefs
        $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
        $window = $null
        if (!$app.WaitForExit(10000)) { throw 'The resized chat did not close before restart.' }
        $app = $null
        $reopenArgs = @('-NoProfile', '-File', $PSCommandPath, '-StartupOnly')
        if ($Source) { $reopenArgs += '-Source' } else { $reopenArgs += @('-Exe', $path) }
        & (Get-Process -Id $PID).Path @reopenArgs
        if ($LASTEXITCODE -ne 0) { throw 'The chat did not restore its resized dimensions.' }
        return
    }
    $back.Activate()
    # Isolate the color fixture from other desktop windows after verifying the chat's own topmost bit.
    [void][AnywhereTest.GlassNative]::SetWindowPos($back.Handle, [IntPtr](-1), 0, 0, 0, 0, 0x13)
    [void][AnywhereTest.GlassNative]::SetWindowPos($hwnd, [IntPtr](-1), 0, 0, 0, 0, 0x13)
    $back.Update()
    [Windows.Forms.Application]::DoEvents()
    # Trigger a real reposition so the settled backdrop uses the test colors even if focus is unchanged.
    [void][AnywhereTest.GlassNative]::SetWindowPos($hwnd, [IntPtr]::Zero, [int]$rect.Left + 2, [int]$rect.Top, 0, 0, 0x15)
    [void][AnywhereTest.GlassNative]::SetWindowPos($hwnd, [IntPtr]::Zero, [int]$rect.Left, [int]$rect.Top, 0, 0, 0x15)
    Start-Sleep -Milliseconds 650
    $valid = $false
    $rawDelta = Color-Difference $warm $cool
    for ($attempt = 0; !$valid -and $attempt -lt 15; $attempt++) {
        $sample = Read-GlassFrame $rect
        try {
            $shellCool = Read-GlassPixel $sample 0.25 0.23
            $shellWarm = Read-GlassPixel $sample 0.75 0.23
            $inputCool = Read-GlassPixel $sample 0.37 0.80
            $inputWarm = Read-GlassPixel $sample 0.73 0.80
            $nearDelta = Color-Difference (Read-GlassPixel $sample 0.493 0.23) (Read-GlassPixel $sample 0.507 0.23)
            $cornerCool = Read-GlassPixel $sample 0.005 0.005
            $cornerWarm = Read-GlassPixel $sample 0.995 0.005
        } finally { $sample.Dispose() }
        $shellDelta = Color-Difference $shellCool $shellWarm
        $inputDelta = Color-Difference $inputCool $inputWarm
        $blurred = $nearDelta -le $shellDelta * 0.65
        $valid = (Color-Difference $cornerCool $cool) -le 10 -and (Color-Difference $cornerWarm $warm) -le 10 -and
            $shellDelta -ge 35 -and $shellDelta -lt $rawDelta - 14 -and $inputDelta -ge 18 -and $inputDelta -lt $shellDelta * 0.82 -and
            $shellWarm.R -gt $shellCool.R -and $inputCool.B -gt $inputWarm.B -and (!$RequireBlur -or $blurred)
        if (!$valid) { Start-Sleep -Milliseconds 53 }
    }
    Write-Host "Desktop color difference: shell=$shellDelta composer=$inputDelta near seam=$nearDelta"
    if (!$valid) { throw 'The sample did not show the expected live glass and controlled backdrop.' }
    if (-not [AnywhereTest.GlassNative]::OwnsPoint($hwnd, [int]($rect.Left + $rect.Width * 0.5), [int]($rect.Top + $rect.Height * 0.5))) {
        throw 'The topmost chat was covered after activating the test backdrop.'
    }
    if ($RequireBlur) {
        for ($index = 0; $index -lt 20; $index++) {
            $sample = Read-GlassFrame $rect
            try {
                $shellChange = Color-Difference (Read-GlassPixel $sample 0.25 0.23) $shellCool
                $inputChange = Color-Difference (Read-GlassPixel $sample 0.73 0.80) $inputWarm
                if ($shellChange -gt 8 -or $inputChange -gt 8) {
                    throw "Backdrop changed at idle sample $index (shell change $shellChange, composer change $inputChange)."
                }
            } finally { $sample.Dispose() }
            Start-Sleep -Milliseconds 43
        }
        'Stable backdrop across 20 idle samples.'
    }
    if ($Preview) {
        if ($PlanPreview) {
            [void][AnywhereTest.GlassNative]::SetForegroundWindow($hwnd)
            $inputBox = Find-Named $window '消息'
            $inputBox.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue('Open Calculator.')
            $send = Wait-For {
                $button = Find-Named $window '发送'
                if ($button -and $button.Current.IsEnabled) { $button }
            } 'send button'
            $send.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
            $null = Wait-For { Find-Named $window '开始实机执行' } 'Qwen plan preview'
            if (!(Find-Named $window '实际执行步骤')) { throw 'Plan table was not available' }
        }
        if (-not [AnywhereTest.GlassNative]::OwnsPoint($hwnd, [int]($rect.Left + $rect.Width * 0.5), [int]($rect.Top + $rect.Height * 0.5))) { throw 'App was obscured before capture' }
        $saved = $false
        for ($attempt = 0; !$saved -and $attempt -lt 9; $attempt++) {
            $bitmap = Read-GlassFrame $rect
            try {
                $coolCorner = Read-GlassPixel $bitmap 0.005 0.005
                $warmCorner = Read-GlassPixel $bitmap 0.995 0.005
                $inside = Read-GlassPixel $bitmap 0.04 0.23
                if ((Color-Difference $coolCorner $cool) -le 10 -and (Color-Difference $warmCorner $warm) -le 10 -and
                    (Color-Difference $inside $cool) -gt 20) {
                    $bitmap.Save($Preview, [Drawing.Imaging.ImageFormat]::Png)
                    $saved = $true
                }
            } finally { $bitmap.Dispose() }
            if (!$saved) { Start-Sleep -Milliseconds 37 }
        }
        if (!$saved) { throw 'Could not capture a frame with the chat visible.' }
    }
    "Both chat surfaces show the live desktop backdrop. Blurred: $blurred."
    if ($DragMove) { Confirm-DragMove $window $hwnd $rect $dpi }
} finally {
    if ($window) { try { $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close() } catch {} }
    if ($app -and -not $app.HasExited) { [void]$app.WaitForExit(10000) }
    $back.Dispose()
    if ($DragResize) {
        if ($null -ne $stored) { (Get-Item -LiteralPath $prefs).SetValue('ClientSize', $stored.ClientSize, $storedKind) }
        else { Remove-ItemProperty -LiteralPath $prefs -Name ClientSize -ErrorAction SilentlyContinue }
    }
}
