# 胡桃 · Hồ Đào Chess

Userscript hỗ trợ chơi cờ vua với **bot trên chess.com** (trang `chess.com/play/computer`), chạy bằng engine Stockfish ngay trong trình duyệt. Có 3 chế độ: tự đánh, bấm mới đánh, và chế độ học có giải thích nước đi.

- Phiên bản hiện tại: **7.3**
- Chỉ hoạt động trên: `https://www.chess.com/*`.

---

## 1. Cài đặt

### Bước 1 – Cài trình quản lý userscript

| Thiết bị | Trình duyệt | Tiện ích |
|---|---|---|
| Máy tính | Chrome, Edge, Firefox, Brave | [Tampermonkey](https://www.tampermonkey.net/) hoặc Violentmonkey |
| Android | Firefox cho Android hoặc Kiwi Browser | Tampermonkey |
| iPhone | Safari | Userscripts hoặc Tampermonkey (App Store) |

> Chrome mới có thể yêu cầu bật **Developer mode** trong `chrome://extensions` thì Tampermonkey mới chạy được script. Nếu script không chạy, hãy kiểm tra mục này trước.

### Bước 2 – Cài script

**Cách A – Cài bằng link (khuyên dùng, có tự cập nhật):**

Mở link sau, Tampermonkey sẽ hiện trang cài đặt, bấm **Install / Cài đặt**:

```
https://raw.githubusercontent.com/nguyenlongco102-design/hu-tao-chess/main/ho-dao-chess.user.js
```

**Cách B – Cài thủ công:**

1. Mở Tampermonkey → **Create a new script** (Tạo script mới).
2. Xoá hết nội dung mẫu, dán toàn bộ nội dung file `ho-dao-chess.user.js` vào.
3. Lưu (`Ctrl + S`).

### Bước 3 – Cho phép tải engine

Lần đầu chạy, Tampermonkey có thể hỏi quyền kết nối tới `cdnjs.cloudflare.com`, `cdn.jsdelivr.net` hoặc GitHub (để tải Stockfish). Chọn **Allow / Always allow** (luôn cho phép). Nếu từ chối thì engine không tải được và bot không đi được.

---

## 2. Bắt đầu nhanh

1. Vào `https://www.chess.com/`,  và bắt đầu  ván.
2. Bạn sẽ thấy **bông hoa Hồ Đào** (nút tròn nổi) ở góc màn hình. Có thể kéo để di chuyển.
3. Chạm vào bông hoa để mở **menu**.
4. Chọn chế độ ở nút **Chế độ**:
   - **Tự đi**: bot tự tính và tự đi khi đến lượt bạn.
   - **Bấm mới đi**: bot chỉ đi khi bạn ra lệnh.
   - **Gợi ý & Học**: chỉ vẽ mũi tên và giải thích, bạn tự đi.
5. Đóng menu bằng nút ✕ hoặc phím `X`.

Ánh sáng quanh bông hoa cho biết bot đang làm gì (rảnh, đang nghĩ, đang đi, lỗi). Khi có cảnh báo hoặc lỗi sẽ hiện dấu chấm than ở góc.

---

## 3. Tính năng

### Ba chế độ chơi

| Chế độ | Hành vi |
|---|---|
| **Tự đi** | Tới lượt bạn là bot tự tính và tự đi quân. |
| **Bấm mới đi** | Bot chỉ đi khi bạn bấm **Đi 1 nước ngay**, **🔔 Đến lượt mình – đi ngay**, hoặc phím `Space`. |
| **Gợi ý & Học** | Không tự đi. Hiện nước tốt nhất, biến tiếp diễn, nước đe doạ của đối thủ, kèm hộp giải thích lý do (ăn quân, phong cấp, nhập thành, đẩy tốt thông...). |

### Engine Stockfish

- **Stockfish 10**: nhẹ, ổn định (Elo 800–2800).
- **Stockfish 16 NNUE**: mạnh (Elo 1320–3190). Mặc định.
- **Stockfish 19 lite**: bản mới (Elo 1320–3190).
- **⚡ Cực hạn**: tải bản Stockfish mới nhất (bản đầy đủ) về, lưu trong IndexedDB của trình duyệt. Có hỏi xác nhận trước khi tải và có nút xoá để quay lại bản cài sẵn.
- Nếu một engine tải lỗi, script tự lùi về engine nhẹ hơn.

### Chỉnh sức mạnh và tốc độ

- Thanh trượt **Elo của bot** (800–3190), **Thời gian tính** (ms), **Độ sâu** (0 = theo thời gian), **Thời gian dò đe doạ**.
- Nút cài sẵn: **Cờ siêu chớp**, **Cờ chớp**, **Không giới hạn**.
- **Chơi thông minh**: Elo bot tự chỉnh theo đối thủ. Khởi điểm bằng Elo đối thủ + 100, tự tăng nếu đối thủ đánh hay lên. Bấm Elo đối thủ để giảm Elo bot 50, bấm Elo bot để tăng 50.
- **Bỏ dò đe doạ khi nghĩ lâu**: tiết kiệm thời gian khi bot đã nghĩ quá một ngưỡng bạn đặt.

### Mũi tên và đánh giá trên bàn cờ

- 🟩 nước tốt nhất
- 🟦 lợi ích / biến tiếp diễn
- 🟥 nước mạnh / đe doạ của đối thủ
- 🟪 nước đi dự tính
- Hiện nước bot đang nghĩ và thanh đánh giá thế cờ. Từng loại có thể bật/tắt riêng.
- Đe doạ chỉ hiện khi địch lợi từ 1.2 điểm trở lên, có chiếu hết, hoặc ăn quân lớn.

### Phong cấp

- **Tự động phong Hậu** (bật mặc định): khi tốt tới cuối bàn cờ, bot tự chọn Hậu, không hỏi.
- Khi hai nước tốt nhất ngang điểm và có một nước phong cấp, nếu bạn **tắt** tự động phong Hậu thì sẽ hiện hộp "Hai nước ngang nhau – chọn 1 nước" để bạn chọn. Nếu **bật**, bot bỏ qua hộp này và đi thẳng nước phong Hậu.

### Tự động hoá

- **Tự chơi lại với bot**: hết ván tự bấm chơi lại hoặc ván mới (chỉ trên trang `/play/computer`).
- **Độ trễ tự đi** (tối thiểu / tối đa, ms): bot chờ ngẫu nhiên trong khoảng này rồi mới đi.
- **Click tự nhiên**: lệch toạ độ nhẹ và trễ ngẫu nhiên.
- **Tự bấm các nút đã chọn**: dùng **Dò nút** để liệt kê các nút đang hiện trên trang, chọn nút cần tự bấm. Có cơ chế chống bấm lặp (một nút bị bấm quá 5 lần trong 60 giây thì nghỉ 60 giây) và không bấm khi bạn vừa thao tác.

### Lịch sử và công cụ

- **📜 Lịch sử ván đấu**: xem lại ván đã chơi, duyệt từng nước, có hiệu ứng di chuyển quân.
- **Sao chép FEN** và **Sao chép nước đi**.
- **Xuất / Nhập JSON** để sao lưu và chuyển cài đặt sang thiết bị khác.
- **Khôi phục cỡ & vị trí UI** nếu menu hoặc bông hoa bị kéo ra ngoài màn hình.

### Giao diện

- Ảnh nền tuỳ chọn (dán link ảnh jpg/png/webp) và chỉnh độ tối.
- Hiệu ứng giao diện, hiệu ứng di chuyển quân (tắt, nhanh, vừa, chậm), âm thanh thông báo.
- **Ẩn nhanh gợi ý**: nhấn `H` hoặc giữ bông hoa 0,5 giây.

### Cập nhật

Script tự kiểm tra bản mới (có thể tắt ở mục **Tự kiểm tra cập nhật**) và hỏi trước khi cập nhật.

---

## 4. Phím tắt

Bật hoặc tắt bằng công tắc **Phím tắt nhanh** trong menu.

| Phím | Tác dụng |
|---|---|
| `Space` | Đi 1 nước (ở chế độ **Bấm mới đi**) |
| `P` | Tạm dừng / tiếp tục bot |
| `M` | Đổi chế độ |
| `H` | Ẩn / hiện gợi ý |
| `X` | Đóng menu |

Phím tắt không hoạt động khi bạn đang gõ trong ô nhập hoặc đang xem lại ván.

---

## 5. Cấu trúc menu

| Mục | Nội dung |
|---|---|
| Nút trên cùng | Tạm dừng, Chế độ, Đi 1 nước ngay, Đến lượt mình – đi ngay, Ẩn nhanh gợi ý, Lịch sử ván đấu |
| ⚔ Engine | Chọn engine, Cực hạn, preset, Elo, chơi thông minh, thời gian tính, độ sâu, dò đe doạ |
| 🎨 Hiển thị & Âm thanh | Bật/tắt mũi tên, đánh giá, âm thanh, ảnh nền |
| ✨ Menu, Phím tắt & hiệu ứng | Hiệu ứng, phím tắt, khôi phục UI |
| 🔁 Tự động | Tự chơi lại, tự phong Hậu, độ trễ, click tự nhiên, tự bấm nút, dò nút |
| 📋 Công cụ & Sao lưu | Sao chép FEN / nước đi, xuất / nhập JSON |

---

## 6. Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Không thấy bông hoa | Kiểm tra Tampermonkey đã bật, script đã bật, và bạn đang ở đúng trang `chess.com`. Tải lại trang. Trên Chrome, bật Developer mode. |
| Bot không đi, báo lỗi engine | Cho phép kết nối khi Tampermonkey hỏi, hoặc đổi sang **Stockfish 10**. Kiểm tra mạng có chặn `cdnjs`, `jsdelivr`, `github.com` không. |
| Bot đi chậm | Giảm **Thời gian tính**, dùng preset **Cờ chớp** hoặc **Cờ siêu chớp**, hoặc chọn engine nhẹ hơn. |
| Bot không nhận ra đến lượt | Bấm **🔔 Đến lượt mình – đi ngay**. |
| Bông hoa hoặc menu mất khỏi màn hình | Menu → **Khôi phục cỡ & vị trí UI**. |
| Muốn xoá toàn bộ cài đặt | Dùng **Xuất JSON** để sao lưu trước, sau đó xoá dữ liệu trang `chess.com` hoặc ghi đè bằng **Nhập JSON**. |

---

## 7. Cấu hình lưu ở đâu

Cài đặt được lưu trong `localStorage` của trình duyệt (khoá `hts_cfg_v5`). Engine "Cực hạn" lưu trong IndexedDB (`hts_engine`). Không có dữ liệu nào được gửi tới máy chủ của tác giả.

---

## 8. Tuyên bố miễn trừ trách nhiệm

Sản phẩm được tạo ra và chia sẻ hoàn toàn vì mục đích học tập, nghiên cứu và giải trí cá nhân. Tác giả không khuyến khích, không ủng hộ và không chịu bất kỳ trách nhiệm pháp lý hay thiệt hại nào phát sinh từ việc người dùng sử dụng bản mod này cho các mục đích vi phạm pháp luật, gian lận, phá hoại hoặc vi phạm điều khoản dịch vụ của bên thứ ba. Mọi hành vi tải xuống và sử dụng đều do người dùng tự nguyện thực hiện và tự chịu hoàn toàn trách nhiệm.

Script chỉ được cấu hình để chạy trên trang chơi với bot (`/play/computer`). Không dùng để hỗ trợ khi đấu với người thật.

---

## 9. Liên hệ

- TikTok: @nguyenlongco102
- Donate: ZaloPay 0393671885
