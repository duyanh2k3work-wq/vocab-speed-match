# Ghép từ siêu tốc (Vocab Speed Match)

Web học từ vựng cá nhân theo phong cách **Ghép từ siêu tốc (Match Madness)** của Duolingo — gọn nhẹ, không cần backend, hoạt động offline dạng **PWA** trên điện thoại và **tự động đồng bộ từ vựng từ Google Sheets**.

## Tính năng chính
- **9 cấp độ (tổng 360 KN):** Thanh tiến độ theo mốc (`5 - 10 - 20`...), đồng hồ đếm ngược `1:45`, chuỗi `COMBO xN` và vật phẩm cộng `+15s`.
- **Lượt 5 cặp thông minh:** Chờ ghép hết cả 5 cặp mới làm mới bảng; lượt sau tự động trộn giữa từ mới và 0–2 từ vừa làm (ưu tiên lặp lại từ bạn vừa ghép nhầm).
- **Âm thanh & phát âm tích hợp:** SFX tổng hợp bằng Web Audio API + đọc phát âm tiếng Anh bằng Web Speech API (không cần file âm thanh ngoài).
- **Tự đồng bộ Google Sheets:** Mỗi lần mở web sẽ tự kéo bản CSV mới nhất từ Google Sheet về ở chế độ nền, vẫn giữ nguyên điểm `KN` và thống kê từ hay sai.
- **Cài lên điện thoại (PWA):** Hỗ trợ offline, mở toàn màn hình không thanh địa chỉ.
- **Phím tắt máy tính:** `1–5` (cột trái) và `Q–T` hoặc `6–0` (cột phải).

## Cấu trúc dự án

```text
vocab-speed-match/
├── index.html              # Giao diện chính & cấu hình PWA
├── manifest.json           # Web App Manifest (cài lên màn hình chính)
├── sw.js                   # Service Worker cache offline (không cache request Google Sheets)
├── icons/                  # Biểu tượng ứng dụng (SVG & PNG 180/192/512)
├── css/
│   └── styles.css          # Toàn bộ giao diện viết thuần CSS (không phụ thuộc CDN ngoài)
├── js/
│   ├── config.js           # 9 cấp độ & link Google Sheet mặc định
│   ├── defaultVocab.js     # 60 cặp từ khởi tạo từ sổ tay PDF
│   ├── storage.js          # Lưu trữ localStorage & giữ lịch sử từ hay sai
│   ├── sound.js            # Âm thanh phản hồi & đọc phát âm tiếng Anh (Web + Android TTS)
│   ├── sheetsSync.js       # Bộ đọc CSV/Excel & đồng bộ Google Sheets (gviz + export)
│   ├── engine.js           # Core game logic (lượt 5 cặp, trộn từ cũ/mới, kiểm tra cặp)
│   └── app.js              # Điều phối UI & cầu nối AndroidBridge
└── android/
    ├── AndroidManifest.xml # Cấu hình ứng dụng Android (API 24–35)
    ├── build-apk.sh        # Script biên dịch & ký số file APK (SDK 35)
    ├── res/                # Icon đa mật độ & theme splash không chớp trắng
    └── src/com/duyanh/vocabspeedmatch/
        └── MainActivity.java # WebView nạp asset offline qua HTTPS + Android TextToSpeech gốc
```

## Cách bật tự đồng bộ Google Sheets (làm 1 lần duy nhất)
1. Mở Google Sheet **Kho Từ Vựng - Ghép Từ Siêu Tốc** (các cột: `English | Vietnamese | Topic | Note`).
2. Bấm **Chia sẻ (Share)** → đổi quyền truy cập chung thành **Bất kỳ ai có đường liên kết** với vai trò **Người xem** *(hoặc **Tệp → Chia sẻ → Xuất bản lên web → CSV**)*.
3. Từ đó mỗi khi bạn gõ thêm từ mới vào Sheet, chỉ cần mở web/app (hoặc bấm nút `↻` ở góc trên trái) là từ mới tự động cập nhật!

## Cài lên điện thoại
- **Android (File APK):** Tải `ghep-tu-sieu-toc-v1.0.0.apk` từ mục **Releases** (hoặc thư mục `Vocabulary/` trên Google Drive), mở file và cho phép *"Cài đặt ứng dụng không rõ nguồn gốc"* ở lần đầu. Để tự build lại APK: chạy `./android/build-apk.sh`.
- **Android / iPhone (PWA không cần cài APK):**
  - **iPhone (Safari):** Mở web → bấm **Chia sẻ (↑)** → **Thêm vào MH chính**.
  - **Android (Chrome):** Mở web → bấm **⋮** → **Cài đặt ứng dụng / Thêm vào màn hình chính**.
