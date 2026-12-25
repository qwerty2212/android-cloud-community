# Android Cloud

**Tiếng Việt** | [English](README.en.md)

Chạy điện thoại Android ảo trên máy của bạn và điều khiển qua trình duyệt. Dùng Android Emulator chính thức của Google (có CH Play) và scrcpy 5.2 để truyền hình.

![Điều khiển điện thoại ảo ngay trên trình duyệt](docs/images/main.png)

## Có gì

- Android 7 tới bản mới nhất, nhiều dòng máy của các hãng, có cả máy gập và máy tính bảng.
- Gõ tiếng Việt, âm thanh, cài APK, gửi tệp, chụp màn hình.
- Giả lập cuộc gọi, tin nhắn, vị trí GPS, lộ trình và vân tay.
- Proxy riêng cho từng máy.
- Ghi lại thao tác rồi phát lại, lặp, hẹn giờ hằng tuần.
- Bản lưu cả máy, khôi phục cài đặt gốc, xóa mã PIN.
- Dùng được trên trình duyệt điện thoại, tự chỉnh chất lượng theo mạng.
- Trên Linux, mỗi máy ảo được cách ly khỏi server và mạng nhà bạn.

## Hình ảnh

| Chọn dòng máy và bản Android | Tự động: ghi, phát lại, hẹn giờ |
|---|---|
| ![Hộp tạo máy](docs/images/create.png) | ![Bảng tự động](docs/images/automation.png) |

![Quản lý thiết bị: mã PIN, vân tay, bản lưu, cài đặt gốc](docs/images/devices.png)

<img src="docs/images/mobile.png" alt="Dùng trên trình duyệt điện thoại" width="260">

## Cài đặt

**[Hướng dẫn cài đặt từ đầu](docs/CAI-DAT.md)**: cấu hình cần có, từng bước cho Windows và Linux, cập nhật, sao lưu, lỗi thường gặp.

Tóm tắt nếu bạn đã quen:

- **Windows:** cài Android Studio (có Emulator, Platform-Tools, Command-line Tools) và Node.js 20+, rồi mở `start.bat`.
- **Debian 12+/Ubuntu 22.04+ có `/dev/kvm`:** `sudo PUBLIC_IP=<ip-server> bash deploy/install.sh`, rồi mở `https://<ip-server>`.

## Lưu ý bảo mật

- Hệ thống có một mật khẩu duy nhất. Ai đăng nhập được là toàn quyền với mọi máy.
- Chỉ dùng trong mạng nội bộ hoặc qua VPN của bạn. Đừng mở cổng web thẳng ra Internet.
- Nhập sai mật khẩu 8 lần thì địa chỉ đó bị chặn 15 phút.
- Quên mật khẩu: xóa `auth.json` trong thư mục dữ liệu, khởi động lại, rồi dùng mã thiết lập mới.

## Công cụ cho từng máy

Mở máy rồi bấm biểu tượng Công cụ.

- **Điện thoại:** đặt số của máy, gọi đến, gọi đi, nghe, cúp, nhận tin nhắn, soạn tin gửi đi. Tất cả chỉ là giả lập, không nối với mạng di động thật và không nhận được mã OTP thật. Máy có mã PIN phải được mở khóa một lần sau khi bật thì mới xem được tin nhắn.
- **Màn hình:** xoay dọc, ngang, tự động; đổi kích thước và mật độ khi máy đang chạy. Máy gập dọc có thêm *Gập lại* (chuyển sang màn hình ngoài gần vuông), *Mở nửa* (nửa dưới nghiêng, vẫn chạm được) và *Mở phẳng*. Trình giả lập không có màn hình ngoài thật nên màn hình ngoài là màn hình chính đổi kích thước.
- **Vị trí:** đặt tọa độ hoặc đi theo lộ trình với tốc độ chọn trước. Vị trí được nhớ cho lần bật sau.
- **Vân tay:** nhập mã PIN trên web rồi bấm *Thêm vân tay*, máy chủ tự làm hết các bước (khoảng 30 giây). Android che đen màn hình nhập mã khóa khi truyền hình; lúc đó web tự chuyển sang ảnh chụp từ trình giả lập (`screenrecord screenshot`) nên vẫn thấy và bấm được, chỉ kém mượt hơn. Mã PIN lưu trong `instances.json` (chỉ web đọc được). Xóa vân tay ở trang quản trị, mục *Thiết bị*. Không giả lập được khuôn mặt trên bản Android có CH Play.
- **Tự động:** ghi thao tác, phát lại, lặp, hẹn giờ hằng tuần (theo `AC_TIMEZONE`). Kịch bản chạy trên máy chủ, không cần mở trình duyệt. Đừng ghi mật khẩu hay mã PIN: các bước được lưu dạng chữ thường.
- **Proxy:** http, https, socks5, có hoặc không có mật khẩu. Kết nối TCP đi qua proxy, proxy hỏng thì mất mạng chứ không đi thẳng. UDP (gồm một phần tra cứu tên miền) vẫn đi bằng IP của máy chủ. Đổi proxy áp dụng ngay; riêng lần đầu thêm proxy cho máy đang chạy thì cần bật lại máy.

Mục "Device name" trong Cài đặt theo dòng máy đã chọn. Mục "Model" luôn là `sdk_gphone64_x86_64`, bản Android có CH Play không cho đổi.

## Phiên bản Android mới, dòng máy mới và dọn dẹp

Trong *Trang quản trị* (`/admin`), mục *Phiên bản Android* và *Dọn rác*:

- **Bản Android mới:** máy chủ tự hỏi Google mỗi ngày (có nút kiểm tra ngay). Bản mới tự hiện trong danh sách tải và trong hộp Tạo máy, không cần sửa mã. Kết quả lưu ở `versions.json` trong thư mục dữ liệu.
- **Trình giả lập:** nếu Android mới đòi trình giả lập mới hơn, trang sẽ báo. Phải tắt hết máy ảo trước khi cập nhật.
- **Dọn rác máy chủ:** tệp tạm cũ, nhật ký của máy đã xóa, tệp tải dở và bản Android không máy nào dùng (mục cuối không chọn sẵn).
- **Dọn rác trong một máy:** Công cụ, Dọn rác. Xóa cache và đóng ứng dụng nền. Chỗ trống dành cho máy đó dùng tiếp, tệp ổ đĩa trên máy chủ không nhỏ lại.

Google không công bố dòng máy của các hãng, nên muốn thêm dòng máy thì thêm một dòng vào `BRANDS` trong `lib/catalog.js` rồi khởi động lại dịch vụ. Đừng đổi mã của dòng đã có, vì máy đã tạo lưu theo mã đó.

Hình được truyền bằng scrcpy 5.2 kèm sẵn. Nếu một bản Android sau này không lên hình, hãy cập nhật scrcpy-server.

## Quản lý thiết bị

- **Trang quản trị, mục Thiết bị:** xóa mã PIN, xóa vân tay, khôi phục cài đặt gốc, và bản lưu cả ổ đĩa (tối đa 5 bản mỗi máy, trong `snapshots/`). Máy đang chạy sẽ tự tắt trong lúc làm rồi bật lại. Mã khóa đặt trong Android thì phải biết mã mới gỡ được, vì Android mã hóa dữ liệu bằng mã đó.
- **Tắt cưỡng bức:** như rút nguồn, dữ liệu vừa thay đổi có thể mất.

## Cách ly các máy (Linux)

Mỗi máy ảo là một dịch vụ `android-vm@<mã máy>` chạy bằng người dùng `acvm`, tách khỏi web:

- **Mạng riêng:** từ trong Android chỉ ra được Internet. Không tới được máy chủ (web, ssh, adb), mạng nội bộ, router hay máy ảo khác. Cổng 25 bị chặn để không ai gửi thư rác. Lớp thứ hai là tường lửa `/etc/android-vm.nft`; thiếu bảng này thì máy ảo không bật.
- **Tệp:** mỗi máy chỉ thấy ổ đĩa của chính nó, không thấy dữ liệu web hay ổ đĩa của máy khác.
- Tra cứu tên miền dùng DNS công cộng, đổi bằng `AC_VM_DNS`.
- Các máy vẫn chung nhân Linux và KVM của máy chủ, và chung một IP Internet nếu không đặt proxy.
- Chạy trên Windows thì không có lớp cách ly này, chỉ nên dùng cho mình.

## Xem trên điện thoại

Chất lượng *Tự động* hạ nấc khi mạng nghẽn và nâng lại khi thông ít nhất một phút. Ẩn trang thì máy chủ ngừng gửi hình. Hiệu ứng chuyển động trong Android được tắt ở lần bật đầu tiên, bật lại trong Công cụ > Màn hình.

## Giới hạn

- Ứng dụng nhận ra đây là máy ảo. Ứng dụng ngân hàng và một số game có thể không chạy. Chọn dòng máy chỉ đổi kích thước màn hình.
- Không có SIM, micro và camera thật. Âm thanh cần Android 11 trở lên.
- Ứng dụng chỉ có bản ARM: Android 11 trở lên thường chạy được qua lớp chuyển đổi có sẵn, bản cũ hơn thì không.
- Mỗi máy chỉ một nơi điều khiển cùng lúc.

## Dữ liệu

Windows: thư mục `data`. Linux: `/var/lib/android-cloud`. Sao lưu khi các máy ảo đã tắt.

## Kiểm thử

`npm test`

## Giấy phép

Mã nguồn theo giấy phép MIT, xem `LICENSE`. Tệp `vendor/scrcpy-server` là bản dựng sẵn của [scrcpy](https://github.com/Genymobile/scrcpy) 5.2, giấy phép Apache 2.0, xem `vendor/LICENSE-scrcpy`.

Android SDK, trình giả lập và các bản Android không nằm trong kho này. Chúng được tải từ Google khi cài, và bạn cần đồng ý giấy phép của Google. Dự án không liên quan tới Google, Genymobile hay các hãng điện thoại.
