#!/bin/sh
# Bật một máy Android trong không gian mạng riêng: 10.0.2.2 trong Android là mạng nội bộ của riêng máy đó.
#   android-vm run <mã>      chạy trình giả lập (người dùng acvm, không gian mạng do systemd tạo, chưa có đường ra)
#   android-vm net <pid>     systemd gọi bằng root ngay sau đó để nối mạng; pasta chạy bằng acvm, chỉ kèm quyền gắn mạng và tự bỏ bớt quyền
# VM_PORT: cổng điều khiển (adb ở cổng kế tiếp), chỉ web gọi vào được. VM_RELAY: cổng proxy của riêng máy này, hoặc none.
set -eu
case "$1" in
run)
  mkdir -p "$HOME/.android"
  # Khóa adb để Android tin web. Máy ảo không có đường nào tới cổng adb của máy khác nên khóa này không mở được gì thêm.
  cp "$AC_DATA/.android/adbkey" "$AC_DATA/.android/adbkey.pub" "$HOME/.android/"; chmod 600 "$HOME/.android/adbkey"
  cp "$AC_DATA/.emulator_console_auth_token" "$HOME/"; chmod 600 "$HOME/.emulator_console_auth_token"
  n=0; until awk '$2=="00000000"{f=1} END{exit !f}' /proc/net/route; do
    n=$((n + 1)); [ "$n" -lt 50 ] || { echo "ERROR | không nối được mạng riêng" >&2; exit 1; }; sleep 0.2
  done
  # shellcheck disable=SC2086
  exec "$ANDROID_SDK_ROOT/emulator/emulator" -avd "$2" $VM_ARGS ;;
net)
  caps=+sys_admin,+net_admin,+sys_ptrace,+net_bind_service
  # Dịch vụ nằm trong mạng riêng nên phải ra mạng của máy chủ (tiến trình 1) trước.
  exec nsenter --net=/proc/1/ns/net setpriv --reuid acvm --regid acvm --clear-groups --inh-caps "$caps" --ambient-caps "$caps" \
    /usr/bin/pasta --netns "/proc/$2/ns/net" --config-net --quiet --ipv4-only --no-map-gw \
    -t "127.0.0.1/$VM_PORT-$((VM_PORT + 1))" -u none -T "$VM_RELAY" -U none ;;
esac
