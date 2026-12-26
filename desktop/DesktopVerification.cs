#if STUDIO_QA
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CsdnArticleStudio
{
    internal sealed partial class StudioWindow
    {
        private bool verificationStarted;
        private const string FixtureTitle = "桌面自检 · 我怎么把日志归档和核对分开做";
        private const string FixtureHtml =
            "<h2>归档步骤</h2><p>我以前把归档和确认文件一起做，一出错就不知道卡在哪。现在我先确认当天没有日志在写，再把当天的日志压成一个文件。压完先列一下包里的文件名。文件都在，我才把包挪到月目录。少了文件就先留在当天目录，原日志也别动。对我来说，能找到问题比少敲一条命令更要紧。</p>" +
            "<p><strong>只记录我的测试结果。</strong>我在同一天记了两次归档耗时，手动逐个查用时 7 分钟，先列清单再统一查用时 4 分钟。这次测试的日志量只有六个文件，结果不一定适用于日志更多的机器。</p>" +
            "<pre><code>tar -tf archive.tar.gz</code></pre>";

        private void Record(string message)
        {
            File.AppendAllText(Path.Combine(NativeShared.DataRoot, "desktop-verification.txt"), DateTime.UtcNow.ToString("HH:mm:ss") + " " + message + Environment.NewLine, NativeShared.Utf8);
        }

        private Task<string> Javascript(string source)
        {
            return view.CoreWebView2.ExecuteScriptAsync(source);
        }

        private async Task AwaitPage(string condition, string label, int ms = 13000)
        {
            var watch = Stopwatch.StartNew();
            while (watch.ElapsedMilliseconds < ms)
            {
                if (await Javascript(condition) == "true") { Record("PASS " + label); return; }
                await Task.Delay(400);
            }
            throw new InvalidOperationException(label + " timed out.");
        }

        private async Task AwaitFile(string folder, string pattern, string label)
        {
            var watch = Stopwatch.StartNew();
            while (watch.ElapsedMilliseconds < 12000)
            {
                if (Directory.Exists(folder) && Directory.GetFiles(folder, pattern).Any(x => new FileInfo(x).Length > 40))
                {
                    Record("PASS " + label);
                    return;
                }
                await Task.Delay(300);
            }
            throw new InvalidOperationException(label + " timed out.");
        }

        private async Task PollDraft(string name, int number, string label)
        {
            var predicate = "Array.isArray(window.fixtureDrafts) && window.fixtureDrafts.some(d => d.title === " + NativeShared.Json(name) + " && d.revision === " + number + ")";
            await Javascript("window.fixtureDrafts=null; void fetch('/api/drafts').then(r=>r.json()).then(r=>window.fixtureDrafts=r.drafts)");
            await AwaitPage(predicate, label);
        }

        private Task<string> SetTitle(string title)
        {
            return Javascript("(()=>{const t=document.querySelector('#draft-title');t.value=" + NativeShared.Json(title) + ";t.dispatchEvent(new Event('input',{bubbles:true}));})()");
        }

        private async void RunVerification()
        {
            if (verificationStarted) return;
            verificationStarted = true;
            var reopen = NativeShared.Env("CSDN_DESKTOP_REOPEN") == "1";
            var compatibility = NativeShared.Env("CSDN_DESKTOP_COMPATIBILITY") == "1";
            var exports = Path.Combine(NativeShared.DesktopData, "VerificationDownloads");
            try
            {
                await AwaitPage("document.documentElement.dataset.desktop==='true' && location.hash==='#write' && !!document.querySelector('#rich-editor [contenteditable]')", "native WebView2 writer and bridge");
                if (compatibility)
                {
                    await AwaitPage("document.documentElement.dataset.nativeMarkdown==='true' && document.querySelector('.brand small').textContent==='CSDN 桌面版'", "desktop scripts replaced the browser edition modules");
                    ((ToolStripMenuItem)workspaceMenu.DropDownItems[1]).PerformClick();
                    await AwaitPage("location.hash==='#optimize'", "native commands work with previous web server");
                    await SetTitle("桌面版兼容性测试草稿");
                    Record("PASS COMPATIBILITY CLOSE REQUESTED");
                    Close();
                    return;
                }
                if (reopen)
                {
                    await AwaitPage("document.querySelector('#draft-title').value===" + NativeShared.Json(FixtureTitle + "（关闭前保存）") + " && document.querySelector('#rich-editor h2')?.textContent==='归档步骤' && document.querySelector('#rich-editor pre')?.textContent.includes('tar -tf archive.tar.gz')", "reopen last draft with original formatting");
                    await PollDraft(FixtureTitle + "（关闭前保存）", 3, "third revision survived close and restart");
                    Record("PASS REOPEN COMPLETE");
                    Close();
                    return;
                }

                ((ToolStripMenuItem)workspaceMenu.DropDownItems[1]).PerformClick();
                await AwaitPage("location.hash==='#optimize'", "native menu opens optimize");
                ((ToolStripMenuItem)workspaceMenu.DropDownItems[2]).PerformClick();
                await AwaitPage("location.hash==='#learn'", "native menu opens learn");
                ((ToolStripMenuItem)fileMenu.DropDownItems[0]).PerformClick();
                await AwaitPage("location.hash==='#write' && document.activeElement.id==='draft-title'", "native new-draft menu");
                await SetTitle(FixtureTitle);
                await Javascript("(()=>{const editor=document.querySelector('#rich-editor [contenteditable]');editor.focus();const clipboardData=new DataTransfer();clipboardData.setData('text/html'," + NativeShared.Json(FixtureHtml) + ");editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));})()");
                await AwaitPage("document.querySelector('#rich-editor h2')?.textContent==='归档步骤' && document.querySelector('#rich-editor strong')?.textContent==='只记录我的测试结果。' && document.querySelector('#rich-editor code')?.textContent.includes('tar -tf')", "rich heading, bold, and code paste");
                ((ToolStripMenuItem)fileMenu.DropDownItems[1]).PerformClick();
                await AwaitPage("document.querySelector('#draft-status').dataset.state==='saved'", "native manual-save menu");
                await PollDraft(FixtureTitle, 1, "first revision stored");

                await SetTitle(FixtureTitle + "（两分钟自动保存）");
                await AwaitPage("document.querySelector('#draft-status').dataset.state==='dirty'", "edits marked as unsaved");
                await Javascript("document.querySelector('#make-cover').click()");
                await AwaitPage("document.querySelector('#cover-result canvas')?.width===1200 && document.querySelector('#cover-result canvas')?.height===675", "cover preview at 1200 by 675");
                await Javascript("[...document.querySelectorAll('#cover-result button')].find(b=>b.textContent.includes('下载 PNG')).click()");
                await AwaitFile(exports, "*.png", "native PNG download");

                using (var image = File.Create(Path.Combine(NativeShared.DataRoot, "desktop-preview.png")))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);

                await Javascript("document.querySelector('#make-intro').click()");
                await AwaitPage("!!document.querySelector('#intro-text') && document.querySelector('#intro-text').value.includes('归档')", "intro generated for this draft", 125000);
                await AwaitPage("document.querySelector('#draft-status').textContent.includes('已自动保存')", "actual two-minute auto-save interval", 143000);
                await PollDraft(FixtureTitle + "（两分钟自动保存）", 2, "second revision stored by timer");
                await Javascript("document.querySelector('#optimize-full').click()");
                await AwaitPage("!document.querySelector('#writer-result').hidden && [...document.querySelectorAll('#writer-result button')].some(b=>b.textContent.includes('一键复制 Markdown'))", "optimized Markdown panel", 220000);
                await Javascript("[...document.querySelectorAll('#writer-result button')].find(b=>b.textContent.trim()==='Markdown').click()");
                await AwaitPage("Array.from(document.querySelectorAll('#writer-result textarea')).some(i=>['tar -tf archive.tar.gz','7 分钟','4 分钟','我'].every(t=>i.value.includes(t)))", "optimized Markdown preserves code, timings, and first-person voice");
                await Javascript("(()=>{window.fixtureClipboard='';navigator.clipboard.writeText=async s=>{window.fixtureClipboard=s};[...document.querySelectorAll('#writer-result button')].find(b=>b.textContent.includes('一键复制 Markdown')).click();})()");
                await AwaitPage("window.fixtureClipboard?.includes('tar -tf archive.tar.gz') && Array.from(document.querySelectorAll('#writer-result textarea')).some(i=>i.value===window.fixtureClipboard)", "copy button supplies exact Markdown to the clipboard API");
                await Javascript("[...document.querySelectorAll('#writer-result button')].find(b=>b.textContent.includes('下载 Markdown')).click()");
                await AwaitFile(exports, "*.md", "native Markdown download");
                await SetTitle(FixtureTitle + "（关闭前保存）");
                await AwaitPage("document.querySelector('#draft-status').dataset.state==='dirty'", "third revision unsaved before closing");
                Record("PASS CLOSE REQUESTED");
                Close();
            }
            catch (Exception error)
            {
                Record("FAIL " + error.Message);
                Environment.ExitCode = 1;
                allowClosing = true;
                Close();
            }
        }
    }
}
#endif
