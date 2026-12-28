using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("ubiPos")]
[assembly: AssemblyProduct("ubiPos")]
[assembly: AssemblyCompany("Ubden\u00AE")]
[assembly: AssemblyCopyright("\u00A9 2026 Ubden\u00AE")]
[assembly: AssemblyDescription("ubiPos")]

/// <summary>
/// node.exe sunucusunu calistirir: cokerse yeniden baslatir, dururken islerini bitirmesini bekler.
/// Sunucu, giris akisi kapaninca kendini duzgun kapatir; bu program beklenmedik bicimde kapansa da geride surec kalmaz.
/// </summary>
internal sealed class Server
{
    public const int StopWaitMs = 15000;
    private const long MaxLog = 5 * 1024 * 1024;
    private readonly string home = AppDomain.CurrentDomain.BaseDirectory;
    private readonly string data;
    private readonly bool updates;
    private readonly ManualResetEvent stopping = new ManualResetEvent(false);
    private readonly object gate = new object();
    private StreamWriter log;
    private Process child;
    private Thread loop;

    /// <param name="folder">Kayitlarin klasoru; UBIPOS_DATA_DIR verilmisse o kullanilir.</param>
    /// <param name="updates">Kurulum dosyasi guncelleyiciyi de kurdu; program kendini guncelleyebilir.</param>
    public Server(string folder, bool updates)
    {
        this.updates = updates;
        data = Environment.GetEnvironmentVariable("UBIPOS_DATA_DIR") ?? folder;
    }

    public string LogFile { get { return Path.Combine(data, "logs", "server.log"); } }

    public void Start()
    {
        loop = new Thread(Loop) { IsBackground = true };
        loop.Start();
    }

    public void Stop()
    {
        stopping.Set();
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
                    child = p = Launch();
                }
                p.WaitForExit();
                Write("sunucu kapandi, kod " + p.ExitCode);
            }
            catch (Exception e) { Write("sunucu baslatilamadi: " + e.Message); }
            wait = (DateTime.UtcNow - started).TotalSeconds > 60 ? 1000 : Math.Min(wait * 2, 30000);
            if (stopping.WaitOne(wait)) return;
        }
    }

    private Process Launch()
    {
        var info = new ProcessStartInfo(Path.Combine(home, "node.exe"), "--disable-warning=ExperimentalWarning server.js")
        {
            WorkingDirectory = home, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        info.EnvironmentVariables["NODE_ENV"] = "production";
        info.EnvironmentVariables["UBIPOS_DATA_DIR"] = data;
        info.EnvironmentVariables["UBIPOS_STDIN_STOP"] = "1";
        if (updates) info.EnvironmentVariables["UBIPOS_UPDATER"] = "1";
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
                var file = LogFile;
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
