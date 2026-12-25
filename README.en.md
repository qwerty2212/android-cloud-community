# Android Cloud

[Tiếng Việt](README.md) | **English**

Run virtual Android phones on your own machine and control them from a web browser. It uses Google's official Android Emulator (with Google Play) and streams the screen with scrcpy 5.2. The server is one Node.js program with no build step.

![Controlling a virtual phone in the browser](docs/images/main.png)

**The web interface is in Vietnamese only for now.** The [installation guide](docs/INSTALL.en.md) translates every button you need, and your browser's translate feature also helps.

## Features

- Android 7 to the latest release, with phone models from many brands, including flip phones and tablets.
- Vietnamese typing, sound, APK install, file upload, screenshots.
- Simulated calls and text messages, GPS position and routes, fingerprint.
- A separate proxy for each phone.
- Record and replay actions, with repeats and weekly schedules.
- Snapshots of a whole phone, factory reset, PIN removal.
- Works on mobile browsers and adjusts quality to the network.
- On Linux, each phone is isolated from your server and home network.

## Screenshots

| Choose a model and Android version | Automation: record, replay, schedule |
|---|---|
| ![Create phone dialog](docs/images/create.png) | ![Automation panel](docs/images/automation.png) |

![Device management: PIN, fingerprints, snapshots, factory reset](docs/images/devices.png)

<img src="docs/images/mobile.png" alt="Using it from a mobile browser" width="260">

## Installation

**[Step-by-step installation guide](docs/INSTALL.en.md)**: requirements, Windows and Linux, updates, backup, troubleshooting.

In short:

- **Windows:** install Android Studio (with Emulator, Platform-Tools and Command-line Tools) and Node.js 20+, then open `start.bat`.
- **Debian 12+/Ubuntu 22.04+ with `/dev/kvm`:** `sudo PUBLIC_IP=<server-ip> bash deploy/install.sh`, then open `https://<server-ip>`.

## Security

- There is a single password. Anyone who signs in has full control of every phone.
- Use it only on your local network or through your own VPN. Do not expose the web port to the Internet.
- After 8 wrong passwords, that address is blocked for 15 minutes.
- PINs set through the web page are stored in the data folder so the server can unlock the phone.

## Isolation (Linux)

Each phone runs as its own systemd service under a separate user. From inside Android you can reach the Internet, but not the server, the local network or other phones. Outgoing port 25 is blocked to stop spam. Phones still share the host's kernel and, without a proxy, its public IP address. Windows has no such isolation, so use it only for yourself.

## Limitations

- Apps can tell this is a virtual phone. Banking apps and some games may not run. Choosing a model changes only the screen size and the device name.
- Calls and text messages are simulated. There is no real SIM, so real verification codes cannot arrive.
- No real microphone or camera. Sound needs Android 11 or newer.
- ARM-only apps usually run on Android 11 or newer through built-in translation, but not on older versions.
- A phone can be controlled from only one place at a time.
- With a proxy, TCP goes through it, while UDP (including some DNS lookups) still uses the server's address.

## Adding phone models

Add a line to `BRANDS` in `lib/catalog.js` and restart. Do not change the id of an existing model, because phones already created refer to it. New Android versions appear by themselves: the server checks Google's list once a day.

## Tests

`npm test`

## Licence

The code is under the MIT licence, see `LICENSE`. `vendor/scrcpy-server` is a prebuilt binary from [scrcpy](https://github.com/Genymobile/scrcpy) 5.2 under Apache 2.0, see `vendor/LICENSE-scrcpy`.

The Android SDK, emulator and Android images are not in this repository. They are downloaded from Google during installation, and you must accept Google's licence. This project is not affiliated with Google, Genymobile or any phone maker.
