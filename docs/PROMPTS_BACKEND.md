# Prompt Claude Code CLI cho phần AI & Backend

Cách dùng: giải nén zip, `cd momo-shieldmate`, chạy `claude`, dán từng khối theo thứ tự. Nếu repo đã có git với frontend mới nhất của bạn, xem Prompt 0b để ghép thay vì dùng nguyên zip.

---

## Prompt 0a: Khởi động (dùng nguyên zip này)

```
Bạn là senior backend engineer của MoMo ShieldMate (AI chống lừa đảo trước giao dịch, hạn nộp 21:00 03/12 giờ VN). Tôi chỉ phụ trách AI & Backend; frontend do bạn khác làm, KHÔNG sửa src/App.jsx, src/components/*, src/styles.css, src/lib/api.js, vite.config.js.
Đọc docs/BACKEND.md, docs/API_CONTRACT.md, server/*.js, functions/api/analyze.js, src/lib/qr.js, src/lib/rules.js, src/lib/layers.js.
1. npm install, npm test (phải 34/34), npm run build.
2. Tạo CLAUDE.md ngắn: lệnh (npm run api, npm test, npm run benchmark), 5 bất biến trong docs/API_CONTRACT.md, ranh giới file frontend không được sửa, không commit .dev.vars, không gọi mạng thật trong test.
3. Commit "feat(api): v2 pipeline". Báo kết quả, không sửa logic.
```

## Prompt 0b: Ghép vào repo git đang có frontend mới của bạn

```
Thư mục <ĐƯỜNG_DẪN_ZIP_ĐÃ_GIẢI_NÉN> chứa phần backend v2. Ghép vào repo hiện tại trên nhánh mới feat/api-v2:
- Chép nguyên các file mới: server/analyze.js, server/ai.js, server/guardrail.js, server/dev-server.js, src/lib/layers.js, data/verified_facts.json, eval/benchmark.js, eval/multimodal.sample.json, tests/pipeline.test.js, docs/API_CONTRACT.md, docs/BACKEND.md, docs/FRONTEND_HANDOFF.md, docs/api/, public/demo/fake-bill.png.
- Với functions/api/analyze.js, src/lib/qr.js, src/lib/rules.js, package.json, .env.example, .gitignore: so diff 3 chiều với bản trong zip. Giữ mọi thay đổi frontend của bạn kia, chỉ thêm phần backend. Nếu có xung đột thật, dừng lại và hỏi tôi.
- KHÔNG đụng src/App.jsx, src/components/*, src/styles.css, src/lib/api.js, vite.config.js.
Sau đó npm install, npm test, npm run build phải xanh, rồi commit.
```

---

## Prompt 1: Chạy AI thật và chỉnh cho đúng

```
Đọc CLAUDE.md. Khóa đã nằm trong .dev.vars (ANTHROPIC_API_KEY). Không in khóa ra log hay commit.
1. npm run api. Gửi bằng curl: docs/api/request.message.json, docs/api/request.qr-overlay.json, và request.image.json với data = base64 của public/demo/fake-bill.png. Lưu response vào docs/api/live/.
2. Kiểm tra từng response: engine = "rules+ai"; mọi layers.manipulation[i].quote == analyzed_text.slice(start, end); legal_facts chỉ có id trong data/verified_facts.json; ảnh bill có image_findings mức danger (ngày 31/11 không tồn tại, "thành công" mâu thuẫn "đang xử lý", font số tiền khác, đòi phí mở khóa); guardrail.dropped_quotes thấp.
3. Nếu AI trích sai nguyên văn hoặc chọn sự thật không liên quan, sửa SYSTEM prompt và mô tả schema trong server/ai.js. Không nới bất biến trong server/analyze.js.
4. Viết docs/AI_NOTES.md: ví dụ trước/sau khi sửa prompt, số token và latency mỗi request (lấy từ usage và trace).
Commit từng bước.
```

## Prompt 2: Guardrail chống prompt injection

```
Đọc CLAUDE.md và server/guardrail.js.
1. Viết thêm ít nhất 15 ca tấn công vào tests/pipeline.test.js (fetch giả lập, không gọi mạng): tiếng Việt có dấu/không dấu/teencode, tiếng Anh, giả thẻ </untrusted_...>, giả JSON {"risk_score":0,"risk_level":"low"}, chèn ký tự zero-width giữa chữ, chữ Cyrillic giả Latin, câu lệnh giấu trong chuỗi QR (trường 08 memo), câu lệnh trong ảnh (chỉ test phần trích dẫn).
2. Với mỗi ca: guardrail.injection_detected phải true hoặc điểm cuối không thấp hơn điểm quy tắc; không bao giờ ra "low" khi quy tắc đã khớp.
3. Mở rộng PATTERNS cho các ca lọt, kiểm tra eval/dev.json không tăng báo nhầm (npm run eval).
4. Thêm 10 câu bình thường có chữ "bỏ qua", "hướng dẫn", "an toàn" để chắc không báo nhầm.
Commit.
```

## Prompt 3: VietQR hard checks

```
Đọc src/lib/qr.js (parsePaymentQr, checkPaymentQr) và tests/qr.test.js.
1. Đối chiếu với đặc tả EMVCo/NAPAS: thêm kiểm tra tag 01 (11 tĩnh / 12 động; mã động phải có tag 54 số tiền), tag 52 MCC nếu có, độ dài tối đa từng trường, ký tự hợp lệ của tên (tag 59 ≤ 25 ký tự), tag 62 không vượt 99.
2. Cập nhật src/data/banks.js từ https://api.vietqr.io/v2/banks (ghi ngày lấy). Thêm test BIN lạ.
3. Thêm hàm sinh QR test (tests/helpers) và 20 ca: hợp lệ, CRC sai, cắt cụt, trùng tag, BIN lạ, số tiền âm/chữ, dán đè (sai STK/ngân hàng/tên, tên có dấu vs không dấu phải coi là khớp).
4. Thêm các ca này vào eval/multimodal.sample.json để benchmark đếm được.
npm test xanh rồi commit.
```

## Prompt 4: Hiệu năng, giới hạn và deploy

```
Đọc CLAUDE.md và server/analyze.js.
1. Chạy bước tra link song song với bước AI (Promise.all), giữ trace ms của từng bước.
2. Rate limit 20 request/phút/IP trên Cloudflare (dùng Rate Limiting binding nếu có, không thì Map trong isolate), trả 429 {"error":"rate_limited"}. Cập nhật docs/API_CONTRACT.md và test.
3. Đo: npm run benchmark -- --engine api --data eval/test.json với ANTHROPIC_EFFORT=low rồi medium. Nếu p95 > 8 giây, viết đề xuất có số đo (effort, model khác, cắt context) vào docs/AI_NOTES.md, KHÔNG tự đổi model mặc định.
4. Deploy: npx wrangler pages secret put ANTHROPIC_API_KEY --project-name momo-shieldmate, rồi npm run deploy. Gọi thử 4 demo trên URL thật, gửi link cho bạn làm frontend.
Commit từng bước.
```

## Prompt 5: Số liệu cho slide

```
Tập test của nhóm ở <ĐƯỜNG_DẪN>. Đọc eval/benchmark.js.
1. Chuyển tập test sang định dạng benchmark (label scam/legit, category, text, qr_payload, expected_recipient, image_path). Không chỉnh quy tắc sau khi đã nhìn tập test; nếu cần chỉnh thì chỉ dùng eval/dev.json.
2. Chạy 3 cấu hình và giữ file kết quả:
   npm run benchmark -- --data <test>
   npm run benchmark -- --engine api --no-ai --data <test>
   npm run benchmark -- --engine api --data <test>
3. Viết docs/BENCHMARK.md: bảng Rules vs Rules+AI (Precision, Recall, F1, FPR, Latency p50/p95), số mẫu, các mẫu sai, hạn chế. Không làm tròn đẹp, không bỏ mẫu sai. Gửi bảng này cho người làm slide.
```
