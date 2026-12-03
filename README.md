# MoMo ShieldMate — Lá chắn AI Chống Lừa Đảo & An Ninh Mạng

**MoMo ShieldMate** là ứng dụng web trực tuyến giúp **người dùng cá nhân, tiểu thương và đội ngũ vận hành/kỹ thuật** kiểm tra tức thì **tin nhắn, đường link, mã QR thanh toán (VietQR), ảnh chụp màn hình/biên lai, số tài khoản/SĐT và nhật ký/mã nguồn kỹ thuật** để nhận diện, ngăn chặn và phản ứng trước các mối đe dọa **lừa đảo trực tuyến** và **an ninh mạng** trước khi mất tiền hay rò rỉ dữ liệu.

> Dự án độc lập của nhóm sinh viên tham dự **MoMo TechDay / MoMo Tech Contest 2026**. Không phải dịch vụ chính thức của MoMo và chưa tích hợp với hệ thống lõi của MoMo.

- **Link dùng thử trực tuyến (không cần đăng nhập):** https://momo-shieldmate.pages.dev
- **Chủ đề dự thi (MoMo TechDay 2026):**
  1. **Chống lừa đảo:** Phát hiện kịch bản thao túng tâm lý, giả danh cơ quan công quyền, bẫy chuyển tiền/OTP, QR dán đè (VietQR overlay), biên lai giả, tên miền giả mạo thương hiệu và **đối chiếu tin tức thời gian thực trên các cổng `.gov.vn` & báo chí chính thống** để tránh báo nhầm thông báo thật.
  2. **An ninh mạng:** Phát hiện lỗ hổng bảo mật web/API/mã nguồn (SQLi, XSS, Command Injection, SSRF, LFI, JWT `alg:none`, rò rỉ khóa bí mật, cấu hình TLS/CORS nguy hiểm), cảnh báo bất thường & truy vết xâm nhập trên log máy chủ (Brute-Force, scanner dò quét), giải mã Base64 ẩn/ClickFix PowerShell, phòng thủ Prompt Injection và sinh hướng dẫn ngăn chặn/khắc phục tức thì.
- **Đối tượng người dùng:** Người dùng ví điện tử/ngân hàng (đặc biệt người lớn tuổi, sinh viên), chủ cửa hàng dùng mã VietQR, và kỹ sư vận hành/SOC cần kiểm tra nhanh log hoặc đoạn mã nghi vấn.

---

## Điểm nổi bật kiến trúc

- **Vận hành đầy đủ ở chi phí 0 đồng API mặc định + Suy luận AI đa phương thức tùy chọn:**
  - OCR tiếng Việt (`tesseract.js` WebAssembly tự lưu trữ) và giải mã mã QR (`jsqr`) chạy trực tiếp trên trình duyệt — **ảnh gốc không rời khỏi máy người dùng**.
  - Backend đa tầng (Node.js / Cloudflare Pages Functions): Guardrail chống Prompt Injection → Bộ quy tắc lừa đảo VN + VietQR EMVCo/CRC-16 → Offline Threat Intel (Levenshtein typosquatting & Living-off-Trusted-Sites) → Adaptive Threat Memory (đối sánh ngữ nghĩa ẩn danh 0% PII) → Receipt Forensics → CyberSec/SOC Inspector (OWASP Top 10 + CSCV 2026 + Remediation) → **Đối chiếu báo chí & cổng `.gov.vn` đa nguồn miễn phí** (Google News VN, `site:gov.vn`, Bing News VN) → Hợp nhất với AI suy luận nguyên lý gốc (Gemini / Claude, bật bằng `AI_ENABLED=true`).
- **Kết quả 3 lớp minh bạch & ưu tiên hành động ngay:**
  1. **Lớp 1:** Điểm rủi ro (`0–100`), việc cần làm ngay, nút đọc to cảnh báo, gọi/nhắn người thân và soạn đơn trình báo `.txt`.
  2. **Lớp 2:** Bôi sáng **đúng nguyên văn** từng câu thao túng (loại bỏ mọi trích dẫn bịa đặt), thẻ đối chiếu báo chí `.gov.vn`, mẫu thủ đoạn tương đồng và hướng dẫn vá lỗ hổng an ninh mạng.
  3. **Lớp 3:** Sự thật pháp lý có nguồn xác minh (`data/verified_facts.json`), chuỗi kịch bản (`Đã xuất hiện` → `Bẫy tiếp theo`) và câu hỏi kiểm chứng đối phương.
- **Bất biến an toàn (Fail-Closed):** Không bao giờ kết luận "an toàn" khi thiếu cơ sở (`unknown`); AI chỉ nâng rủi ro và không bao giờ hạ các kiểm tra cứng đã khớp; có hiệu chuẩn chống báo nhầm dựa trên tin tức `.gov.vn` cho thông báo hành chính thật.

---

## Cách chạy cục bộ

Yêu cầu: **Node.js 18+**.

```bash
npm install
npm test             # Chạy bộ test tự động (116+ tests, không gọi mạng thật)
npm run eval         # Đo Recall / Precision / Báo nhầm trên eval/dev.json và eval/test.json
npm run dev          # Chạy frontend trực tiếp trên trình duyệt (chế độ quy tắc cục bộ)
```

Chạy đầy đủ cả Frontend + Backend API (giống bản Cloudflare Pages):

```bash
npm run build:cf
npm run api                  # Chạy API Node tại http://localhost:8787 (tự đọc .dev.vars nếu có)
npx vite preview --port 4173 # Mở web tại http://localhost:4173
```

*(Tùy chọn bật suy luận AI trên máy chủ: sao chép `.env.example` sang `.dev.vars`, đặt `AI_ENABLED=true` và điền `GEMINI_API_KEY` hoặc `ANTHROPIC_API_KEY`. Không bao giờ commit `.dev.vars` hay `.env`.)*

Deploy lên Cloudflare Pages:

```bash
npm run deploy
```

---

## Công nghệ sử dụng

- **Frontend:** React 18, Vite 6, Lucide Icons, CSS thuần responsive (không framework CSS nặng).
- **Xử lý trên trình duyệt (Client-side, Offline):** `tesseract.js` (WASM + dữ liệu `vie.traineddata.gz` tự host trong `public/ocr/`), `jsqr` (giải mã VietQR), Web Speech API (đọc cảnh báo tiếng Việt), Web Share API.
- **Backend & Edge Runtime:** Pure ESM JavaScript chạy đồng nhất trên **Cloudflare Pages Functions** (`functions/api/`) và **Node.js HTTP Server** (`server/dev-server.js`).
- **Tích hợp AI & Nguồn đối chiếu:** Gemini API / Anthropic Claude API (suy luận nguyên lý gốc có JSON Schema ràng buộc), Google News VN & Bing News VN RSS (đối chiếu cổng `.gov.vn` & báo chí chính thống), Google Safe Browsing / URLhaus (tùy chọn).

---

## Khai báo Tài sản có sẵn, Thư viện mã nguồn mở & Công cụ AI đã dùng

Theo yêu cầu minh bạch của Ban tổ chức **MoMo TechDay 2026**, đội thi khai báo đầy đủ các thành phần bên thứ ba được sử dụng trong dự án:

### 1. Thư viện mã nguồn mở (Open-Source Libraries)
| Thư viện | Phiên bản | Giấy phép | Mục đích sử dụng |
| --- | --- | --- | --- |
| `react`, `react-dom` | `^18.3.1` | MIT | Xây dựng giao diện người dùng |
| `vite`, `@vitejs/plugin-react` | `^6.0.5` / `^4.3.4` | MIT | Công cụ đóng gói & phát triển frontend |
| `lucide-react` | `^0.468.0` | ISC | Bộ biểu tượng giao diện |
| `tesseract.js` + `vie.traineddata.gz` | `^7.0.0` | Apache-2.0 | Đọc chữ tiếng Việt (OCR) trực tiếp trên trình duyệt |
| `jsqr` | `^1.4.0` | Apache-2.0 | Giải mã mã QR thanh toán VietQR trên trình duyệt |
| `@anthropic-ai/sdk` | `^1.15.0` | MIT | SDK tùy chọn gọi mô hình Claude (khi bật `AI_ENABLED=true`) |

### 2. Tài sản & Nguồn dữ liệu công khai (Pre-existing Assets & Public Feeds)
- Dữ liệu huấn luyện OCR tiếng Việt nguồn mở `tesseract-ocr/tessdata_fast` (`vie.traineddata.gz`, Apache-2.0) lưu cục bộ tại `public/ocr/`.
- Danh mục sự thật pháp lý & khuyến cáo phòng chống lừa đảo tổng hợp từ các nguồn chính thống của Bộ Công an (`bocongan.gov.vn`), Cổng Thông tin Điện tử Chính phủ (`chinhphu.vn`), Cục An toàn Thông tin / Tín Nhiệm Mạng (`tinnhiemmang.vn`) lưu tại `data/verified_facts.json` và `src/data/sources.js`.
- Nguồn tin tức công khai qua RSS: Cổng TTĐT `.gov.vn` (qua Google News VN RSS) và Bing News VN RSS cho tính năng đối chiếu báo chí thời gian thực.
- Ảnh minh họa mẫu tổng hợp (`public/demo/fake-bill.png`) do nhóm tự tạo, không chứa thông tin cá nhân thật.

### 3. Công cụ AI đã sử dụng (AI Tools)
- **Trong sản phẩm (Runtime AI — tùy chọn qua `AI_ENABLED=true`):** Google Gemini (`gemini-flash-latest` / `gemini-flash-lite-latest`) và Anthropic Claude dùng cho suy luận đa phương thức (hình ảnh, ngôn ngữ lừa đảo biến thể mới, phân tích lỗ hổng mã nguồn & truy vết log an ninh mạng).
- **Trong quá trình phát triển:** Sử dụng các trợ lý lập trình AI (Antigravity / Gemini / Claude) để hỗ trợ thiết kế kiến trúc, rà soát bảo mật, viết bộ kiểm thử tự động (`tests/`) và tối ưu giao diện; toàn bộ mã nguồn, bộ test và dữ liệu đánh giá đều được nhóm kiểm chứng trực tiếp.

---

## Cấu trúc dự án

| Thư mục | Nội dung |
| --- | --- |
| `src/` | Frontend React + Vite (`App.jsx`, `components/`, `lib/rules.js`, `qr.js`, `ocr.js`, `layers.js`, `api.js`) |
| `server/` | Pipeline phân tích (`analyze.js`, `guardrail.js`, `ai.js`, `cybersec.js`, `newsVerifier.js`, `threatIntel.js`, `threatMemory.js`, `receiptValidator.js`, `caseSynthesizer.js`, `osint.js`, `linkReputation.js`) |
| `functions/api/` | Cloudflare Pages Functions (`analyze.js`, `copilot.js`) |
| `data/` | `verified_facts.json` (sự thật pháp lý có nguồn), `threat_memory.json` (mẫu thủ đoạn ẩn danh 0% PII) |
| `eval/` | Bộ đo Precision/Recall (`dev.json`, `test.json`, `run.js`) |
| `tests/` | Bộ kiểm thử tự động `node --test` (116+ tests, 0 gọi mạng thật) |
| `docs/` | Tài liệu chi tiết (`ARCHITECTURE.md`, `API.md`, `EVALUATION.md`, `DEMO.md`) |

---

## Hạn chế (trình bày trung thực)

- Các chỉ số Recall/Precision trên `eval/dev.json` (20/20 Recall, 0% báo nhầm) và `eval/test.json` (17/20 Recall, 0% báo nhầm) đo trên tập dữ liệu tổng hợp nội bộ của nhóm; thực tế ngoài đời cần kết hợp cả đối chiếu báo chí và xác minh trực tiếp.
- OCR tiếng Việt trên ảnh mờ hoặc độ phân giải thấp có thể sai ký tự; các dòng nhiễu sẽ bị lọc bỏ thay vì suy đoán.
- ShieldMate là công cụ hỗ trợ cảnh báo và phản ứng sớm, không thay thế kiểm tra số dư trực tiếp trên ứng dụng ngân hàng/ví chính thức hay hệ thống SIEM/WAF doanh nghiệp.
