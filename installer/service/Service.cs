using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Threading;

/// <summary>Kurulum dosyasiyla gelen Windows hizmeti. "--console" ile hizmet kurmadan denenebilir.</summary>
internal sealed class Host : ServiceBase
{
    private readonly Server server = new Server(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "ubiPos"), true);

    private Host()
    {
        ServiceName = "ubiPos";
        CanShutdown = true;
    }

    private static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--update")
        {
            Run(new Updater());
            return 0;
        }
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
        server.Start();
    }

    protected override void OnShutdown()
    {
        OnStop();
    }

    protected override void OnStop()
    {
        try { RequestAdditionalTime(Server.StopWaitMs + 5000); } catch (InvalidOperationException) { }
        server.Stop();
    }
}

/// <summary>
/// ubiPosUpdate hizmeti: sistem hesabiyla calisir ve yalniz guncelleyiciyi baslatir, sonra durur.
/// Sunucunun hesabi bu hizmeti baslatabilir ama ona bir sey soyleyemez; neyin kurulacagina guncelleyici kendisi karar verir.
/// </summary>
internal sealed class Updater : ServiceBase
{
    public Updater()
    {
        ServiceName = "ubiPosUpdate";
    }

    protected override void OnStart(string[] args)
    {
        new Thread(() =>
        {
            try
            {
                var home = AppDomain.CurrentDomain.BaseDirectory;
                var info = new ProcessStartInfo(Path.Combine(home, "node.exe"), "updater-child.js") { WorkingDirectory = home, UseShellExecute = false, CreateNoWindow = true };
                using (var p = Process.Start(info)) p.WaitForExit();
            }
            finally { Stop(); }
        }) { IsBackground = true }.Start();
    }
}
