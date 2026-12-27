using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace CsdnArticleStudio
{
    internal sealed partial class StudioWindow : Form
    {
        private const string RuntimeUrl = "https://developer.microsoft.com/microsoft-edge/webview2/";
        private static readonly Color Canvas = Color.FromArgb(247, 249, 246);
        private static readonly Color Fore = Color.FromArgb(29, 48, 38);
        private static readonly Color Accent = Color.FromArgb(34, 97, 67);
        private readonly CancellationTokenSource lifetime = new CancellationTokenSource();
        private readonly bool verification;
        private readonly Backend service;
        private readonly Panel body;
        private readonly Panel overlay;
        private readonly Label summary;
        private readonly Label detail;
        private readonly Button retry;
        private readonly Button learnMore;
        private readonly ToolStripMenuItem fileMenu;
        private readonly ToolStripMenuItem workspaceMenu;
        private readonly ToolStripMenuItem showSettings;
        private WebView2 view;
        private bool startup;
        private bool loaded;
        private bool bridge;
        private bool allowClosing;
        private bool closing;
        private bool modelInProgress;
        private bool exporting;
        private string request;
        private TaskCompletionSource<bool> saved;
        private string detailAction;

        public StudioWindow(bool verificationMode)
        {
            verification = verificationMode;
            service = new Backend(AppDomain.CurrentDomain.BaseDirectory, NativeShared.Port());
            Text = NativeShared.Name + " · 桌面版";
            Icon = Icon.ExtractAssociatedIcon(NativeShared.CurrentExe);
            AutoScaleMode = AutoScaleMode.Dpi;
            BackColor = Canvas;
            ForeColor = Fore;
            Font = new Font("Microsoft YaHei UI", 9F);
            MinimumSize = new Size(690, 495);
            StartPosition = FormStartPosition.CenterScreen;
            var available = Screen.PrimaryScreen.WorkingArea;
            ClientSize = new Size(Math.Max(700, Math.Min(1360, available.Width - 80)), Math.Max(500, Math.Min(890, available.Height - 106)));
            RestoreLayout();
            if (verification) { ShowInTaskbar = false; Opacity = 0; StartPosition = FormStartPosition.Manual; Location = new Point(60, 60); }

            var menu = new MenuStrip { BackColor = Color.FromArgb(245, 247, 243), ForeColor = Fore, Font = Font };
            fileMenu = new ToolStripMenuItem("文件(&F)");
            fileMenu.DropDownItems.Add(Item("新建草稿", Keys.Control | Keys.N, () => Send("newDraft")));
            fileMenu.DropDownItems.Add(Item("保存草稿", Keys.Control | Keys.S, () => Send("saveDraft")));
            fileMenu.DropDownItems.Add(Item("草稿箱", Keys.Control | Keys.Shift | Keys.O, () => Send("navigate", "drafts")));
            fileMenu.DropDownItems.Add(new ToolStripSeparator());
            fileMenu.DropDownItems.Add(Item("打开档案目录", Keys.None, OpenData));
            fileMenu.DropDownItems.Add(Item("关闭窗口", Keys.Alt | Keys.F4, Close));
            workspaceMenu = new ToolStripMenuItem("工作区(&W)");
            workspaceMenu.DropDownItems.Add(Item("写文章", Keys.Control | Keys.D1, () => Send("navigate", "write")));
            workspaceMenu.DropDownItems.Add(Item("优化文章", Keys.Control | Keys.D2, () => Send("navigate", "optimize")));
            workspaceMenu.DropDownItems.Add(Item("学习文章", Keys.Control | Keys.D3, () => Send("navigate", "learn")));
            workspaceMenu.DropDownItems.Add(Item("写作档案", Keys.Control | Keys.D4, () => Send("navigate", "profile")));
            workspaceMenu.DropDownItems.Add(Item("处理历史", Keys.None, () => Send("navigate", "history")));
            var help = new ToolStripMenuItem("帮助(&H)");
            showSettings = Item("模型与档案设置", Keys.None, () => Send("settings"));
            help.DropDownItems.Add(showSettings);
            help.DropDownItems.Add(Item("在默认浏览器中打开", Keys.None, () => NativeShared.OpenExternal(service.Writer)));
            help.DropDownItems.Add(Item("关于墨栈", Keys.None, About));
            menu.Items.AddRange(new ToolStripItem[] { fileMenu, workspaceMenu, help });
            MainMenuStrip = menu;

            body = new Panel { Dock = DockStyle.Fill, BackColor = Canvas };
            overlay = new Panel { Dock = DockStyle.Fill, BackColor = Canvas };
            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 3, BackColor = Canvas };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 18)); layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 64)); layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 18));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 45)); layout.RowStyles.Add(new RowStyle(SizeType.AutoSize)); layout.RowStyles.Add(new RowStyle(SizeType.Percent, 55));
            var block = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(12, 12, 12, 12) };
            var overline = new Label { Text = "墨栈 2.2.1 · 沉境", AutoSize = true, ForeColor = Accent, Font = new Font(Font, FontStyle.Bold), Margin = new Padding(0, 0, 0, 14) };
            summary = new Label { ForeColor = Fore, AutoSize = true, Font = new Font(Font.FontFamily, 20F, FontStyle.Bold), Margin = new Padding(0, 0, 0, 10) };
            detail = new Label { ForeColor = Color.FromArgb(73, 96, 83), AutoSize = true, Margin = new Padding(0, 0, 0, 20), Text = "" };
            retry = new Button { Text = "重新连接", AutoSize = true, Padding = new Padding(8, 4, 8, 4), Margin = new Padding(0, 0, 8, 0) };
            learnMore = new Button { Text = "查看本机档案", AutoSize = true, Padding = new Padding(8, 4, 8, 4), Margin = Padding.Empty };
            var actions = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.LeftToRight, WrapContents = true, Margin = Padding.Empty };
            actions.Controls.Add(retry); actions.Controls.Add(learnMore);
            block.Controls.Add(overline); block.Controls.Add(summary); block.Controls.Add(detail); block.Controls.Add(actions);
            layout.Controls.Add(block, 1, 1); overlay.Controls.Add(layout);
            body.Controls.Add(overlay); Controls.Add(body); Controls.Add(menu); menu.Visible = false;
            body.Resize += delegate { detail.MaximumSize = new Size(Math.Max(250, (int)(body.Width * 0.64) - 36), 0); };
            retry.Click += async delegate { await StartWorkspace(); };
            learnMore.Click += delegate
            {
                if (detailAction == "runtime") NativeShared.OpenExternal(new Uri(RuntimeUrl));
                else OpenData();
            };
            OnLoading("正在打开工作台", "正在连接本机的草稿箱和文章编辑器。");
            Shown += async delegate { await StartWorkspace(); };
            FormClosing += BeforeClose;
            FormClosed += delegate { lifetime.Cancel(); EndCode(); if (view != null) view.Dispose(); service.Stop(); };
        }

        private static ToolStripMenuItem Item(string label, Keys key, Action action)
        {
            var menuItem = new ToolStripMenuItem(label);
            if (key != Keys.None) menuItem.ShortcutKeys = key;
            menuItem.Click += delegate { action(); };
            return menuItem;
        }

        private void ToggleWorkspace(bool ready)
        {
            loaded = ready;
            workspaceMenu.Enabled = ready;
            showSettings.Enabled = ready;
            foreach (var index in new [] { 0, 1, 2 }) fileMenu.DropDownItems[index].Enabled = ready;
        }

        private void OnLoading(string title, string message)
        {
            ToggleWorkspace(false);
            summary.Text = title;
            detail.Text = message;
            retry.Visible = false;
            learnMore.Visible = false;
            overlay.Visible = true;
            overlay.BringToFront();
        }

        private void OnFailure(string title, string message, bool noRuntime)
        {
            OnLoading(title, message);
            retry.Visible = true;
            learnMore.Visible = true;
            detailAction = noRuntime ? "runtime" : "data";
            learnMore.Text = noRuntime ? "获取 WebView2" : "打开本机档案";
        }

        private async Task StartWorkspace()
        {
            if (startup || lifetime.IsCancellationRequested) return;
            startup = true;
            bridge = false;
            OnLoading("正在打开工作台", "正在连接本机服务，你的草稿仍保存在本机。");
            try
            {
                string runtime = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (String.IsNullOrEmpty(runtime)) throw new WebView2RuntimeNotFoundException();
                await service.Ensure(lifetime.Token);
                lifetime.Token.ThrowIfCancellationRequested();
                var profile = Path.Combine(NativeShared.DesktopData, "WebView2");
                Directory.CreateDirectory(profile);
                if (view != null) { body.Controls.Remove(view); view.Dispose(); }
                view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Canvas, AllowExternalDrop = false };
                body.Controls.Add(view);
                overlay.BringToFront();
                var environment = await CoreWebView2Environment.CreateAsync(null, profile);
                lifetime.Token.ThrowIfCancellationRequested();
                await view.EnsureCoreWebView2Async(environment);
                lifetime.Token.ThrowIfCancellationRequested();
                Attach(view.CoreWebView2);
                view.CoreWebView2.Navigate(service.Writer.AbsoluteUri);
                NativeShared.Log("WebView2 ready, runtime " + runtime);
            }
            catch (OperationCanceledException) { }
            catch (WebView2RuntimeNotFoundException)
            {
                if (!IsDisposed) OnFailure("需要 WebView2 运行环境", "请安装 Microsoft Edge WebView2 Runtime，然后重新连接。已保存的草稿不会受影响。", true);
            }
            catch (Exception error)
            {
                NativeShared.Log("Connection error: " + error.GetType().Name);
                if (!IsDisposed) OnFailure("暂时打不开工作台", error is InvalidOperationException || error is FileNotFoundException ? error.Message : "请重新连接。若问题持续，可查看本机档案中的 DesktopHost 日志。", false);
            }
            finally { startup = false; }
        }

        private void Attach(CoreWebView2 core)
        {
            core.Settings.AreDevToolsEnabled = verification;
            core.Settings.AreDefaultContextMenusEnabled = true;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = true;
            core.Settings.IsBuiltInErrorPageEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            AttachDesktopScripts(core);
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                Uri url;
                if (Uri.TryCreate(e.Uri, UriKind.Absolute, out url) && service.OwnsAddress(url)) return;
                e.Cancel = true;
                if (e.IsUserInitiated) NativeShared.OpenExternal(url);
            };
            core.FrameNavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                Uri url;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out url) || !service.OwnsAddress(url)) e.Cancel = true;
            };
            core.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
            {
                if (e.IsSuccess) { overlay.Visible = false; ToggleWorkspace(true); if (!verification) view.Focus(); }
                else if (e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) OnFailure("连接已经中断", "草稿仍保存在本机。重新连接后可以继续编辑。", false);
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                Uri url;
                if (!e.IsUserInitiated || !Uri.TryCreate(e.Uri, UriKind.Absolute, out url)) return;
                if (service.OwnsAddress(url)) core.Navigate(url.AbsoluteUri);
                else NativeShared.OpenExternal(url);
            };
            core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs e)
            {
                Uri source;
                bool clipboard = e.IsUserInitiated && e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead
                    && Uri.TryCreate(e.Uri, UriKind.Absolute, out source) && service.OwnsAddress(source);
                e.SavesInProfile = false;
                e.State = clipboard ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
            };
            core.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs e)
            {
                NativeShared.Log("WebView2 process stopped: " + e.ProcessFailedKind);
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                {
                    bridge = false;
                    OnFailure("编辑器需要重新连接", "已保存的草稿仍在草稿箱，可以重新打开继续编辑。", false);
                }
            };
            core.WebMessageReceived += FromPage;
            core.DownloadStarting += SaveDownload;
        }

        private void AttachDesktopScripts(CoreWebView2 core)
        {
            // Keep the desktop bridge matched to the installed executable, even
            // when a running copy of the web edition serves an older bundle.
            var names = new HashSet<string>(StringComparer.Ordinal) { "app.js", "writer.js", "views.js" };
            foreach (var name in names)
                core.AddWebResourceRequestedFilter(new Uri(service.Writer, name).AbsoluteUri, CoreWebView2WebResourceContext.Script, CoreWebView2WebResourceRequestSourceKinds.Document);
            core.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs args)
            {
                Uri url;
                if (args.Request.Method != "GET" || !Uri.TryCreate(args.Request.Uri, UriKind.Absolute, out url) || !service.OwnsAddress(url)) return;
                string name = url.AbsolutePath.TrimStart('/');
                if (!names.Contains(name)) return;
                try
                {
                    string file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "studio", "web", name);
                    var data = new MemoryStream(File.ReadAllBytes(file), false);
                    try { args.Response = core.Environment.CreateWebResourceResponse(data, 200, "OK", "Content-Type: text/javascript; charset=utf-8\r\nCache-Control: no-store"); }
                    catch { data.Dispose(); throw; }
                }
                catch (Exception error) { NativeShared.Log("Desktop script request error: " + error.GetType().Name); }
            };
        }

        private void FromPage(object sender, CoreWebView2WebMessageReceivedEventArgs eventArgs)
        {
            Uri source;
            if (!Uri.TryCreate(eventArgs.Source, UriKind.Absolute, out source) || !service.OwnsAddress(source) || source.AbsolutePath != "/") return;
            try
            {
                string json = eventArgs.WebMessageAsJson;
                if (json.Length > 2 * 1024 * 1024) return;
                var map = new JavaScriptSerializer { MaxJsonLength = 2 * 1024 * 1024, RecursionLimit = 8 }.Deserialize<Dictionary<string, object>>(json);
                object type, protocol, key, done, busy, file, content;
                if (map == null || !map.TryGetValue("type", out type)) return;
                if (Equals(type, "mz-code") && bridge && !closing) { CodeRequest(map,json);return; }
                if (Equals(type, "studio-menu") && bridge) { MainMenuStrip.Visible = !MainMenuStrip.Visible; return; }
                if (Equals(type, "studio-save-markdown") && bridge && !closing && !exporting &&
                    map.TryGetValue("name", out file) && file is string && ((string)file).Length <= 1024 &&
                    map.TryGetValue("text", out content) && content is string && ((string)content).Length <= 750000)
                {
                    exporting = true;
                    BeginInvoke(new Action(() => ExportMarkdown((string)file, (string)content)));
                    return;
                }
                if (json.Length > 2048) return;
                if (Equals(type, "studio-window-ready") && map.TryGetValue("protocol", out protocol) && Equals(protocol, 1))
                {
                    bridge = true;
                    ReplyToPage(new { type = "studio-capabilities", markdown = true });
#if STUDIO_QA
                    if (verification) BeginInvoke(new Action(RunVerification));
#endif
                }
                if (Equals(type, "studio-flush-result") && saved != null && map.TryGetValue("request", out key) && Equals(key, request) && map.TryGetValue("saved", out done))
                {
                    modelInProgress = map.TryGetValue("busy", out busy) && Equals(busy, true);
                    saved.TrySetResult(Equals(done, true));
                }
            }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
        }

        private void ReplyToPage(object message)
        {
            try { if (view != null && view.CoreWebView2 != null) view.CoreWebView2.PostWebMessageAsJson(NativeShared.Json(message)); }
            catch (InvalidOperationException) { }
        }

        private void ExportMarkdown(string suggestion, string text)
        {
            string status = "cancelled";
            try
            {
                var baseName = suggestion.EndsWith(".md", StringComparison.OrdinalIgnoreCase) ? suggestion.Substring(0, suggestion.Length - 3) : suggestion;
                var chars = Path.GetInvalidFileNameChars();
                foreach (var invalid in chars) baseName = baseName.Replace(invalid, '_');
                baseName = baseName.Trim(' ', '.');
                if (baseName.Length > 115)
                {
                    int length = Char.IsHighSurrogate(baseName[114]) ? 114 : 115;
                    baseName = baseName.Substring(0, length).TrimEnd(' ', '.');
                }
                if (String.IsNullOrWhiteSpace(baseName)) baseName = "文章导出";
                string name = baseName + ".md";
                string output = null;
                if (verification)
                {
                    string directory = Path.Combine(NativeShared.DesktopData, "VerificationDownloads");
                    Directory.CreateDirectory(directory);
                    output = Path.Combine(directory, name);
                }
                else
                {
                    using (var dialog = new SaveFileDialog
                    {
                        Title = "保存 Markdown",
                        FileName = name,
                        InitialDirectory = DownloadsDirectory(),
                        DefaultExt = "md",
                        AddExtension = true,
                        OverwritePrompt = true,
                        Filter = "Markdown 文件 (*.md)|*.md"
                    })
                    {
                        if (dialog.ShowDialog(this) == DialogResult.OK) output = dialog.FileName;
                    }
                }
                if (output != null)
                {
                    File.WriteAllText(output, text, NativeShared.Utf8);
                    status = "saved";
                }
            }
            catch (Exception error)
            {
                status = "failed";
                NativeShared.Log("Markdown save error: " + error.GetType().Name);
            }
            finally
            {
                exporting = false;
                ReplyToPage(new { type = "studio-save-status", status = status });
            }
        }

        private void SaveDownload(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            var deferral = e.GetDeferral();
            try
            {
                string name = Path.GetFileName(e.ResultFilePath);
                string ext = Path.GetExtension(name);
                if (String.IsNullOrWhiteSpace(name)) { name = "文章导出.md"; ext = ".md"; }
                if (verification)
                {
                    string folder = Path.Combine(NativeShared.DesktopData, "VerificationDownloads");
                    Directory.CreateDirectory(folder);
                    e.ResultFilePath = Path.Combine(folder, name);
                    e.Handled = true;
                    return;
                }
                using (var dialog = new SaveFileDialog())
                {
                    dialog.Title = "保存文章文件";
                    dialog.FileName = name;
                    dialog.DefaultExt = ext.TrimStart('.');
                    dialog.OverwritePrompt = true;
                    dialog.AddExtension = true;
                    dialog.Filter = "文件 (*" + ext + ")|*" + ext + "|所有文件 (*.*)|*.*";
                    dialog.InitialDirectory = DownloadsDirectory();
                    if (dialog.ShowDialog(this) == DialogResult.OK) e.ResultFilePath = dialog.FileName;
                    else e.Cancel = true;
                    e.Handled = true;
                }
            }
            catch (Exception error) { e.Cancel = true; e.Handled = true; NativeShared.Log("Download error: " + error.GetType().Name); }
            finally { deferral.Complete(); }
        }

        [DllImport("shell32.dll")]
        private static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid folder, uint flags, IntPtr token, out IntPtr path);
        private static string DownloadsDirectory()
        {
            IntPtr value = IntPtr.Zero;
            try
            {
                if (SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"), 0, IntPtr.Zero, out value) == 0)
                    return Marshal.PtrToStringUni(value);
            }
            catch (EntryPointNotFoundException) { }
            finally { if (value != IntPtr.Zero) Marshal.FreeCoTaskMem(value); }
            return Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        }

        private void Send(string command, string page = null)
        {
            if (!loaded || view == null || view.CoreWebView2 == null) return;
            Uri url;
            if (!Uri.TryCreate(view.CoreWebView2.Source, UriKind.Absolute, out url) || !service.OwnsAddress(url)) return;
            try
            {
                if (bridge) view.CoreWebView2.PostWebMessageAsJson(NativeShared.Json(new { type = "studio-command", command = command, page = page }));
                else if (command == "navigate") view.CoreWebView2.ExecuteScriptAsync("location.hash=" + NativeShared.Json(page));
                else if (command == "saveDraft" || command == "newDraft" || command == "settings")
                {
                    var id = command == "saveDraft" ? "save-draft" : command == "newDraft" ? "new-draft" : "help-btn";
                    view.CoreWebView2.ExecuteScriptAsync("document.getElementById(" + NativeShared.Json(id) + ").click()");
                }
            }
            catch (InvalidOperationException) { }
        }

        private async void BeforeClose(object sender, FormClosingEventArgs eventArgs)
        {
            if (allowClosing || !bridge || view == null || view.CoreWebView2 == null || eventArgs.CloseReason == CloseReason.WindowsShutDown)
            {
                SaveLayout(); return;
            }
            eventArgs.Cancel = true;
            if (closing) return;
            closing = true;
            modelInProgress = false;
            request = Guid.NewGuid().ToString("N");
            saved = new TaskCompletionSource<bool>();
            view.Enabled = false;
            bool ok = false;
            try
            {
                var reply = saved.Task;
                view.CoreWebView2.PostWebMessageAsJson(NativeShared.Json(new { type = "studio-command", command = "flushDraft", request = request }));
                if (await Task.WhenAny(reply, Task.Delay(5500)) == reply) ok = await reply;
            }
            catch (InvalidOperationException) { }
            finally { saved = null; request = null; closing = false; if (!view.IsDisposed) view.Enabled = true; }
            var busy = modelInProgress && service.OwnsService;
            if (ok && (!busy || verification) || !verification && MessageBox.Show(this,
                    ok ? "草稿已保存。关闭窗口会停止正在生成的文章或简介。\n\n现在关闭吗？" : "当前草稿未确认保存。选择「否」可返回编辑器重试保存。\n\n仍然关闭这个窗口吗？",
                    NativeShared.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
            {
                allowClosing = true;
                BeginInvoke(new Action(Close));
            }
            else if (verification) NativeShared.Log("Verification close did not receive draft save confirmation");
        }

        public void BringForward()
        {
            if (verification || IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke(new Action(delegate { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Show(); Activate(); })); }
            catch (InvalidOperationException) { }
        }

        private void OpenData()
        {
            try
            {
                string directory = NativeShared.DataRoot;
                Directory.CreateDirectory(directory);
                Process.Start(new ProcessStartInfo(directory) { UseShellExecute = true });
            }
            catch (Exception error) { NativeShared.Log("Could not open data directory: " + error.GetType().Name); }
        }

        private void About()
        {
            MessageBox.Show(this, "墨栈 2.2.1 · 沉境\nWindows 桌面版 " + NativeShared.Version + "\n\n与你的网页工作台共用本机草稿、学习档案和处理历史。\n编辑、保存及封面可离线使用，模型功能使用已配置的服务。", NativeShared.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private void RestoreLayout()
        {
            if (verification) return;
            try
            {
                var position = Path.Combine(NativeShared.DesktopData, "window.txt");
                if (!File.Exists(position)) return;
                var lines = File.ReadAllLines(position, NativeShared.Utf8);
                if (lines.Length != 5) return;
                int x, y, w, h;
                if (!Int32.TryParse(lines[0], out x) || !Int32.TryParse(lines[1], out y) || !Int32.TryParse(lines[2], out w) || !Int32.TryParse(lines[3], out h)) return;
                var rectangle = new Rectangle(x, y, w, h);
                if (w < MinimumSize.Width || h < MinimumSize.Height || w > 10000 || h > 10000) return;
                foreach (var monitor in Screen.AllScreens)
                {
                    var overlap = Rectangle.Intersect(rectangle, monitor.WorkingArea);
                    if (overlap.Width < 280 || overlap.Height < 160) continue;
                    StartPosition = FormStartPosition.Manual;
                    Bounds = rectangle;
                    if (lines[4] == "max") WindowState = FormWindowState.Maximized;
                    break;
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private void SaveLayout()
        {
            if (verification) return;
            try
            {
                Directory.CreateDirectory(NativeShared.DesktopData);
                var rectangle = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                var position = Path.Combine(NativeShared.DesktopData, "window.txt");
                File.WriteAllLines(position, new [] { rectangle.X.ToString(), rectangle.Y.ToString(), rectangle.Width.ToString(), rectangle.Height.ToString(), WindowState == FormWindowState.Maximized ? "max" : "normal" }, NativeShared.Utf8);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
