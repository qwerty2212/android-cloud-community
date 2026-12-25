# Hướng dẫn cài đặt từ đầu

**Tiếng Việt** | [English](INSTALL.en.md)

Chọn một trong hai cách:

- **[Cách A: Windows](#cách-a-windows)**: dùng thử hoặc dùng một mình trên máy đang có.
- **[Cách B: Server Linux](#cách-b-server-linux)**: chạy lâu dài, vào được từ máy khác, mỗi máy ảo được cách ly.

## Cấu hình cần có

| | Tối thiểu (1 máy ảo) | Thoải mái (3 máy ảo) |
|---|---|---|
| CPU | x86_64 có ảo hóa (VT-x hoặc AMD-V), 4 nhân | 8 nhân trở lên |
| RAM | 8 GB | 24 GB |
| Ổ đĩa trống | 40 GB SSD | 100 GB SSD |
| Card đồ họa | Không bắt buộc | Có ích trên Windows |

Bật ảo hóa trong BIOS trước: Intel gọi là *VT-x* hoặc *Intel Virtualization Technology*, AMD gọi là *SVM Mode*.

Máy Mac và máy dùng chip ARM chưa được hỗ trợ.

## Cách A: Windows

### 1. Bật nền ảo hóa của Windows

Mở *Turn Windows features on or off*, chọn **Windows Hypervisor Platform**, bấm OK rồi khởi động lại máy.

### 2. Cài Android Studio

1. Tải tại https://developer.android.com/studio và cài với lựa chọn mặc định.
2. Mở Android Studio, vào *More Actions > SDK Manager*, thẻ *SDK Tools*.
3. Chọn đủ ba mục rồi bấm *Apply*: **Android Emulator**, **Android SDK Platform-Tools**, **Android SDK Command-line Tools (latest)**.

SDK mặc định nằm ở `%LOCALAPPDATA%\Android\Sdk`. Nếu bạn đặt chỗ khác, tạo biến môi trường `ANDROID_SDK_ROOT` trỏ tới đó.

### 3. Cài Node.js

Tải bản LTS (20 trở lên) tại https://nodejs.org.

### 4. Tải mã nguồn và chạy

Trên trang GitHub bấm *Code > Download ZIP* rồi giải nén, hoặc dùng `git clone`. Sau đó mở `start.bat`.

Lần đầu, chương trình tự tải thư viện rồi mở trình duyệt. Nếu trang báo chưa kết nối được, chờ vài giây rồi tải lại. Giữ cửa sổ lệnh mở trong lúc dùng.

Tiếp tục ở mục [Thiết lập lần đầu](#thiết-lập-lần-đầu).

## Cách B: Server Linux

Cần Debian 12+ hoặc Ubuntu 22.04+, chip x86_64, quyền `sudo`, ít nhất 15 GB trống ở `/opt`.

### 1. Kiểm tra ảo hóa

```bash
ls -l /dev/kvm
```

Không thấy tệp này thì server chưa dùng được ảo hóa:

- **Máy thật:** bật VT-x hoặc AMD-V trong BIOS.
- **Máy ảo trên Proxmox:** bật nested virtualization trên máy Proxmox, đặt CPU type của VM là `host`, rồi tắt hẳn và bật lại VM. Kiểm tra trên máy Proxmox:

  ```bash
  cat /sys/module/kvm_intel/parameters/nested   # AMD: kvm_amd
  ```

  Kết quả `Y` hoặc `1` là đã bật.
- **VPS thuê:** nhiều nhà cung cấp không cho ảo hóa lồng nhau. Hãy hỏi trước khi thuê.

### 2. Tải mã nguồn

```bash
sudo apt install -y git
git clone https://github.com/qwerty2212/android-cloud-community.git android-cloud
cd android-cloud
```

### 3. Cài đặt

Thay `192.168.1.10` bằng IP nội bộ của server:

```bash
sudo PUBLIC_IP=192.168.1.10 bash deploy/install.sh
```

Trình cài đặt sẽ hỏi bạn có đồng ý giấy phép Android SDK không, gõ `yes` để tiếp tục. Nó tự cài Node.js, trình giả lập, tường lửa cách ly và các dịch vụ systemd. Dòng cuối in ra mã thiết lập.

Các lựa chọn:

- Bỏ `PUBLIC_IP` nếu chỉ muốn mở trong chính server. Từ máy khác vẫn vào được qua SSH: chạy `ssh -L 8790:127.0.0.1:8790 user@server` rồi mở http://localhost:8790.
- Đã đọc và đồng ý giấy phép thì thêm `ACCEPT_ANDROID_LICENSE=yes` để không bị hỏi.

### 4. Mở trang

Vào `https://192.168.1.10`. Trình duyệt cảnh báo vì chứng chỉ là loại tự ký: chọn *Nâng cao* rồi *Tiếp tục*. Phải dùng HTTPS hoặc localhost, vì trình duyệt không cho giải mã hình trên trang HTTP.

### 5. Nếu server là máy ảo

Trình cài đặt nhắc về `no-kvmapf` thì nên làm luôn, tránh việc Android treo lúc khởi động:

```bash
echo 'GRUB_CMDLINE_LINUX="$GRUB_CMDLINE_LINUX no-kvmapf"' | sudo tee /etc/default/grub.d/90-android-cloud.cfg
sudo update-grub && sudo reboot
```

## Thiết lập lần đầu

1. **Lấy mã thiết lập.** Windows: xem trong cửa sổ lệnh. Linux: `sudo journalctl -u android-cloud | grep "Mã thiết lập" | tail -1`.
2. **Đặt mật khẩu** (ít nhất 12 ký tự). Mã thiết lập hết tác dụng sau bước này.
3. **Tải một bản Android:** *Trang quản trị > Phiên bản Android*, đồng ý giấy phép, bấm *Tải*. Android 14 là lựa chọn tốt để bắt đầu, khoảng 1,7 GB.
4. **Tạo máy:** về trang chính, bấm *Tạo máy*, chọn dòng máy. Không có card đồ họa thì để nguyên *Chế độ nhẹ*.
5. **Bật máy.** Lần đầu mất 1 đến 5 phút, các lần sau nhanh hơn.

## Tùy chỉnh

Linux: sửa `/etc/android-cloud.env` rồi chạy `sudo systemctl restart android-cloud`. Windows: đặt biến môi trường trước khi mở `start.bat`.

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `AC_MAX_RUNNING` | Số máy chạy cùng lúc | RAM (GB) chia 5 |
| `AC_TIMEZONE` | Múi giờ của máy ảo và lịch hẹn | `Asia/Ho_Chi_Minh` |
| `AC_GPU` | Cách vẽ hình | Windows: `host` (card đồ họa). Linux: vẽ bằng CPU |
| `AC_VM_DNS` | DNS cho máy ảo (Linux) | `1.1.1.1,8.8.8.8` |
| `AC_DATA` | Nơi lưu dữ liệu | Windows: thư mục `data` |
| `PORT` | Cổng web | `8790` |

Trên Linux, lớp cách ly chưa cho máy ảo dùng card đồ họa, nên hãy giữ mặc định.

## Vào từ xa

Hãy dùng VPN như WireGuard hoặc Tailscale để vào mạng nhà, rồi mở trang như bình thường. **Đừng mở cổng web thẳng ra Internet:** ai đoán được mật khẩu sẽ dùng được mọi máy của bạn.

## Cập nhật

Dữ liệu và mật khẩu được giữ nguyên.

- **Linux:** `git pull`, rồi `sudo bash deploy/install.sh`. Máy ảo đang chạy không bị tắt.
- **Windows:** đóng cửa sổ lệnh, chép mã mới đè lên (giữ thư mục `data`), chạy `npm ci --omit=dev`, mở lại `start.bat`.

## Sao lưu

Tắt hết máy ảo rồi chép thư mục dữ liệu: `data` trên Windows, `/var/lib/android-cloud` trên Linux. Bản sao này chứa mọi thứ trong máy ảo, kể cả tài khoản đã đăng nhập và mã PIN, nên hãy cất ở chỗ an toàn và đừng đưa lên GitHub.

## Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `Thiếu adb` hoặc `Thiếu emulator` | Chưa cài đủ ba mục SDK ở bước A2, hoặc `ANDROID_SDK_ROOT` sai |
| Báo máy chủ chưa bật ảo hóa | Bật VT-x hoặc AMD-V trong BIOS. Windows: bật *Windows Hypervisor Platform* |
| Linux báo không có `/dev/kvm` | Xem bước B1 |
| `Không đủ RAM` khi bật máy | Tắt bớt máy ảo, hoặc giảm RAM trong *Tùy chọn máy* |
| Màn hình không hiện, đòi HTTPS | Mở bằng `https://` hoặc `http://localhost`, dùng Chrome, Edge hay Safari mới |
| Android treo mãi lúc khởi động trên máy ảo | Làm bước B5 |
| Hình giật | Chọn chất lượng thấp hơn, hoặc tạo máy ở *Chế độ nhẹ* |
| Tin nhắn giả lập không tới ngay sau khi bật máy | Chờ khoảng một phút cho Android sẵn sàng rồi gửi lại |
| Quên mật khẩu | Xóa `auth.json` trong thư mục dữ liệu, khởi động lại, dùng mã thiết lập mới |

Xem nhật ký trên Linux: `sudo journalctl -u android-cloud -n 50`. Nhật ký từng máy ảo nằm trong `logs/` của thư mục dữ liệu. Trước khi đăng nhật ký để nhờ giúp, hãy che địa chỉ IP, số điện thoại và mã thiết lập.

## Gỡ cài đặt trên Linux

Tắt hết máy ảo trên web trước, rồi:

```bash
sudo systemctl disable --now android-cloud android-vm-firewall
sudo rm -rf /opt/android-cloud /etc/android-cloud.env /etc/android-cloud-tls /etc/android-vm.nft /usr/local/libexec/android-vm
sudo rm -f /etc/systemd/system/android-cloud.service /etc/systemd/system/android-vm@.service /etc/systemd/system/android-vm-firewall.service /etc/polkit-1/rules.d/50-android-vm.rules
sudo nft delete table inet android_vm
sudo systemctl daemon-reload
```

Các lệnh trên giữ lại máy ảo và Android SDK. Muốn xóa cả hai, **không lấy lại được**:

```bash
sudo rm -rf /var/lib/android-cloud /opt/android-sdk
```
