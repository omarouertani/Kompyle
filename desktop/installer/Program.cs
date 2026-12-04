using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace KompyleSetup
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [STAThread]
        private static int Main(string[] args)
        {
            // Sharp at any display scale: the window is sized in real pixels and
            // WebView2 renders at the monitor's scale (Per-Monitor V2).
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { /* Windows < 10 1703 */ }

            // WebView2 libraries are embedded resources (single-file installer).
            AppDomain.CurrentDomain.AssemblyResolve += (_, e) =>
            {
                var name = new AssemblyName(e.Name).Name + ".dll";
                using (var s = Payload.Open(name))
                {
                    if (s == null) return null;
                    var bytes = new byte[s.Length];
                    s.Read(bytes, 0, bytes.Length);
                    return Assembly.Load(bytes);
                }
            };

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var work = Path.Combine(Path.GetTempPath(), "KompyleSetup-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(work);
            try
            {
                return Run(work);
            }
            finally
            {
                TryDeleteDirectory(work);
            }
        }

        // Kept apart from Main so the WebView2 types load after AssemblyResolve is set.
        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int Run(string work)
        {
            Payload.Extract("WebView2Loader.dll", work);
            if (!SetupForm.WebView2Available(work))
            {
                // No WebView2 runtime (rare on Windows 10, never on 11): classic installer.
                return RunClassic(work);
            }
            bool fallback;
            string reason;
            int code;
            using (var form = new SetupForm(work))
            {
                Application.Run(form);
                fallback = form.FallbackToClassic;
                reason = form.StartupError;
                code = form.ExitCode;
            }
            if (!fallback) return code;
            // Startup recovery: WebView2 could not show the setup page. Nothing was
            // installed yet, so the classic installer is the only path that runs.
            Trace.WriteLine("Kompyle Setup: custom window unavailable (" + reason + "), using the classic installer.");
            return RunClassic(work);
        }

        /// <summary>Runs the embedded NSIS installer with its own (classic) interface.</summary>
        internal static int RunClassic(string work)
        {
            var exe = Payload.Extract("payload.exe", work, "Kompyle-Setup-classic.exe");
            using (var p = Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false }))
            {
                p.WaitForExit();
                return p.ExitCode;
            }
        }

        internal static void TryDeleteDirectory(string dir)
        {
            for (var i = 0; i < 5; i++)
            {
                try
                {
                    if (Directory.Exists(dir)) Directory.Delete(dir, true);
                    return;
                }
                catch
                {
                    System.Threading.Thread.Sleep(300); // WebView2 may still hold files
                }
            }
        }
    }

    internal static class Payload
    {
        public static Stream Open(string name) =>
            Assembly.GetExecutingAssembly().GetManifestResourceStream(name);

        public static string ReadText(string name)
        {
            using (var s = Open(name))
            using (var r = new StreamReader(s))
                return r.ReadToEnd();
        }

        public static string Extract(string name, string dir, string fileName = null, Action<double> progress = null)
        {
            var dest = Path.Combine(dir, fileName ?? name);
            using (var s = Open(name))
            using (var f = File.Create(dest))
            {
                var buffer = new byte[1 << 20];
                long done = 0;
                int read;
                while ((read = s.Read(buffer, 0, buffer.Length)) > 0)
                {
                    f.Write(buffer, 0, read);
                    done += read;
                    progress?.Invoke((double)done / s.Length);
                }
            }
            return dest;
        }
    }
}
