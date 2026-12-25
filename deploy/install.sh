#!/usr/bin/env bash
# Cài Android Cloud trên Debian 12+/Ubuntu 22.04+ (x86_64). Chạy lại được nhiều lần; không đụng tới dữ liệu máy ảo.
#   sudo bash deploy/install.sh
#   sudo PUBLIC_IP=192.168.1.10 bash deploy/install.sh   # mở qua IP bằng HTTPS, chứng chỉ tự ký
set -euo pipefail
APP=/opt/android-cloud SDK=/opt/android-sdk DATA=/var/lib/android-cloud USR=androidcloud
SRC="$(cd "$(dirname "$0")/.." && pwd)"
CLT=commandlinetools-linux-17093898_latest.zip CLT_SHA1=004febf4fc1c08a429c3a8bb9811ce5b48c69652
die() { echo "LỖI: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "hãy chạy bằng sudo"
[ "$(uname -m)" = x86_64 ] || die "chỉ hỗ trợ máy x86_64"
command -v apt-get >/dev/null || die "chỉ hỗ trợ Debian/Ubuntu"
[ -e /dev/kvm ] || die "không có /dev/kvm. Bật VT-x/AMD-V trong BIOS. Trên Proxmox: dùng VM với CPU type 'host' và bật nested virtualization, hoặc LXC có truyền /dev/kvm vào."
free_gb=$(df -BG --output=avail /opt | tail -1 | tr -dc 0-9)
[ "$free_gb" -ge 15 ] || die "cần ít nhất 15 GB trống ở /opt (hiện còn ${free_gb} GB)"

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq curl ca-certificates unzip gnupg openssl default-jre-headless \
  nftables polkitd passt libgl1 libpulse0 libnss3 libxcomposite1 libxcursor1 libxi6 libxtst6 libxkbcommon0 libxkbfile1 libx11-xcb1 libxcb-cursor0 libdbus-1-3 libfontconfig1 libxdamage1 libxrandr2 libsm6
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
  echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -q && apt-get install -yq nodejs
fi

getent group kvm >/dev/null || groupadd --system kvm
id "$USR" >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin "$USR"
install -d -o "$USR" -g "$USR" -m 700 "$DATA"
install -d -o "$USR" -g "$USR" "$SDK" "$SDK/cmdline-tools"
# Máy ảo chạy bằng người dùng riêng; web vào nhóm acvm để đọc ghi ổ đĩa máy ảo.
id acvm >/dev/null 2>&1 || useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin acvm
usermod -aG kvm acvm; usermod -aG kvm,acvm "$USR"
# setpriv nạp nhóm từ hệ thống, giống lúc dịch vụ chạy.
as_user() { setpriv --reuid "$USR" --regid "$USR" --init-groups env HOME="$DATA" ANDROID_SDK_ROOT="$SDK" "$@"; }
as_user test -r /dev/kvm -a -w /dev/kvm || die "người dùng $USR không mở được /dev/kvm. Kiểm tra nhóm sở hữu: $(stat -c '%U:%G %a' /dev/kvm)"

if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  curl -fL -o "$tmp/clt.zip" "https://dl.google.com/android/repository/$CLT"
  echo "$CLT_SHA1  $tmp/clt.zip" | sha1sum -c -
  unzip -q "$tmp/clt.zip" -d "$tmp/x"
  mv "$tmp/x/cmdline-tools" "$SDK/cmdline-tools/latest"; chown -R "$USR:$USR" "$SDK/cmdline-tools"
fi
if [ ! -x "$SDK/emulator/emulator" ] || [ ! -x "$SDK/platform-tools/adb" ]; then
  echo "Các gói Android SDK kèm giấy phép của Google: https://developer.android.com/studio/terms"
  if [ "${ACCEPT_ANDROID_LICENSE:-}" != yes ]; then
    read -rp "Bạn đồng ý giấy phép này? (gõ yes) " a; [ "$a" = yes ] || die "chưa đồng ý giấy phép"
  fi
  # `yes` bị ngắt ống khi sdkmanager xong, nên không tính mã lỗi của nó.
  { yes || true; } | as_user "$SDK/cmdline-tools/latest/bin/sdkmanager" --install platform-tools emulator >/dev/null
fi
as_user "$SDK/emulator/emulator" -accel-check || die "trình giả lập không dùng được KVM"

install -d "$APP"
for x in server.js package.json package-lock.json lib public admin vendor; do rm -rf "${APP:?}/$x"; cp -r "$SRC/$x" "$APP/$x"; done
(cd "$APP" && npm ci --omit=dev --no-audit --no-fund)
chown -R root:root "$APP"; chmod -R a+rX "$APP"
[ -e /etc/android-cloud.env ] || install -m 600 "$SRC/deploy/android-cloud.env.example" /etc/android-cloud.env
if [ -n "${PUBLIC_IP:-}" ]; then
  [[ "$PUBLIC_IP" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || die "PUBLIC_IP không hợp lệ"
  T=/etc/android-cloud-tls; install -d -o root -g "$USR" -m 750 "$T"
  if ! openssl x509 -in "$T/cert.pem" -noout -checkip "$PUBLIC_IP" 2>/dev/null | grep -q "does match"; then
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 825 -subj "/CN=Android Cloud" \
      -addext "subjectAltName=IP:$PUBLIC_IP" -addext "extendedKeyUsage=serverAuth" -keyout "$T/key.pem" -out "$T/cert.pem" 2>/dev/null
    chown root:"$USR" "$T"/*.pem; chmod 640 "$T"/*.pem
  fi
  sed -i '/^# BEGIN ip$/,/^# END ip$/d' /etc/android-cloud.env
  printf '# BEGIN ip\nBIND=0.0.0.0\nPORT=443\nHTTP_REDIRECT_PORT=80\nTLS_CERT=%s/cert.pem\nTLS_KEY=%s/key.pem\n# END ip\n' "$T" "$T" >> /etc/android-cloud.env
fi
install -m 644 "$SRC/deploy/android-vm.nft" /etc/android-vm.nft
install -D -m 755 "$SRC/deploy/android-vm.sh" /usr/local/libexec/android-vm
install -m 644 "$SRC/deploy/android-cloud.service" "$SRC/deploy/android-vm@.service" "$SRC/deploy/android-vm-firewall.service" /etc/systemd/system/
install -m 644 "$SRC/deploy/android-vm.rules" /etc/polkit-1/rules.d/50-android-vm.rules
systemctl daemon-reload; systemctl enable android-vm-firewall; systemctl reload-or-restart android-vm-firewall || die "không bật được tường lửa cách ly"
systemctl restart polkit; systemctl enable android-cloud; systemctl restart android-cloud

if systemd-detect-virt -q && ! grep -qw no-kvmapf /proc/cmdline; then
  echo "LƯU Ý: server là máy ảo. Nếu Android treo lúc khởi động, xem mục 'Nếu server là máy ảo' trong docs/CAI-DAT.md."
fi
sleep 3; systemctl is-active --quiet android-cloud || { journalctl -u android-cloud -n 30 --no-pager; die "dịch vụ không chạy"; }
echo; if [ -n "${PUBLIC_IP:-}" ]; then echo "Xong. Mở https://$PUBLIC_IP"; else echo "Xong. Web chạy tại http://127.0.0.1:8790 (chỉ trong máy chủ)."; fi
journalctl -u android-cloud -n 20 --no-pager | grep "Mã thiết lập" | tail -1 || true
