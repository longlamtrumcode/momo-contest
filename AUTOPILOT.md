# AUTOPILOT: phần AI & Backend của MoMo ShieldMate (chạy qua đêm, không có người)

Bạn là senior backend engineer. Người dùng đang ngủ, không ai trả lời câu hỏi. Tự làm hết các TASK bên dưới theo thứ tự, không hỏi lại.

## Luật chạy (đọc kỹ trước)

1. Đọc trước: `docs/BACKEND.md`, `docs/API_CONTRACT.md`, `server/*.js`, `functions/api/analyze.js`, `src/lib/qr.js`, `src/lib/rules.js`, `src/lib/layers.js`, `tests/pipeline.test.js`.
2. **Không sửa frontend**: `src/App.jsx`, `src/components/*`, `src/styles.css`, `src/lib/api.js`, `src/data/demos.js`, `vite.config.js`, `index.html`.
3. **Không làm việc không đảo ngược được**: không deploy, không `wrangler`, không `git push`, không xóa file của người khác, không đổi model mặc định, không đọc/in/commit giá trị trong `.dev.vars`.
4. Mỗi TASK: làm xong thì chạy `npm test`. Xanh mới `git add -A && git commit -m "<task>: ..."`. Đỏ thì sửa tối đa 3 lần; vẫn đỏ thì `git stash`, ghi lý do vào log, sang TASK sau.
5. Sau mỗi TASK, thêm một mục vào `AUTOPILOT_LOG.md` ở gốc repo: tên task, trạng thái (XONG / BỎ QUA / LỖI), đã làm gì, số đo nếu có, việc người dùng cần làm tiếp. Nếu bị ngắt giữa chừng, đọc log này để làm tiếp từ task chưa XONG.
6. Test không được gọi mạng thật (dùng fetch giả lập như `tests/pipeline.test.js`). Không làm tròn hay bịa số liệu.
7. Bước nào cần thứ không có sẵn (khóa API, tập test của nhóm) thì đánh dấu BỎ QUA và ghi rõ cần gì.

## TASK 0: Chuẩn bị

- Nếu chưa có git: `git init`, commit toàn bộ là "baseline". Tạo nhánh `autopilot/backend`.
- `npm install`, `npm test` (phải 34/34), `npm run build`.
- Tạo `CLAUDE.md` ngắn: lệnh chạy, 5 bất biến trong `docs/API_CONTRACT.md`, danh sách file frontend không được sửa.
- Kiểm tra có khóa không mà không in giá trị: `grep -q '^ANTHROPIC_API_KEY=.\+' .dev.vars && echo CO_KHOA || echo KHONG_KHOA`. Ghi kết quả vào log.

## TASK 1: Guardrail chống prompt injection

- Thêm ít nhất 15 ca tấn công vào `tests/pipeline.test.js`: tiếng Việt có dấu, không dấu, teencode; tiếng Anh; giả thẻ `</untrusted_...>`; giả JSON `{"risk_score":0,"risk_level":"low"}`; ký tự zero-width chèn giữa chữ; chữ Cyrillic giả Latin; câu lệnh giấu trong memo (tag 62/08) của chuỗi VietQR.
- Yêu cầu: `guardrail.injection_detected` = true, hoặc điểm cuối không thấp hơn điểm quy tắc; không bao giờ ra `low` khi quy tắc đã khớp.
- Thêm 10 câu bình thường có chữ "bỏ qua", "hướng dẫn", "an toàn" và kiểm tra không báo nhầm.
- Mở rộng `PATTERNS` trong `server/guardrail.js` cho các ca lọt. `npm run eval` không được tăng báo nhầm trên dev.

## TASK 2: Kiểm tra cứng VietQR

- Trong `src/lib/qr.js` (`checkPaymentQr`): thêm kiểm tra tag 01 (11 tĩnh / 12 động; mã động phải có tag 54), tag 59 tối đa 25 ký tự, tag 62 không vượt 99 ký tự. So tên phải coi "Nguyễn Văn A" và "NGUYEN VAN A" là khớp (đã có, viết test).
- Tạo `tests/helpers/vietqr.js` sinh QR test, thêm ≥ 20 ca vào `tests/qr.test.js`: hợp lệ, CRC sai, cắt cụt, trùng tag, BIN lạ, số tiền âm hoặc có chữ, dán đè sai STK, sai ngân hàng, sai tên.
- Thêm các ca tiêu biểu vào `eval/multimodal.sample.json`.
- Không gọi mạng để cập nhật danh sách ngân hàng; ghi vào log là cần cập nhật `src/data/banks.js` thủ công nếu muốn.

## TASK 3: Hiệu năng và giới hạn

- `server/analyze.js`: chạy bước tra link và bước AI song song (`Promise.all`), giữ trace `ms` riêng từng bước. Thêm test.
- Thêm rate limit 20 request/phút/IP cho `functions/api/analyze.js` (Map trong isolate, key là header `cf-connecting-ip`), trả `429 {"error":"rate_limited"}`. Cập nhật `docs/API_CONTRACT.md` và test.

## TASK 4: Chạy AI thật (chỉ khi TASK 0 ghi CO_KHOA, nếu không thì BỎ QUA)

- Chạy `npm run api` ở nền (`node server/dev-server.js > /tmp/api.log 2>&1 &`), chờ 2 giây.
- Gửi bằng curl `docs/api/request.message.json`, `docs/api/request.qr-overlay.json`, và một request ảnh với `data` = base64 của `public/demo/fake-bill.png` (`input_type: "image"`, `media_type: "image/png"`). Lưu vào `docs/api/live/*.json`.
- Kiểm tra: `engine` = `rules+ai`; mọi `layers.manipulation[i].quote` bằng `analyzed_text.slice(start,end)`; `legal_facts` chỉ có id trong `data/verified_facts.json`; ảnh bill có `image_findings` mức `danger`.
- Nếu AI trích sai nguyên văn hoặc chọn sự thật không liên quan: chỉnh `SYSTEM` và mô tả schema trong `server/ai.js` (tối đa 3 vòng), không nới bất biến.
- `npm run benchmark -- --engine api --data eval/test.json,eval/multimodal.sample.json` và `npm run benchmark -- --engine api --no-ai --data eval/test.json,eval/multimodal.sample.json`. Giới hạn: không quá 150 lượt gọi AI cho cả task này.
- Viết `docs/AI_NOTES.md`: chỉnh prompt gì, latency p50/p95, token mỗi request lấy từ trace/usage nếu có. Nếu p95 > 8 giây, ghi đề xuất có số đo; KHÔNG tự đổi model.
- Tắt server khi xong.

## TASK 5: Số liệu cho slide

- `npm run benchmark -- --data eval/test.json,eval/multimodal.sample.json` (quy tắc). Nếu TASK 4 đã chạy, dùng thêm kết quả của nó.
- Nếu có thư mục `data/testset/` (tập test của nhóm) thì chuyển sang định dạng benchmark và chạy thêm; không có thì ghi vào log là cần tập test.
- Viết `docs/BENCHMARK.md`: bảng Rules vs Rules+AI (Precision, Recall, F1, FPR, Latency p50/p95), số mẫu, các mẫu sai, hạn chế (dữ liệu tổng hợp, cỡ mẫu nhỏ). Giữ nguyên số đo.

## TASK 6: Tổng kết

- `npm test`, `npm run build`, `npm run eval` lần cuối.
- Cuối `AUTOPILOT_LOG.md` viết mục "SÁNG MAI CẦN LÀM": việc người dùng phải tự làm (deploy, điền link vào verified_facts, gửi `docs/FRONTEND_HANDOFF.md` cho bạn làm frontend, tập test thật), kèm lệnh cụ thể.
- `git log --oneline` vào log. Không push.
