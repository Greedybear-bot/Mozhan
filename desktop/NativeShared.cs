using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Web.Script.Serialization;

namespace CsdnArticleStudio
{
    internal static class NativeShared
    {
        public const string Name = "墨栈";
        public const string Version = "2.2.1";
        public const string ExeName = "墨栈.exe";
        public const string AppId = "CSDNArticleStudio.Desktop";
        public const int DefaultPort = 43192;
        public static readonly Encoding Utf8 = new UTF8Encoding(false);

        public static string LocalAppData
        {
            get { return Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData); }
        }

        public static string Env(string name)
        {
            string value = Environment.GetEnvironmentVariable(name, EnvironmentVariableTarget.Process);
            if (!String.IsNullOrWhiteSpace(value)) return value;
            return Environment.GetEnvironmentVariable(name, EnvironmentVariableTarget.User);
        }

        public static string DesktopData
        {
            get { return Path.Combine(DataRoot, "DesktopHost"); }
        }

        public static string DataRoot
        {
            get
            {
                string home = Env("CSDN_STUDIO_HOME");
                if (String.IsNullOrWhiteSpace(home)) home = Path.Combine(LocalAppData, "CSDNArticleStudio");
                return Path.GetFullPath(home);
            }
        }

        public static string InstanceName(bool testing)
        {
            var sid = WindowsIdentity.GetCurrent().User;
            return "Local\\" + AppId + "." + (sid == null ? Environment.UserName : sid.Value) + (testing ? ".Verification" : String.Empty);
        }

        public static int Port()
        {
            var text = Env("CSDN_STUDIO_PORT");
            int port;
            if (String.IsNullOrWhiteSpace(text)) return DefaultPort;
            if (!Int32.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out port) || port < 1024 || port > 65535)
                throw new InvalidOperationException("CSDN_STUDIO_PORT 需要是 1024 至 65535 之间的端口号。");
            return port;
        }

        public static void Log(string message)
        {
            AppendLog(DesktopData, "desktop.log", message);
        }

        public static void ServiceLog(string message)
        {
            AppendLog(DataRoot, "studio-service.log", message);
        }

        private static void AppendLog(string folder, string file, string message)
        {
            try
            {
                Directory.CreateDirectory(folder);
                File.AppendAllText(Path.Combine(folder, file), DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture) + "  " + message + Environment.NewLine, Utf8);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        public static string CurrentExe
        {
            get { return Assembly.GetEntryAssembly().Location; }
        }

        public static string Json(object value)
        {
            return new JavaScriptSerializer().Serialize(value);
        }

        public static string Quote(string item)
        {
            return "\"" + item.Replace("\"", "\\\"") + "\"";
        }

        public static bool IsWebAddress(Uri url)
        {
            return url != null && url.IsAbsoluteUri && (url.Scheme == Uri.UriSchemeHttp || url.Scheme == Uri.UriSchemeHttps) && String.IsNullOrEmpty(url.UserInfo);
        }

        public static bool OpenExternal(Uri address)
        {
            if (!IsWebAddress(address)) return false;
            try { Process.Start(new ProcessStartInfo(address.AbsoluteUri) { UseShellExecute = true }); return true; }
            catch (Exception error) { Log("Browser launch failed: " + error.GetType().Name); return false; }
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SetCurrentProcessExplicitAppUserModelID(string id);

        public static void SetTaskbarIdentity(string name)
        {
            try { SetCurrentProcessExplicitAppUserModelID(name); } catch (EntryPointNotFoundException) { }
        }
    }
}
