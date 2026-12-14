using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal sealed class Manager
{
    internal readonly Window Window;
    private readonly ItemsControl clients;
    private readonly TextBox log;
    private readonly TextBlock notice;
    private readonly Border noticeBanner;
    private readonly System.Windows.Shapes.Path noticeIcon;
    private readonly ImageSource[] icons = new ImageSource[3];
    private HostInspection[] latest = new HostInspection[3];
    private bool dark, busy;
    private string noticeTone = "normal";
    private const string DefaultNote = "打开开关即可安装并启用。更改在新对话中生效，dsh 需重启并开启代码工作工具。";

    private T Find<T>(string name) where T : FrameworkElement { return (T)Window.FindName(name); }
    private Button ButtonFor(string name) { return Find<Button>(name); }
    private static Color ColorOf(string hex) { return (Color)ColorConverter.ConvertFromString(hex); }
    private static Brush Solid(string hex)
    {
        var b = new SolidColorBrush(ColorOf(hex));
        b.Freeze();
        return b;
    }
    private static Brush Gradient(string startHex, string endHex)
    {
        var g = new LinearGradientBrush(ColorOf(startHex), ColorOf(endHex), new Point(0, 0), new Point(1, 1));
        g.Freeze();
        return g;
    }
    private Brush ThemeBrush(string key) { return (Brush)Window.Resources[key]; }

    internal Manager()
    {
        using (Stream view = Assembly.GetExecutingAssembly().GetManifestResourceStream("Manager.xaml"))
            Window = (Window)XamlReader.Load(view);
        var area = SystemParameters.WorkArea;
        double scale = Math.Min(1, Math.Min((area.Width - 16) / Window.Width, (area.Height - 18) / Window.Height));
        Window.Width *= scale;
        Window.Height *= scale;
        clients = Find<ItemsControl>("Clients");
        log = Find<TextBox>("Log");
        notice = Find<TextBlock>("Notice");
        noticeBanner = Find<Border>("NoticeBanner");
        noticeIcon = Find<System.Windows.Shapes.Path>("NoticeIcon");
        Find<TextBlock>("Version").Text = "v" + Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        Window.Icon = Find<Image>("Mark").Source = Artwork.Mark();
        for (var i = 0; i < icons.Length; ++i) icons[i] = Artwork.ClientIcon(i);
        SetTheme(false);
        Inform(DefaultNote, "normal");
        log.Text = "需要 Node.js 18 或更高版本。安装前自动备份已有规则。\r\n批量更新会保留已关闭的状态。状态检测基于本地真实文件与配置。\r\n";
        ReadStatus(true, true);
        ButtonFor("Minimize").Click += delegate { Window.WindowState = WindowState.Minimized; };
        ButtonFor("CloseApp").Click += delegate { Window.Close(); };
        ButtonFor("Theme").Click += delegate { SetTheme(!dark); ReadStatus(false, false); };
        ButtonFor("Refresh").Click += delegate {
            bool healthy = ReadStatus(true, true);
            if (healthy) Inform("已刷新客户端状态  ·  " + DateTime.Now.ToString("HH:mm:ss"), "normal");
        };
        ButtonFor("Diagnose").Click += delegate { RunDiagnostics(); };
        ButtonFor("Repair").Click += delegate { RepairAll(); };
        ButtonFor("Update").Click += delegate { Change(-1, ""); };
        ButtonFor("Details").Click += delegate { History(Find<Grid>("Home").IsVisible); };
        ButtonFor("Copy").Click += delegate {
            var button = ButtonFor("Copy");
            try { Clipboard.SetText(log.Text); button.Content = "已复制"; }
            catch (System.Runtime.InteropServices.COMException) { button.Content = "复制失败，点击重试"; }
        };
        clients.AddHandler(ButtonBase.ClickEvent, new RoutedEventHandler(ClientClicked));
        Window.PreviewKeyDown += (sender, e) => {
            if (e.Key == Key.Escape && Find<Grid>("History").IsVisible) { History(false); e.Handled = true; }
            if (e.Key == Key.F5 && !busy)
            {
                if (ReadStatus(true, true)) Inform("已刷新客户端状态  ·  " + DateTime.Now.ToString("HH:mm:ss"), "normal");
                e.Handled = true;
            }
        };
        Window.Closing += (sender, e) => e.Cancel = busy;
    }

    private void History(bool show)
    {
        Find<Grid>("Home").Visibility = show ? Visibility.Collapsed : Visibility.Visible;
        Find<Grid>("History").Visibility = show ? Visibility.Visible : Visibility.Collapsed;
        Find<TextBlock>("DetailsText").Text = show ? "返回客户端" : "操作记录";
        ButtonFor("Copy").Content = "复制记录";
        if (show) log.ScrollToEnd();
    }

    private void SetTheme(bool night)
    {
        dark = night;
        var tones = new [] {
            new [] {"Paper", "#F4F6FB", "#0E111B"},
            new [] {"Panel", "#FFFFFF", "#161B2B"},
            new [] {"LogBg", "#F8FAFD", "#101420"},
            new [] {"Ink", "#12182B", "#F1F4FF"},
            new [] {"Muted", "#5D6882", "#9AA5C2"},
            new [] {"Edge", "#E3E8F2", "#262D42"},
            new [] {"WindowEdge", "#D5DDEC", "#2E3650"},
            new [] {"Hover", "#ECEFF8", "#222940"},
            new [] {"RowHover", "#F7F9FE", "#1C2236"},
            new [] {"Accent", "#554EE8", "#6C66FF"},
            new [] {"Tag", "#ECEBFF", "#252348"},
            new [] {"TagBorder", "#DCD9FF", "#3A3770"},
            new [] {"Link", "#4A43CE", "#C8C4FF"},
            new [] {"MetaBg", "#EFF2F9", "#20273C"},
            new [] {"MetaInk", "#596480", "#9AA7C4"},
            new [] {"Rail", "#CBD2E0", "#384159"},
            new [] {"ChipMuted", "#F1F4FA", "#1F263B"},
            new [] {"ChipMutedBorder", "#DFE5F0", "#2F3750"},
            new [] {"ChipGhost", "#F7F8FC", "#181E30"},
            new [] {"ChipGhostBorder", "#E6EBF4", "#272F46"},
            new [] {"Mint", "#E6F9F0", "#11302A"},
            new [] {"MintBorder", "#BDECD6", "#1D5A4C"},
            new [] {"Green", "#056D4F", "#6EE7C3"},
            new [] {"Dot", "#10B981", "#34D399"},
            new [] {"WarnBg", "#FFF6E3", "#332712"},
            new [] {"WarnBorder", "#F5D999", "#63491B"},
            new [] {"WarnInk", "#945400", "#FCD383"},
            new [] {"WarnDot", "#E08B00", "#F59E0B"},
            new [] {"RepairBg", "#FFF0E8", "#382018"},
            new [] {"RepairBorder", "#F7C6AE", "#6B3724"},
            new [] {"RepairInk", "#B53D12", "#FDBA8C"},
            new [] {"RepairDot", "#EA580C", "#FB923C"},
            new [] {"Damage", "#FEECEC", "#3B1A24"},
            new [] {"DamageBorder", "#F7C0C4", "#6E2C3E"},
            new [] {"Red", "#B4233C", "#FF96A8"},
            new [] {"BannerBg", "#FFFFFF", "#161B2B"},
            new [] {"BannerBorder", "#E3E8F2", "#262D42"},
            new [] {"ScrollThumb", "#C8D0E0", "#333C54"},
            new [] {"ScrollThumbHover", "#A4B0C8", "#4B5675"}
        };
        foreach (var tone in tones) Window.Resources[tone[0]] = Solid(tone[dark ? 2 : 1]);
        Window.Resources["PrimaryGrad"] = dark ? Gradient("#736DFF", "#564EEB") : Gradient("#645DF6", "#4A41DF");
        Window.Resources["PrimaryHoverGrad"] = dark ? Gradient("#827CFF", "#645DF5") : Gradient("#564EEA", "#3F36CC");
        Artwork.DrawWaves(Find<Canvas>("Waves"), dark);
        Find<System.Windows.Shapes.Path>("ThemeIcon").Data = Geometry.Parse(dark
            ? "M9 5A4 4 0 1 1 8.99 5 M9 0V2 M9 16V18 M0 9H2 M16 9H18 M2.7 2.7L4.1 4.1 M13.9 13.9L15.3 15.3 M2.7 15.3L4.1 13.9 M13.9 4.1L15.3 2.7"
            : "M8 1A8 8 0 1 0 17 10A7 7 0 0 1 8 1Z");
        ButtonFor("Theme").ToolTip = dark ? "切换到浅色主题" : "切换到深色主题";
        ApplyNoticeTone();
    }

    private void ClientClicked(object sender, RoutedEventArgs e)
    {
        var source = e.OriginalSource as ButtonBase;
        if (source == null || busy) return;
        int i = clients.Items.IndexOf(source.DataContext);
        if (i < 0 || i >= latest.Length || latest[i] == null) return;
        HostInspection info = latest[i];
        var toggle = source as CheckBox;
        if (toggle != null)
        {
            if (info.State == HostState.Enabled)
            {
                Change(i, "--disable");
            }
            else if (info.State == HostState.NeedsRepair)
            {
                if (info.CanRepair) Change(i, "--repair");
                else
                {
                    RunDiagnostics();
                    Inform(Installer.Titles[i] + " 存在需手动核对的冲突或损坏文件，已将详情写入操作记录。", "error");
                }
            }
            else if (info.State == HostState.RulesOnly || info.State == HostState.Disabled || info.State == HostState.NotInstalled)
            {
                Change(i, "--enable");
            }
        }
        else if (MessageBox.Show(Window, "确定从 " + Installer.Titles[i] + " 卸载 Native Visual UI？\n如果只是暂时停用，可以关闭开关。",
            "确认卸载", MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No) == MessageBoxResult.Yes)
        {
            Change(i, "--uninstall");
        }
    }

    private bool ReadStatus(bool logErrors, bool updateNotice)
    {
        var rows = new object[3];
        int enabledCount = 0, readErrorCount = 0, repairCount = 0, repairableCount = 0, rulesOnlyCount = 0;
        string[] defaultHints = {
            "在对话中直接展示图表与交互演示",
            "优先使用内嵌交互，支持离线预览",
            "在回复末尾展示交互卡片，需开启代码工作工具"
        };
        for (int i = 0; i < rows.Length; i++)
        {
            HostInspection info;
            try
            {
                info = Installer.Inspect(Installer.Hosts[i]);
            }
            catch (Exception ex)
            {
                info = new HostInspection {
                    Host = Installer.Hosts[i],
                    State = HostState.ReadError
                };
                info.Reasons.Add(new DiagnosticItem { Code = "exception", Message = ex.Message });
            }
            latest[i] = info;

            HostState state = info.State;
            bool isEnabled = state == HostState.Enabled;
            bool isDisabled = state == HostState.Disabled;
            bool isError = state == HostState.ReadError;
            bool isRulesOnly = state == HostState.RulesOnly;
            bool isNeedsRepair = state == HostState.NeedsRepair;

            if (isEnabled) enabledCount++;
            if (isError)
            {
                readErrorCount++;
                if (logErrors)
                {
                    string reasonText = info.Reasons.Count > 0 ? info.Reasons[0].Message : "未知读取异常";
                    Record(Installer.Titles[i] + "  ·  读取异常", reasonText);
                }
            }
            if (isNeedsRepair) repairCount++;
            if (isRulesOnly) rulesOnlyCount++;
            if (info.CanRepair) repairableCount++;

            string hint = defaultHints[i];
            if ((isError || isRulesOnly || isNeedsRepair) && info.Reasons.Count > 0)
            {
                hint = info.Reasons[0].Message;
            }
            string statusTip = BuildStatusTip(info);
            bool canChange = !isError && (!isNeedsRepair || info.CanRepair);

            string chipKey = isError ? "Damage" : isEnabled ? "Mint" : isNeedsRepair ? "RepairBg" :
                isRulesOnly ? "WarnBg" : isDisabled ? "ChipMuted" : "ChipGhost";
            string chipBorderKey = isError ? "DamageBorder" : isEnabled ? "MintBorder" : isNeedsRepair ? "RepairBorder" :
                isRulesOnly ? "WarnBorder" : isDisabled ? "ChipMutedBorder" : "ChipGhostBorder";
            string toneKey = isError ? "Red" : isEnabled ? "Green" : isNeedsRepair ? "RepairInk" :
                isRulesOnly ? "WarnInk" : "Muted";
            string dotKey = isError ? "Red" : isEnabled ? "Dot" : isNeedsRepair ? "RepairDot" :
                isRulesOnly ? "WarnDot" : "Muted";
            string hintToneKey = isError ? "Red" : isNeedsRepair ? "RepairInk" : isRulesOnly ? "WarnInk" : "Muted";

            string metaText = BuildMetaText(info);
            Brush tile = i == 1
                ? Solid("#141E33")
                : i == 2
                    ? Solid(dark ? "#F4F7FD" : "#F8FAFF")
                    : dark ? Solid("#1F263B") : Solid("#F6F8FD");
            Brush tileBorder = i == 1
                ? Solid(dark ? "#2B3A5C" : "#223152")
                : i == 2
                    ? Solid(dark ? "#344260" : "#E3E8F2")
                    : ThemeBrush("Edge");

            rows[i] = new {
                Index = i,
                Title = i == 2 ? "DeepSeek Harness" : Installer.Titles[i],
                Alias = i == 2 ? "dsh" : "",
                AliasVisibility = i == 2 ? Visibility.Visible : Visibility.Collapsed,
                MetaText = metaText,
                MetaVisibility = String.IsNullOrEmpty(metaText) ? Visibility.Collapsed : Visibility.Visible,
                Hint = hint,
                HintTone = ThemeBrush(hintToneKey),
                Icon = icons[i],
                IconSize = i == 2 ? 40 : 30,
                Tile = tile,
                TileBorder = tileBorder,
                Enabled = isEnabled,
                State = state.ToString(),
                CanRepair = info.CanRepair,
                CanChange = canChange,
                CanRemove = info.CanUninstall,
                Status = Installer.StateLabel(state),
                StatusTip = statusTip,
                Tone = ThemeBrush(toneKey),
                Dot = ThemeBrush(dotKey),
                Chip = ThemeBrush(chipKey),
                ChipBorder = ThemeBrush(chipBorderKey),
                ToggleTip = BuildToggleTip(info),
                ToggleName = Installer.Titles[i] + " 启用或停用",
                RemoveName = "卸载 " + Installer.Titles[i] + " 的可视化插件"
            };
        }
        clients.ItemsSource = rows;
        Find<TextBlock>("Count").Text = enabledCount + " / 3 已启用";
        var repairBtn = ButtonFor("Repair");
        if (repairBtn != null)
        {
            repairBtn.IsEnabled = !busy && repairableCount > 0;
            repairBtn.Tag = repairableCount > 0 ? "warnActive" : "warn";
            repairBtn.ToolTip = repairableCount > 0
                ? "检测到 " + repairableCount + " 项可自动修复或补装的配置（保留已停用状态）"
                : "当前无可自动修复的配置项";
        }
        if (updateNotice)
        {
            if (readErrorCount > 0)
                Inform("检测到 " + readErrorCount + " 个客户端读取异常，请点击「自动诊断」查看详情。", "error");
            else if (repairCount > 0)
                Inform(repairableCount > 0
                    ? "检测到 " + repairCount + " 个客户端需要修复，可点击「一键修复」恢复。"
                    : "检测到 " + repairCount + " 个客户端存在冲突或损坏文件，请点击「自动诊断」查看详情。", "warn");
            else if (rulesOnlyCount > 0)
                Inform(repairableCount > 0
                    ? "dsh 当前为仅规则状态，已检测到可用 profile，可点击「一键修复」补装内置交互。"
                    : "dsh 当前为仅规则状态，初始化 Harness 客户端后可补装内置交互，或直接卸载。", "warn");
        }
        return readErrorCount == 0 && repairCount == 0;
    }

    private static string BuildMetaText(HostInspection info)
    {
        if (info.State == HostState.NotInstalled) return "";
        var parts = new List<string>();
        if (!String.IsNullOrEmpty(info.Version)) parts.Add("v" + info.Version);
        if (!String.IsNullOrEmpty(info.Profile)) parts.Add(info.Profile);
        return String.Join(" · ", parts.ToArray());
    }

    private static string BuildStatusTip(HostInspection info)
    {
        var sb = new StringBuilder();
        sb.Append(Installer.HostTitle(info.Host)).Append(" · ").Append(Installer.StateLabel(info.State));
        if (!String.IsNullOrEmpty(info.Version)) sb.Append(" (v").Append(info.Version).Append(")");
        if (!String.IsNullOrEmpty(info.Profile)) sb.Append(" [profile: ").Append(info.Profile).Append("]");
        if (info.State == HostState.Enabled)
        {
            sb.Append("\n本地文件与配置校验通过（未验证宿主进程运行状态）。");
        }
        foreach (DiagnosticItem r in info.Reasons)
        {
            sb.Append("\n• ").Append(r.Message);
        }
        foreach (DiagnosticItem w in info.Warnings)
        {
            sb.Append("\n• 提示：").Append(w.Message);
        }
        return sb.ToString();
    }

    private static string BuildToggleTip(HostInspection info)
    {
        switch (info.State)
        {
            case HostState.Enabled: return "停用并保留安装文件";
            case HostState.Disabled: return "重新启用";
            case HostState.RulesOnly: return info.CanRepair ? "补装内置交互扩展" : "重新检查 profile 并尝试补装";
            case HostState.NeedsRepair: return info.CanRepair ? "自动修复当前客户端配置" : "存在受保护冲突或损坏文件，请查看诊断详情";
            case HostState.ReadError: return "读取异常，无法切换；请点击自动诊断查看原因";
            default: return "安装并启用";
        }
    }

    private void RunDiagnostics()
    {
        if (busy) return;
        ReadStatus(false, false);
        string report = Installer.FormatDiagnostics(latest);
        Record("自动诊断  ·  三端文件与配置检查", report);
        int problems = 0, repairable = 0, rulesOnly = 0;
        foreach (HostInspection item in latest)
        {
            if (item == null) continue;
            if (item.State == HostState.ReadError || item.State == HostState.NeedsRepair) problems++;
            if (item.State == HostState.RulesOnly) rulesOnly++;
            if (item.CanRepair) repairable++;
        }
        if (problems > 0)
        {
            Inform(repairable > 0
                ? "诊断完成：发现 " + problems + " 项异常，其中 " + repairable + " 项可一键修复（详情见操作记录）。"
                : "诊断完成：发现 " + problems + " 项需手动核对的问题，详情已写入操作记录。", "error");
        }
        else if (rulesOnly > 0)
        {
            Inform(repairable > 0
                ? "诊断完成：dsh 当前为仅规则，检测到可用 profile，可一键修复补装（详情见操作记录）。"
                : "诊断完成：dsh 当前为仅规则，其余客户端正常（详情见操作记录）。", "warn");
        }
        else
        {
            Inform("诊断完成：三端本地文件与配置校验正常（仅校验本地配置，不代表已验证宿主运行）。", "success");
        }
    }

    private async void RepairAll()
    {
        if (busy) return;
        ReadStatus(false, false);
        var targets = new List<int>();
        for (int i = 0; i < latest.Length; i++)
        {
            if (latest[i] != null && latest[i].CanRepair) targets.Add(i);
        }
        if (targets.Count == 0)
        {
            RunDiagnostics();
            return;
        }
        SetBusy(true, "正在修复…");
        Inform("正在执行一键修复…", "normal");
        int okCount = 0;
        var errors = new List<string>();
        try
        {
            foreach (int idx in targets)
            {
                string host = Installer.Hosts[idx];
                string title = Installer.Titles[idx];
                try
                {
                    ActionResult res = await Task.Run(() => Installer.RunStructured(host, "--repair"));
                    Record(title + "  ·  修复", res.Log);
                    okCount++;
                }
                catch (Exception ex)
                {
                    Record(title + "  ·  修复失败", ex.Message);
                    errors.Add(title + ": " + ex.Message);
                }
            }
            if (errors.Count == 0)
            {
                Inform("一键修复完成（已处理 " + okCount + " 项，已保留停用状态与本地修改）。", "success");
            }
            else
            {
                Inform("部分修复失败（成功 " + okCount + "，失败 " + errors.Count + "），请查看操作记录。", "error");
            }
        }
        finally
        {
            SetBusy(false, "一键安装 / 更新");
            ReadStatus(false, false);
        }
    }

    private void Inform(string text, string tone)
    {
        noticeTone = tone ?? "normal";
        notice.Text = text;
        ApplyNoticeTone();
    }

    private void ApplyNoticeTone()
    {
        if (noticeBanner == null || notice == null || noticeIcon == null) return;
        if (noticeTone == "error")
        {
            noticeBanner.Background = ThemeBrush("Damage");
            noticeBanner.BorderBrush = ThemeBrush("DamageBorder");
            notice.Foreground = noticeIcon.Stroke = ThemeBrush("Red");
        }
        else if (noticeTone == "warn")
        {
            noticeBanner.Background = ThemeBrush("WarnBg");
            noticeBanner.BorderBrush = ThemeBrush("WarnBorder");
            notice.Foreground = noticeIcon.Stroke = ThemeBrush("WarnInk");
        }
        else if (noticeTone == "success")
        {
            noticeBanner.Background = ThemeBrush("Mint");
            noticeBanner.BorderBrush = ThemeBrush("MintBorder");
            notice.Foreground = noticeIcon.Stroke = ThemeBrush("Green");
        }
        else
        {
            noticeBanner.Background = ThemeBrush("BannerBg");
            noticeBanner.BorderBrush = ThemeBrush("BannerBorder");
            notice.Foreground = noticeIcon.Stroke = ThemeBrush("Muted");
        }
    }

    private void Record(string title, string detail)
    {
        log.AppendText("\r\n" + DateTime.Now.ToString("HH:mm:ss") + "  " + title + "\r\n" + detail + "\r\n");
        log.ScrollToEnd();
        ButtonFor("Copy").Content = "复制记录";
    }

    private void SetBusy(bool active, string label)
    {
        busy = active;
        clients.IsEnabled = ButtonFor("Update").IsEnabled = ButtonFor("Refresh").IsEnabled =
            ButtonFor("Diagnose").IsEnabled = !active;
        var repairBtn = ButtonFor("Repair");
        if (repairBtn != null) repairBtn.IsEnabled = !active;
        var progress = Find<ProgressBar>("Progress");
        progress.Visibility = active ? Visibility.Visible : Visibility.Hidden;
        progress.IsIndeterminate = active;
        Find<TextBlock>("ActionLabel").Text = label;
    }

    private async void Change(int index, string action)
    {
        if (busy) return;
        string title = index < 0 ? "客户端" : Installer.Titles[index];
        string verb = action == "--uninstall" ? "卸载" : action == "--disable" ? "停用" :
            action == "--enable" ? "启用" : action == "--repair" ? "修复" : "安装或更新";
        SetBusy(true, "正在处理…");
        Inform("正在" + verb + " " + title + "…", "normal");
        try
        {
            ActionResult res = await Task.Run(() => Installer.RunStructured(index < 0 ? "auto" : Installer.Hosts[index], action));
            Record(title + "  ·  " + verb, res.Log);
            string tone;
            string summary = SummarizeStructuredResult(index, title, verb, action, res, out tone);
            Inform(summary, tone);
        }
        catch (Exception ex)
        {
            Record(title + "  ·  操作失败", ex.Message);
            Inform("操作失败：" + FirstLine(ex.Message), "error");
        }
        finally
        {
            SetBusy(false, "一键安装 / 更新");
            ReadStatus(false, false);
        }
    }

    private static string SummarizeStructuredResult(int index, string title, string verb, string action, ActionResult res, out string tone)
    {
        tone = "success";
        if (res.NoInitializedHost)
        {
            tone = "warn";
            return "未检测到已初始化的客户端，请单独打开相应开关。";
        }
        bool keptModified = false;
        bool hasRulesOnly = false;
        bool hasNeedsRepair = false;
        foreach (ActionHostResult hr in res.Results)
        {
            if (hr.KeptModifiedFiles.Count > 0) keptModified = true;
            if (hr.State == HostState.RulesOnly) hasRulesOnly = true;
            if (hr.State == HostState.NeedsRepair) hasNeedsRepair = true;
        }
        if (index < 0)
        {
            if (hasNeedsRepair)
            {
                tone = "warn";
                return "批量更新已完成，但部分客户端仍需修复，请点击「自动诊断」查看详情。";
            }
            if (hasRulesOnly)
            {
                tone = "warn";
                return "批量更新完成（dsh 当前仅安装了规则，初始化客户端后可补装扩展；已保留停用状态）。";
            }
            return "批量操作完成（本地文件与配置已更新，新对话生效，dsh 需重启；已保留停用状态）。";
        }
        ActionHostResult single = res.Results.Count > 0 ? res.Results[0] : null;
        if (single != null && action != "--uninstall" && action != "--disable")
        {
            if (single.State == HostState.RulesOnly)
            {
                tone = "warn";
                return title + " 当前仅安装了规则与技能（未检测到可用 profile），初始化客户端后可补装。";
            }
            if (single.State == HostState.NeedsRepair)
            {
                tone = "warn";
                string detail = single.Reasons.Count > 0 ? single.Reasons[0].Message : "请点击自动诊断查看详情";
                return title + " 状态仍需修复：" + detail;
            }
        }
        string msg = title + " 已" + verb;
        if (keptModified) msg += "，已保留本地修改文件";
        if (action == "--uninstall" || action == "--disable")
        {
            tone = "normal";
            msg += index == 2 ? "（重启 dsh 后生效）" : "（新对话中生效）";
        }
        else if (index == 2)
        {
            msg += "（本地规则与扩展配置已就绪，重启 dsh 并开启代码工作工具后生效）";
        }
        else
        {
            msg += "（本地配置已就绪，新对话中生效）";
        }
        return msg + "。";
    }

    private static string FirstLine(string text)
    {
        if (String.IsNullOrEmpty(text)) return "请打开操作记录查看详情。";
        int nl = text.IndexOfAny(new[] { '\r', '\n' });
        string line = nl >= 0 ? text.Substring(0, nl) : text;
        return line.Length > 72 ? line.Substring(0, 72) + "…" : line;
    }
}
