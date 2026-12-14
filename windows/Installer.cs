using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;

[assembly: AssemblyTitle("Native Visual UI")]
[assembly: AssemblyProduct("Native Visual UI")]
[assembly: AssemblyVersion("1.3.3.0")]
[assembly: AssemblyFileVersion("1.3.3.0")]

internal enum HostState
{
    NotInstalled,
    Enabled,
    Disabled,
    RulesOnly,
    NeedsRepair,
    ReadError
}

internal sealed class DiagnosticItem
{
    internal string Code;
    internal string Message;
    internal string FilePath;
}

internal sealed class HostInspection
{
    internal string Host;
    internal string Directory;
    internal bool Detected;
    internal HostState State;
    internal bool CanRepair;
    internal bool CanUninstall;
    internal string Version;
    internal string Profile;
    internal List<DiagnosticItem> Reasons;
    internal List<DiagnosticItem> Warnings;

    internal HostInspection()
    {
        Reasons = new List<DiagnosticItem>();
        Warnings = new List<DiagnosticItem>();
    }
}

internal sealed class ActionHostResult
{
    internal string Host;
    internal string Action;
    internal int Changes;
    internal string Directory;
    internal HostState State;
    internal string Version;
    internal string Profile;
    internal bool CanRepair;
    internal List<DiagnosticItem> Reasons;
    internal List<DiagnosticItem> Warnings;
    internal List<string> KeptModifiedFiles;

    internal ActionHostResult()
    {
        Reasons = new List<DiagnosticItem>();
        Warnings = new List<DiagnosticItem>();
        KeptModifiedFiles = new List<string>();
    }
}

internal sealed class ActionResult
{
    internal bool Ok;
    internal string Action;
    internal string Target;
    internal string BackupDir;
    internal bool NoInitializedHost;
    internal List<ActionHostResult> Results;
    internal string Log;
    internal string Error;

    internal ActionResult()
    {
        Results = new List<ActionHostResult>();
    }
}

internal static class Installer
{
    internal static readonly string[] Hosts = { "antigravity", "codex", "dsh" };
    internal static readonly string[] Titles = { "Antigravity", "Codex", "DeepSeek Harness (dsh)" };

    private const string PluginName = "native-visual-ui";
    private const string RepoSlug = "poisonous-sheep/antigravity-native-visual-ui";
    private const string SkillRel = "skills/native-visual-ui/SKILL.md";
    private const string RuleRel = "AGENTS.md";
    private const string BundleName = "dsh-native-visual-ui";
    private const string WebAppBundle = "@deepseek-ai/dsh-web-app";
    private const string BeginMarker = "<!-- native-visual-ui:begin -->";
    private const string EndMarker = "<!-- native-visual-ui:end -->";
    private const int MaxSchemaVersion = 2;
    private const int ProcessTimeoutMs = 60000;
    private static readonly string[] DshClientFiles = { "client.js", "index.js", "cordis.patch.yml", "package.json" };
    private static readonly string[] AgRuntimeFiles = {
        "hooks.json", "hooks/bootstrap.mjs", "hooks/pre-invocation.mjs", "hooks/post-tool-use.mjs",
        "hooks/stop.mjs", "hooks/lib/common.mjs", "hooks/lib/hosts.mjs", "hooks/lib/validator.mjs",
        "sidecars/panel/sidecar.json", "sidecars/panel/server.mjs", "sidecars/panel/index.html"
    };
    private static readonly Regex LegacyVersionRegex = new Regex(@"^1\.(?:0|1)\.\d+$", RegexOptions.Compiled);

    [STAThread]
    private static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling", false);
        AppContext.SetSwitch("Switch.System.IO.BlockLongPaths", false);
        if (args.Length == 0)
        {
            var app = new Application();
            var manager = new Manager();
            app.Run(manager.Window);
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
            if (Directory.Exists(work) &&
                Path.GetFullPath(work) == Path.Combine(temp, name) &&
                (File.GetAttributes(work) & FileAttributes.ReparsePoint) == 0)
            {
                // Deep backup trees in the test profile can exceed MAX_PATH on packaged Windows apps.
                string extended = work.StartsWith(@"\\") ? @"\\?\UNC\" + work.Substring(2) : @"\\?\" + work;
                for (int attempt = 0; attempt < 4; attempt++)
                {
                    try { Directory.Delete(extended, true); break; }
                    catch (IOException) { if (attempt == 3) throw; Thread.Sleep(50 * (attempt + 1)); }
                    catch (UnauthorizedAccessException) { if (attempt == 3) throw; Thread.Sleep(50 * (attempt + 1)); }
                }
            }
        }
    }

    private static string FindNode()
    {
        // Resolve from absolute PATH entries only. Never search beside the downloaded installer.
        foreach (string entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            string dir = entry.Trim().Trim('"');
            if (dir.Length < 3 || dir[1] != ':' || (dir[2] != '\\' && dir[2] != '/')) continue;
            string node = Path.Combine(dir, "node.exe");
            if (File.Exists(node)) return node;
        }
        string[] fallbacks = {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"nodejs\node.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\nodejs\node.exe")
        };
        foreach (string candidate in fallbacks)
        {
            if (!String.IsNullOrEmpty(candidate) && File.Exists(candidate)) return candidate;
        }
        throw new InvalidOperationException("未找到 Node.js。请安装 Node.js 18 或更高版本，加入 PATH 后重新打开安装器。");
    }

    private static void Unpack(string folder)
    {
        Assembly assembly = Assembly.GetExecutingAssembly();
        foreach (string name in assembly.GetManifestResourceNames())
        {
            if (name == "Manager.xaml") continue;
            string file = Path.GetFullPath(Path.Combine(folder, name));
            if (!file.StartsWith(folder + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                throw new IOException("Invalid resource name: " + name);
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            using (Stream input = assembly.GetManifestResourceStream(name))
            using (Stream output = File.Open(file, FileMode.CreateNew, FileAccess.Write))
                input.CopyTo(output);
        }
    }

    private static string ResolveHome(string testHome)
    {
        string home = testHome ?? Environment.GetEnvironmentVariable("USERPROFILE")
            ?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        return Path.GetFullPath(home);
    }

    private static string ResolveHostDir(string host, string home, string testHome)
    {
        if (host == "antigravity")
        {
            return Path.GetFullPath(Path.Combine(home, @".gemini\config\plugins\" + PluginName));
        }
        if (testHome == null)
        {
            string custom = Environment.GetEnvironmentVariable(host.ToUpperInvariant() + "_HOME");
            if (!String.IsNullOrEmpty(custom)) return Path.GetFullPath(custom);
        }
        return Path.GetFullPath(Path.Combine(home, "." + host));
    }

    private static string ComputeMutexName(string home)
    {
        using (var sha = SHA256.Create())
        {
            byte[] bytes = sha.ComputeHash(Encoding.UTF8.GetBytes(home.ToLowerInvariant()));
            var sb = new StringBuilder("Local\\NativeVisualUI-", 64);
            for (int i = 0; i < 16; i++) sb.Append(bytes[i].ToString("x2"));
            return sb.ToString();
        }
    }

    // All mutating operations use the shared installer with JSON output and per-home locking.
    internal static ActionResult RunStructured(string target, string action, string testHome = null)
    {
        string home = ResolveHome(testHome);
        string mutexName = ComputeMutexName(home);
        using (var mutex = new Mutex(false, mutexName))
        {
            bool acquired = false;
            try
            {
                try { acquired = mutex.WaitOne(15000); }
                catch (AbandonedMutexException) { acquired = true; }
                if (!acquired)
                {
                    throw new InvalidOperationException("另一个 Native Visual UI 操作正在执行，请稍后再试。");
                }
                return ExecuteInstallerJson(target, action, testHome);
            }
            finally
            {
                if (acquired) mutex.ReleaseMutex();
            }
        }
    }

    internal static string Run(string target, string action, string testHome = null)
    {
        ActionResult res = RunStructured(target, action, testHome);
        return res.Log ?? "";
    }

    private static ActionResult ExecuteInstallerJson(string target, string action, string testHome)
    {
        string rawStdout = "";
        string rawStderr = "";
        int exitCode = 0;
        string node = FindNode();
        InTemporaryFolder(delegate(string folder) {
            Unpack(folder);
            string script = Path.Combine(folder, "scripts", "install.mjs");
            string args = "\"" + script + "\" --target " + target +
                (String.IsNullOrEmpty(action) ? "" : " " + action) + " --json";
            var start = new ProcessStartInfo(node, args) {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            if (testHome != null)
            {
                // .NET Framework ProcessStartInfo.EnvironmentVariables uses a case-insensitive
                // StringDictionary and throws ArgumentException when the process environment
                // contains case-colliding keys (e.g. NO_PROXY and no_proxy). Deduplicate safely.
                var savedCaseCollisions = new List<KeyValuePair<string, string>>();
                var seenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (DictionaryEntry entry in Environment.GetEnvironmentVariables())
                {
                    string k = entry.Key as string;
                    if (k == null) continue;
                    if (!seenKeys.Add(k))
                    {
                        savedCaseCollisions.Add(new KeyValuePair<string, string>(k, entry.Value as string));
                        Environment.SetEnvironmentVariable(k, null);
                    }
                }
                try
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
                finally
                {
                    foreach (KeyValuePair<string, string> kv in savedCaseCollisions)
                    {
                        Environment.SetEnvironmentVariable(kv.Key, kv.Value);
                    }
                }
            }
            using (Process process = Process.Start(start))
            {
                Task<string> stdoutTask = process.StandardOutput.ReadToEndAsync();
                Task<string> stderrTask = process.StandardError.ReadToEndAsync();
                if (!process.WaitForExit(ProcessTimeoutMs))
                {
                    try { process.Kill(); } catch { }
                    throw new TimeoutException("安装器执行超时（超过 60 秒），已终止进程。");
                }
                Task.WaitAll(new Task[] { stdoutTask, stderrTask }, 5000);
                rawStdout = (stdoutTask.IsCompleted ? stdoutTask.Result : "").Trim();
                rawStderr = (stderrTask.IsCompleted ? stderrTask.Result : "").Trim();
                exitCode = process.ExitCode;
            }
        });

        Dictionary<string, object> payload = null;
        if (rawStdout.Length > 0)
        {
            try { payload = ParseJsonObject(rawStdout); }
            catch { payload = null; }
        }
        if (exitCode != 0)
        {
            string message = payload != null ? GetString(payload, "error") : null;
            if (String.IsNullOrEmpty(message))
            {
                string combined = (rawStdout + "\r\n" + rawStderr).Trim();
                message = combined.Length > 0 ? combined : "Node.js 执行失败，退出码 " + exitCode;
            }
            throw new InvalidOperationException(message);
        }
        if (payload == null)
        {
            throw new InvalidDataException("安装器未返回有效的结构化结果：" + rawStdout);
        }
        return ParseActionResult(payload);
    }

    private static ActionResult ParseActionResult(Dictionary<string, object> data)
    {
        var result = new ActionResult();
        result.Ok = GetBool(data, "ok");
        result.Action = GetString(data, "action") ?? "install";
        result.Target = GetString(data, "target") ?? "auto";
        result.BackupDir = GetString(data, "backup");
        result.NoInitializedHost = GetBool(data, "noInitializedHost");
        result.Log = (GetString(data, "log") ?? "").Replace("\r\n", "\n").Replace("\n", "\r\n");
        result.Error = GetString(data, "error");
        ArrayList list = GetArray(data, "results");
        if (list != null)
        {
            foreach (object item in list)
            {
                var map = item as Dictionary<string, object>;
                if (map == null) continue;
                var hr = new ActionHostResult();
                hr.Host = GetString(map, "host");
                hr.Action = GetString(map, "action");
                hr.Changes = GetInt(map, "changes");
                hr.Directory = GetString(map, "dir");
                hr.State = ParseHostState(GetString(map, "state"));
                hr.Version = GetString(map, "version");
                hr.Profile = GetString(map, "profile");
                hr.CanRepair = GetBool(map, "canRepair");
                hr.Reasons = ParseDiagnostics(GetArray(map, "reasons"));
                hr.Warnings = ParseDiagnostics(GetArray(map, "warnings"));
                ArrayList kept = GetArray(map, "keptModifiedFiles");
                if (kept != null)
                {
                    foreach (object k in kept)
                    {
                        var s = k as string;
                        if (!String.IsNullOrEmpty(s)) hr.KeptModifiedFiles.Add(s);
                    }
                }
                result.Results.Add(hr);
            }
        }
        return result;
    }

    private static List<DiagnosticItem> ParseDiagnostics(ArrayList items)
    {
        var list = new List<DiagnosticItem>();
        if (items == null) return list;
        foreach (object entry in items)
        {
            var map = entry as Dictionary<string, object>;
            if (map == null) continue;
            list.Add(new DiagnosticItem {
                Code = GetString(map, "code") ?? "",
                Message = GetString(map, "message") ?? "",
                FilePath = GetString(map, "file")
            });
        }
        return list;
    }

    internal static HostState ParseHostState(string raw)
    {
        if (raw == "enabled") return HostState.Enabled;
        if (raw == "disabled") return HostState.Disabled;
        if (raw == "rules_only") return HostState.RulesOnly;
        if (raw == "needs_repair") return HostState.NeedsRepair;
        if (raw == "read_error") return HostState.ReadError;
        return HostState.NotInstalled;
    }

    internal static string StateLabel(HostState state)
    {
        switch (state)
        {
            case HostState.Enabled: return "已启用";
            case HostState.Disabled: return "已停用";
            case HostState.RulesOnly: return "仅规则";
            case HostState.NeedsRepair: return "需要修复";
            case HostState.ReadError: return "读取异常";
            default: return "未安装";
        }
    }

    internal static string HostTitle(string host)
    {
        for (int i = 0; i < Hosts.Length; i++)
        {
            if (Hosts[i] == host) return Titles[i];
        }
        return host;
    }

    // Backwards-compatible bool? probe: returns true ONLY when genuinely Enabled.
    // null = NotInstalled, false = Disabled / RulesOnly / NeedsRepair, throws on ReadError.
    internal static bool? Enabled(string host, string testHome = null)
    {
        HostInspection info = Inspect(host, testHome);
        if (info.State == HostState.ReadError)
        {
            string msg = info.Reasons.Count > 0 ? info.Reasons[0].Message : "Failed to read installation state.";
            throw new InvalidDataException(msg);
        }
        if (info.State == HostState.NotInstalled) return null;
        return info.State == HostState.Enabled;
    }

    internal static HostState InspectState(string host, string testHome = null)
    {
        return Inspect(host, testHome).State;
    }

    internal static HostInspection[] InspectAll(string testHome = null)
    {
        var list = new HostInspection[Hosts.Length];
        for (int i = 0; i < Hosts.Length; i++) list[i] = Inspect(Hosts[i], testHome);
        return list;
    }

    // Real filesystem & host configuration inspection matching scripts/install.mjs inspectHost().
    internal static HostInspection Inspect(string host, string testHome = null)
    {
        string home = ResolveHome(testHome);
        string dir = ResolveHostDir(host, home, testHome);
        var result = new HostInspection {
            Host = host,
            Directory = dir,
            Detected = DetectHost(host, home, dir, testHome)
        };
        bool native = host == "antigravity";

        string receiptPath = Path.Combine(dir, ".native-visual-ui.json");
        Dictionary<string, object> record = null;
        try
        {
            if (PathExists(receiptPath))
            {
                GuardParents(receiptPath, dir);
                string receiptText = ReadUtf8FileStrict(receiptPath);
                record = ParseJsonObject(receiptText);
                if (GetString(record, "host") != host || !(record.ContainsKey("files") && record["files"] is Dictionary<string, object>))
                {
                    AddReason(result, "invalid_receipt", "安装记录结构无效：" + receiptPath, receiptPath);
                    result.State = HostState.ReadError;
                    return result;
                }
                if (record.ContainsKey("schemaVersion"))
                {
                    int sv = GetInt(record, "schemaVersion");
                    if (sv > MaxSchemaVersion || sv <= 0)
                    {
                        AddReason(result, "invalid_receipt", "不支持的安装记录架构版本（" + sv + "）：" + receiptPath, receiptPath);
                        result.State = HostState.ReadError;
                        return result;
                    }
                }
            }
        }
        catch (Exception ex)
        {
            AddReason(result, "invalid_receipt", "安装记录读取失败：" + ex.Message, receiptPath);
            result.State = HostState.ReadError;
            return result;
        }

        // Case 1: No install record.
        if (record == null)
        {
            if (native)
            {
                return InspectUntrackedAntigravity(dir, result);
            }
            return InspectUntrackedRuleHost(dir, result);
        }

        // Case 2: Valid install record exists.
        bool disabled = GetBool(record, "disabled");
        var trackedFiles = (Dictionary<string, object>)record["files"];
        result.Version = GetString(record, "version");
        result.Profile = GetString(record, "profile");
        result.CanUninstall = true;

        if (native)
        {
            return InspectManagedAntigravity(dir, disabled, trackedFiles, result);
        }

        // Codex & dsh shared rule + skill checks.
        bool canRepair = false;
        bool markersDamaged = false;
        string rulePath = Path.Combine(dir, RuleRel);
        string ruleText = "";
        try
        {
            if (PathExists(rulePath))
            {
                GuardParents(rulePath, dir);
                ruleText = ReadUtf8FileStrict(rulePath);
            }
        }
        catch (Exception ex)
        {
            AddReason(result, "read_error", "规则文件 AGENTS.md 读取失败：" + ex.Message, rulePath);
            result.State = HostState.ReadError;
            return result;
        }

        bool emptyRuleBody;
        string markerState = InspectMarkers(ruleText, out emptyRuleBody);
        if (markerState == "damaged")
        {
            AddReason(result, "damaged_markers", "AGENTS.md 中的标记块已损坏或未独占行，需手动检查。", rulePath);
            markersDamaged = true;
        }
        else if (!disabled && (markerState != "valid" || emptyRuleBody))
        {
            AddReason(result, "missing_rules", "AGENTS.md 缺少托管规则块或内容为空。", rulePath);
            canRepair = true;
        }
        else if (disabled && markerState == "valid")
        {
            AddReason(result, "stale_rules", "当前为停用状态，但 AGENTS.md 仍包含启用规则块。", rulePath);
            canRepair = true;
        }

        string activeSkill = Path.Combine(dir, SkillRel.Replace('/', Path.DirectorySeparatorChar));
        string parkedSkill = activeSkill + ".disabled";
        bool activeSkillOk = IsNonEmptyRegularFile(activeSkill);
        bool activeSkillExists = PathExists(activeSkill);
        bool parkedSkillOk = IsNonEmptyRegularFile(parkedSkill);
        bool parkedSkillExists = PathExists(parkedSkill);

        if (!disabled)
        {
            if (!activeSkillOk)
            {
                AddReason(result, "missing_skill", "缺少技能文件：" + SkillRel, activeSkill);
                canRepair = true;
            }
            if (parkedSkillExists)
            {
                AddReason(result, "stale_disabled_skill", "启用状态下仍残留 .disabled 技能文件。", parkedSkill);
                if (trackedFiles.ContainsKey(SkillRel + ".disabled")) canRepair = true;
            }
        }
        else
        {
            if (activeSkillExists)
            {
                AddReason(result, "stale_active_skill", "停用状态下仍残留启用技能文件。", activeSkill);
                if (trackedFiles.ContainsKey(SkillRel)) canRepair = true;
            }
            if (!parkedSkillOk)
            {
                AddReason(result, "missing_disabled_skill", "缺少停用备份技能文件：" + SkillRel + ".disabled", parkedSkill);
                canRepair = true;
            }
        }

        if (host == "codex")
        {
            if (!disabled && PathExists(Path.Combine(dir, "AGENTS.override.md")))
            {
                AddWarning(result, "codex_override", "检测到 AGENTS.override.md，可能会覆盖 AGENTS.md 规则。", Path.Combine(dir, "AGENTS.override.md"));
            }
            if (result.Reasons.Count > 0)
            {
                result.State = HostState.NeedsRepair;
                result.CanRepair = !markersDamaged && canRepair;
                return result;
            }
            result.State = disabled ? HostState.Disabled : HostState.Enabled;
            return result;
        }

        // DeepSeek Harness (dsh) profile + chat extension inspection.
        return InspectManagedDsh(dir, testHome, disabled, result.Profile, canRepair, markersDamaged, result);
    }

    private static HostInspection InspectUntrackedAntigravity(string dir, HostInspection result)
    {
        string manifestPath = Path.Combine(dir, "plugin.json");
        if (!PathExists(manifestPath))
        {
            foreach (string rel in new[] { "rules/AGENTS.md", SkillRel, "rules/AGENTS.md.disabled", SkillRel + ".disabled" })
            {
                string p = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
                if (PathExists(p)) AddWarning(result, "unmanaged_file", "目标目录存在未托管文件：" + rel, p);
            }
            result.State = HostState.NotInstalled;
            return result;
        }
        try
        {
            GuardParents(manifestPath, dir);
            string text = ReadUtf8FileStrict(manifestPath);
            Dictionary<string, object> manifest = ParseJsonObject(text);
            string pluginName = GetString(manifest, "name");
            string ver = GetString(manifest, "version");
            result.Version = ver;
            bool legacyEligible = pluginName == PluginName &&
                !String.IsNullOrEmpty(ver) && LegacyVersionRegex.IsMatch(ver) &&
                MatchesAllowedOrigin(manifest) &&
                !PathExists(Path.Combine(dir, @"rules\AGENTS.md.disabled")) &&
                !PathExists(Path.Combine(dir, @"skills\native-visual-ui\SKILL.md.disabled"));
            if (legacyEligible)
            {
                AddReason(result, "legacy_untracked", "检测到旧版 v" + ver + " 安装且无安装记录，可一键修复迁移。", manifestPath);
                result.State = HostState.NeedsRepair;
                result.CanRepair = true;
                return result;
            }
            AddReason(result, "unmanaged_conflict", "检测到未托管的同名/未知插件（版本 " + (ver ?? "未知") + "），已保护未覆盖。", manifestPath);
            result.State = HostState.NeedsRepair;
            result.CanRepair = false;
            return result;
        }
        catch (Exception ex)
        {
            AddReason(result, "invalid_manifest", "未托管 plugin.json 无法读取：" + ex.Message, manifestPath);
            result.State = HostState.ReadError;
            return result;
        }
    }

    private static bool MatchesAllowedOrigin(Dictionary<string, object> manifest)
    {
        if (manifest.ContainsKey("repository") && manifest["repository"] != null)
        {
            string repo = manifest["repository"] as string;
            if (repo == null && manifest["repository"] is Dictionary<string, object>)
                repo = GetString((Dictionary<string, object>)manifest["repository"], "url");
            if (String.IsNullOrEmpty(repo) || repo.IndexOf(RepoSlug, StringComparison.Ordinal) < 0) return false;
        }
        if (manifest.ContainsKey("homepage") && manifest["homepage"] != null)
        {
            string hp = manifest["homepage"] as string;
            if (String.IsNullOrEmpty(hp) || hp.IndexOf(RepoSlug, StringComparison.Ordinal) < 0) return false;
        }
        if (manifest.ContainsKey("author") && manifest["author"] != null)
        {
            string author = manifest["author"] as string;
            if (author == null && manifest["author"] is Dictionary<string, object>)
                author = GetString((Dictionary<string, object>)manifest["author"], "name");
            if (author != "poisonous-sheep") return false;
        }
        return true;
    }

    private static HostInspection InspectUntrackedRuleHost(string dir, HostInspection result)
    {
        string rulePath = Path.Combine(dir, RuleRel);
        if (PathExists(rulePath))
        {
            try
            {
                GuardParents(rulePath, dir);
                string text = ReadUtf8FileStrict(rulePath);
                bool emptyBody;
                string markerState = InspectMarkers(text, out emptyBody);
                if (markerState == "damaged")
                {
                    AddReason(result, "damaged_markers", "AGENTS.md 存在损坏的标记块（无安装记录），请手动检查。", rulePath);
                    result.State = HostState.NeedsRepair;
                    result.CanRepair = false;
                    return result;
                }
                if (markerState == "valid")
                {
                    AddReason(result, "untracked_markers", "AGENTS.md 存在残留规则块但缺少安装记录。", rulePath);
                    result.State = HostState.NeedsRepair;
                    result.CanRepair = false;
                    result.CanUninstall = true;
                    return result;
                }
            }
            catch (Exception ex)
            {
                AddReason(result, "read_error", "AGENTS.md 读取失败：" + ex.Message, rulePath);
                result.State = HostState.ReadError;
                return result;
            }
        }
        foreach (string rel in new[] { SkillRel, SkillRel + ".disabled" })
        {
            string p = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
            if (PathExists(p)) AddWarning(result, "unmanaged_file", "目标路径已存在未托管文件：" + rel, p);
        }
        result.State = HostState.NotInstalled;
        return result;
    }

    private static HostInspection InspectManagedAntigravity(string dir, bool disabled, Dictionary<string, object> trackedFiles, HostInspection result)
    {
        bool canRepair = false;
        string manifestPath = Path.Combine(dir, "plugin.json");
        if (!PathExists(manifestPath))
        {
            AddReason(result, "missing_manifest", "缺少插件清单 plugin.json。", manifestPath);
            canRepair = true;
        }
        else
        {
            try
            {
                GuardParents(manifestPath, dir);
                string text = ReadUtf8FileStrict(manifestPath);
                Dictionary<string, object> manifest = ParseJsonObject(text);
                if (GetString(manifest, "name") != PluginName)
                {
                    AddReason(result, "invalid_manifest", "plugin.json 插件标识不匹配。", manifestPath);
                    result.State = HostState.ReadError;
                    return result;
                }
                string mv = GetString(manifest, "version");
                if (!String.IsNullOrEmpty(mv)) result.Version = mv;
                if (GetBool(manifest, "disabled") != disabled)
                {
                    AddReason(result, "manifest_state_mismatch", "plugin.json 的停用状态与安装记录不一致。", manifestPath);
                    canRepair = true;
                }
            }
            catch (Exception ex)
            {
                AddReason(result, "invalid_manifest", "plugin.json 读取失败：" + ex.Message, manifestPath);
                result.State = HostState.ReadError;
                return result;
            }
        }

        var expectedPresent = new List<string>(disabled
            ? new[] { "README.md", "assets/logo.svg", "rules/AGENTS.md.disabled", SkillRel + ".disabled" }
            : new[] { "README.md", "assets/logo.svg", "rules/AGENTS.md", SkillRel });
        expectedPresent.AddRange(AgRuntimeFiles);
        string[] expectedAbsent = disabled
            ? new[] { "rules/AGENTS.md", SkillRel }
            : new[] { "rules/AGENTS.md.disabled", SkillRel + ".disabled" };

        foreach (string rel in expectedPresent)
        {
            string p = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
            if (!IsNonEmptyRegularFile(p))
            {
                AddReason(result, "missing_file", "缺少必要文件：" + rel, p);
                canRepair = true;
            }
        }
        string hooksPath = Path.Combine(dir, "hooks.json");
        if (IsNonEmptyRegularFile(hooksPath))
        {
            try
            {
                GuardParents(hooksPath, dir);
                Dictionary<string, object> hooksCfg = ParseJsonObject(ReadUtf8FileStrict(hooksPath));
                var guardObj = GetObject(hooksCfg, "native-visual-ui-guard");
                bool hooksEnabled = guardObj == null || !guardObj.ContainsKey("enabled") || GetBool(guardObj, "enabled");
                if (hooksEnabled == disabled)
                {
                    AddReason(result, "hooks_state_mismatch", "hooks.json 启用状态与安装记录不一致。", hooksPath);
                    canRepair = true;
                }
            }
            catch (Exception ex)
            {
                AddReason(result, "invalid_hooks_json", "hooks.json 读取失败：" + ex.Message, hooksPath);
                result.State = HostState.ReadError;
                return result;
            }
        }
        foreach (string rel in expectedAbsent)
        {
            string p = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
            if (PathExists(p))
            {
                AddReason(result, "stale_file", "存在与当前状态冲突的残留文件：" + rel, p);
                if (trackedFiles.ContainsKey(rel)) canRepair = true;
            }
        }

        if (result.Reasons.Count > 0)
        {
            result.State = HostState.NeedsRepair;
            result.CanRepair = canRepair;
            return result;
        }
        result.State = disabled ? HostState.Disabled : HostState.Enabled;
        return result;
    }

    private static HostInspection InspectManagedDsh(string dir, string testHome, bool disabled, string recordedProfile,
        bool baseCanRepair, bool markersDamaged, HostInspection result)
    {
        bool canRepair = baseCanRepair;
        string profileName = ResolveDshProfileName(dir, recordedProfile, testHome);
        if (profileName == null)
        {
            AddReason(result, "read_error", "不支持的 Harness profile 名称。", dir);
            result.State = HostState.ReadError;
            return result;
        }
        result.Profile = !String.IsNullOrEmpty(recordedProfile) ? recordedProfile : profileName;

        string profileBase = Path.Combine(dir, "profiles", profileName);
        string profilePkg = Path.Combine(profileBase, "package.json");
        string clientDir = Path.Combine(profileBase, "node_modules", BundleName);
        bool profileExists = PathExists(profilePkg);
        bool hasBundlesArray = false;
        bool hasWebApp = false;
        int bundleCount = 0;

        if (profileExists)
        {
            try
            {
                GuardParents(profilePkg, dir);
                string text = ReadUtf8FileStrict(profilePkg);
                Dictionary<string, object> cfg = ParseJsonObject(text);
                var dshObj = GetObject(cfg, "dsh");
                var profObj = GetObject(dshObj, "profile");
                ArrayList bundles = GetArray(profObj, "bundles");
                if (bundles != null)
                {
                    hasBundlesArray = true;
                    foreach (object item in bundles)
                    {
                        var s = item as string;
                        if (s == WebAppBundle) hasWebApp = true;
                        if (s == BundleName) bundleCount++;
                    }
                }
            }
            catch (Exception ex)
            {
                AddReason(result, "invalid_profile_json", "Harness profile 配置 JSON 无法解析：" + ex.Message, profilePkg);
                result.State = HostState.ReadError;
                return result;
            }
        }

        var missingClients = new List<string>();
        int presentClients = 0;
        foreach (string f in DshClientFiles)
        {
            string p = Path.Combine(clientDir, f);
            if (IsNonEmptyRegularFile(p)) presentClients++;
            else missingClients.Add(f);
        }
        bool allClientsOk = missingClients.Count == 0;
        bool anyClientPresent = presentClients > 0;

        if (disabled)
        {
            if (profileExists && bundleCount > 0)
            {
                AddReason(result, "stale_bundle_registration", "停用状态下 profile 仍注册了 dsh-native-visual-ui。", profilePkg);
                canRepair = true;
            }
            if (!profileExists && anyClientPresent)
            {
                AddReason(result, "orphan_client_files", "profile 缺失但仍残留孤立扩展文件。", clientDir);
                canRepair = true;
            }
            if (result.Reasons.Count > 0)
            {
                result.State = HostState.NeedsRepair;
                result.CanRepair = !markersDamaged && canRepair;
                return result;
            }
            result.State = HostState.Disabled;
            return result;
        }

        // dsh expected enabled: if base rules/skill already broken -> NeedsRepair.
        if (result.Reasons.Count > 0)
        {
            result.State = HostState.NeedsRepair;
            result.CanRepair = !markersDamaged && canRepair;
            return result;
        }

        if (!profileExists)
        {
            if (anyClientPresent)
            {
                AddReason(result, "orphan_client_files", "profile 配置缺失但存在孤立扩展文件，可点击修复清理。", clientDir);
                result.State = HostState.NeedsRepair;
                result.CanRepair = true;
                return result;
            }
            if (!String.IsNullOrEmpty(recordedProfile))
            {
                AddReason(result, "missing_profile", "原 Harness profile（" + recordedProfile + "）缺失，当前仅规则生效，恢复 profile 后可重新启用扩展。", profilePkg);
                result.State = HostState.NeedsRepair;
                result.CanRepair = false;
                return result;
            }
            result.Profile = null;
            AddReason(result, "rules_only", "仅安装了规则与技能；未检测到 Harness profile，初始化后可补装扩展。", profilePkg);
            result.State = HostState.RulesOnly;
            result.CanRepair = false;
            return result;
        }

        if (!hasBundlesArray || !hasWebApp)
        {
            if (!String.IsNullOrEmpty(recordedProfile))
            {
                AddReason(result, "incompatible_profile", "Harness profile 缺少 " + WebAppBundle + "，内置交互扩展未激活。", profilePkg);
                result.State = HostState.NeedsRepair;
                result.CanRepair = false;
                return result;
            }
            result.Profile = null;
            AddReason(result, "rules_only", "仅安装了规则与技能；当前 Harness profile 不包含 " + WebAppBundle + "。", profilePkg);
            result.State = HostState.RulesOnly;
            result.CanRepair = false;
            return result;
        }

        // Compatible profile exists.
        if (String.IsNullOrEmpty(recordedProfile) && bundleCount == 0 && !anyClientPresent)
        {
            result.Profile = profileName;
            AddReason(result, "rules_only_profile_ready", "当前仅安装了规则；已检测到可用 Harness profile（" + profileName + "），可补装内置交互扩展。", profilePkg);
            result.State = HostState.RulesOnly;
            result.CanRepair = true;
            return result;
        }

        if (bundleCount == 0)
        {
            AddReason(result, "missing_bundle_registration", "profile 的 bundles 中缺少 dsh-native-visual-ui 注册项。", profilePkg);
            canRepair = true;
        }
        else if (bundleCount > 1)
        {
            AddReason(result, "duplicate_bundle_registration", "profile 的 bundles 中重复注册了 " + bundleCount + " 次 dsh-native-visual-ui。", profilePkg);
            canRepair = true;
        }

        if (!allClientsOk)
        {
            AddReason(result, "missing_client_files", "缺少内置交互扩展文件：" + String.Join(", ", missingClients.ToArray()), clientDir);
            canRepair = true;
        }
        else
        {
            string clientPkg = Path.Combine(clientDir, "package.json");
            try
            {
                var cpkg = ParseJsonObject(ReadUtf8FileStrict(clientPkg));
                if (GetString(cpkg, "name") != BundleName)
                {
                    AddReason(result, "invalid_client_package", "内置交互扩展 package.json 标识异常。", clientPkg);
                    canRepair = true;
                }
            }
            catch (Exception ex)
            {
                AddReason(result, "invalid_client_package", "内置交互扩展 package.json 无效：" + ex.Message, clientPkg);
                canRepair = true;
            }
        }

        if (String.IsNullOrEmpty(recordedProfile))
        {
            AddReason(result, "unrecorded_profile", "存在扩展注册或文件，但安装记录未记录 profile。", profilePkg);
        }

        if (result.Reasons.Count > 0)
        {
            result.State = HostState.NeedsRepair;
            result.CanRepair = canRepair;
            return result;
        }

        result.State = HostState.Enabled;
        return result;
    }

    private static string ResolveDshProfileName(string dir, string recordedProfile, string testHome)
    {
        if (!String.IsNullOrEmpty(recordedProfile))
        {
            return (recordedProfile == "desktop" || recordedProfile == "web") ? recordedProfile : null;
        }
        string explicitProfile = testHome != null ? "desktop" : Environment.GetEnvironmentVariable("NVU_DSH_PROFILE");
        if (!String.IsNullOrEmpty(explicitProfile))
        {
            return (explicitProfile == "desktop" || explicitProfile == "web") ? explicitProfile : null;
        }
        if (PathExists(Path.Combine(dir, @"profiles\desktop\package.json"))) return "desktop";
        if (PathExists(Path.Combine(dir, @"profiles\web\package.json"))) return "web";
        return "desktop";
    }

    private static bool DetectHost(string host, string home, string dir, string testHome)
    {
        if (host == "antigravity")
        {
            string gemini = Path.Combine(home, ".gemini");
            return Directory.Exists(Path.Combine(gemini, @"config\plugins")) ||
                File.Exists(Path.Combine(gemini, @"bin\agy")) ||
                File.Exists(Path.Combine(gemini, @"bin\agy.exe")) ||
                (testHome == null && OnPath("agy"));
        }
        if (host == "codex")
        {
            return Directory.Exists(dir) || (testHome == null && OnPath("codex"));
        }
        string[] dshMarkers = { "profiles", "skills", "AGENTS.md", "dsh-runtimes" };
        foreach (string item in dshMarkers)
        {
            if (PathExists(Path.Combine(dir, item))) return true;
        }
        return false;
    }

    private static bool OnPath(string command)
    {
        string[] exts = { ".exe", ".cmd", ".ps1" };
        foreach (string entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            string dir = entry.Trim().Trim('"');
            if (String.IsNullOrEmpty(dir)) continue;
            foreach (string ext in exts)
            {
                try { if (File.Exists(Path.Combine(dir, command + ext))) return true; }
                catch { }
            }
        }
        return false;
    }

    private static string InspectMarkers(string original, out bool emptyBody)
    {
        emptyBody = false;
        int a = original.IndexOf(BeginMarker, StringComparison.Ordinal);
        int b = original.IndexOf(EndMarker, StringComparison.Ordinal);
        if (a < 0 && b < 0) return "absent";
        int beginCount = CountOccurrences(original, BeginMarker);
        int endCount = CountOccurrences(original, EndMarker);
        bool beginStartOk = a == 0 || (a > 0 && original[a - 1] == '\n') || (a == 1 && original[0] == '\uFEFF');
        bool beginEndOk = a >= 0 && StartsWithNewline(original, a + BeginMarker.Length);
        bool endStartOk = b > 0 && original[b - 1] == '\n';
        bool endEndOk = b >= 0 && (b + EndMarker.Length == original.Length || StartsWithNewline(original, b + EndMarker.Length));
        if (beginCount != 1 || endCount != 1 || b <= a || !beginStartOk || !beginEndOk || !endStartOk || !endEndOk)
        {
            return "damaged";
        }
        int afterBegin = a + BeginMarker.Length;
        int bodyStart = afterBegin + (afterBegin < original.Length && original[afterBegin] == '\r' ? 2 : 1);
        string inner = bodyStart <= b ? original.Substring(bodyStart, b - bodyStart) : "";
        emptyBody = inner.Trim().Length == 0;
        return "valid";
    }

    private static int CountOccurrences(string text, string token)
    {
        int count = 0, index = 0;
        while ((index = text.IndexOf(token, index, StringComparison.Ordinal)) >= 0)
        {
            count++;
            index += token.Length;
        }
        return count;
    }

    private static bool StartsWithNewline(string text, int index)
    {
        if (index >= text.Length) return false;
        if (text[index] == '\n') return true;
        return text[index] == '\r' && index + 1 < text.Length && text[index + 1] == '\n';
    }

    private static bool PathExists(string path)
    {
        return File.Exists(path) || Directory.Exists(path);
    }

    private static bool IsNonEmptyRegularFile(string path)
    {
        if (!File.Exists(path)) return false;
        var info = new FileInfo(path);
        if ((info.Attributes & FileAttributes.ReparsePoint) != 0) return false;
        if ((info.Attributes & FileAttributes.Directory) != 0) return false;
        return info.Length > 0;
    }

    private static void GuardParents(string file, string rootDir)
    {
        string fullRoot = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar);
        string fullFile = Path.GetFullPath(file);
        if (!fullFile.StartsWith(fullRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
        {
            throw new IOException("路径越界：" + file);
        }
        if (File.Exists(fullFile) && (File.GetAttributes(fullFile) & FileAttributes.ReparsePoint) != 0)
        {
            throw new IOException("拒绝读取符号链接文件：" + fullFile);
        }
        string p = Path.GetDirectoryName(fullFile);
        while (!String.IsNullOrEmpty(p))
        {
            if (Directory.Exists(p) && (File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
            {
                throw new IOException("拒绝访问符号链接目录：" + p);
            }
            if (String.Equals(p.TrimEnd(Path.DirectorySeparatorChar), fullRoot, StringComparison.OrdinalIgnoreCase)) break;
            string parent = Path.GetDirectoryName(p);
            if (String.Equals(parent, p, StringComparison.OrdinalIgnoreCase)) break;
            p = parent;
        }
    }

    private static string ReadUtf8FileStrict(string path)
    {
        if (Directory.Exists(path)) throw new IOException("期望普通文件，实际为目录：" + path);
        byte[] bytes = File.ReadAllBytes(path);
        for (int i = 0; i < bytes.Length; i++)
        {
            if (bytes[i] == 0) throw new InvalidDataException("文件包含 NUL 字节，非有效 UTF-8 文本：" + path);
        }
        int offset = (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF) ? 3 : 0;
        var utf8 = new UTF8Encoding(false, true);
        string decoded = utf8.GetString(bytes, offset, bytes.Length - offset);
        return offset == 3 ? "\uFEFF" + decoded : decoded;
    }

    private static Dictionary<string, object> ParseJsonObject(string text)
    {
        string clean = text.StartsWith("\uFEFF", StringComparison.Ordinal) ? text.Substring(1) : text;
        var serializer = new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };
        object parsed = serializer.DeserializeObject(clean);
        var dict = parsed as Dictionary<string, object>;
        if (dict == null) throw new InvalidDataException("JSON 根节点必须是对象。");
        return dict;
    }

    private static string GetString(Dictionary<string, object> map, string key)
    {
        if (map == null || !map.ContainsKey(key) || map[key] == null) return null;
        return map[key] as string;
    }

    private static bool GetBool(Dictionary<string, object> map, string key)
    {
        if (map == null || !map.ContainsKey(key) || map[key] == null) return false;
        if (map[key] is bool) return (bool)map[key];
        return false;
    }

    private static int GetInt(Dictionary<string, object> map, string key)
    {
        if (map == null || !map.ContainsKey(key) || map[key] == null) return 0;
        if (map[key] is int) return (int)map[key];
        if (map[key] is long) return (int)(long)map[key];
        if (map[key] is double) return (int)(double)map[key];
        return 0;
    }

    private static Dictionary<string, object> GetObject(Dictionary<string, object> map, string key)
    {
        if (map == null || !map.ContainsKey(key)) return null;
        return map[key] as Dictionary<string, object>;
    }

    private static ArrayList GetArray(Dictionary<string, object> map, string key)
    {
        if (map == null || !map.ContainsKey(key)) return null;
        var list = map[key] as ArrayList;
        if (list != null) return list;
        var arr = map[key] as object[];
        if (arr != null) return new ArrayList(arr);
        return null;
    }

    private static void AddReason(HostInspection info, string code, string message, string filePath)
    {
        info.Reasons.Add(new DiagnosticItem { Code = code, Message = message, FilePath = filePath });
    }

    private static void AddWarning(HostInspection info, string code, string message, string filePath)
    {
        info.Warnings.Add(new DiagnosticItem { Code = code, Message = message, FilePath = filePath });
    }

    internal static string FormatDiagnostics(HostInspection[] items)
    {
        var sb = new StringBuilder();
        sb.AppendLine("三端真实文件与配置诊断报告（仅校验本地文件与配置，不代表已验证宿主进程运行）：");
        foreach (HostInspection item in items)
        {
            sb.Append("• ").Append(HostTitle(item.Host)).Append(" [").Append(StateLabel(item.State)).Append("]");
            if (!String.IsNullOrEmpty(item.Version)) sb.Append(" v").Append(item.Version);
            if (!String.IsNullOrEmpty(item.Profile)) sb.Append(" profile=").Append(item.Profile);
            sb.AppendLine();
            sb.Append("  目录: ").AppendLine(item.Directory);
            if (item.Host == "antigravity" && (item.State == HostState.Enabled || item.State == HostState.Disabled))
            {
                sb.AppendLine("  插件组件: Hooks 质检门禁(" + (item.State == HostState.Enabled ? "已启用" : "已随停用关闭") + ") · Sidecar 右侧面板 (sidecar://native-visual-ui/panel/)");
            }
            foreach (DiagnosticItem r in item.Reasons)
            {
                sb.Append("  问题[").Append(r.Code).Append("]: ").AppendLine(r.Message);
            }
            foreach (DiagnosticItem w in item.Warnings)
            {
                sb.Append("  提示[").Append(w.Code).Append("]: ").AppendLine(w.Message);
            }
            if (item.State == HostState.NeedsRepair)
            {
                sb.AppendLine(item.CanRepair ? "  建议: 可点击「一键修复」自动恢复缺失或漂移的托管配置。" : "  建议: 存在受保护的冲突或损坏文件，请先按上述路径手动核对。");
            }
            else if (item.State == HostState.RulesOnly)
            {
                sb.AppendLine(item.CanRepair ? "  建议: 已检测到可用 Harness profile，可点击「一键修复」或打开开关补装内置交互扩展。" : "  建议: 请先启动并初始化 Harness Desktop 后再补装，或点击卸载移除规则。");
            }
        }
        return sb.ToString().TrimEnd();
    }

    private static void SmokeTest(string work)
    {
        string home = Path.Combine(work, "隔离 profile");
        string desktop = Path.Combine(home, @".dsh\profiles\desktop");
        string profile = Path.Combine(desktop, "package.json");
        Directory.CreateDirectory(desktop);
        Directory.CreateDirectory(Path.Combine(home, ".codex"));
        Directory.CreateDirectory(Path.Combine(home, @".gemini\config\plugins"));
        File.WriteAllText(profile, "{\"other\":{\"bundles\":[\"leave-me\"]},\"name\":\"dsh-profile-desktop\",\"dsh\":{\"profile\":{\"bundles\":[\"@deepseek-ai/dsh-base\",\"@deepseek-ai/dsh-web-app\"]}}}");

        ActionResult batch = RunStructured("auto", "", home);
        if (!batch.Ok || batch.Results.Count != 3) throw new Exception("Batch install failed");
        if (!File.ReadAllText(profile).Contains("\"dsh-native-visual-ui\"")) throw new Exception("Missing dsh bundle");

        foreach (string host in Hosts)
        {
            if (InspectState(host, home) != HostState.Enabled || Enabled(host, home) != true)
                throw new Exception("Install state failed: " + host);
            RunStructured(host, "--disable", home);
            RunStructured("auto", "", home);
            if (InspectState(host, home) != HostState.Disabled || Enabled(host, home) != false)
                throw new Exception("Unexpected activation after batch update: " + host);
            RunStructured(host, "--enable", home);
            if (InspectState(host, home) != HostState.Enabled || Enabled(host, home) != true)
                throw new Exception("Enable failed: " + host);
            RunStructured(host, "--uninstall", home);
            if (InspectState(host, home) != HostState.NotInstalled || Enabled(host, home) != null)
                throw new Exception("Uninstall failed: " + host);
        }

        // C1 Codex: missing SKILL.md -> NeedsRepair -> --repair -> Enabled.
        RunStructured("codex", "", home);
        File.Delete(Path.Combine(home, @".codex\skills\native-visual-ui\SKILL.md"));
        HostInspection brokenCodex = Inspect("codex", home);
        if (brokenCodex.State != HostState.NeedsRepair || !brokenCodex.CanRepair || Enabled("codex", home) == true)
            throw new Exception("Expected Codex NeedsRepair on missing SKILL.md, got " + brokenCodex.State);
        RunStructured("codex", "--repair", home);
        if (InspectState("codex", home) != HostState.Enabled)
            throw new Exception("Codex repair did not restore Enabled state");

        // ReadError detection on corrupted receipt.
        string codexReceipt = Path.Combine(home, @".codex\.native-visual-ui.json");
        string savedReceipt = File.ReadAllText(codexReceipt);
        File.WriteAllText(codexReceipt, "{corrupt json");
        if (InspectState("codex", home) != HostState.ReadError)
            throw new Exception("Expected ReadError on corrupted receipt");
        File.WriteAllText(codexReceipt, savedReceipt);
        RunStructured("codex", "--uninstall", home);

        // C1 dsh: rules-only when profile absent -> RulesOnly -> uninstall -> NotInstalled.
        string savedDesktop = desktop + "-saved";
        Directory.Move(desktop, savedDesktop);
        RunStructured("dsh", "", home);
        HostInspection rulesOnlyDsh = Inspect("dsh", home);
        if (rulesOnlyDsh.State != HostState.RulesOnly || !rulesOnlyDsh.CanUninstall || Enabled("dsh", home) == true)
            throw new Exception("Expected dsh RulesOnly without profile, got " + rulesOnlyDsh.State);
        RunStructured("dsh", "--uninstall", home);
        if (InspectState("dsh", home) != HostState.NotInstalled)
            throw new Exception("RulesOnly dsh uninstall failed");
        Directory.Move(savedDesktop, desktop);

        RunStructured("all", "--uninstall", home);
        if (File.ReadAllText(profile).Contains("\"dsh-native-visual-ui\"")) throw new Exception("Stale dsh bundle");
    }
}
