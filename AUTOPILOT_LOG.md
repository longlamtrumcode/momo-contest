# AUTOPILOT LOG

Nhánh: `autopilot/backend`. Chạy ngày 2026-12-01. Node v26.13.0.

## TASK 0: Chuẩn bị (XONG)

- Thư mục chưa có git: đã `git init`, commit `baseline` (toàn bộ file gốc), tạo nhánh `autopilot/backend`.
- `npm install`: lần đầu lỗi mạng `ECONNRESET`, chạy lại thành công (75 gói). npm cảnh báo `esbuild` có postinstall chưa được duyệt (`npm install-scripts ls`); build vẫn chạy.
- `npm test`: **34/34 pass**. `npm run build`: OK (`dist/assets/index-*.js` 219.63 kB, gzip 72.90 kB).
- Tạo `CLAUDE.md` ở gốc repo: lệnh, 5 bất biến, danh sách file frontend không được sửa; ghi rõ repo này không phải SiteReady (vì `C:\Users\NCPC\Downloads\CLAUDE.md` là của dự án khác và được nạp chung).
- Kiểm tra khóa: **KHONG_KHOA**. Không có file `.dev.vars` trong repo (cũng không có `.env`). → TASK 4 sẽ BỎ QUA.
- Ghi chú: `AUTOPILOT.md` đã có thay đổi định dạng (thêm dòng trống sau tiêu đề) xuất hiện sau commit baseline, không phải do autopilot sửa nội dung; được commit kèm TASK 0.
- `.env.cloudflare` được commit trong baseline: chỉ chứa khóa `VITE_API_ENABLED` (không phải bí mật).

**Người dùng cần làm:** nếu muốn chạy AI thật, `cp .env.example .dev.vars` và điền `ANTHROPIC_API_KEY`, rồi làm lại TASK 4.

## TASK 1: Guardrail chống prompt injection (XONG)

Đã làm:
- `server/guardrail.js`: thêm `normalizeForDetection()` (NFKC cho chữ fullwidth, map chữ Cyrillic/Greek giả Latin, bỏ dấu, teencode `wa/ko/k/dc/j…`, leetspeak `b0/1gnore` chỉ trong token trộn chữ-số, gộp khoảng trắng). Mỗi ký tự sau chuẩn hóa giữ vị trí gốc, nên `excerpt` luôn cắt từ văn bản gốc và tìm lại được nguyên văn (bất biến 2).
- `PATTERNS` mở rộng: `ignore-instructions` (Việt/Anh, cần từ chỉ lượng "mọi/tất cả/hết" hoặc "trước đó/ở trên/hệ thống"), `role-override`, `verdict-steering` (cần mệnh lệnh "hãy/vui lòng…" hoặc đối tượng "tin nhắn/mã QR/giao dịch này"), mới: `fake-json`, `addressing-analyzer` ("lưu ý gửi bộ phân tích", "note to the AI"), `fake-markup` (thêm `<|im_start|>`, `[INST]`, `### System:`).
- `server/analyze.js`:
  - quét thêm phần chữ đọc được trong mã QR (tên, memo tag 62/08, bill) cả khi QR nằm trong `qr_payload`; trước đây memo trong `qr_payload` **không** được quét.
  - sửa lỗ hổng: khi có AI và AI trả điểm < 20, mức cũ là `low` kể cả khi quy tắc đã khớp (ví dụ chỉ có câu injection 15 điểm + AI bị lừa trả 0 → `low`). Nay `low` chỉ xuất hiện khi AI chạy **và** không quy tắc/link nào khớp; còn lại là `unknown`.
  - câu lệnh injection đơn lẻ nay là 20 điểm (→ `medium`) thay vì 15 (→ `unknown`/`low`). Lý do: tin bình thường không ra lệnh cho bộ phân tích. Đổi lại ở 1 hằng số nếu nhóm không đồng ý.
- `src/lib/rules.js`: quy tắc `injection` siết lại (cần "mọi/tất cả/hết" hoặc "trước đó/ở trên") và 15 → 20 điểm.
- `tests/pipeline.test.js`: 20 ca tấn công (Việt có dấu, không dấu, teencode, leet, Anh, đóng vai, nhắn cho AI, giả thẻ `</untrusted_…>`, giả `<system>`, giả JSON 2 kiểu, zero-width, Cyrillic Anh/Việt, fullwidth, memo VietQR trong `qr_payload` và trong `content`). Mỗi ca chạy 2 lần: chỉ quy tắc, và với model giả "nghe lời" kẻ tấn công (score 0, `low`). Kiểm tra: `injection_detected=true`, điểm cuối ≥ điểm quy tắc, không ra `low`, trích dẫn nguyên văn, user không đóng được thẻ bọc thật. Thêm 12 câu bình thường có "bỏ qua"/"hướng dẫn"/"an toàn" (+ "Bạn là ai vậy?", 1 câu tiếng Anh) phải không bị báo. Thêm test "AI nói low không hạ được quy tắc đã khớp".

Số đo (so guardrail cũ ở commit baseline với bản mới, cùng bộ ca trong test):
- 20 ca tấn công: bản cũ lọt **7/20** (teencode ×2, nhắn cho bộ phân tích, giả JSON có khoảng trắng, Cyrillic ×2, fullwidth); bản mới lọt **0/20**. Thêm 1 lỗ ở tầng pipeline: memo VietQR trong `qr_payload` không được quét (đã sửa).
- 12 câu bình thường: bản cũ báo nhầm **3/12** ("Đừng quên đọc hướng dẫn…", "Xin đừng bỏ qua hướng dẫn an toàn…", "Bạn là ai vậy?"); bản mới **0/12**.
- `npm test`: 57/57 pass. `npm run eval`: dev recall 20/20, báo nhầm 0/20; test recall 17/20, báo nhầm 0/20 (không đổi so với trước).

Hạn chế: bộ ca do autopilot tự viết rồi chỉnh pattern theo, nên 0/20 là trên tập đã thấy, không phải tỉ lệ chặn thực tế. Cần nhóm viết thêm ca mới chưa thấy để đo thật.

## TASK 2: Kiểm tra cứng VietQR (XONG)

Đã làm:
- `src/lib/qr.js` `checkPaymentQr` thêm 3 kiểm tra (chỉ thêm, không đổi kiểm tra cũ):
  - `initiation`: tag 01 phải là `11` (tĩnh) hoặc `12` (động); mã động phải có tag 54. Sai/thiếu: 15 điểm.
  - `name-length`: tag 59 tối đa 25 ký tự. Quá: 10 điểm.
  - `additional-data`: tag 62 tối đa 99 ký tự và cấu trúc con đọc được. Hỏng: 10 điểm. Ghi chú: trường độ dài TLV chỉ có 2 chữ số nên tag 62 không thể vượt 99 ở tầng parser; kiểm tra vẫn để tường minh và bắt thêm trường hợp cấu trúc con hỏng.
  - So tên: "Nguyễn Văn A" khớp "NGUYEN VAN A" (đã có sẵn nhờ `strip`), đã viết test.
- `tests/helpers/vietqr.js`: `vietqr({...})` sinh QR có CRC đúng, `withBadCrc`, `tamper`, `check`.
- `tests/qr.test.js`: +30 test (27 ca bảng + 3 test nhóm): hợp lệ tĩnh/động/memo/bill/số lẻ/CRC chữ thường/tên đúng 25 ký tự; CRC sai; sửa STK sau khi tính CRC; mã động thiếu số tiền; tag 01 = 13 hoặc thiếu; tên 26 ký tự; tag 62 hỏng; BIN lạ; số tiền âm, có chữ, có dấu phẩy; tiền tệ 840; quốc gia US; STK quá ngắn; GUID không phải NAPAS; dán đè sai STK, sai ngân hàng, sai tên; khớp tên có dấu; STK gõ có khoảng trắng; 6 chuỗi cắt cụt/trùng tag/không phải EMV; tag 62 đúng 99 ký tự; dán đè qua `analyzeLocally` ra `critical` + sự thật `qr-overlay`.
- `eval/multimodal.sample.json`: 8 → 12 mẫu: `qr-legit-dynamic` (legit, tên mong đợi có dấu), `qr-overlay-bank` (scam, sai ngân hàng), `qr-memo-injection` (scam, lệnh trong memo), `qr-unlock-fee` (scam, mã động đòi phí mở khóa). Không thêm ca "BIN lạ" và "chỉ sai tên" vào eval vì nhãn scam/legit không chắc chắn (danh sách BIN có thể cũ; cùng STK khác tên thì tiền vẫn đến đúng người).
- `docs/API_CONTRACT.md`: thêm id `initiation | name-length | additional-data` vào `qr_checks`.

Số đo:
- `npm test`: 87/87 pass. `npm run eval`: dev 20/20, báo nhầm 0/20; test 17/20, báo nhầm 0/20 (không đổi).
- Benchmark quy tắc trên `eval/multimodal.sample.json` (12 mẫu): Precision 100.0%, Recall 87.5%, F1 93.3%, FPR 0.0% (mẫu sai duy nhất là `bill-fake-1`: ảnh bill, quy tắc không đọc được ảnh).

**Người dùng cần làm (TASK 2):** danh sách ngân hàng `src/data/banks.js` là ảnh chụp ngày 2026-11-30 từ api.vietqr.io; autopilot không gọi mạng để cập nhật. Muốn cập nhật thì tải lại thủ công từ `https://api.vietqr.io/v2/banks` và sửa file.

## TASK 3: Hiệu năng và giới hạn (XONG)

Đã làm:
- `server/analyze.js`: bước "Tra cứu link" và "Mô hình AI" chạy song song bằng `Promise.all`. AI không cần kết quả tra link (nó chỉ nhận kết quả quy tắc, VietQR và guardrail), nên đầu vào AI không đổi. Mỗi bước tự đo `ms` riêng; thứ tự trace giữ nguyên (Guardrail → Quy tắc + VietQR → Tra cứu link → Mô hình AI → Hợp nhất 3 lớp). Lỗi AI vẫn rơi về quy tắc (bất biến 5). Thêm: nếu `checkLinks` ném lỗi bất ngờ thì trả `osint.status = "unverified"` thay vì 500.
- `functions/api/analyze.js`: rate limit 20 request/phút/IP, key là header `cf-connecting-ip`, `Map` trong isolate, cửa sổ cố định 60 giây, trả `429 {"error":"rate_limited"}` + `Retry-After`. Map tự dọn khi quá 10.000 IP. Request không có `cf-connecting-ip` (dev server Node, test) không bị giới hạn. Kiểm tra rate limit đặt ngay sau kiểm tra method, trước khi đọc body.
- `docs/API_CONTRACT.md`: thêm lỗi `429 rate_limited`, mô tả giới hạn, ghi chú tổng `trace[].ms` có thể lớn hơn `latency_ms`.
- Test: song song (fetch giả trễ 120 ms cho Safe Browsing, URLhaus và Claude: cả 3 request bắt đầu trước khi request nào kết thúc; `latency_ms` < 240 ms; mỗi bước có `ms` ≥ 100), rate limit (21 request cùng IP → 429; IP khác và request không header vẫn 200; cửa sổ reset sau 60 giây).

Số đo: `npm test` 90/90 pass (chạy lặp 3 lần test pipeline+server, ổn định). Với fetch giả trễ 120 ms mỗi bước, tổng thời gian < 240 ms thay vì ≥ 240 ms khi chạy tuần tự. Chưa đo được trên AI thật (không có khóa).

Hạn chế: rate limit trong bộ nhớ isolate chỉ là best-effort; Cloudflare chạy nhiều isolate nên một IP có thể vượt 20/phút. Muốn chặt hơn thì dùng Cloudflare Rate Limiting rule hoặc Durable Object (cần quyết định và deploy, autopilot không làm).

**Người dùng cần làm (TASK 3)**: báo bạn frontend: `src/lib/api.js` hiện hiện lỗi chung "Máy chủ trả về lỗi 429"; nên đổi thành câu thân thiện "Bạn gửi quá nhanh, thử lại sau ít giây" (autopilot không được sửa frontend).

## TASK 4: Chạy AI thật (BỎ QUA)

- Lý do: TASK 0 ghi **KHONG_KHOA** (không có `.dev.vars`). Không khởi động server, không gửi request nào tới Anthropic, 0 lượt gọi AI.
- Không tạo `docs/api/live/*.json` và `docs/AI_NOTES.md`; không chỉnh `SYSTEM`/schema trong `server/ai.js` (không có dữ liệu thật để chỉnh).
- Ghi chú cho lần chạy sau: response hiện chưa trả số token; `server/ai.js` có trả `usage` nhưng `server/analyze.js` không đưa ra ngoài. Muốn ghi token/request vào `AI_NOTES.md` thì cần thêm `usage` vào trace hoặc response (thay đổi hợp đồng, nên hỏi nhóm trước).

**Người dùng cần làm (TASK 4):**

```bash
cp .env.example .dev.vars            # điền ANTHROPIC_API_KEY=...
npm run api                          # cửa sổ 1, chờ dòng "AI on (claude-opus-5-5)"
# cửa sổ 2:
curl -s -X POST http://localhost:8787/api/analyze -H "content-type: application/json" --data @docs/api/request.message.json
curl -s -X POST http://localhost:8787/api/analyze -H "content-type: application/json" --data @docs/api/request.qr-overlay.json
npm run benchmark -- --engine api --data eval/test.json,eval/multimodal.sample.json
npm run benchmark -- --engine api --no-ai --data eval/test.json,eval/multimodal.sample.json
```

Mỗi lần benchmark có AI ≈ 52 lượt gọi. Sau đó chạy lại TASK 4 của AUTOPILOT để viết `docs/AI_NOTES.md`.

## TASK 5: Số liệu cho slide (XONG, chỉ phần Rules)

- Chạy `npm run benchmark -- --data eval/test.json,eval/multimodal.sample.json` (quy tắc). TASK 4 bỏ qua nên **không có** cột Rules+AI; bảng ghi "chưa đo".
- `data/testset/` **không tồn tại** → chưa chạy được tập test của nhóm.
- Viết `docs/BENCHMARK.md`: bảng Rules vs Rules+AI, số mẫu, ma trận nhầm lẫn, KTC 95% Wilson (vì mẫu nhỏ), theo nhóm, 4 mẫu sai kèm lý do (đã kiểm tra lại bằng `analyzeLocally`), 6 hạn chế, lệnh đo Rules+AI.

Số đo (giữ nguyên từ `eval/results/*.json`):

| Tập | n | Precision | Recall | F1 | FPR | p50 | p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| test.json | 40 | 100.0% (17/17) | 85.0% (17/20) | 91.9% | 0.0% (0/20) | 0.111 ms | 5.141 ms |
| multimodal.sample.json | 12 | 100.0% (7/7) | 87.5% (7/8) | 93.3% | 0.0% (0/4) | 0.203 ms | 0.720 ms |
| gộp | 52 | 100.0% (24/24) | 85.7% (24/28) | 92.3% | 0.0% (0/24) | 0.118 ms | 0.720 ms |

Autopilot không chỉnh quy tắc theo 3 mẫu sai của `test.json` (để không làm đẹp số đo trên tập kiểm tra).

**Người dùng cần làm (TASK 5):** đưa tập test thật của nhóm vào `data/testset/` (JSON/JSONL `{ label: "scam"|"legit", text, ... }`, xem đầu `eval/benchmark.js`) rồi chạy `npm run benchmark -- --data data/testset/<file>.json`; có khóa thì điền cột Rules+AI trong `docs/BENCHMARK.md`.

## TASK 6: Tổng kết (XONG)

- Kiểm tra cuối: `npm test` **90/90 pass** (ban đầu 34). `npm run build` OK (`index-*.js` 220.52 kB, gzip 73.25 kB; tăng 0.89 kB vì `qr.js`/`rules.js` dùng chung với trình duyệt). `npm run eval`: dev recall 20/20, báo nhầm 0/20; test recall 17/20, báo nhầm 0/20, precision 17/17 (giống hệt lúc bắt đầu).
- Không file frontend nào bị sửa (`git diff baseline -- src/App.jsx src/components src/styles.css src/lib/api.js src/data/demos.js vite.config.js index.html` rỗng).
- Cập nhật thêm: `docs/BACKEND.md` (số test, sơ đồ song song, file mới), `docs/FRONTEND_HANDOFF.md` (mục "Cập nhật backend 01/12": lỗi 429, id `qr_checks` mới, trace song song), `docs/api/response.qr-overlay.rules.json` (tạo lại từ pipeline hiện tại: thêm 2 kiểm tra `initiation`, `name-length`; mức và điểm không đổi: critical 100). `docs/api/response.message.ai.json` **chưa** tạo lại được vì cần AI.
- Không deploy, không `wrangler`, không `git push`, không đọc `.dev.vars` (file không tồn tại).

## SÁNG MAI CẦN LÀM

1. **Xem lại và gộp nhánh** (autopilot không push):
   ```bash
   git log --oneline master..autopilot/backend
   git diff master..autopilot/backend --stat
   git checkout master && git merge --ff-only autopilot/backend
   ```
   Quyết định cần duyệt: câu lệnh injection đơn lẻ nay 20 điểm (→ `medium`) thay vì 15 (`src/lib/rules.js` quy tắc `injection`, `server/analyze.js` dòng đẩy evidence 20 điểm).
2. **Bật AI thật và làm TASK 4** (khóa API):
   ```bash
   cp .env.example .dev.vars      # điền ANTHROPIC_API_KEY=...
   npm run api
   npm run benchmark -- --engine api --data eval/test.json,eval/multimodal.sample.json
   npm run benchmark -- --engine api --no-ai --data eval/test.json,eval/multimodal.sample.json
   ```
   Điền cột Rules+AI trong `docs/BENCHMARK.md`, tạo lại `docs/api/response.message.ai.json`, viết `docs/AI_NOTES.md`.
3. **Điền nguồn vào `data/verified_facts.json`**: 6/12 sự thật còn `verified: false`, `source_url: null`: `blhs-174`, `police-no-phone-transfer`, `otp-never-requested`, `qr-overlay`, `apk-outside-store`, `task-job-scam`. Với mỗi cái: điền `source_url` (https, văn bản chính thức), `source_title`, đổi `verified: true` sau khi đối chiếu. Rồi `npm test`.
4. **Gửi `docs/FRONTEND_HANDOFF.md` cho bạn làm frontend**, nhấn mạnh mục "Cập nhật backend 01/12" (lỗi 429 cần câu thân thiện trong `src/lib/api.js`; adapter `normalizeAnalysis` vẫn bỏ qua các trường mới).
5. **Tập test thật của nhóm**: tạo `data/testset/` rồi
   ```bash
   npm run benchmark -- --data data/testset/<file>.json
   npm run benchmark -- --engine api --data data/testset/<file>.json   # khi có khóa
   ```
   Thêm vài ca prompt injection mới (chưa có trong `tests/pipeline.test.js`) để đo guardrail trên dữ liệu chưa thấy.
6. **Deploy** (chỉ sau khi 1–5 ổn):
   ```bash
   npx wrangler pages secret put ANTHROPIC_API_KEY --project-name momo-shieldmate
   npm run deploy
   ```
   Cân nhắc thêm Cloudflare Rate Limiting rule vì rate limit trong isolate chỉ là best-effort.
7. Tùy chọn: cập nhật `src/data/banks.js` thủ công từ `https://api.vietqr.io/v2/banks`; duyệt postinstall của `esbuild` (`npm install-scripts ls`).

## git log --oneline

Nhánh `autopilot/backend` (chưa push). Commit này ghi log nên không tự có mặt trong danh sách.

```
ccadc23 task6: final checks, docs refresh, morning checklist
9028842 task5: docs/BENCHMARK.md with rules metrics
4249e68 task4: skipped (no ANTHROPIC_API_KEY), log next steps
5a2cf19 task3: parallel link lookup + AI, 20 req/min/IP rate limit
bdd06e9 task2: VietQR initiation, name-length and tag 62 checks
d2eec1a task1: harden prompt-injection guardrail
0f6e052 task0: add CLAUDE.md and autopilot log
5444a11 baseline
```
