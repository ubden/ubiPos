; ubiPos kurulum dosyası. scripts/build.ts çalıştırır; sürüm oradan gelir.
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#define Service "ubiPos"
#define Updater "ubiPosUpdate"
; "sc showsid ubiPos": hizmet adından hesaplanır, her bilgisayarda aynıdır.
#define ServiceSid "S-1-5-80-110375183-106597229-1895750344-3966231430-124021301"
#define Ports "4100,4143,4180,4181"

[Setup]
AppId={{8E2C1B7A-4D0F-4F57-9A0B-6C0E5B1D7A31}
AppName=ubiPos
AppVersion={#AppVersion}
AppPublisher=Ubden®
AppPublisherURL=https://www.ubden.com
AppSupportURL=https://www.ubden.com
AppContact=support@ubden.com
AppCopyright=© 2026 Ubden®
DefaultDirName={autopf}\ubiPos
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=output
OutputBaseFilename=ubiPos-Setup-{#AppVersion}
SetupIconFile=build\ubiPos.ico
UninstallDisplayName=ubiPos
UninstallDisplayIcon={app}\ubiPos.ico
LicenseFile=..\LICENSE
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Languages]
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[Messages]
BeveledLabel=Powered by Ubden®

[CustomMessages]
tr.Desktop=Masaüstüne kısayol koy
en.Desktop=Put a shortcut on the desktop
de.Desktop=Verknüpfung auf dem Desktop anlegen
tr.OpenNow=ubiPos'u aç
en.OpenNow=Open ubiPos
de.OpenNow=ubiPos öffnen
tr.Starting=Sunucu başlatılıyor
en.Starting=Starting the server
de.Starting=Server wird gestartet
tr.KeepData=Satış kayıtlarınız silinmedi. Bu klasörde duruyor:
en.KeepData=Your sales records were not deleted. They are in this folder:
de.KeepData=Ihre Verkaufsdaten wurden nicht gelöscht. Sie liegen in diesem Ordner:
tr.NotStarted=Sunucu başlatılamadı. Bilgisayarı yeniden başlatın. Düzelmezse şu dosyaya bakın:
en.NotStarted=The server did not start. Restart the computer. If that does not help, look at this file:
de.NotStarted=Der Server wurde nicht gestartet. Starten Sie den Computer neu. Hilft das nicht, sehen Sie in diese Datei:

[Tasks]
Name: "desktop"; Description: "{cm:Desktop}"

[InstallDelete]
; Eski sürümün adı değişmiş parçaları birikmesin.
Type: filesandordirs; Name: "{app}\web"
Type: filesandordirs; Name: "{app}\menu"
Type: filesandordirs; Name: "{app}\migrations"
Type: filesandordirs; Name: "{app}\locales"
Type: filesandordirs; Name: "{app}\node_modules"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\update"

[Files]
Source: "build\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\ubiPos"; Filename: "{code:Browser}"; Parameters: "{code:BrowserArgs}"; IconFilename: "{app}\ubiPos.ico"
Name: "{autodesktop}\ubiPos"; Filename: "{code:Browser}"; Parameters: "{code:BrowserArgs}"; IconFilename: "{app}\ubiPos.ico"; Tasks: desktop

[Run]
Filename: "{code:Browser}"; Parameters: "{code:BrowserArgs}"; Description: "{cm:OpenNow}"; Flags: postinstall nowait skipifsilent runasoriginaluser

[Code]
const
  Url = 'http://localhost:4100';

function DataDir: String;
begin
  Result := ExpandConstant('{commonappdata}\ubiPos');
end;

{ Edge her Windows'ta vardır; uygulama penceresi gibi açılır. Yoksa varsayılan tarayıcı kullanılır. }
function Browser(Param: String): String;
begin
  if not RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe', '', Result) or not FileExists(Result) then
    Result := ExpandConstant('{win}\explorer.exe');
end;
function BrowserArgs(Param: String): String;
begin
  if Pos('msedge.exe', LowerCase(Browser(''))) > 0 then Result := '--app=' + Url else Result := Url;
end;

function Sys(Exe, Args: String): Integer;
begin
  if not Exec(ExpandConstant('{sys}\') + Exe, Args, '', SW_HIDE, ewWaitUntilTerminated, Result) then Result := -1;
end;
{ "sc query" 1060 döndürürse hizmet kurulu değildir. }
function Installed: Boolean;
begin
  Result := Sys('sc.exe', 'query {#Service}') = 0;
end;
procedure StopService;
begin
  if Installed then begin
    Sys('net.exe', 'stop {#Service}');
    Sleep(1000);
  end;
end;

{ Dosyalar değişmeden önce sunucu ve kurulumu başlatan güncelleyici durur; veritabanı düzgün kapanır. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopService;
  Sys('net.exe', 'stop {#Updater}');
  Result := '';
end;

procedure SetUpService;
var
  Account: String;
begin
  Account := 'NT SERVICE\{#Service}';
  if not Installed then
    Sys('sc.exe', 'create {#Service} binPath= "\"' + ExpandConstant('{app}\ubiPos.exe') + '\"" DisplayName= "ubiPos" start= auto obj= "' + Account + '"')
  else
    Sys('sc.exe', 'config {#Service} binPath= "\"' + ExpandConstant('{app}\ubiPos.exe') + '\"" start= auto');
  Sys('sc.exe', 'description {#Service} "ubiPos adisyon sunucusu"');
  Sys('sc.exe', 'failure {#Service} reset= 86400 actions= restart/2000/restart/5000/restart/30000');

  { Güncelleyici sistem hesabıyla çalışır. Sunucunun hesabı onu yalnız başlatabilir; ayarını ve dosyalarını değiştiremez. }
  if Sys('sc.exe', 'query {#Updater}') <> 0 then
    Sys('sc.exe', 'create {#Updater} binPath= "\"' + ExpandConstant('{app}\ubiPos.exe') + '\" --update" DisplayName= "ubiPos Update" start= demand')
  else
    Sys('sc.exe', 'config {#Updater} binPath= "\"' + ExpandConstant('{app}\ubiPos.exe') + '\" --update" start= demand');
  Sys('sc.exe', 'description {#Updater} "ubiPos yeni sürümünü indirip kurar"');
  Sys('sc.exe', 'sdset {#Updater} D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;LCRP;;;{#ServiceSid})');

  { Satış kayıtları, anahtarlar ve yedekler: bu bilgisayarın sıradan kullanıcıları okuyamaz. }
  ForceDirectories(DataDir);
  Sys('icacls.exe', '"' + DataDir + '" /setowner *S-1-5-32-544 /T /C /Q');
  Sys('icacls.exe', '"' + DataDir + '" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F "' + Account + ':(OI)(CI)M" /C /Q');
  Sys('icacls.exe', '"' + DataDir + '\*" /reset /T /C /Q');

  { Yalnız aynı yerel ağdaki cihazlar bağlanabilir. }
  Sys('netsh.exe', 'advfirewall firewall delete rule name="{#Service}"');
  Sys('netsh.exe', 'advfirewall firewall add rule name="{#Service}" dir=in action=allow protocol=TCP localport={#Ports} remoteip=localsubnet profile=any program="' + ExpandConstant('{app}\node.exe') + '"');
end;

function Answers: Boolean;
var
  Http: Variant;
begin
  Result := False;
  try
    Http := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    Http.SetTimeouts(1000, 1000, 1000, 2000);
    Http.Open('GET', Url + '/api/health', False);
    Http.Send('');
    Result := Http.Status = 200;
  except
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  I: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  WizardForm.StatusLabel.Caption := ExpandConstant('{cm:Starting}');
  SetUpService;
  Sys('sc.exe', 'start {#Service}');
  for I := 1 to 60 do begin
    if Answers then Exit;
    Sleep(500);
  end;
  SuppressibleMsgBox(ExpandConstant('{cm:NotStarted}') + #13#10 + DataDir + '\logs\server.log', mbError, MB_OK, IDOK);
end;

{ Kurulum yarıda kalırsa sunucu kapalı bırakılmaz. }
procedure DeinitializeSetup;
begin
  if Installed then Sys('sc.exe', 'start {#Service}');
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then begin
    StopService;
    Sys('sc.exe', 'delete {#Service}');
    Sys('sc.exe', 'delete {#Updater}');
    Sys('netsh.exe', 'advfirewall firewall delete rule name="{#Service}"');
  end;
  if (CurUninstallStep = usPostUninstall) and DirExists(DataDir) then
    SuppressibleMsgBox(ExpandConstant('{cm:KeepData}') + #13#10 + DataDir, mbInformation, MB_OK, IDOK);
end;
