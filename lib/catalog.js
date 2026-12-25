'use strict';
// Danh sách gốc, dùng khi chưa hỏi được Google. Bản mới được thêm tự động, xem versions.js.
// Các bản Android tải được từ Google. pkg là mã gói của sdkmanager; size là dung lượng tải (MB).
const P = 'google_apis_playstore';
const VERSIONS = [
  { api: '37.2', name: 'Android 17 (37.2)', size: 2466, pkg: `system-images;android-37.2;${P};x86_64` },
  { api: '37.1', name: 'Android 17 (37.1)', size: 2199, pkg: `system-images;android-37.1;${P}_ps16k;x86_64` },
  { api: '37.0', name: 'Android 17', size: 2233, pkg: `system-images;android-37.0;${P};x86_64` },
  { api: '36', name: 'Android 16', size: 1925, pkg: `system-images;android-36;${P};x86_64` },
  { api: '35', name: 'Android 15', size: 1762, pkg: `system-images;android-35;${P};x86_64` },
  { api: '34', name: 'Android 14', size: 1511, pkg: `system-images;android-34;${P};x86_64` },
  { api: '33', name: 'Android 13', size: 1670, pkg: `system-images;android-33;${P};x86_64` },
  { api: '32', name: 'Android 12L', size: 1504, pkg: `system-images;android-32;${P};x86_64` },
  { api: '31', name: 'Android 12', size: 1424, pkg: `system-images;android-31;${P};x86_64` },
  { api: '30', name: 'Android 11', size: 1404, pkg: `system-images;android-30;${P};x86_64` },
  { api: '29', name: 'Android 10', size: 1328, pkg: `system-images;android-29;${P};x86_64` },
  { api: '28', name: 'Android 9', size: 1038, pkg: `system-images;android-28;${P};x86_64` },
  { api: '27', name: 'Android 8.1', size: 759, pkg: `system-images;android-27;${P};x86` },
  { api: '26', name: 'Android 8.0', size: 769, pkg: `system-images;android-26;${P};x86` },
  { api: '25', name: 'Android 7.1', size: 972, pkg: `system-images;android-25;${P};x86` },
  { api: '24', name: 'Android 7.0', size: 813, pkg: `system-images;android-24;${P};x86` },
];

// Kích thước theo chiều dọc. Máy ảo mô phỏng màn hình của dòng máy, không đổi được tên máy mà ứng dụng nhìn thấy.
// Muốn thêm dòng máy: thêm một dòng vào hãng tương ứng, máy mới đặt trước. Không đổi id của dòng đã có vì máy đã tạo dùng id đó.
// kind: phone, tablet, hoặc flip (gập dọc, dùng màn hình chính khi mở).
const BRANDS = {
  Samsung: [
    ['galaxy_s26_ultra', 'Galaxy S26 Ultra', 1440, 3120, 520], ['galaxy_s26_plus', 'Galaxy S26+', 1440, 3120, 560], ['galaxy_s26', 'Galaxy S26', 1080, 2340, 420],
    ['galaxy_z_flip8', 'Galaxy Z Flip8', 1080, 2520, 420, 'flip'], ['galaxy_z_flip7', 'Galaxy Z Flip7', 1080, 2520, 420, 'flip'], ['galaxy_z_flip7_fe', 'Galaxy Z Flip7 FE', 1080, 2640, 420, 'flip'], ['galaxy_z_flip6', 'Galaxy Z Flip6', 1080, 2640, 420, 'flip'], ['galaxy_z_flip5', 'Galaxy Z Flip5', 1080, 2640, 420, 'flip'],
    ['galaxy_s25_ultra', 'Galaxy S25 Ultra', 1440, 3120, 520], ['galaxy_s25_plus', 'Galaxy S25+', 1440, 3120, 560], ['galaxy_s25', 'Galaxy S25', 1080, 2340, 420],
    ['galaxy_s24_ultra', 'Galaxy S24 Ultra', 1440, 3120, 520], ['galaxy_s24', 'Galaxy S24', 1080, 2340, 420],
    ['galaxy_a57', 'Galaxy A57', 1080, 2340, 400], ['galaxy_a37', 'Galaxy A37', 1080, 2340, 400], ['galaxy_a17', 'Galaxy A17', 1080, 2340, 400], ['galaxy_a07', 'Galaxy A07', 720, 1600, 280], ['galaxy_a54', 'Galaxy A54', 1080, 2340, 400],
    ['galaxy_tab_s9', 'Galaxy Tab S9', 1600, 2560, 280, 'tablet'],
  ],
  Google: [
    ['pixel_11_pro_xl', 'Pixel 11 Pro XL', 1344, 2992, 480], ['pixel_11_pro', 'Pixel 11 Pro', 1280, 2856, 480], ['pixel_11', 'Pixel 11', 1080, 2424, 420],
    ['pixel_10_pro_xl', 'Pixel 10 Pro XL', 1344, 2992, 480], ['pixel_10_pro', 'Pixel 10 Pro', 1280, 2856, 480], ['pixel_10', 'Pixel 10', 1080, 2424, 420], ['pixel_10a', 'Pixel 10a', 1080, 2424, 420],
    ['pixel_9_pro_xl', 'Pixel 9 Pro XL', 1344, 2992, 480], ['pixel_9_pro', 'Pixel 9 Pro', 1280, 2856, 480], ['pixel_9', 'Pixel 9', 1080, 2424, 420], ['pixel_9a', 'Pixel 9a', 1080, 2424, 420],
    ['pixel_8_pro', 'Pixel 8 Pro', 1344, 2992, 480], ['pixel_8', 'Pixel 8', 1080, 2400, 420], ['pixel_7_pro', 'Pixel 7 Pro', 1440, 3120, 560], ['pixel_6', 'Pixel 6', 1080, 2400, 420], ['pixel_4a', 'Pixel 4a', 1080, 2340, 440], ['pixel_3a', 'Pixel 3a', 1080, 2220, 440],
    ['pixel_tablet', 'Pixel Tablet', 1600, 2560, 320, 'tablet'],
  ],
  Xiaomi: [
    ['xiaomi_18_pro_max', 'Xiaomi 18 Pro Max', 1208, 2624, 460], ['xiaomi_17_ultra', 'Xiaomi 17 Ultra', 1200, 2608, 450], ['xiaomi_17t_pro', 'Xiaomi 17T Pro', 1280, 2772, 480], ['xiaomi_17t', 'Xiaomi 17T', 1268, 2756, 480], ['xiaomi_17', 'Xiaomi 17', 1220, 2656, 460],
    ['xiaomi_mix_flip_2', 'Mix Flip 2', 1224, 2912, 480, 'flip'], ['xiaomi_14', 'Xiaomi 14', 1200, 2670, 450],
    ['redmi_note_15_pro_5g', 'Redmi Note 15 Pro 5G', 1280, 2772, 480], ['redmi_note_13', 'Redmi Note 13', 1080, 2400, 400], ['poco_f8_pro', 'POCO F8 Pro', 1156, 2510, 440],
  ],
  OPPO: [
    ['oppo_find_x10', 'Find X10', 1272, 2768, 480], ['oppo_find_x9_pro', 'Find X9 Pro', 1272, 2772, 480], ['oppo_find_x9', 'Find X9', 1256, 2760, 480], ['oppo_find_n3_flip', 'Find N3 Flip', 1080, 2520, 420, 'flip'],
    ['oppo_reno_15_pro', 'Reno15 Pro', 1216, 2640, 460], ['oppo_reno_11', 'Reno 11', 1080, 2412, 400],
  ],
  vivo: [['vivo_x500_pro', 'X500 Pro', 1216, 2660, 460], ['vivo_x300_pro', 'X300 Pro', 1260, 2800, 480], ['vivo_x_flip', 'X Flip', 1080, 2520, 420, 'flip'], ['vivo_v60', 'V60', 1080, 2392, 400]],
  HONOR: [['honor_magic9_pro_max', 'Magic9 Pro Max', 1320, 2868, 480], ['honor_magic8_pro', 'Magic8 Pro', 1256, 2808, 480], ['honor_magic_v_flip2', 'Magic V Flip2', 1232, 2868, 480, 'flip']],
  OnePlus: [['oneplus_16', 'OnePlus 16', 1272, 2772, 480], ['oneplus_15', 'OnePlus 15', 1272, 2772, 480]],
  realme: [['realme_gt_8_pro', 'GT 8 Pro', 1440, 3136, 560]],
  Motorola: [['motorola_razr_70_ultra', 'Razr 70 Ultra', 1224, 2992, 480, 'flip'], ['motorola_razr_60_ultra', 'Razr 60 Ultra', 1224, 2992, 480, 'flip']],
  Khác: [['small_phone', 'Điện thoại nhỏ 720p', 720, 1280, 320]],
};
const DEVICES = Object.entries(BRANDS).flatMap(([brand, l]) => l.map(([id, name, w, h, dpi, kind = 'phone']) => ({ id, brand, name, w, h, dpi, kind })));
// Tên đầy đủ, không lặp hãng khi tên máy đã có sẵn (Xiaomi 17, OnePlus 15).
const fullName = (d) => (d.brand === 'Khác' || d.name.startsWith(d.brand) ? d.name : `${d.brand} ${d.name}`);
const DENSITIES = [160, 180, 200, 213, 220, 240, 260, 280, 300, 320, 340, 360, 390, 400, 420, 440, 450, 460, 480, 520, 560, 600, 640];

// "Nhẹ" vẽ ở 2/3 độ phân giải, giữ nguyên kích thước chữ và nút.
function screenOf(device, light) {
  if (!light || device.w <= 720) return { w: device.w, h: device.h, dpi: device.dpi };
  const even = (n) => Math.round((n * 2) / 3 / 8) * 8;
  const want = (device.dpi * 2) / 3;
  return { w: even(device.w), h: even(device.h), dpi: DENSITIES.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) };
}
module.exports = { VERSIONS, DEVICES, fullName, screenOf };
