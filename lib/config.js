'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

const WIN = process.platform === 'win32';
const ROOT = path.join(__dirname, '..');
const SDK = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME ||
  (WIN ? path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk') : '/opt/android-sdk');
const DATA = path.resolve(process.env.AC_DATA || path.join(ROOT, 'data'));
const AVD_HOME = path.join(DATA, 'avd');
const TMP = path.join(DATA, 'tmp');
const LOGS = path.join(DATA, 'logs');
const VM_DIR = path.join(DATA, 'vm');
for (const d of [DATA, AVD_HOME, TMP, LOGS, VM_DIR]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });

const exe = (n) => (WIN ? n + '.exe' : n);
let javaHome = process.env.JAVA_HOME;
if (!javaHome && WIN) {
  const jbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
  if (fs.existsSync(jbr)) javaHome = jbr;
}

module.exports = {
  WIN, ROOT, SDK, DATA, AVD_HOME, TMP, LOGS, VM_DIR,
  VM_DNS: process.env.AC_VM_DNS || '1.1.1.1,8.8.8.8', // máy ảo không dùng được DNS trong mạng nội bộ
  VM_UNIT: process.env.AC_VM_UNIT || '', // có giá trị thì mỗi máy ảo là một dịch vụ systemd cách ly
  PORT: +process.env.PORT || 8790,
  BIND: process.env.BIND || '127.0.0.1',
  TLS_CERT: process.env.TLS_CERT || '', TLS_KEY: process.env.TLS_KEY || '',
  HTTP_REDIRECT_PORT: +process.env.HTTP_REDIRECT_PORT || 0,
  ADB: path.join(SDK, 'platform-tools', exe('adb')),
  EMULATOR: path.join(SDK, 'emulator', exe('emulator')),
  SDKMANAGER: path.join(SDK, 'cmdline-tools', 'latest', 'bin', WIN ? 'sdkmanager.bat' : 'sdkmanager'),
  SCRCPY_JAR: path.join(ROOT, 'vendor', 'scrcpy-server'),
  SCRCPY_VERSION: '5.2',
  GPU: process.env.AC_GPU || (WIN ? 'host' : 'swiftshader_indirect'),
  TIMEZONE: process.env.AC_TIMEZONE || 'Asia/Ho_Chi_Minh',
  MAX_RUNNING: +process.env.AC_MAX_RUNNING || Math.max(1, Math.floor(os.totalmem() / 2 ** 30 / 5)),
  // Không truyền biến môi trường riêng của máy chủ web xuống máy ảo.
  childEnv: {
    ...process.env, ANDROID_SDK_ROOT: SDK, ANDROID_HOME: SDK, ANDROID_AVD_HOME: AVD_HOME,
    ...(javaHome ? { JAVA_HOME: javaHome } : {}),
  },
};
