# OmniRecall

> **Một trạm điều phối cho 5 nền tảng nhắn tin — và một trí nhớ cục bộ không chịu quên những tin nhắn vừa bị rút lại.**

Mở 12 tab trình duyệt cho 3 nick Zalo, 2 Facebook Messenger, 2 Telegram, 1 WhatsApp và 1 Instagram Direct là cách nhanh nhất để đốt RAM và bỏ sót tin nhắn khách hàng. Và tệ hơn nữa: nghe tiếng *ting* báo tin mới, mở ra chỉ kịp thấy dòng chữ *"Tin nhắn đã được thu hồi"* hay *"You unsent a message"*.

**OmniRecall** gom tất cả về **một cửa sổ desktop duy nhất** (Electron + React + TypeScript + `node:sqlite`), cô lập từng tài khoản bằng session riêng, đồng thời tích hợp trực tiếp **Zalo Recall v12** (giải mã WebSocket + Redux Store + Inline Chat Overlay) cùng **DOM Unsend & Edit Guard** cho các nền tảng còn lại. Mọi dữ liệu nằm 100% trên máy bạn.

---

## Cơ chế hỗ trợ trên từng nền tảng

Mỗi nền tảng có mức độ truy cập khác nhau ở phía trình duyệt, vì vậy OmniRecall áp dụng cơ chế phù hợp và trung thực cho từng kênh:

| Nền tảng / Nguồn | URL phiên mặc định | Cô lập phiên & Proxy | Gom thông báo & Badge | Bắt thu hồi & Chỉnh sửa |
| --- | --- | --- | --- | --- |
| **Zalo Web** | `https://chat.zalo.me/` | Partition riêng + Proxy riêng | `Notification` + Title Badge | **Zalo Recall v12**: Giải mã khung WebSocket (`ZaloWireObserver`) + Redux Store (`zalo-hook.js`) + **Inline Overlay** hiện lại nội dung gốc ngay trong bong bóng chat |
| **Facebook Messenger** | `https://www.messenger.com/` *(hoặc `facebook.com/messages`)* | Partition riêng + Proxy riêng | `Notification` + Title Badge | **DOM Unsend & Edit Guard**: Theo dõi tin đang hiển thị trên DOM để giữ bản gốc khi bị gỡ hoặc sửa |
| **Telegram Web** | `https://web.telegram.org/k/` *(hoặc `/a/`)* | Partition riêng + Proxy riêng | `Notification` + Title Badge | **DOM Delete & Edit Guard**: Lưu snapshot DOM và ghi lại `editHistory` khi tin nhắn thay đổi |
| **WhatsApp Web** | `https://web.whatsapp.com/` | Partition riêng + Proxy riêng + Chrome UA sạch | `Notification` + Title Badge | **DOM Revoke Guard**: Giữ bản gốc đã quan sát trên DOM khi xuất hiện placeholder xóa/thu hồi |
| **Instagram Direct** | `https://www.instagram.com/direct/inbox/` | Partition riêng + Proxy riêng | `Notification` + Title Badge | **DOM Unsend Guard**: Giữ bản gốc đã quan sát trên DOM trước khi bị rút lại |
| **Zalo PC Bridge** | `http://127.0.0.1:9333` | Đồng bộ cục bộ từ [zalo-recall-capture](https://github.com/thanhduykx/zalo-recall-capture) | Tự động cập nhật theo `revision` | Đồng bộ trực tiếp tin thu hồi, kho tin nhắn, nhập thư mục `data/*.jsonl` và bản sao lưu `.zcap.gz` |

---

## Kiến trúc hoạt động

```mermaid
flowchart LR
  WV["WebView Cô lập (persist:omni-acct-*)"] -->|"CDP 1.3 (Runtime & Network)"| OBS["WebviewObserverManager"]
  OBS -->|"__omni binding"| PO["Platform Observer (Thông báo, Badge, DOM Guard)"]
  OBS -->|"__zcap + WebSocket"| ZW["Zalo Hook v12 & ZaloWireObserver"]
  ZPC["Zalo PC Recall (localhost:9333 / .zcap.gz)"] -->|"HTTP Bridge / Import"| BR["ZaloPcBridge"]
  PO --> DB["OmniDatabase (node:sqlite WAL)"]
  ZW --> DB
  BR --> DB
  ZW -->|"Lưu ảnh/sticker https"| MEDIA["Kho Media Cục bộ (omni-media://)"]
  DB -->|"window.__zcapSeed"| WV
  DB --> UI["React UI (Recall Center, Thông báo, Split View)"]
```

---

## Tính năng nổi bật

- **Quản lý không giới hạn tài khoản**: Tạo nhiều tài khoản trên cùng một nền tảng, phân nhóm (`Cá nhân`, `Công việc`, `CSKH`, `Bán hàng`...), cấu hình proxy riêng cho từng tài khoản và làm sạch `User-Agent` chuẩn Chrome để WhatsApp Web / Messenger hoạt động ổn định.
- **Split View & Tối ưu RAM**: Mở **song song 2 tài khoản** cạnh nhau để đối chiếu hoặc trả lời nhanh; cho tài khoản ít dùng **Ngủ đông (Hibernate)** để giải phóng tiến trình renderer; **Tắt tiếng (Mute)** từng tài khoản hoặc toàn cục.
- **Chạy nền giữ kết nối**: Các tài khoản đang hoạt động được giữ sống nền (không dùng `display: none` làm ngắt WebSocket) và thu gọn xuống **System Tray** khi đóng cửa sổ.
- **Trung tâm Thu hồi & Kho tin nhắn (`Ctrl+Shift+R`)**:
  - Đối chiếu tin thu hồi theo cả `msgId` và `cliMsgId`, không bao giờ để placeholder thu hồi ghi đè mất bản gốc.
  - Tự động lưu lịch sử các lần chỉnh sửa (`editHistory`) trước khi tin bị thu hồi hoặc sau khi sửa.
  - Tải cục bộ ảnh/sticker của Zalo về thư mục người dùng và phục vụ qua giao thức nội bộ `omni-media://`.
  - Tìm kiếm toàn văn, lọc theo nền tảng/tài khoản/trạng thái, xuất **CSV** (có chống CSV formula injection) hoặc **JSON**.
- **Hộp thông báo hợp nhất**: Gom thông báo từ tất cả tài khoản vào một ngăn kéo; bấm vào thông báo để nhảy thẳng tới đúng tài khoản đó.

---

## Phím tắt nhanh

| Phím tắt | Chức năng |
| --- | --- |
| `Ctrl+K` | Mở **Command Palette** để tìm và chuyển nhanh tài khoản |
| `Ctrl+1` .. `Ctrl+9` | Chuyển nhanh tới tài khoản thứ 1 đến 9 trong danh sách |
| `Ctrl+Shift+R` | Mở / đóng **Trung tâm Zalo Recall & Kho tin nhắn** |
| `Ctrl+N` | Mở hộp thoại **Thêm tài khoản mới** |

---

## Cài đặt & Chạy (Không cần `node-gyp` / C++ Build Tools)

OmniRecall chạy trên **Electron 36+** tích hợp sẵn **Node.js 22+ `node:sqlite`** (`DatabaseSync`), nên không cần biên dịch `better-sqlite3` hay cài đặt bộ công cụ C++.

Yêu cầu: **Node.js 22+** và **npm**.

```powershell
git clone https://github.com/thanhduykx/omni-recall.git
cd omni-recall
npm install
```

Chạy chế độ phát triển (Vite HMR + Electron):

```powershell
npm run dev
```

Build bản production và khởi chạy:

```powershell
npm start
```

---

## Kiểm thử & Kiểm tra trước khi phát hành

```powershell
npm run typecheck
npm run build
npm test
npm run audit:public
npm run audit:history
```

---

## Phạm vi, Giới hạn & Quyền riêng tư

- **100% Local-first**: Toàn bộ cơ sở dữ liệu (`omni-recall.sqlite`), tệp media đã tải và cookie phiên đăng nhập chỉ được lưu cục bộ trong thư mục dữ liệu ứng dụng của hệ điều hành (ví dụ `%APPDATA%\omni-recall` trên Windows). Ứng dụng không gửi dữ liệu trò chuyện lên bất kỳ máy chủ bên thứ ba nào.
- **Bảo mật kho cục bộ**: Kho SQLite cục bộ không được ứng dụng tự mã hóa toàn bộ trên đĩa; không chia sẻ thư mục dữ liệu ứng dụng hoặc tệp xuất chứa nội dung cá nhân lên nơi công cộng.
- **Giới hạn kỹ thuật thực tế**:
  - Không thể khôi phục tin nhắn đã bị thu hồi từ trước khi tài khoản được mở và theo dõi trong OmniRecall (trừ khi nhập từ kho [Zalo Recall](https://github.com/thanhduykx/zalo-recall-capture) hoặc bản sao lưu `.zcap.gz`).
  - Với Messenger, Telegram, WhatsApp và Instagram (dùng DOM Guard), tin nhắn cần từng xuất hiện trên giao diện hội thoại đang mở trước khi người gửi thu hồi/chỉnh sửa.

---

## Tác giả & Giấy phép

Tác giả: **Dương Thành Thanh Duy · [thanhduykx](https://github.com/thanhduykx)**

Phát hành theo giấy phép [MIT](LICENSE). Dự án độc lập phục vụ mục đích quản lý cá nhân/nội bộ, không thuộc và không được tài trợ bởi Zalo, Meta hay Telegram.


<!-- thanhduykx-authorship -->
## Authorship & Copyright

**Thanh Duy-Steve Author** · [@thanhduykx](https://github.com/thanhduykx)

Attribution and copyright information for original contributions is available in [AUTHORSHIP.md](AUTHORSHIP.md).
