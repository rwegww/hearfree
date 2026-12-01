# HearFree — Ở đây không có quảng cáo (Web Nghe Nhạc Nền iPhone)

**HearFree** giúp bạn phát nhạc trực tiếp từ thư mục trên máy tính Windows (hoặc server cá nhân) tới iPhone qua Wi-Fi hoặc Internet, hỗ trợ cài ra màn hình chính (PWA) và chạy nền liên tục khi khóa màn hình iPhone — hoàn toàn **không có quảng cáo**.

## 1. Khởi động server trên máy tính
- Cách nhanh nhất: Nhấp đúp file **`start-server.bat`**.
- Hoặc chạy trong terminal tại thư mục dự án:
  ```bash
  npm start
  ```
- Mặc định server chạy ở cổng `3000` (có thể đổi bằng biến môi trường `PORT=8080 npm start`).
- Lần đầu khởi động, hệ thống tự tạo thư mục `music/` kèm 2 bản demo ngắn để bạn test ngay.

## 2. Thêm nhạc của bạn
- **Cách 1:** Chép file `.mp3`, `.m4a`, `.aac`, `.flac`, `.wav`, `.ogg`, `.opus` vào thư mục `d:\CODE\playms\music`.
- **Cách 2:** Trong giao diện web → vào tab **Kết nối** → mục **4. Thư mục nhạc trên máy tính** → dán đường dẫn thư mục nhạc có sẵn (ví dụ `D:\Nhac`) và bấm **Thêm**.
- **Cách 3:** Trong tab **Kết nối** → chọn file tải trực tiếp từ iPhone hoặc máy tính lên server.
- **Cách 4 (Tải nhạc Online):** Vào tab **Tải nhạc** trên giao diện web → tìm bài hát trên **YouTube / SoundCloud** hoặc dán link (**YouTube / SoundCloud / Bandcamp**) → bấm **Tải về**. Server sử dụng `yt-dlp` (tự tải vào thư mục `bin/` lần đầu) kết hợp `ffmpeg-static` để tách âm thanh chuẩn `.m4a` kèm ảnh bìa & tên bài/ca sĩ lưu thẳng vào thư viện.

## 3. Mở trên iPhone & Cài ra màn hình chính (PWA)
1. Đảm bảo iPhone và máy tính dùng **cùng mạng Wi-Fi**.
2. Xem địa chỉ `http://192.168.x.x:3000/hearfree` hiển thị ở cửa sổ terminal khi chạy server (hoặc quét mã QR trong tab **Kết nối**).
3. Mở địa chỉ đó bằng trình duyệt **Safari** trên iPhone.
4. Bấm nút **Chia sẻ (Share)** ở thanh dưới cùng → chọn **Thêm vào MH chính (Add to Home Screen)** → **Thêm**.
5. Mở biểu tượng **HearFree** ngoài màn hình chính để nghe nhạc nền khi tắt màn hình hoặc chuyển sang app khác.

## 4. Chạy 24/7 trên Cloud (Vercel + GitHub — Không cần bật máy tính)
- Web đã sẵn sàng chạy trên **Vercel** với cấu hình [vercel.json](file:///d:/CODE/playms/vercel.json) và [api/index.js](file:///d:/CODE/playms/api/index.js).
- Khi bạn tắt máy tính, bạn vẫn mở link Vercel `/hearfree` trên iPhone để nghe nhạc online 24/7, dùng tìm kiếm nhạc, Auto-Radio cùng loại và Playlist cá nhân.
- Bất cứ lúc nào muốn đưa kho nhạc `.m4a`/`.mp3` có sẵn từ máy tính lên Cloud để nghe 24/7, chỉ cần nhấp đúp **[sync-cloud.bat](file:///d:/CODE/playms/sync-cloud.bat)** (hoặc chạy `npm run sync-cloud`).

## 5. Nghe qua 4G/5G khi chạy server từ máy tính cá nhân
Do chính sách bảo mật của iOS Safari (`SecureContext`), tính năng ảnh bìa album + nút Next/Prev đầy đủ của `MediaSession` trên màn hình khóa hoạt động trọn vẹn nhất khi truy cập qua **HTTPS**.

Bạn có thể tạo đường hầm HTTPS miễn phí chỉ bằng 1 lệnh với [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/):
```bash
cloudflared tunnel --url http://localhost:3000
```
Lệnh sẽ cấp cho bạn một đường dẫn `https://....trycloudflare.com` để nghe nhạc từ mọi nơi qua 4G/5G. Nếu mở ra Internet, hãy đặt thêm **Mã PIN** trong tab **Kết nối** để bảo vệ thư viện của bạn.

