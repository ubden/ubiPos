#!/bin/sh
# ubiPos kurulumu: Linux (systemd) ve Mac.
#   curl -fsSL https://github.com/ubden/ubiPos/releases/latest/download/install.sh | sudo sh
#   sudo ./install.sh              paketi açtığınız klasörden kurar veya üstüne günceller
#   sudo ./install.sh --uninstall  kaldırır; satış kayıtları silinmez
# Program /opt/ubipos klasöründe, kendi kısıtlı hesabıyla çalışır. Ayarlar /etc/ubipos.env dosyasındadır.
set -eu

RELEASES=https://github.com/ubden/ubiPos/releases
APP=/opt/ubipos
CONF=/etc/ubipos.env
OS=$(uname -s)
case "$OS" in
  Linux) SYSTEM=linux ACCOUNT=ubipos DATA=/var/lib/ubipos LOG='journalctl -u ubipos' RESTART='sudo systemctl restart ubipos' ;;
  Darwin) SYSTEM=mac ACCOUNT=_ubipos DATA='/Library/Application Support/ubiPos' LOG='tail -n 50 /Library/Logs/ubiPos.log' RESTART='sudo launchctl kickstart -k system/com.ubden.ubipos' ;;
  *) echo "ubiPos: $OS?" >&2; exit 1 ;;
esac
DAEMONS=/Library/LaunchDaemons

say() {
  case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in
    tr*) printf '%s\n' "$1" ;;
    de*) printf '%s\n' "$3" ;;
    *) printf '%s\n' "$2" ;;
  esac
}
fail() { say "$@" >&2; exit 1; }

# --- Servis
stop_app() {
  if [ "$SYSTEM" = linux ]; then
    systemctl stop ubipos 2>/dev/null || true
  elif launchctl print system/com.ubden.ubipos >/dev/null 2>&1; then
    launchctl bootout system/com.ubden.ubipos 2>/dev/null || true
    i=0
    while launchctl print system/com.ubden.ubipos >/dev/null 2>&1 && [ $i -lt 60 ]; do sleep 0.5; i=$((i + 1)); done
  fi
}
# launchd yeni kapanan işi hemen geri almayabilir; birkaç kez denenir.
load() {
  i=0
  until launchctl bootstrap system "$DAEMONS/$1.plist" 2>/dev/null; do
    i=$((i + 1))
    [ $i -lt 20 ] || { launchctl bootstrap system "$DAEMONS/$1.plist"; return; }
    sleep 0.5
  done
}
start_app() {
  if [ "$SYSTEM" = linux ]; then
    systemctl restart ubipos
  else
    load com.ubden.ubipos
  fi
}
port() {
  p=$(sed -n 's/^UBIPOS_PORT=//p' "$CONF" 2>/dev/null | tail -n 1)
  echo "${p:-4100}"
}
# Açılıp kapanan sürüm için bir buçuk dakika beklenmez.
crashing() {
  if [ "$SYSTEM" = linux ]; then
    n=$(systemctl show -p NRestarts --value ubipos 2>/dev/null) limit=10
  else
    n=$(launchctl print system/com.ubden.ubipos 2>/dev/null | awk '$1 == "runs" { print $3; exit }') limit=4
  fi
  [ "${n:-0}" -ge $limit ]
}
healthy() {
  i=0
  while [ $i -lt 90 ]; do
    if "$APP/node" -e "fetch('http://127.0.0.1:$(port)/api/health', { signal: AbortSignal.timeout(2000) }).then((r) => r.json()).then((b) => process.exit(b.version === '$1' ? 0 : 1), () => process.exit(1))"; then return 0; fi
    if crashing; then return 1; fi
    sleep 1
    i=$((i + 1))
  done
  return 1
}
version_of() { sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$1/package.json"; }

account() {
  if id "$ACCOUNT" >/dev/null 2>&1; then return 0; fi
  if [ "$SYSTEM" = linux ]; then
    useradd --system --user-group --home-dir "$DATA" --no-create-home --shell /usr/sbin/nologin "$ACCOUNT"
    return 0
  fi
  n=300
  while dscl . -list /Users UniqueID | awk '{ print $2 }' | grep -qx "$n" || dscl . -list /Groups PrimaryGroupID | awk '{ print $2 }' | grep -qx "$n"; do n=$((n + 1)); done
  dscl . -create "/Groups/$ACCOUNT" PrimaryGroupID "$n"
  dscl . -create "/Users/$ACCOUNT" UniqueID "$n"
  dscl . -create "/Users/$ACCOUNT" PrimaryGroupID "$n"
  dscl . -create "/Users/$ACCOUNT" RealName ubiPos
  dscl . -create "/Users/$ACCOUNT" UserShell /usr/bin/false
  dscl . -create "/Users/$ACCOUNT" NFSHomeDirectory "$DATA"
  dscl . -create "/Users/$ACCOUNT" IsHidden 1
}

config() {
  [ -f "$CONF" ] || cat > "$CONF" <<END
# ubiPos ($RESTART)
# UBIPOS_PORT=4100
# İlk kurulumu ağdaki başka bir cihazdan yapmak için; kurulum bitince silin.
# Allows the first setup from another device on the network; remove it afterwards.
# UBIPOS_ALLOW_LAN_SETUP=1
# Kayıtlar PostgreSQL'de dursun / keep the records in PostgreSQL:
# UBIPOS_DATABASE_URL=postgres://ubipos@localhost/ubipos
END
  # İçinde veritabanı parolası olabilir.
  chown "root:$ACCOUNT" "$CONF"
  chmod 640 "$CONF"
}

services_linux() {
  cat > /etc/systemd/system/ubipos.service <<END
[Unit]
Description=ubiPos
Documentation=https://github.com/ubden/ubiPos
Wants=network-online.target
After=network-online.target postgresql.service
# Veritabanı geç açılsa da denemekten vazgeçmez.
StartLimitIntervalSec=0

[Service]
User=$ACCOUNT
Group=$ACCOUNT
WorkingDirectory=$APP
Environment=NODE_ENV=production UBIPOS_DATA_DIR=$DATA UBIPOS_UPDATER=1
EnvironmentFile=-$CONF
ExecStart=$APP/node --disable-warning=ExperimentalWarning server.js
Restart=always
RestartSec=2
TimeoutStopSec=20
StateDirectory=ubipos
StateDirectoryMode=0700
NoNewPrivileges=yes
ProtectSystem=full
ProtectHome=yes
PrivateTmp=yes

[Install]
WantedBy=multi-user.target
END
  cat > /etc/systemd/system/ubipos-update.service <<END
[Unit]
Description=ubiPos güncelleyici

[Service]
Type=oneshot
Environment="UBIPOS_UPDATE_REQUEST=$DATA/update-request"
ExecStart=$APP/node $APP/updater-child.js
TimeoutStartSec=1800
END
  cat > /etc/systemd/system/ubipos-update.path <<END
[Unit]
Description=ubiPos güncelleme isteği

[Path]
PathModified=$DATA/update-request

[Install]
WantedBy=multi-user.target
END
  systemctl daemon-reload
  systemctl enable --quiet ubipos.service ubipos-update.path
}
plist() {
  cat <<END
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
$1
</dict></plist>
END
}
services_mac() {
  touch /Library/Logs/ubiPos.log
  chown "$ACCOUNT" /Library/Logs/ubiPos.log
  plist "<key>Label</key><string>com.ubden.ubipos</string>
<key>ProgramArguments</key><array><string>$APP/node</string><string>--disable-warning=ExperimentalWarning</string><string>--env-file-if-exists=$CONF</string><string>$APP/server.js</string></array>
<key>UserName</key><string>$ACCOUNT</string>
<key>WorkingDirectory</key><string>$APP</string>
<key>EnvironmentVariables</key><dict><key>NODE_ENV</key><string>production</string><key>UBIPOS_DATA_DIR</key><string>$DATA</string><key>UBIPOS_UPDATER</key><string>1</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ExitTimeOut</key><integer>20</integer>
<key>StandardOutPath</key><string>/Library/Logs/ubiPos.log</string><key>StandardErrorPath</key><string>/Library/Logs/ubiPos.log</string>" > "$DAEMONS/com.ubden.ubipos.plist"
  [ -f "$DATA/update-request" ] || : > "$DATA/update-request"
  chown "$ACCOUNT:$ACCOUNT" "$DATA/update-request"
  plist "<key>Label</key><string>com.ubden.ubipos.update</string>
<key>ProgramArguments</key><array><string>$APP/node</string><string>$APP/updater-child.js</string></array>
<key>EnvironmentVariables</key><dict><key>UBIPOS_UPDATE_REQUEST</key><string>$DATA/update-request</string></dict>
<key>WatchPaths</key><array><string>$DATA/update-request</string></array>" > "$DAEMONS/com.ubden.ubipos.update.plist"
  chown root:wheel "$DAEMONS"/com.ubden.ubipos*.plist
  chmod 644 "$DAEMONS"/com.ubden.ubipos*.plist
}

install_from() {
  new=$(version_of "$1")
  old=
  [ -f "$APP/package.json" ] && old=$(version_of "$APP")
  say "ubiPos $new kuruluyor" "Installing ubiPos $new" "ubiPos $new wird installiert"
  account
  mkdir -p "$DATA"
  chown "$ACCOUNT:$ACCOUNT" "$DATA"
  chmod 700 "$DATA"
  config

  # Yeni program yanına kopyalanır, sunucu yalnız yer değiştirirken durur.
  rm -rf "$APP.new"
  mkdir -p "$APP.new"
  cp -R "$1/." "$APP.new/"
  chown -R root "$APP.new"
  chmod -R go-w "$APP.new"
  chmod 755 "$APP.new" "$APP.new/node"
  [ "$SYSTEM" = linux ] || xattr -dr com.apple.quarantine "$APP.new" 2>/dev/null || true
  stop_app
  rm -rf "$APP.old"
  [ ! -d "$APP" ] || mv "$APP" "$APP.old"
  mv "$APP.new" "$APP"
  if command -v restorecon >/dev/null 2>&1; then restorecon -R "$APP" 2>/dev/null || true; fi
  "services_$SYSTEM"
  start_app
  if healthy "$new"; then
    rm -rf "$APP.old"
  elif [ -d "$APP.old" ]; then
    # Yeni sürüm açılmadı: eskisiyle devam edilir.
    stop_app
    rm -rf "$APP"
    mv "$APP.old" "$APP"
    start_app
    fail "Yeni sürüm açılmadı, $old ile devam ediliyor. Kayıtlar: $LOG" "The new version did not start; $old keeps running. See: $LOG" "Die neue Version startete nicht, $old läuft weiter. Siehe: $LOG"
  else
    fail "Sunucu açılmadı. Şuna bakın: $LOG" "The server did not start. See: $LOG" "Der Server startete nicht. Siehe: $LOG"
  fi
  # Güncelleme isteğini dinleyen iş; güncelleyicinin kendisi bu betiği çalıştırıyorsa zaten yüklüdür.
  if [ "$SYSTEM" = linux ]; then
    systemctl start ubipos-update.path
  elif [ "$2" != update ]; then
    launchctl bootout system/com.ubden.ubipos.update 2>/dev/null || true
    load com.ubden.ubipos.update
  fi
}

done_text() {
  p=$(port)
  say "Hazır. Bu bilgisayarda açın: http://localhost:$p" "Ready. Open on this computer: http://localhost:$p" "Fertig. Auf diesem Computer öffnen: http://localhost:$p"
  if [ "$SYSTEM" = linux ]; then
    if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'; then
      say 'Telefonlar için güvenlik duvarında kapıları açın:' 'Open the ports in the firewall for phones:' 'Öffnen Sie für Telefone die Ports in der Firewall:'
      echo "  sudo ufw allow proto tcp from 192.168.0.0/16 to any port $p,4143,4180,4181"
    elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
      say 'Telefonlar için güvenlik duvarında kapıları açın:' 'Open the ports in the firewall for phones:' 'Öffnen Sie für Telefone die Ports in der Firewall:'
      echo "  sudo firewall-cmd --permanent --add-port={$p,4143,4180,4181}/tcp && sudo firewall-cmd --reload"
    fi
    say "Ekranı olmayan sunucuda ilk kurulum için $CONF dosyasındaki UBIPOS_ALLOW_LAN_SETUP satırını açın." "No screen on this server? Enable the UBIPOS_ALLOW_LAN_SETUP line in $CONF for the first setup." "Server ohne Bildschirm? Aktivieren Sie für die Ersteinrichtung die Zeile UBIPOS_ALLOW_LAN_SETUP in $CONF."
  elif [ -n "${SUDO_USER:-}" ]; then
    sudo -u "$SUDO_USER" open "http://localhost:$p" 2>/dev/null || true
  fi
}

uninstall() {
  stop_app
  if [ "$SYSTEM" = linux ]; then
    systemctl disable --now --quiet ubipos.service ubipos-update.path 2>/dev/null || true
    rm -f /etc/systemd/system/ubipos.service /etc/systemd/system/ubipos-update.service /etc/systemd/system/ubipos-update.path
    systemctl daemon-reload
  else
    launchctl bootout system/com.ubden.ubipos.update 2>/dev/null || true
    rm -f "$DAEMONS/com.ubden.ubipos.plist" "$DAEMONS/com.ubden.ubipos.update.plist"
  fi
  rm -rf "$APP" "$APP.new" "$APP.old"
  say "Kaldırıldı. Satış kayıtlarınız silinmedi: $DATA" "Removed. Your sales records were not deleted: $DATA" "Entfernt. Ihre Verkaufsdaten wurden nicht gelöscht: $DATA"
}

# Betik tek başına çalıştırıldıysa bu bilgisayara uygun paket GitHub'dan indirilir ve özeti denetlenir.
fetch() {
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "Bu işlemci desteklenmiyor: $(uname -m)" "This processor is not supported: $(uname -m)" "Dieser Prozessor wird nicht unterstützt: $(uname -m)" ;;
  esac
  sums=$(curl -fsSL "$RELEASES/latest/download/SHA256SUMS.txt")
  line=$(printf '%s\n' "$sums" | grep -E "  ubiPos-[0-9.]+-$SYSTEM-$arch\.tar\.gz$" || true)
  [ -n "$line" ] || fail 'Bu bilgisayar için paket bulunamadı.' 'There is no package for this computer.' 'Für diesen Computer gibt es kein Paket.'
  file=${line##* }
  say "$file indiriliyor" "Downloading $file" "$file wird geladen"
  curl -fL --progress-bar -o "$1/$file" "$RELEASES/latest/download/$file"
  if command -v sha256sum >/dev/null 2>&1; then sum=$(sha256sum "$1/$file"); else sum=$(shasum -a 256 "$1/$file"); fi
  [ "${sum%% *}" = "${line%% *}" ] || fail 'İnen dosya bozuk. Yeniden deneyin.' 'The download is damaged. Try again.' 'Der Download ist beschädigt. Versuchen Sie es erneut.'
  mkdir "$1/ubiPos"
  tar -xzf "$1/$file" -C "$1/ubiPos" --strip-components=1
}

main() {
  [ "$(id -u)" = 0 ] || fail "Yönetici yetkisi gerekir: sudo $0" "Administrator rights are needed: sudo $0" "Administratorrechte nötig: sudo $0"
  if [ "$SYSTEM" = linux ] && [ ! -d /run/systemd/system ]; then
    fail 'Bu sistemde systemd yok. Paketin klasöründe ./node server.js ile çalıştırın veya Docker kullanın.' 'This system has no systemd. Run ./node server.js in the package folder, or use Docker.' 'Dieses System hat kein systemd. Starten Sie ./node server.js im Paketordner oder nutzen Sie Docker.'
  fi
  case "${1:-}" in
    --uninstall) uninstall; return ;;
    --update) install_from "$(cd "$(dirname "$0")" && pwd)" update; return ;;
  esac
  here=$(cd "$(dirname "$0")" 2>/dev/null && pwd || echo /)
  if [ -f "$here/server.js" ] && [ -x "$here/node" ]; then
    install_from "$here" setup
  else
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    fetch "$tmp"
    install_from "$tmp/ubiPos" setup
  fi
  done_text
}
main "$@"
