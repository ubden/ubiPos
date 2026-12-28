using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.ServiceProcess;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("QrAdisyon")]
[assembly: AssemblyProduct("QrAdisyon")]
[assembly: AssemblyCompany("Ubden\u00AE")]
[assembly: AssemblyCopyright("\u00A9 2026 Ubden\u00AE")]
[assembly: AssemblyDescription("QrAdisyon sunucusunu Windows ile birlikte baslatir")]

/// <summary>
/// Sunucuyu Windows hizmeti olarak calistirir: cokerse yeniden baslatir, dururken islerini bitirmesini bekler.
/// Sunucu, giris akisi kapaninca kendini duzgun kapatir; bu program beklenmedik bicimde kapansa da geride surec kalmaz.
/// "--console" ile hizmet kurmadan denenebilir.
/// </summary>
internal sealed class Host : ServiceBase
{
    private const long MaxLog = 5 * 1024 * 1024;
    private const int StopWaitMs = 15000;
    private readonly string home = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string data = Environment.GetEnvironmentVariable("QR_DATA_DIR") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "QrAdisyon");
    private readonly ManualResetEvent stopping = new ManualResetEvent(false);
    private readonly object gate = new object();
    private StreamWriter log;
    private Process child;
    private Thread loop;

    private Host()
    {
        ServiceName = "QrAdisyon";
        CanShutdown = true;
    }

    private static int Main(string[] args)
    {
        var host = new Host();
        if (args.Length == 0 || args[0] != "--console")
        {
            Run(host);
            return 0;
        }
        host.OnStart(args);
        Console.In.ReadToEnd();
        host.OnStop();
        return 0;
    }

    protected override void OnStart(string[] args)
    {
        loop = new Thread(Loop) { IsBackground = true };
        loop.Start();
    }

    protected override void OnShutdown()
    {
        OnStop();
    }

    protected override void OnStop()
    {
        stopping.Set();
        try { RequestAdditionalTime(StopWaitMs + 5000); } catch (InvalidOperationException) { }
        Process p;
        lock (gate) p = child;
        if (p != null)
        {
            try
            {
                p.StandardInput.Close();
                if (!p.WaitForExit(StopWaitMs)) p.Kill();
            }
            catch (InvalidOperationException) { }
            catch (IOException) { }
        }
        if (loop != null) loop.Join(3000);
        lock (gate) if (log != null) { log.Dispose(); log = null; }
    }

    private void Loop()
    {
        var wait = 1000;
        while (!stopping.WaitOne(0))
        {
            var started = DateTime.UtcNow;
            try
            {
                Process p;
                lock (gate)
                {
                    if (stopping.WaitOne(0)) return;
                    child = p = Start();
                }
                p.WaitForExit();
                Write("sunucu kapandi, kod " + p.ExitCode);
            }
            catch (Exception e) { Write("sunucu baslatilamadi: " + e.Message); }
            wait = (DateTime.UtcNow - started).TotalSeconds > 60 ? 1000 : Math.Min(wait * 2, 30000);
            if (stopping.WaitOne(wait)) return;
        }
    }

    private Process Start()
    {
        var info = new ProcessStartInfo(Path.Combine(home, "node.exe"), "--disable-warning=ExperimentalWarning server.js")
        {
            WorkingDirectory = home, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables["NODE_ENV"] = "production";
        info.EnvironmentVariables["QR_DATA_DIR"] = data;
        info.EnvironmentVariables["QR_STDIN_STOP"] = "1";
        var p = new Process { StartInfo = info };
        p.OutputDataReceived += (s, e) => Write(e.Data);
        p.ErrorDataReceived += (s, e) => Write(e.Data);
        p.Start();
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        return p;
    }

    /// <summary>Gunluk dosyasi 5 MB olunca eskisi ".1" adiyla bir kez saklanir.</summary>
    private void Write(string line)
    {
        if (line == null) return;
        lock (gate)
        {
            try
            {
                var file = Path.Combine(data, "logs", "server.log");
                if (log != null && log.BaseStream.Length > MaxLog)
                {
                    log.Dispose();
                    log = null;
                    File.Delete(file + ".1");
                    File.Move(file, file + ".1");
                }
                if (log == null)
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    log = new StreamWriter(new FileStream(file, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete), new UTF8Encoding(false)) { AutoFlush = true };
                }
                log.WriteLine(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + line);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
}
