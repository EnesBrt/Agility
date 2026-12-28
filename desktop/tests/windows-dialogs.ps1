# Only address native dialog controls belonging to the isolated smoke process.
param(
    [Parameter(Mandatory)][string]$Backup
)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true') {
    throw 'An isolated runner is required.'
}

# The WebView's UI Automation tree can omit native buttons on hosted runners.
# Address the common dialog by title, process and handle, then use its
# standard OK / Cancel commands. No keystrokes go to the foreground desktop.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public static class AgilityPicker {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string klass, string title);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint owner);
    [DllImport("user32.dll")]
    static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
    [DllImport("user32.dll")]
    static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll")]
    static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    static extern bool IsWindowEnabled(IntPtr hwnd);
    delegate bool Callback(IntPtr child, IntPtr data);
    [DllImport("user32.dll")]
    static extern bool EnumChildWindows(IntPtr hwnd, Callback match, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr hwnd, StringBuilder buffer, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr hwnd, uint message, int w, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr hwnd, uint message, int w, string text);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr hwnd, uint message, int w, StringBuilder text);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool PostMessage(IntPtr hwnd, uint message, int w, IntPtr child);

    public static IntPtr Find(string title, int pid) {
        IntPtr hwnd = FindWindow("#32770", title);
        uint owner;
        GetWindowThreadProcessId(hwnd, out owner);
        return owner == pid && IsWindowVisible(hwnd) && IsWindowEnabled(hwnd) ? hwnd : IntPtr.Zero;
    }
    static string ClassOf(IntPtr hwnd) {
        var name = new StringBuilder(128);
        GetClassName(hwnd, name, name.Capacity);
        return name.ToString();
    }
    public static bool EnterPath(IntPtr dialog, string path) {
        // The file name is a visible, editable combo. Location and search
        // controls are separate, and the file type selector has no Edit.
        var fields = new List<IntPtr>();
        EnumChildWindows(dialog, delegate(IntPtr child, IntPtr data) {
            if (IsWindowVisible(child) && IsWindowEnabled(child)
                && ClassOf(child) == "Edit" && ClassOf(GetParent(child)) == "ComboBox")
                fields.Add(child);
            return true;
        }, IntPtr.Zero);
        if (fields.Count != 1) return false;
        // Replace the selected contents so the dialog gets the normal edit
        // notification. WM_SETTEXT alone may leave the default name cached.
        SendMessage(fields[0], 0x00B1, 0, new IntPtr(-1)); // EM_SETSEL
        SendMessage(fields[0], 0x00C2, 1, path); // EM_REPLACESEL
        var text = new StringBuilder(path.Length + 2);
        SendMessage(fields[0], 0x000D, text.Capacity, text); // WM_GETTEXT
        return text.ToString() == path;
    }
    public static bool Choose(IntPtr dialog, string title, int pid, bool cancel) {
        if (dialog != Find(title, pid)) return false;
        int id = cancel ? 2 : 1;
        IntPtr button = GetDlgItem(dialog, id);
        if (button == IntPtr.Zero || ClassOf(button) != "Button") {
            EnumChildWindows(dialog, delegate(IntPtr child, IntPtr data) {
                if (IsWindowVisible(child) && IsWindowEnabled(child)
                    && ClassOf(child) == "Button" && GetDlgCtrlID(child) == id) {
                    button = child;
                    return false;
                }
                return true;
            }, IntPtr.Zero);
        }
        if (button != IntPtr.Zero && ClassOf(button) == "Button" && IsWindowEnabled(button)) {
            Console.WriteLine("Invoking dialog button " + id);
            return PostMessage(button, 0x00F5, 0, IntPtr.Zero); // BM_CLICK
        }
        Console.WriteLine("Choosing dialog command " + id);
        return PostMessage(dialog, 0x0111, id, IntPtr.Zero); // WM_COMMAND
    }
}
'@
# The parent launches its disposable webview only after this helper is ready.
[Console]::Out.WriteLine('Agility picker ready')
[Console]::Out.Flush()
[int]$AppProcessId = [Console]::In.ReadLine()
if ($AppProcessId -le 0) { throw 'Missing the smoke workspace process ID.' }
Write-Output "Waiting for the smoke workspace's file picker."
$previous = [IntPtr]::Zero
foreach ($i in 0..3) {
    $title = if ($i -lt 2) { 'Create a backup' } else { 'Choose an Agility backup' }
    for ($attempt = 0; $attempt -lt 220; $attempt++) {
        $dialog = [AgilityPicker]::Find($title, $AppProcessId)
        if ($dialog -ne [IntPtr]::Zero -and $dialog -ne $previous) { break }
        Start-Sleep -Milliseconds 100
    }
    if ($attempt -eq 220) { throw "The dialog '$title' did not appear." }
    $previous = $dialog
    Write-Output "Windows picker $($i + 1) of 4 - $title"
    Start-Sleep -Milliseconds 650
    $cancel = $i % 2 -eq 0
    if (-not $cancel) {
        if ($dialog -ne [AgilityPicker]::Find($title, $AppProcessId) -or
            -not [AgilityPicker]::EnterPath($dialog, $Backup)) {
            throw 'The file name input did not accept the test path.'
        }
        Start-Sleep -Milliseconds 550
    }
    if (-not [AgilityPicker]::Choose($dialog, $title, $AppProcessId, $cancel)) {
        throw 'Failed to operate the file dialog.'
    }
    if ($i -eq 1) {
        for ($retry = 0; $retry -lt 50 -and -not (Test-Path -LiteralPath $Backup); $retry++) {
            Start-Sleep -Milliseconds 100
        }
        if (-not (Test-Path -LiteralPath $Backup)) { throw 'The Windows backup file was not created.' }
        Write-Output 'Verified the Windows backup destination.'
    }
}
