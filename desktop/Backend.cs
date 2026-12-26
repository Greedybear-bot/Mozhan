using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace CsdnArticleStudio
{
    internal sealed class Backend
    {
        private static readonly HttpClient Http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseProxy = false }) { Timeout = TimeSpan.FromSeconds(2), MaxResponseContentBufferSize = 16384 };
        private static readonly string[] ChildEnv = { "CSDN_STUDIO_API_KEY", "CSDN_STUDIO_BASE_URL", "CSDN_STUDIO_MODEL", "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_MODEL", "CODEX_HOME" };
        private readonly string root;
        private readonly Uri address;
        private readonly object processLock = new object();
        private Process ownedProcess;
        private bool disposed;
        public Backend(string rootDirectory, int port)
        {
            root = rootDirectory;
            address = new Uri("http://127.0.0.1:" + port + "/");
        }
        public Uri Writer { get { return new Uri(address, "#write"); } }
        public bool OwnsService
        {
            get { lock (processLock) { return ownedProcess != null && !ownedProcess.HasExited; } }
        }

        public bool OwnsAddress(Uri candidate)
        {
            return candidate != null && candidate.Scheme == Uri.UriSchemeHttp && candidate.Host == address.Host && candidate.Port == address.Port && String.IsNullOrEmpty(candidate.UserInfo);
        }

        private enum Probe { Unavailable, Ready, Other }

        private async Task<Probe> GetHealth(CancellationToken token)
        {
            try
            {
                using (var res = await Http.GetAsync(new Uri(address, "health"), token).ConfigureAwait(false))
                {
                    if (res.StatusCode != HttpStatusCode.OK) return Probe.Other;
                    var value = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                    var result = new JavaScriptSerializer().Deserialize<Dictionary<string, string>>(value);
                    string id;
                    return result != null && result.TryGetValue("id", out id) && id == "csdn-article-studio/1" ? Probe.Ready : Probe.Other;
                }
            }
            catch (TaskCanceledException) { token.ThrowIfCancellationRequested(); return Probe.Unavailable; }
            catch (HttpRequestException) { return Probe.Unavailable; }
            catch (InvalidOperationException) { return Probe.Other; }
            catch (ArgumentException) { return Probe.Other; }
        }

        private async Task CheckDataRoot(CancellationToken token)
        {
            try
            {
                using (var response = await Http.GetAsync(new Uri(address, "api/status"), token).ConfigureAwait(false))
                {
                    if (!response.IsSuccessStatusCode) return;
                    var map = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
                    object value;
                    var other = map != null && map.TryGetValue("statePath", out value) ? value as string : null;
                    if (!String.IsNullOrEmpty(other) && !String.Equals(
                            Path.GetFullPath(other).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
                            NativeShared.DataRoot.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
                            StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("这个端口上的工作台正在使用另一份草稿档案。请关闭它，或为桌面版单独设置 CSDN_STUDIO_PORT。");
                }
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { token.ThrowIfCancellationRequested(); }
            catch (ArgumentException) { }
        }

        public async Task Ensure(CancellationToken token)
        {
            var before = await GetHealth(token).ConfigureAwait(false);
            if (before == Probe.Ready)
            {
                await CheckDataRoot(token).ConfigureAwait(false);
                NativeShared.Log("Reusing application service on port " + address.Port);
                return;
            }
            if (before == Probe.Other) throw new InvalidOperationException("本机端口 " + address.Port + " 已被其他程序占用。可检查端口占用，或为工作台设置 CSDN_STUDIO_PORT 后重试。");

            string engine = Path.Combine(root, "engine", "node.exe");
            string studio = Path.Combine(root, "studio");
            var server = Path.Combine(studio, "server.mjs");
            if (!File.Exists(engine) || !File.Exists(server)) throw new FileNotFoundException("桌面版运行文件不完整，请用原安装程序重新安装。");
            var options = new ProcessStartInfo(engine, NativeShared.Quote(server) + " --desktop-parent")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = studio,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = NativeShared.Utf8,
                StandardErrorEncoding = NativeShared.Utf8
            };
            options.EnvironmentVariables["CSDN_STUDIO_HOME"] = NativeShared.DataRoot;
            options.EnvironmentVariables["CSDN_STUDIO_PORT"] = address.Port.ToString(System.Globalization.CultureInfo.InvariantCulture);
            foreach (var name in ChildEnv)
            {
                var value = NativeShared.Env(name);
                if (!String.IsNullOrWhiteSpace(value)) options.EnvironmentVariables[name] = value;
            }
            Process child;
            lock (processLock)
            {
                if (disposed) throw new OperationCanceledException();
                token.ThrowIfCancellationRequested();
                if (ownedProcess != null)
                {
                    if (!ownedProcess.HasExited) throw new InvalidOperationException("本机服务仍在启动，请稍后再试。");
                    ownedProcess.Dispose();
                    ownedProcess = null;
                }
                child = Process.Start(options);
                if (child == null) throw new InvalidOperationException("未能启动本机工作台服务，请重试。");
                ownedProcess = child;
                child.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { if (e.Data != null) NativeShared.ServiceLog(e.Data); };
                child.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { if (e.Data != null) NativeShared.ServiceLog(e.Data); };
                child.BeginOutputReadLine();
                child.BeginErrorReadLine();
            }
            var watch = Stopwatch.StartNew();
            while (watch.Elapsed < TimeSpan.FromSeconds(35))
            {
                token.ThrowIfCancellationRequested();
                var status = await GetHealth(token).ConfigureAwait(false);
                if (status == Probe.Ready)
                {
                    await CheckDataRoot(token).ConfigureAwait(false);
                    NativeShared.Log("Application service running on port " + address.Port);
                    return;
                }
                if (status == Probe.Other) throw new InvalidOperationException("本机端口 " + address.Port + " 已被其他程序占用。");
                lock (processLock)
                {
                    if (disposed) throw new OperationCanceledException();
                    if (child.HasExited) break;
                }
                await Task.Delay(300, token).ConfigureAwait(false);
            }
            throw new InvalidOperationException("本机服务启动失败。已保留草稿，可先重试，或查看本机的 studio-service.log。");
        }

        public void Stop()
        {
            lock (processLock)
            {
                disposed = true;
                if (ownedProcess == null) return;
                try
                {
                    if (!ownedProcess.HasExited)
                    {
                        try { ownedProcess.StandardInput.Close(); } catch (IOException) { }
                        if (!ownedProcess.WaitForExit(2100))
                        {
                            ownedProcess.Kill();
                            ownedProcess.WaitForExit(800);
                        }
                    }
                }
                catch (InvalidOperationException) { }
                catch (System.ComponentModel.Win32Exception) { }
                finally { ownedProcess.Dispose(); ownedProcess = null; }
            }
        }
    }
}
