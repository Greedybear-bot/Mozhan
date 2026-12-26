using System;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace CsdnArticleStudio
{
    internal static class DesktopProgram
    {
        [STAThread]
        private static void Main(string[] args)
        {
            bool verification = false;
#if STUDIO_QA
            verification = args.Contains("--verify") && NativeShared.Env("CSDN_DESKTOP_VERIFY") == "1";
#endif
            NativeShared.SetTaskbarIdentity(NativeShared.AppId);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            var instance = NativeShared.InstanceName(verification);
            bool first;
            using (var activation = new EventWaitHandle(false, EventResetMode.AutoReset, instance + ".Activate"))
            using (var mutex = new Mutex(true, instance, out first))
            {
                if (!first) { activation.Set(); return; }
                try
                {
                    using (var window = new StudioWindow(verification))
                    {
                        RegisteredWaitHandle wake = null;
                        window.HandleCreated += delegate
                        {
                            if (wake != null) return;
                            wake = ThreadPool.RegisterWaitForSingleObject(activation, delegate { window.BringForward(); }, null, Timeout.Infinite, false);
                        };
                        try { Application.Run(window); }
                        finally { if (wake != null) wake.Unregister(null); }
                    }
                }
                catch (Exception error)
                {
                    NativeShared.Log("Desktop startup error: " + error.GetType().Name);
                    if (!verification) MessageBox.Show(error.Message, NativeShared.Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    Environment.ExitCode = 1;
                }
                finally { if (first) mutex.ReleaseMutex(); }
            }
        }
    }
}
