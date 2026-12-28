# Only address dialog controls belonging to the isolated smoke process.
param(
    [Parameter(Mandatory)][int]$AppProcessId,
    [Parameter(Mandatory)][string]$Backup
)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $AppProcessId -le 0) {
    throw 'An isolated runner is required.'
}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
# A common dialog owned by a WebView is not necessarily a desktop child in
# the accessibility tree. Locate the native top-level dialog first.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AgilityPicker {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string klass, string title);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint owner);
    public static IntPtr Find(string title, int pid) {
        IntPtr hwnd = FindWindow("#32770", title);
        uint owner;
        GetWindowThreadProcessId(hwnd, out owner);
        return owner == pid ? hwnd : IntPtr.Zero;
    }
}
'@
Write-Output "Waiting for the smoke workspace's file picker."
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$buttons = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button)
$inputs = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Edit)

function Find-AgilityPicker([string]$Title, [int]$Previous) {
    for ($attempt = 0; $attempt -lt 240; $attempt++) {
        $handle = [AgilityPicker]::Find($Title, $AppProcessId)
        if ($handle -ne [IntPtr]::Zero -and $handle.ToInt32() -ne $Previous) {
            Start-Sleep -Milliseconds 300
            return [System.Windows.Automation.AutomationElement]::FromHandle($handle)
        }
        Start-Sleep -Milliseconds 100
    }
    throw "The dialog '$Title' did not appear."
}

$previous = 0
foreach ($i in 0..3) {
    $title = if ($i -lt 2) { 'Create a backup' } else { 'Choose an Agility backup' }
    $dialog = Find-AgilityPicker $title $previous
    $previous = $dialog.Current.NativeWindowHandle
    Write-Output "Windows picker $($i + 1) of 4 - $title"
    Start-Sleep -Milliseconds 500
    $cancel = $i % 2 -eq 0
    if (-not $cancel) {
        $field = $dialog.FindAll($descendants, $inputs) | Where-Object {
            $_.Current.Name -like 'File name*' -or $_.Current.AutomationId -eq '1148'
        } | Select-Object -First 1
        if (-not $field) { throw 'The file name input was not found.' }
        $value = $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
        $value.SetValue($Backup)
        if ($value.Current.Value -ne $Backup) { throw 'The picker did not accept the test path.' }
    }
    $buttonId = if ($cancel) { '2' } else { '1' }
    $button = $dialog.FindAll($descendants, $buttons) | Where-Object {
        $_.Current.AutomationId -eq $buttonId -and $_.Current.IsEnabled
    } | Select-Object -First 1
    if (-not $button) { throw "Missing dialog button $buttonId." }
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}
