using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace CsdnArticleStudio {
 internal sealed partial class StudioWindow {
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attr,string name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job,int kind,IntPtr data,uint size);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  private IntPtr codeJob;
  private Process codeProcess;
  private readonly SemaphoreSlim codePipe = new SemaphoreSlim(1,1);
  private string trustedCodeSession;
  private bool askingForCode;
  private void EndCode(){
   var old=codeProcess;
   codeProcess=null;
   if(old!=null){
    try{old.StandardInput.Close();old.WaitForExit(360);}catch{}
    try{old.Dispose();}catch{}
   }
   if(codeJob!=IntPtr.Zero){CloseHandle(codeJob);codeJob=IntPtr.Zero;}
   trustedCodeSession=null;
  }
  private Process RunCodeHost(){
   if(codeProcess!=null && !codeProcess.HasExited)return codeProcess;
   EndCode();
   string root=AppDomain.CurrentDomain.BaseDirectory;
   var options=new ProcessStartInfo(Path.Combine(root,"engine","node.exe"),NativeShared.Quote(Path.Combine(root,"studio","lib","code-engine.mjs"))){
    CreateNoWindow=true,UseShellExecute=false,WorkingDirectory=root,RedirectStandardInput=true,
    RedirectStandardError=true,RedirectStandardOutput=true,StandardOutputEncoding=NativeShared.Utf8,StandardErrorEncoding=NativeShared.Utf8
   };
   options.EnvironmentVariables.Clear();
   foreach(string key in new[]{"SystemRoot","WINDIR","TEMP","TMP","Path","PATHEXT","LOCALAPPDATA","USERPROFILE","SystemDrive"}){
    string value=Environment.GetEnvironmentVariable(key);
    if(value!=null)options.EnvironmentVariables[key]=value;
   }
   // Win64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION. End all children with the host.
   codeJob=CreateJobObject(IntPtr.Zero,null);
   IntPtr p=Marshal.AllocHGlobal(144);
   try{
    Marshal.Copy(new byte[144],0,p,144);
    Marshal.WriteInt32(p,16,0x2000|0x0200|0x0008);
    Marshal.WriteInt32(p,40,18);
    Marshal.WriteInt64(p,120,2147483648L);
    if(codeJob==IntPtr.Zero||!SetInformationJobObject(codeJob,9,p,144))throw new IOException();
   }finally{Marshal.FreeHGlobal(p);}
   var proc=Process.Start(options);
   codeProcess=proc;
   if(!AssignProcessToJobObject(codeJob,proc.Handle)){proc.Kill();EndCode();throw new IOException();}
   proc.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){
    string data=e.Data;
    if(data==null||data.Length>2097152||!data.StartsWith("{\"type\":\"mz-result\"",StringComparison.Ordinal))return;
    try{BeginInvoke(new Action(delegate{
     if(!bridge||codeProcess!=proc||view==null||view.IsDisposed||view.CoreWebView2==null)return;
     try{view.CoreWebView2.PostWebMessageAsJson(data);}catch(InvalidOperationException){}
    }));}catch(InvalidOperationException){}
   };
   proc.ErrorDataReceived+=delegate{};
   proc.BeginOutputReadLine();proc.BeginErrorReadLine();
   return proc;
  }
  private async void CodeRequest(Dictionary<string,object> map,string json){
   object id,op,sid;
   if(!map.TryGetValue("id",out id)||!(id is int)||!map.TryGetValue("op",out op)||!(op is string)||
      !map.TryGetValue("session",out sid)||!(sid is string)||String.IsNullOrEmpty((string)sid))return;
   if(!service.OwnsService){
    ReplyToPage(new{type="mz-result",id=id,error="桌面版正在复用已有网页服务，退出该服务并重开墨栈可使用 G++。"});return;
   }
   if(Equals(op,"run")&&trustedCodeSession!=(string)sid){
    if(askingForCode){ReplyToPage(new{type="mz-result",id=id,error="正在确认运行"});return;}
    askingForCode=true;
    bool ok=false;
    try{
#if STUDIO_QA
     if(verification)ok=true;
     else
#endif
     ok=MessageBox.Show(this,"仅运行你信任的代码。程序将以当前 Windows 用户权限在本机运行，可以读写文件和访问网络。\n\n允许在本次打开的代码块中手动运行 C++ 程序吗？","墨栈 · 运行本机 C++",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
    }finally{askingForCode=false;}
    if(!ok){ReplyToPage(new{type="mz-result",id=id,error="已取消运行"});return;}
    trustedCodeSession=(string)sid;
   }
   if(Equals(op,"leave")&&trustedCodeSession==(string)sid)trustedCodeSession=null;
   await codePipe.WaitAsync();
   try{
    if(IsDisposed||closing)return;
    var proc=RunCodeHost();
    byte[] data=NativeShared.Utf8.GetBytes(json.Replace("\n"," ").Replace("\r"," ")+"\n");
    await proc.StandardInput.BaseStream.WriteAsync(data,0,data.Length);
    await proc.StandardInput.BaseStream.FlushAsync();
   }catch(Exception e){
    NativeShared.Log("Code worker: "+e.GetType().Name);
    EndCode();ReplyToPage(new{type="mz-result",id=id,error="语言服务未能启动，请重新打开代码块。"});
   }finally{codePipe.Release();}
  }
 }
}

