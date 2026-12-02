# Kiến trúc ShieldMate

## Luồng xử lý

```
Người dùng dán chữ / link / chuỗi QR / ảnh
   │  (trình duyệt)
   ├─ ảnh ──► thu nhỏ ──► jsqr đọc mã QR
   │                  └─► tesseract.js đọc chữ (OCR, tiếng Việt, offline)
   ▼
 nội dung = chữ gõ + chữ đọc từ ảnh          ← ảnh KHÔNG được gửi đi
   │
   ├─ bản không API: src/lib/rules.js chạy ngay trên trình duyệt
   └─ bản có API:   POST /api/analyze
          Guardrail ─► Quy tắc + VietQR ─► Tra link (tùy chọn) ─► [AI, tắt mặc định] ─► Hợp nhất ─► 3 lớp
```

Chi tiết từng bước:

| Bước | File | Việc làm |
| --- | --- | --- |
| OCR + QR (trình duyệt) | `src/lib/ocr.js`, `src/lib/image.js`, `public/ocr/` | Đọc chữ và mã QR trong ảnh. Dòng đọc nhiễu (ví dụ `KRõng'BRsf`) bị bỏ. Worker, lõi WASM và dữ liệu `vie` tự lưu trữ trong `public/ocr`, tải lười khi người dùng thêm ảnh |
| Guardrail | `server/guardrail.js` | Xóa ký tự ẩn, nhận diện prompt injection (Việt + Anh), bọc nội dung trong thẻ ngẫu nhiên |
| Quy tắc | `src/lib/rules.js` | Quy tắc lừa đảo tiếng Việt, kiểm tra link giả, xử lý viết tắt, không dấu và ký tự ẩn |
| VietQR | `src/lib/qr.js` | Phân tích EMVCo TLV, CRC-16, mã ngân hàng, so với người nhận mong đợi |
| 3 lớp | `src/lib/layers.js` | Định vị câu thao túng nguyên văn (lớp 2), gắn sự thật pháp lý từ `data/verified_facts.json` (lớp 3) |
| Tra link | `server/linkReputation.js` | Google Safe Browsing v5, URLhaus. Cần khóa miễn phí; thiếu khóa thì bỏ qua, ghi "chưa tra" |
| IOC / CyberSec | `server/osint.js`, `server/cybersec.js` | Bóc tách STK/SĐT/link; quét mẫu tấn công kỹ thuật. Kết quả hiển thị ở panel phụ đang ẩn |
| AI (tùy chọn) | `server/ai.js` | Claude hoặc Gemini. **Tắt mặc định**, cần `AI_ENABLED=true` và khóa |
| Hợp nhất | `server/analyze.js` | `điểm = max(quy tắc + link, AI)`, trace có thời gian từng bước |
| Endpoint | `functions/api/analyze.js`, `server/dev-server.js` | Cloudflare Pages Function và máy chủ Node; giới hạn 20 request/phút/IP |

## Panel phụ đang ẩn

`src/extras/OsintCyberPanel.jsx`, `src/extras/EmergencyCopilot.jsx`, `server/extras/copilot.js` và `functions/api/copilot.js`. Giao diện chỉ hiện khi build với `VITE_SHOW_EXTRAS=true`. Lý do ẩn: lệch trọng tâm demo (kỹ thuật SQLi/SSRF không liên quan người dùng MoMo), phụ thuộc tra cứu mạng dễ hỏng, và copilot cần AI trả phí.

## Biến môi trường

Frontend (lúc build, không bí mật): `VITE_API_ENABLED=true` (API cùng origin), `VITE_API_BASE_URL` (API khác origin), `VITE_SHOW_EXTRAS`.

Server (đặt trong `.dev.vars` hoặc secret Cloudflare; không bao giờ trong `VITE_*`):

| Biến | Ý nghĩa |
| --- | --- |
| `GOOGLE_SAFE_BROWSING_KEY`, `URLHAUS_AUTH_KEY` | Tra link, miễn phí, tùy chọn |
| `AI_ENABLED=true` | **Công tắc AI.** Không có thì AI không bao giờ chạy dù có khóa |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `AI_PROVIDER`, `ANTHROPIC_MODEL`, `GEMINI_MODEL`, `AI_TIMEOUT_MS` | Chỉ dùng khi bật AI |
| `ENABLE_LIVE_OSINT=true` | Tra STK/SĐT trên web công khai (tắt mặc định, dễ hỏng) |

Hợp đồng API: [`API.md`](API.md). Số đo: [`EVALUATION.md`](EVALUATION.md).
