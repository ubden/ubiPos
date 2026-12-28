using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

/// <summary>
/// Microsoft Store surumu: Store hizmet kurmaya izin vermedigi icin sunucu, oturum acilinca baslayan bu programin icinde calisir
/// ve simgesi saatin yaninda durur. Adi "Start" ile biten kopyasi oturum acilisinda calisir ve pencere acmaz.
/// Kayitlar kisinin klasorundedir (%USERPROFILE%\ubiPos); AppData secilmedi, cunku Store program kaldirilinca orayi siler.
/// </summary>
internal static class App
{
    private static readonly string Url = "http://localhost:" + (Environment.GetEnvironmentVariable("UBIPOS_PORT") ?? "4100");

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int RegisterApplicationRestart(string arguments, int flags);

    [STAThread]
    private static void Main()
    {
        var quiet = Path.GetFileNameWithoutExtension(Application.ExecutablePath).EndsWith("Start", StringComparison.OrdinalIgnoreCase);
        bool first;
        using (var only = new Mutex(true, "Local\\ubiPos-app", out first))
        {
            // Zaten calisiyorsa (bu program, kurulum dosyasiyla gelen hizmet veya baska bir oturum) yalniz pencere acilir.
            if (!first || Healthy())
            {
                if (!quiet) OpenWindow();
                return;
            }
            Application.EnableVisualStyles();
            // Store guncellerken programi kapatir; sonra yeniden acilmasi icin.
            RegisterApplicationRestart("", 0);
            var server = new Server(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "ubiPos"), false);
            server.Start();
            using (var icon = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "ubiPos", Visible = true })
            {
                var menu = new ContextMenuStrip();
                menu.Items.Add(Text("ubiPos'u a\u00E7", "Open ubiPos", "ubiPos \u00F6ffnen"), null, (s, e) => OpenWindow());
                menu.Items.Add(Text("Sunucuyu kapat", "Stop the server", "Server beenden"), null, (s, e) => Application.Exit());
                icon.ContextMenuStrip = menu;
                icon.DoubleClick += (s, e) => OpenWindow();
                SystemEvents.SessionEnding += (s, e) => server.Stop();
                new Thread(() => Greet(server, icon, quiet)) { IsBackground = true }.Start();
                Application.Run();
                icon.Visible = false;
            }
            server.Stop();
        }
    }

    private static void Greet(Server server, NotifyIcon icon, bool quiet)
    {
        for (var i = 0; i < 120; i++)
        {
            if (Healthy())
            {
                if (!quiet) OpenWindow();
                return;
            }
            Thread.Sleep(500);
        }
        icon.ShowBalloonTip(20000, "ubiPos", Text("Sunucu ba\u015Flat\u0131lamad\u0131. \u015Eu dosyaya bak\u0131n: ", "The server did not start. See this file: ", "Der Server wurde nicht gestartet. Siehe Datei: ") + server.LogFile, ToolTipIcon.Error);
    }

    private static bool Healthy()
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Url + "/api/health");
            r.Timeout = 1500;
            r.Proxy = null;
            using (var a = (HttpWebResponse)r.GetResponse()) return a.StatusCode == HttpStatusCode.OK;
        }
        catch (WebException) { return false; }
    }

    /// <summary>Edge her Windows'ta vardir ve uygulama penceresi gibi acilir; yoksa varsayilan tarayici.</summary>
    private static void OpenWindow()
    {
        var edge = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe", "", null) as string;
        if (edge != null && File.Exists(edge)) Process.Start(edge, "--app=" + Url);
        else Process.Start(Url);
    }

    private static string Text(string tr, string en, string de)
    {
        var lang = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
        return lang == "tr" ? tr : lang == "de" ? de : en;
    }
}
