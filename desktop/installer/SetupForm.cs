using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace KompyleSetup
{
    /// <summary>
    /// Borderless window hosting ui/setup.html in WebView2.
    ///
    /// Page → host messages (JSON, field "type"):
    ///   ready, drag, minimize, close, browse, closeApp, copy {text}, openFolder,
    ///   install {desktop: bool|null, appLanguage: string|null}  (null = keep what exists),
    ///   launch {start?}, classic
    /// Host → page messages:
    ///   init {dark, uiLanguage, reducedMotion, version, dir, drive, sizeBytes, freeBytes, installed, machine, desktopShortcut, issue},
    ///   dir {dir, drive, freeBytes, issue}, running, closedApp {ok}, invalid {reason: space|folder, freeBytes},
    ///   progress {phase: prepare|elevate|install|finish, value?}  (value only where measured: prepare),
    ///   done, error {code: exit|elevation|unexpected, exitCode?, detail?}, launchFailed {detail}, visibility {visible}
    ///
    /// The host sends codes and raw values only: every text lives in
    /// desktop/locales/*.json and is chosen by the page (installer language).
    ///
    /// If the page cannot be shown (WebView2 fails to start, crashes or never
    /// reports "ready"), the window closes before anything is installed and
    /// Program runs the classic installer instead: one installation path at a time.
    /// </summary>
    internal sealed class SetupForm : Form
    {
        private const string AppName = "Kompyle";
        private const string AppExe = "Kompyle.exe";
        /// <summary>Window size at 100 % display scale (the page is laid out for it).</summary>
        private const int WindowWidth = 780, WindowHeight = 500;
        /// <summary>The page must report "ready" within this time, or the classic installer takes over.</summary>
        private const int ReadyTimeoutMs = 20000;

        private readonly string _work;
        private readonly WebView2 _web;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly bool _dark = IsDarkTheme();
        private readonly Timer _readyTimer = new Timer { Interval = ReadyTimeoutMs };

        private readonly string _version;
        private readonly long _sizeBytes;
        private readonly Install _existing = Install.Find();
        private readonly long _existingBytes;
        private string _dir;
        private bool _allowShow;
        private bool _ready;
        private bool _installing;
        private bool? _desktopShortcut;
        private string _appLanguage;

        public int ExitCode { get; private set; } = 1;
        /// <summary>The custom window could not start: run the classic installer (nothing was installed).</summary>
        public bool FallbackToClassic { get; private set; }
        public string StartupError { get; private set; }

        public SetupForm(string work)
        {
            _work = work;
            var meta = (Dictionary<string, object>)_json.DeserializeObject(Payload.ReadText("payload.json"));
            _version = (string)meta["version"];
            _sizeBytes = Convert.ToInt64(meta["sizeBytes"]);
            _dir = _existing?.Directory ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", AppName);
            // An update removes the old files first: they count as free space.
            _existingBytes = _existing != null ? DirectorySize(_existing.Directory) : 0;

            Text = AppName;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            FormBorderStyle = FormBorderStyle.FixedSingle; // keeps the Windows shadow and snap; the frame is removed in WndProc
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = SystemInformation.HighContrast ? SystemColors.Window
                : _dark ? Color.FromArgb(0x26, 0x26, 0x24) : Color.FromArgb(0xfa, 0xf9, 0xf5);

            _web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            Controls.Add(_web);
            _readyTimer.Tick += (_, __) => StartupFailed("The setup page did not report ready within " + ReadyTimeoutMs / 1000 + " s.");
        }

        // ── Window chrome ────────────────────────────────────────────────────

        // The window stays hidden until the page is drawn (no empty frame).
        protected override void SetVisibleCore(bool value)
        {
            if (!_allowShow)
            {
                value = false;
                if (!IsHandleCreated) CreateHandle();
            }
            base.SetVisibleCore(value);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // .NET Framework's DeviceDpi stays at 96 without app.config: ask Windows.
            var scale = Native.GetDpiForWindow(Handle) / 96f;
            if (scale <= 0) scale = 1;
            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            // Never larger than the screen: the page then scrolls its content and
            // keeps the footer (and its primary action) visible.
            Size = new Size(
                Math.Min((int)Math.Round(WindowWidth * scale), area.Width),
                Math.Min((int)Math.Round(WindowHeight * scale), area.Height));
            Location = new Point(area.Left + (area.Width - Width) / 2, area.Top + (area.Height - Height) / 2);

            Native.SetWindowAttribute(Handle, Native.DWMWA_WINDOW_CORNER_PREFERENCE, Native.DWMWCP_ROUND);
            Native.SetWindowAttribute(Handle, Native.DWMWA_USE_IMMERSIVE_DARK_MODE, _dark ? 1 : 0);
            Native.SetWindowAttribute(Handle, Native.DWMWA_BORDER_COLOR, _dark ? 0x00383E3E : 0x00D4D9DA); // COLORREF (BGR)
            _readyTimer.Start();
            InitWebView();
        }

        protected override void WndProc(ref Message m)
        {
            // Moved to a monitor with another scale: take the size Windows suggests.
            if (m.Msg == Native.WM_DPICHANGED)
            {
                var r = (Native.RECT)Marshal.PtrToStructure(m.LParam, typeof(Native.RECT));
                Bounds = new Rectangle(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);
                m.Result = IntPtr.Zero;
                return;
            }
            // No non-client area: the page draws the whole window.
            if (m.Msg == Native.WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        // Decorative motion in the page stops while the window is minimized.
        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (_ready) Post(new { type = "visibility", visible = WindowState != FormWindowState.Minimized });
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (_installing && e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
            base.OnFormClosing(e);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) _readyTimer.Dispose();
            base.Dispose(disposing);
        }

        // ── WebView2 ─────────────────────────────────────────────────────────

        public static bool WebView2Available(string loaderDir)
        {
            try
            {
                CoreWebView2Environment.SetLoaderDllFolderPath(loaderDir);
                return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString());
            }
            catch
            {
                return false;
            }
        }

        private async void InitWebView()
        {
            try
            {
                if (Environment.GetEnvironmentVariable("KOMPYLE_SETUP_SIMULATE_WEBVIEW_FAILURE") == "1") // testing only
                    throw new InvalidOperationException("Simulated WebView2 initialization failure");
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_work, "webview"));
                await _web.EnsureCoreWebView2Async(env);
                var core = _web.CoreWebView2;
                var s = core.Settings;
                s.AreDefaultContextMenusEnabled = false;
                s.AreDevToolsEnabled = false;
                s.IsZoomControlEnabled = false;
                s.IsStatusBarEnabled = false;
                s.AreBrowserAcceleratorKeysEnabled = false;
                s.IsPinchZoomEnabled = false;
                s.IsSwipeNavigationEnabled = false;
                s.IsGeneralAutofillEnabled = false;
                s.IsPasswordAutosaveEnabled = false;
                core.NavigationStarting += (_, e) =>
                {
                    if (!e.Uri.StartsWith("data:") && !e.Uri.StartsWith("about:")) e.Cancel = true;
                };
                core.NewWindowRequested += (_, e) => e.Handled = true;
                core.WebMessageReceived += OnMessage;
                core.ProcessFailed += (_, e) =>
                {
                    if (!_ready) StartupFailed("WebView2 process failed: " + e.ProcessFailedKind);
                    // Later: reload the page. The install itself runs in this process and
                    // keeps going; the page catches up with the next progress message.
                    else BeginInvoke(new Action(() => _web.CoreWebView2?.NavigateToString(Payload.ReadText("setup.html"))));
                };
                core.NavigateToString(Payload.ReadText("setup.html"));
            }
            catch (Exception ex)
            {
                StartupFailed("WebView2: " + ex.GetType().Name + ": " + ex.Message);
            }
        }

        /// <summary>Before the window was ever shown: hand over to the classic installer.</summary>
        private void StartupFailed(string reason)
        {
            if (_ready || FallbackToClassic) return;
            _readyTimer.Stop();
            FallbackToClassic = true;
            StartupError = reason;
            // Deferred: this can run while the window handle is still being created.
            BeginInvoke(new Action(Close));
        }

        private void Post(object message)
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                BeginInvoke(new Action(() => Post(message)));
                return;
            }
            try
            {
                _web.CoreWebView2?.PostWebMessageAsJson(_json.Serialize(message));
            }
            catch
            {
                // page reloading: it gets the state again on its next message
            }
        }

        private void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            var m = (Dictionary<string, object>)_json.DeserializeObject(e.TryGetWebMessageAsString());
            switch ((string)m["type"])
            {
                case "ready":
                    var firstTime = !_ready;
                    _ready = true;
                    _readyTimer.Stop();
                    Post(new
                    {
                        type = "init",
                        dark = _dark,
                        uiLanguage = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName,
                        reducedMotion = !Native.ClientAreaAnimation(),
                        version = _version,
                        dir = _dir,
                        drive = DriveLabel(_dir),
                        sizeBytes = _sizeBytes,
                        freeBytes = FreeBytes(),
                        installed = _existing?.Version,
                        machine = _existing?.PerMachine == true,
                        desktopShortcut = DesktopShortcutExists(),
                        issue = CheckTarget(),
                    });
                    if (firstTime)
                    {
                        _allowShow = true;
                        Show();
                        Activate();
                    }
                    break;
                case "drag":
                    Native.ReleaseCapture();
                    Native.SendMessage(Handle, Native.WM_NCLBUTTONDOWN, (IntPtr)Native.HTCAPTION, IntPtr.Zero);
                    break;
                case "minimize":
                    WindowState = FormWindowState.Minimized;
                    break;
                case "close":
                    if (!_installing) Close();
                    break;
                case "browse":
                    Browse();
                    break;
                case "closeApp":
                    CloseRunningApp();
                    break;
                case "copy":
                    try { Clipboard.SetText(m.TryGetValue("text", out var text) ? text as string ?? "" : ""); } catch { /* clipboard busy */ }
                    break;
                case "openFolder":
                    try { Process.Start("explorer.exe", "\"" + _dir + "\""); } catch { /* nothing else to offer */ }
                    break;
                case "install":
                    if (_installing) break; // one installation at a time
                    _desktopShortcut = m.TryGetValue("desktop", out var d) && d is bool b ? b : (bool?)null;
                    _appLanguage = m.TryGetValue("appLanguage", out var l) ? l as string : null;
                    StartInstall();
                    break;
                case "launch":
                    Launch(m.TryGetValue("start", out var st) ? st as string : null);
                    break;
                case "classic":
                    if (_installing) break;
                    Hide();
                    _allowShow = false;
                    ExitCode = Program.RunClassic(_work);
                    Close();
                    break;
            }
        }

        // ── Checks ───────────────────────────────────────────────────────────

        /// <summary>Free space on the target drive, in bytes (null when unknown).</summary>
        private long? FreeBytes()
        {
            try
            {
                return new DriveInfo(Path.GetPathRoot(_dir)).AvailableFreeSpace;
            }
            catch
            {
                return null;
            }
        }

        private static string DriveLabel(string dir)
        {
            try { return Path.GetPathRoot(dir)?.TrimEnd('\\'); } catch { return null; }
        }

        /// <summary>
        /// What blocks the installation, checked without changing anything on disk:
        /// "folder" (cannot write there), "space" (not enough room) or null.
        /// </summary>
        private string CheckTarget()
        {
            if (!FolderWritable(_dir)) return "folder";
            var free = FreeBytes();
            if (free.HasValue && free.Value + _existingBytes < _sizeBytes * 1.1) return "space";
            return null;
        }

        /// <summary>Writes and deletes a probe file in the folder, or in its nearest existing parent.</summary>
        private static bool FolderWritable(string dir)
        {
            try
            {
                if (!Path.IsPathRooted(dir) || dir.StartsWith(@"\\")) return false;
                var at = Path.GetFullPath(dir);
                while (!Directory.Exists(at))
                {
                    at = Path.GetDirectoryName(at);
                    if (at == null) return false;
                }
                var probe = Path.Combine(at, ".kompyle-setup-" + Guid.NewGuid().ToString("N").Substring(0, 8));
                File.WriteAllText(probe, "");
                File.Delete(probe);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private string DesktopLink(bool machine) => Path.Combine(
            Environment.GetFolderPath(machine ? Environment.SpecialFolder.CommonDesktopDirectory : Environment.SpecialFolder.DesktopDirectory),
            AppName + ".lnk");

        private bool DesktopShortcutExists() =>
            File.Exists(DesktopLink(false)) || (_existing?.PerMachine == true && File.Exists(DesktopLink(true)));

        private void Browse()
        {
            if (_existing != null) return; // an existing installation stays where it is
            var picked = FolderPicker.Pick(Handle, Path.GetDirectoryName(_dir));
            if (picked == null) return;
            // Like other installers: the app gets its own folder inside the chosen one.
            _dir = string.Equals(Path.GetFileName(picked.TrimEnd('\\')), AppName, StringComparison.OrdinalIgnoreCase)
                ? picked
                : Path.Combine(picked, AppName);
            Post(new { type = "dir", dir = _dir, drive = DriveLabel(_dir), freeBytes = FreeBytes(), issue = CheckTarget() });
        }

        private static Process[] RunningApps() =>
            Process.GetProcessesByName(Path.GetFileNameWithoutExtension(AppExe))
                .Where(p => p.Id != Process.GetCurrentProcess().Id)
                .ToArray();

        private async void CloseRunningApp()
        {
            await Task.Run(() =>
            {
                foreach (var p in RunningApps())
                {
                    try
                    {
                        p.CloseMainWindow();
                        if (!p.WaitForExit(3000)) p.Kill();
                        p.WaitForExit(3000);
                    }
                    catch
                    {
                        // already gone, or not ours to stop
                    }
                }
            });
            Post(new { type = "closedApp", ok = RunningApps().Length == 0 });
        }

        // ── Install ──────────────────────────────────────────────────────────

        private async void StartInstall()
        {
            if (RunningApps().Length > 0)
            {
                Post(new { type = "running" });
                return;
            }
            var invalid = CheckTarget();
            if (invalid != null)
            {
                Post(new { type = "invalid", reason = invalid, freeBytes = FreeBytes() });
                return;
            }

            _installing = true;
            try
            {
                var keepDesktop = _desktopShortcut ?? (_existing == null || DesktopShortcutExists());
                var code = await Task.Run(() => RunInstaller(keepDesktop));
                if (code == 0)
                {
                    Post(new { type = "progress", phase = "finish" });
                    await Task.Run(() =>
                    {
                        if (_desktopShortcut == false) RemoveDesktopShortcut();
                        // Only an explicit choice: an update never overrides the app's language.
                        AppPreferences.SetPendingLanguage(_appLanguage);
                    });
                    _installing = false;
                    ExitCode = 0;
                    Post(new { type = "done" });
                }
                else
                {
                    _installing = false;
                    Post(new { type = "error", code = "exit", exitCode = code });
                }
            }
            catch (Win32Exception ex) when (ex.NativeErrorCode == 1223)
            {
                _installing = false;
                Post(new { type = "error", code = "elevation" });
            }
            catch (Exception ex)
            {
                _installing = false;
                Post(new { type = "error", code = "unexpected", detail = ex.GetType().FullName + ": " + ex.Message });
            }
        }

        private int RunInstaller(bool desktopShortcut)
        {
            // Phase 1, measured: unpack the NSIS installer from this executable.
            var lastPercent = -1;
            Post(new { type = "progress", phase = "prepare", value = 0.0 });
            var exe = Payload.Extract("payload.exe", _work, "Kompyle-installer.exe", p =>
            {
                var percent = (int)(p * 100);
                if (percent == lastPercent) return;
                lastPercent = percent;
                Post(new { type = "progress", phase = "prepare", value = p });
            });

            var machine = _existing?.PerMachine == true;
            var info = new ProcessStartInfo(exe)
            {
                // /D= must be last and unquoted (NSIS rule).
                Arguments = (machine ? "/S /allusers" : "/S /currentuser")
                    + (desktopShortcut ? "" : " --no-desktop-shortcut")
                    + " /D=" + _dir,
                UseShellExecute = machine,
                Verb = machine ? "runas" : "",
                WindowStyle = ProcessWindowStyle.Hidden,
            };

            // Phase 2 (machine-wide only): Windows asks for permission. Start
            // returns once the user has answered (declined: Win32Exception 1223).
            if (machine) Post(new { type = "progress", phase = "elevate" });
            using (var p = Process.Start(info))
            {
                // Phase 3, not measurable: NSIS copies the files (the page shows an
                // indeterminate indicator; folder size is no reliable total).
                Post(new { type = "progress", phase = "install" });
                p.WaitForExit();
                return p.ExitCode;
            }
        }

        private void RemoveDesktopShortcut()
        {
            foreach (var machine in new[] { false, true })
            {
                try
                {
                    File.Delete(DesktopLink(machine));
                }
                catch
                {
                    // a machine-wide shortcut needs admin rights: keep it
                }
            }
        }

        /// <summary>
        /// Opens Kompyle. <paramref name="start"/> is an optional launch intent (see
        /// desktop/launch-options.json), passed as --start=&lt;id&gt; and validated again
        /// by the app (desktop/main.cjs). Without it, the app opens its usual workspace.
        /// If Kompyle does not start, the installer stays open with a recovery action.
        /// </summary>
        private async void Launch(string start)
        {
            string failure = null;
            try
            {
                var info = new ProcessStartInfo(Path.Combine(_dir, AppExe))
                {
                    UseShellExecute = true,
                    WorkingDirectory = _dir,
                };
                if (AppPreferences.IsToken(start)) info.Arguments = "--start=" + start;
                if (Environment.GetEnvironmentVariable("KOMPYLE_SETUP_SIMULATE_LAUNCH_FAILURE") == "1") // testing only
                    info.FileName = Path.Combine(_dir, "missing-" + AppExe);
                var p = Process.Start(info);
                // A start that fails at once (missing files, blocked) exits with an error code.
                var exited = p != null && await Task.Run(() => p.WaitForExit(2500));
                if (exited && p.ExitCode != 0) failure = AppExe + " exited with code " + p.ExitCode;
            }
            catch (Exception ex)
            {
                failure = ex.GetType().FullName + ": " + ex.Message + Environment.NewLine + Path.Combine(_dir, AppExe);
            }
            if (failure == null) Close();
            else Post(new { type = "launchFailed", detail = failure });
        }

        private static long DirectorySize(string dir)
        {
            long total = 0;
            try
            {
                if (!Directory.Exists(dir)) return 0;
                foreach (var f in new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories))
                {
                    try { total += f.Length; } catch { /* file being written */ }
                }
            }
            catch
            {
                // folder being changed
            }
            return total;
        }

        private static bool IsDarkTheme()
        {
            using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                return key?.GetValue("AppsUseLightTheme") is int v && v == 0;
        }
    }

    /// <summary>An existing Kompyle installation, from the Windows "Apps" registry.</summary>
    internal sealed class Install
    {
        public string Version;
        public string Directory;
        public bool PerMachine;

        public static Install Find()
        {
            if (Environment.GetEnvironmentVariable("KOMPYLE_SETUP_IGNORE_EXISTING") == "1") return null; // testing only
            return Find(Registry.CurrentUser, false) ?? Find(Registry.LocalMachine, true);
        }

        private static Install Find(RegistryKey hive, bool perMachine)
        {
            using (var root = hive.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall"))
            {
                if (root == null) return null;
                foreach (var name in root.GetSubKeyNames())
                {
                    using (var k = root.OpenSubKey(name))
                    {
                        var display = k?.GetValue("DisplayName") as string;
                        if (display == null || !display.StartsWith("Kompyle ", StringComparison.Ordinal)) continue;
                        var uninstall = (k.GetValue("UninstallString") as string ?? "").Trim();
                        var exe = uninstall.StartsWith("\"") ? uninstall.Substring(1, uninstall.IndexOf('"', 1) - 1) : uninstall;
                        var dir = Path.GetDirectoryName(exe);
                        if (string.IsNullOrEmpty(dir)) continue;
                        return new Install
                        {
                            Version = k.GetValue("DisplayVersion") as string,
                            Directory = dir,
                            PerMachine = perMachine,
                        };
                    }
                }
            }
            return null;
        }
    }

    /// <summary>
    /// Choices made in the installer for the app itself. They are written to the
    /// app's own settings file (Electron userData: %APPDATA%Kompyle), which the
    /// desktop app reads at its next launch (desktop/main.cjs › pendingLanguage).
    /// </summary>
    internal static class AppPreferences
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        private static string SettingsFile => Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Kompyle", "desktop-settings.json");

        /// <summary>A short lowercase id ("fr", "ai-keys"): safe on a command line and in JSON.</summary>
        public static bool IsToken(string value) =>
            !string.IsNullOrEmpty(value) && value.Length <= 24 &&
            value.All(c => (c >= 'a' && c <= 'z') || c == '-');

        /// <summary>The app opens once in this language, then remembers the user's own choice.</summary>
        public static void SetPendingLanguage(string language)
        {
            if (!IsToken(language)) return;
            try
            {
                var settings = File.Exists(SettingsFile)
                    ? Json.DeserializeObject(File.ReadAllText(SettingsFile)) as Dictionary<string, object>
                    : null;
                settings = settings ?? new Dictionary<string, object>();
                settings["pendingLanguage"] = language;
                Directory.CreateDirectory(Path.GetDirectoryName(SettingsFile));
                File.WriteAllText(SettingsFile, Json.Serialize(settings));
            }
            catch
            {
                // not critical: the app then starts in the system language
            }
        }
    }

    internal static class Native
    {
        public const int WM_NCCALCSIZE = 0x0083;
        public const int WM_DPICHANGED = 0x02E0;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")]
        public static extern uint GetDpiForWindow(IntPtr hwnd);
        public const int WM_NCLBUTTONDOWN = 0x00A1;
        public const int HTCAPTION = 2;
        public const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        public const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        public const int DWMWA_BORDER_COLOR = 34;
        public const int DWMWCP_ROUND = 2;

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        public static void SetWindowAttribute(IntPtr hwnd, int attr, int value)
        {
            try { DwmSetWindowAttribute(hwnd, attr, ref value, sizeof(int)); } catch { /* older Windows */ }
        }

        [DllImport("user32.dll")]
        private static extern bool SystemParametersInfo(uint action, uint param, ref bool value, uint winIni);

        /// <summary>Windows "Animation effects" setting (off = the user prefers reduced motion).</summary>
        public static bool ClientAreaAnimation()
        {
            var on = true;
            try { SystemParametersInfo(0x1042 /* SPI_GETCLIENTAREAANIMATION */, 0, ref on, 0); } catch { /* older Windows */ }
            return on;
        }

        [DllImport("user32.dll")]
        public static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    }

    /// <summary>The modern Windows folder picker (IFileOpenDialog with FOS_PICKFOLDERS).</summary>
    internal static class FolderPicker
    {
        public static string Pick(IntPtr owner, string start)
        {
            var dialog = (IFileDialog)new FileOpenDialogRcw();
            try
            {
                dialog.GetOptions(out var options);
                dialog.SetOptions(options | 0x20 /* PICKFOLDERS */ | 0x40 /* FORCEFILESYSTEM */);
                if (!string.IsNullOrEmpty(start) && Directory.Exists(start))
                {
                    var iid = typeof(IShellItem).GUID;
                    SHCreateItemFromParsingName(start, IntPtr.Zero, ref iid, out var item);
                    dialog.SetFolder(item);
                }
                if (dialog.Show(owner) != 0) return null; // cancelled
                dialog.GetResult(out var result);
                result.GetDisplayName(0x80058000 /* SIGDN_FILESYSPATH */, out var path);
                return path;
            }
            catch
            {
                return null;
            }
            finally
            {
                Marshal.ReleaseComObject(dialog);
            }
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);

        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
        private class FileOpenDialogRcw { }

        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr parent);
            void SetFileTypes(uint count, IntPtr specs);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr sink, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem item);
            void SetFolder(IShellItem item);
            void GetFolder(out IShellItem item);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void GetResult(out IShellItem item);
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
            void GetAttributes(uint mask, out uint attributes);
            void Compare(IShellItem other, uint hint, out int order);
        }
    }
}
