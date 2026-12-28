using System;
using System.IO;
using System.ServiceProcess;

/// <summary>Kurulum dosyasiyla gelen Windows hizmeti. "--console" ile hizmet kurmadan denenebilir.</summary>
internal sealed class Host : ServiceBase
{
    private readonly Server server = new Server(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "ubiPos"));

    private Host()
    {
        ServiceName = "ubiPos";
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
