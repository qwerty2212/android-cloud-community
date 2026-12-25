# Installation guide

[Tiếng Việt](CAI-DAT.md) | **English**

The web interface is in Vietnamese. This guide gives each button's Vietnamese label with its meaning in English.

Pick one:

- **[Option A: Windows](#option-a-windows)**: to try it out, or for personal use on a PC you already have.
- **[Option B: Linux server](#option-b-linux-server)**: runs all the time, reachable from other devices, and isolates each virtual phone.

## Requirements

| | Minimum (1 phone) | Comfortable (3 phones) |
|---|---|---|
| CPU | x86_64 with virtualization (VT-x or AMD-V), 4 cores | 8 cores or more |
| RAM | 8 GB | 24 GB |
| Free disk | 40 GB SSD | 100 GB SSD |
| Graphics card | Not required | Helps on Windows |

Turn on virtualization in the BIOS first. Intel calls it *VT-x* or *Intel Virtualization Technology*, AMD calls it *SVM Mode*.

Macs and ARM machines are not supported yet.

## Option A: Windows

### 1. Turn on the Windows hypervisor

Open *Turn Windows features on or off*, tick **Windows Hypervisor Platform**, click OK and restart.

### 2. Install Android Studio

1. Download it from https://developer.android.com/studio and install with the default options.
2. In Android Studio, open *More Actions > SDK Manager* and go to the *SDK Tools* tab.
3. Tick all three, then click *Apply*: **Android Emulator**, **Android SDK Platform-Tools**, **Android SDK Command-line Tools (latest)**.

The SDK normally lives in `%LOCALAPPDATA%\Android\Sdk`. If yours is elsewhere, set the environment variable `ANDROID_SDK_ROOT` to that folder.

### 3. Install Node.js

Get the LTS version (20 or newer) from https://nodejs.org.

### 4. Get the code and run it

On GitHub choose *Code > Download ZIP* and extract it, or use `git clone`. Then open `start.bat`.

The first run downloads the libraries and opens your browser. If the page cannot connect yet, wait a few seconds and reload. Keep the command window open while you use it.

Continue with [First-time setup](#first-time-setup).

## Option B: Linux server

You need Debian 12+ or Ubuntu 22.04+, an x86_64 CPU, `sudo`, and at least 15 GB free in `/opt`.

### 1. Check virtualization

```bash
ls -l /dev/kvm
```

If the file is missing, the server cannot use virtualization yet:

- **Physical machine:** turn on VT-x or AMD-V in the BIOS.
- **Proxmox VM:** turn on nested virtualization on the Proxmox host, set the VM's CPU type to `host`, then fully stop and start the VM. To check on the host:

  ```bash
  cat /sys/module/kvm_intel/parameters/nested   # AMD: kvm_amd
  ```

  `Y` or `1` means it is on.
- **Rented VPS:** many providers do not allow nested virtualization. Ask before you rent.

### 2. Get the code

```bash
sudo apt install -y git
git clone https://github.com/qwerty2212/android-cloud-community.git android-cloud
cd android-cloud
```

### 3. Install

Replace `192.168.1.10` with your server's LAN address:

```bash
sudo PUBLIC_IP=192.168.1.10 bash deploy/install.sh
```

The installer asks whether you accept the Android SDK licence. Type `yes` to continue. It then installs Node.js, the emulator, the isolation firewall and the systemd services. The last line prints the setup code (*Mã thiết lập*).

Options:

- Leave out `PUBLIC_IP` to open the site only on the server itself. You can still reach it from another computer over SSH: run `ssh -L 8790:127.0.0.1:8790 user@server`, then open http://localhost:8790.
- If you have read and accept the licence, add `ACCEPT_ANDROID_LICENSE=yes` to skip the question.

### 4. Open the site

Go to `https://192.168.1.10`. The browser warns you because the certificate is self-signed: choose *Advanced*, then *Continue*. HTTPS or localhost is required, because browsers do not allow video decoding on plain HTTP pages.

### 5. If the server is itself a VM

If the installer mentions `no-kvmapf`, do this now. It prevents Android from hanging at boot:

```bash
echo 'GRUB_CMDLINE_LINUX="$GRUB_CMDLINE_LINUX no-kvmapf"' | sudo tee /etc/default/grub.d/90-android-cloud.cfg
sudo update-grub && sudo reboot
```

## First-time setup

1. **Get the setup code.** Windows: look in the command window for *Mã thiết lập lần đầu*. Linux: `sudo journalctl -u android-cloud | grep "Mã thiết lập" | tail -1`.
2. **Enter the code and choose a password** of at least 12 characters, then click *Đặt mật khẩu* (Set password). The code stops working after this.
3. **Download an Android version:** open *Trang quản trị* (Admin page) > *Phiên bản Android* (Android versions), tick the licence box and click *Tải* (Download). Android 14 is a good start, about 1.7 GB.
4. **Create a phone:** go back to the main page, click *Tạo máy* (Create phone) and pick a model. Without a graphics card, leave *Chế độ nhẹ* (Light mode) on.
5. **Start it** with *Bật máy* (Power on). The first boot takes 1 to 5 minutes, later ones are faster.

## Settings

Linux: edit `/etc/android-cloud.env`, then run `sudo systemctl restart android-cloud`. Windows: set the environment variables before opening `start.bat`.

| Variable | Meaning | Default |
|---|---|---|
| `AC_MAX_RUNNING` | Phones running at the same time | RAM (GB) divided by 5 |
| `AC_TIMEZONE` | Time zone for the phones and schedules | `Asia/Ho_Chi_Minh` |
| `AC_GPU` | How graphics are drawn | Windows: `host` (graphics card). Linux: CPU |
| `AC_VM_DNS` | DNS servers for the phones (Linux) | `1.1.1.1,8.8.8.8` |
| `AC_DATA` | Where data is stored | Windows: the `data` folder |
| `PORT` | Web port | `8790` |

On Linux, the isolation layer does not let phones use the graphics card yet, so keep the default.

## Remote access

Use a VPN such as WireGuard or Tailscale to join your home network, then open the site as usual. **Do not expose the web port to the Internet:** anyone who guesses the password can use all your phones.

## Updating

Your data and password are kept.

- **Linux:** `git pull`, then `sudo bash deploy/install.sh`. Running phones stay on.
- **Windows:** close the command window, copy the new code over the old (keep the `data` folder), run `npm ci --omit=dev`, and open `start.bat` again.

## Backup

Shut down every phone, then copy the data folder: `data` on Windows, `/var/lib/android-cloud` on Linux. The copy contains everything on the phones, including signed-in accounts and PINs. Store it safely and never upload it to GitHub.

## Troubleshooting

| Problem | What to do |
|---|---|
| `Thiếu adb` or `Thiếu emulator` (missing adb or emulator) | One of the three SDK tools in step A2 is missing, or `ANDROID_SDK_ROOT` is wrong |
| The page says virtualization is off (*chưa bật ảo hóa*) | Turn on VT-x or AMD-V in the BIOS. On Windows, also turn on *Windows Hypervisor Platform* |
| Linux reports no `/dev/kvm` | See step B1 |
| `Không đủ RAM` (not enough RAM) when starting a phone | Shut down another phone, or lower its RAM in *Tùy chọn máy* (Phone options) |
| No picture, or the page asks for HTTPS | Open it with `https://` or `http://localhost`, in a recent Chrome, Edge or Safari |
| Android hangs at boot when the server is a VM | Do step B5 |
| Choppy picture | Choose a lower quality, or create the phone in light mode |
| A simulated text message does not arrive right after boot | Wait about a minute for Android to be ready, then send it again |
| Forgotten password | Delete `auth.json` in the data folder, restart, and use the new setup code |

To see the log on Linux: `sudo journalctl -u android-cloud -n 50`. Each phone also has a log in `logs/` inside the data folder. Before posting a log to ask for help, hide IP addresses, phone numbers and the setup code.

## Uninstalling on Linux

Shut down every phone from the web page first, then:

```bash
sudo systemctl disable --now android-cloud android-vm-firewall
sudo rm -rf /opt/android-cloud /etc/android-cloud.env /etc/android-cloud-tls /etc/android-vm.nft /usr/local/libexec/android-vm
sudo rm -f /etc/systemd/system/android-cloud.service /etc/systemd/system/android-vm@.service /etc/systemd/system/android-vm-firewall.service /etc/polkit-1/rules.d/50-android-vm.rules
sudo nft delete table inet android_vm
sudo systemctl daemon-reload
```

This keeps your phones and the Android SDK. To delete both, **with no way to get them back**:

```bash
sudo rm -rf /var/lib/android-cloud /opt/android-sdk
```
