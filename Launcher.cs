using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal static class Launcher {
    private static string Probe(string command, string prefix) {
        try {
            var info = new ProcessStartInfo(command, prefix + " -c \"import sys; print(sys.executable if sys.version_info >= (3,9) else '')\"");
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            using (var process = Process.Start(info)) {
                if (!process.WaitForExit(6000)) { process.Kill(); return null; }
                var result = process.StandardOutput.ReadToEnd().Trim();
                return process.ExitCode == 0 && File.Exists(result) ? result : null;
            }
        } catch { return null; }
    }

    private static string FindPython(string folder) {
        var configured = Environment.GetEnvironmentVariable("AUTODIARIES_PYTHON");
        var config = Path.Combine(folder, "python-path.txt");
        if (String.IsNullOrWhiteSpace(configured) && File.Exists(config)) configured = File.ReadAllText(config).Trim().Trim('"');
        if (!String.IsNullOrWhiteSpace(configured)) {
            var executable = configured;
            if (Path.GetFileName(executable).Equals("pythonw.exe", StringComparison.OrdinalIgnoreCase)) executable = Path.Combine(Path.GetDirectoryName(executable), "python.exe");
            var found = Probe(executable, "");
            if (found != null) return found;
        }
        foreach (var candidate in new [] { Path.Combine(folder, "runtime", "python.exe"), Path.Combine(folder, ".venv", "Scripts", "python.exe") }) {
            if (File.Exists(candidate)) { var found = Probe(candidate, ""); if (found != null) return found; }
        }
        var path = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (var directory in path.Split(Path.PathSeparator)) {
            if (directory.IndexOf("WindowsApps", StringComparison.OrdinalIgnoreCase) >= 0) continue;
            foreach (var name in new [] { "py.exe", "python.exe", "python3.exe" }) {
                try {
                    var candidate = Path.Combine(directory.Trim('"'), name);
                    if (!File.Exists(candidate)) continue;
                    var found = Probe(candidate, name == "py.exe" ? "-3" : "");
                    if (found != null) return found;
                } catch { }
            }
        }
        // The standard Python launcher may be available even when Python is not on PATH.
        return Probe("py.exe", "-3");
    }

    private static void CreateShortcut(string folder) {
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        string link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "AutoDiaries 自动手账.lnk");
        object shortcut = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { link });
        shortcut.GetType().InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { Path.Combine(folder, "AutoDiaries.exe") });
        shortcut.GetType().InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { folder });
        shortcut.GetType().InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { Path.Combine(folder, "AutoDiaries.exe") + ",0" });
        shortcut.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, new object[] { });
        MessageBox.Show("桌面快捷方式已创建。", "AutoDiaries");
    }

    [STAThread]
    private static void Main(string[] args) {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        try {
            if (Path.GetFileNameWithoutExtension(Application.ExecutablePath).StartsWith("创建") || (args.Length > 0 && args[0] == "--shortcut")) { CreateShortcut(folder); return; }
            string python = FindPython(folder);
            if (python == null) {
                MessageBox.Show("需要 Python 3.9 或更新版本。请先安装 Python，或把项目交给你的 AI 助手，按 docs/AI_SETUP.md 完成配置。\n\n已安装但仍无法找到？可在本机 python-path.txt 中填写 pythonw.exe 或 python.exe 的路径。", "AutoDiaries", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            string windowless = Path.Combine(Path.GetDirectoryName(python), "pythonw.exe");
            if (File.Exists(windowless)) python = windowless;
            var info = new ProcessStartInfo(python, "\"" + Path.Combine(folder, "launch.py") + "\"");
            info.WorkingDirectory = folder;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(info);
        } catch (Exception error) {
            MessageBox.Show("启动失败：" + error.Message, "AutoDiaries", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
