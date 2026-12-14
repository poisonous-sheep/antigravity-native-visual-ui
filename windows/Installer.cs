using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("Native Visual UI")]
[assembly: AssemblyProduct("Native Visual UI")]
[assembly: AssemblyVersion("1.3.0.0")]
[assembly: AssemblyFileVersion("1.3.0.0")]

internal static class Installer
{
    internal static readonly string[] Hosts = { "antigravity", "codex", "dsh" };
    internal static readonly string[] Titles = { "Antigravity", "Codex", "DeepSeek Harness (dsh)" };

    [STAThread]
    private static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        if (args.Length == 0)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
            return 0;
        }
        if (args.Length != 1 || args[0] != "--smoke-test") return 2;
        try { InTemporaryFolder(SmokeTest); return 0; }
        catch (Exception error) { Console.WriteLine(error.ToString()); return 1; }
    }

    // Only remove the fresh, direct child of Temp created by this invocation.
    private static void InTemporaryFolder(Action<string> run)
    {
        string temp = Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar);
        string name = "NativeVisualUI-" + Guid.NewGuid().ToString("N");
        string work = Path.GetFullPath(Path.Combine(temp, name));
        if (Path.GetDirectoryName(work) != temp || Directory.Exists(work)) throw new IOException(work);
        Directory.CreateDirectory(work);
        try { run(work); }
        finally
        {
            if (Path.GetFullPath(work) == Path.Combine(temp, name) &&
                (File.GetAttributes(work) & FileAttributes.ReparsePoint) == 0)
            {
                // Deep backup trees in the test profile can exceed MAX_PATH on packaged Windows apps.
                string extended = work.StartsWith(@"\\") ? @"\\?\UNC\" + work.Substring(2) : @"\\?\" + work;
                Directory.Delete(extended, true);
            }
        }
    }

    private static string FindNode()
    {
        // Resolve from absolute PATH entries only. Never search beside the downloaded installer.
        foreach (string entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            string dir = entry.Trim().Trim('"');
            if (dir.Length < 3 || dir[1] != ':' || dir[2] != '\\') continue;
            string node = Path.Combine(dir, "node.exe");
            if (File.Exists(node)) return node;
        }
        throw new InvalidOperationException("未找到 Node.js。请安装 Node.js 18 或更高版本，加入 PATH 后重新打开安装器。");
    }

    private static void Unpack(string folder)
    {
        Assembly assembly = Assembly.GetExecutingAssembly();
        foreach (string name in assembly.GetManifestResourceNames())
        {
            string file = Path.GetFullPath(Path.Combine(folder, name));
            if (!file.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Invalid resource name: " + name);
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            using (Stream input = assembly.GetManifestResourceStream(name))
            using (Stream output = File.Open(file, FileMode.CreateNew, FileAccess.Write))
                input.CopyTo(output);
        }
    }

    // All operations, including backups and managed rule changes, use the shared installer.
    internal static string Run(string target, string action, string testHome = null)
    {
        string output = "";
        string node = FindNode();
        InTemporaryFolder(delegate(string folder) {
            Unpack(folder);
            string script = Path.Combine(folder, "scripts", "install.mjs");
            var start = new ProcessStartInfo(node, "\"" + script + "\" --target " + target + " " + action) {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            if (testHome != null)
            {
                var env = start.EnvironmentVariables;
                env["USERPROFILE"] = env["HOME"] = testHome;
                env["CODEX_HOME"] = Path.Combine(testHome, ".codex");
                env["DSH_HOME"] = Path.Combine(testHome, ".dsh");
                env["APPDATA"] = env["LOCALAPPDATA"] = Path.Combine(testHome, "AppData");
                env["PATH"] = "";
                env["NVU_DSH_PROFILE"] = "desktop";
                env.Remove("NODE_OPTIONS");
                start.WorkingDirectory = testHome;
            }
            using (Process process = Process.Start(start))
            {
                Task<string> stdout = process.StandardOutput.ReadToEndAsync();
                Task<string> stderr = process.StandardError.ReadToEndAsync();
                process.WaitForExit();
                output = (stdout.Result + stderr.Result).Trim().Replace("\r\n", "\n").Replace("\n", "\r\n");
                if (process.ExitCode != 0) throw new InvalidOperationException(
                    output.Length == 0 ? "Node.js 执行失败，退出码 " + process.ExitCode : output);
            }
        });
        return output;
    }

    // null = no managed installation, false = installed but switched off.
    internal static bool? Enabled(string host, string testHome = null)
    {
        string home = testHome ?? Environment.GetEnvironmentVariable("USERPROFILE")
            ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string dir = Path.Combine(home, "." + host);
        if (host == "antigravity") dir = Path.Combine(home, @".gemini\config\plugins\native-visual-ui");
        else if (testHome == null)
        {
            string custom = Environment.GetEnvironmentVariable(host.ToUpperInvariant() + "_HOME");
            if (!String.IsNullOrEmpty(custom)) dir = custom;
        }
        string record = Path.Combine(dir, ".native-visual-ui.json");
        if (!File.Exists(record)) return null;
        var data = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(record));
        if ((string)data["host"] != host) throw new InvalidDataException(record);
        return !data.ContainsKey("disabled") || !(bool)data["disabled"];
    }

    private static void SmokeTest(string work)
    {
        string home = Path.Combine(work, "隔离 profile");
        string desktop = Path.Combine(home, @".dsh\profiles\desktop");
        string profile = Path.Combine(desktop, "package.json");
        Directory.CreateDirectory(desktop);
        Directory.CreateDirectory(Path.Combine(home, ".codex"));
        Directory.CreateDirectory(Path.Combine(home, @".gemini\config\plugins"));
        File.WriteAllText(profile, "{\"name\":\"dsh-profile-desktop\",\"dsh\":{\"profile\":{\"bundles\":[\"@deepseek-ai/dsh-base\",\"@deepseek-ai/dsh-web-app\"]}}}");
        Run("auto", "", home);
        if (!File.ReadAllText(profile).Contains("\"dsh-native-visual-ui\"")) throw new Exception("Missing dsh bundle");
        foreach (string host in Hosts)
        {
            if (Enabled(host, home) != true) throw new Exception("Install failed: " + host);
            Run(host, "--disable", home);
            Run("auto", "", home);
            if (Enabled(host, home) != false) throw new Exception("Unexpected activation: " + host);
            Run(host, "--enable", home);
            if (Enabled(host, home) != true) throw new Exception("Enable failed: " + host);
            Run(host, "--uninstall", home);
            if (Enabled(host, home) != null) throw new Exception("Uninstall failed: " + host);
        }
        Run("all", "--uninstall", home);
        if (File.ReadAllText(profile).Contains("\"dsh-native-visual-ui\"")) throw new Exception("Stale dsh bundle");
    }
}

// Keep the standard CheckBox keyboard and accessibility contract.
internal sealed class HostSwitch : CheckBox
{
    internal HostSwitch()
    {
        AutoCheck = false;
        Cursor = Cursors.Hand;
        SetStyle(ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        int h = Height - 8;
        int w = Width - 8;
        using (Brush rail = new SolidBrush(!Enabled ? Color.Silver : Checked ? SetupForm.Accent : Color.SlateGray))
        {
            g.FillEllipse(rail, 4, 4, h, h);
            g.FillRectangle(rail, 4 + h / 2, 4, w - h, h);
            g.FillEllipse(rail, 4 + w - h, 4, h, h);
        }
        g.FillEllipse(Brushes.White, Checked ? 7 + w - h : 7, 7, h - 6, h - 6);
        if (Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g, ClientRectangle);
    }
}

internal sealed class SetupForm : Form
{
    internal static readonly Color Accent = Color.FromArgb(66, 68, 184);
    private static readonly Color Muted = Color.FromArgb(75, 88, 110);
    private readonly HostSwitch[] switches = new HostSwitch[3];
    private readonly Label[] states = new Label[3];
    private readonly Button[] remove = new Button[3];
    private readonly TextBox log;
    private readonly Button refresh, update;
    private bool busy;

    internal SetupForm()
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Microsoft YaHei UI", 10);
        ForeColor = Color.FromArgb(27, 36, 56);
        BackColor = Color.White;
        Text = "Native Visual UI 安装与管理";
        ClientSize = new Size(638, 540);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        ShowIcon = false;
        StartPosition = FormStartPosition.CenterScreen;
        AddText("Native Visual UI", 24, 16, 580, 40, ForeColor, 19, true);
        AddText("打开开关即可安装并启用。关闭开关保留安装记录，可随时重新启用。", 26, 58, 584, 24, Muted, 10);
        string[] hints = {
            "使用内置 generative_ui 在对话中嵌入交互图。",
            "内嵌交互需内置 visualize，其他环境使用离线预览。",
            "重启并开启代码工作工具后使用交互预览。"
        };
        for (int i = 0; i < switches.Length; i++)
        {
            int index = i, y = 99 + i * 76;
            Controls.Add(new Panel { Left = 26, Top = y - 6, Width = 586, Height = 1, BackColor = Color.Gainsboro });
            AddText(Installer.Titles[i], 25, y + 3, 326, 24, ForeColor, 11, true);
            AddText(hints[i], 26, y + 30, 356, 22, Muted, 9);
            states[i] = AddText("", 385, y + 16, 68, 24, Muted, 10);
            switches[i] = new HostSwitch { Left = 455, Top = y + 11, Width = 54, Height = 34,
                AccessibleName = Installer.Titles[i] + " 启用或停用" };
            switches[i].Click += (sender, e) => Change(Installer.Hosts[index], switches[index].Checked ? "--disable" : "--enable");
            Controls.Add(switches[i]);
            remove[i] = AddButton("卸载", 535, y + 11, 77);
            remove[i].AccessibleName = "卸载 " + Installer.Titles[i];
            remove[i].Click += delegate {
                if (MessageBox.Show(this, "确定从 " + Installer.Titles[index] + " 卸载 Native Visual UI？",
                    "确认卸载", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2)
                    == DialogResult.Yes) Change(Installer.Hosts[index], "--uninstall");
            };
        }
        log = new TextBox { Left = 26, Top = 327, Width = 586, Height = 122, Multiline = true, ReadOnly = true,
            BackColor = Color.FromArgb(244, 246, 250), ForeColor = Muted, BorderStyle = BorderStyle.FixedSingle,
            ScrollBars = ScrollBars.Vertical, Font = new Font(Font.FontFamily, 9), AccessibleName = "操作记录",
            Text = "离线安装需要 Node.js 18 或更高版本。\r\n安装器会备份已有规则。更新会保留已停用的状态。\r\n更改后请打开新对话，DeepSeek Harness 需重启并开启代码工作工具。" };
        Controls.Add(log);
        refresh = AddButton("刷新状态", 26, 474, 110);
        refresh.Click += delegate { ReadStatus(); };
        update = AddButton("安装或更新已检测到的客户端", 366, 474, 246);
        update.ForeColor = Color.White;
        update.BackColor = Accent;
        update.FlatAppearance.BorderSize = 0;
        update.Click += delegate { Change("auto", ""); };
        FormClosing += (sender, e) => { if (busy) e.Cancel = true; };
        ReadStatus();
        ResumeLayout(false);
    }

    private Label AddText(string text, int x, int y, int w, int h, Color color, float size, bool bold = false)
    {
        var label = new Label { Text = text, Left = x, Top = y, Width = w, Height = h,
            ForeColor = color, Font = new Font(Font.FontFamily, size, bold ? FontStyle.Bold : FontStyle.Regular) };
        Controls.Add(label);
        return label;
    }

    private Button AddButton(string text, int x, int y, int width)
    {
        var button = new Button { Text = text, Left = x, Top = y, Width = width, Height = 36,
            Cursor = Cursors.Hand, FlatStyle = FlatStyle.Flat, BackColor = Color.White };
        button.FlatAppearance.BorderColor = Color.LightSlateGray;
        Controls.Add(button);
        return button;
    }

    private void ReadStatus()
    {
        refresh.Enabled = update.Enabled = !busy;
        for (int i = 0; i < switches.Length; i++)
        {
            switches[i].Enabled = remove[i].Enabled = false;
            if (busy) continue;
            try
            {
                bool? enabled = Installer.Enabled(Installer.Hosts[i]);
                switches[i].Checked = enabled == true;
                switches[i].Enabled = true;
                remove[i].Enabled = enabled.HasValue;
                states[i].Text = enabled == null ? "未安装" : enabled.Value ? "已启用" : "已停用";
                states[i].ForeColor = enabled == true ? Accent : Muted;
            }
            catch (Exception error)
            {
                states[i].Text = "记录异常";
                states[i].ForeColor = Color.Firebrick;
                log.AppendText("\r\n" + Installer.Titles[i] + " " + error.Message);
            }
        }
    }

    private async void Change(string target, string action)
    {
        if (busy) return;
        busy = true;
        ReadStatus();
        log.ForeColor = Muted;
        log.Text = "正在处理 " + target + "…";
        try
        {
            string result = await Task.Run(() => Installer.Run(target, action));
            log.Text = "操作完成，请打开新对话。dsh 需重启并开启代码工作工具。\r\n" + result;
        }
        catch (Exception error)
        {
            log.ForeColor = Color.Firebrick;
            log.Text = "操作失败，请检查下面的提示。\r\n" + error.Message;
        }
        finally
        {
            busy = false;
            ReadStatus();
        }
    }
}
