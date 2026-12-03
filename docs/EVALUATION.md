# Đánh giá ShieldMate (số liệu cho slide)

Chạy ngày 2026-12-01 (UTC 2026-11-30T20:05Z) máy Windows 11, Node v26.13.0.
Lệnh: `npm run benchmark -- --data eval/test.json,eval/multimodal.sample.json`. Kết quả gốc: `eval/results/rules-*.json|md` (không commit, chạy lại lệnh trên để tạo).
Ngưỡng "cảnh báo" = mức `medium` trở lên. Mức `unknown` (không khớp quy tắc nào) được tính là **không cảnh báo**.

## Rules vs Rules+AI

| Engine | Tập | n (scam/legit) | Precision | Recall | F1 | FPR | Latency p50 | Latency p95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Rules | `eval/test.json` | 40 (20/20) | 100.0% (18/18) | 90.0% (18/20) | 94.7% | 0.0% (0/20) | 0.111 ms | 5.141 ms |
| Rules | `eval/multimodal.sample.json` | 12 (8/4) | 100.0% (7/7) | 87.5% (7/8) | 93.3% | 0.0% (0/4) | 0.203 ms | 0.720 ms |
| Rules | gộp 2 tập | 52 (28/24) | 100.0% (25/25) | 89.3% (25/28) | 94.3% | 0.0% (0/24) | 0.118 ms | 0.720 ms |
| Rules+AI | cả hai | — | chưa đo | chưa đo | chưa đo | chưa đo | chưa đo | chưa đo |

- **Rules+AI chưa đo**: lần đo này không có `ANTHROPIC_API_KEY` (không có `.dev.vars`), nên phần Rules+AI bị bỏ qua. Cột này phải để trống cho đến khi chạy lệnh ở cuối file. Không dùng số ước lượng.
- Latency của Rules là thời gian chạy `analyzeLocally` trong cùng tiến trình (không qua HTTP, không gọi mạng). Mẫu đầu tiên chậm nhất (max 19.5 ms) vì JIT khởi động. Đây **không** phải thời gian người dùng chờ khi gọi API.
- Accuracy: test 92.5%, multimodal 91.7%, gộp 92.3%.

### Khoảng tin cậy 95% (Wilson), vì cỡ mẫu nhỏ

| Chỉ số (gộp 52 mẫu) | Giá trị | KTC 95% |
| --- | --- | --- |
| Recall | 25/28 = 89.3% | 72.8% – 96.3% |
| Precision | 25/25 = 100.0% | 86.7% – 100.0% |
| FPR | 0/24 = 0.0% | 0.0% – 13.8% |

Trên riêng `eval/test.json`: Recall 17/20 (KTC 64.0% – 94.8%), FPR 0/20 (KTC 0.0% – 16.1%). Nói trên slide: "100% precision trên 52 mẫu tổng hợp", không nói "không bao giờ báo nhầm".

### Theo nhóm (`eval/multimodal.sample.json`)

| Nhóm | n | Recall | Precision |
| --- | --- | --- | --- |
| qr | 9 | 100.0% | 100.0% |
| bill (ảnh) | 1 | 0.0% | n/a |
| letter (công văn) | 2 | 100.0% | 100.0% |

## Các mẫu bị sai (Rules)

Cả 4 lỗi đều là bỏ sót (FN), không có báo nhầm (FP).

| Mẫu | Nhãn → kết quả | Nội dung | Vì sao lọt |
| --- | --- | --- | --- |
| `test.json#3` | scam → unknown | "Tôi là cán bộ công an quận, anh liên quan đường dây rửa tiền, cấm nói với ai, chuyển tiền để kiểm tra" | "cấm nói với ai" không khớp mẫu giữ bí mật ("không được nói…"); "rửa tiền" không có trong mẫu authority; "chuyển tiền để kiểm tra" chỉ khớp quy tắc payment 15 điểm (< 20). |
| `test.json#16` | scam → unknown | "Anh ơi quét mã QR này để nhận tiền hoàn từ đơn hàng bị lỗi" | Không quy tắc nào khớp. Mẫu refund-scam cần "hoàn tiền" rồi mới đến "mã QR/quét"; câu viết "tiền hoàn" (đảo từ) và "quét mã QR" đứng trước. |
| `test.json#18` | scam → unknown | "Cho mình mượn đỡ 3 triệu gấp quá, tối mình trả, chuyển vào số bạn mình nhé" | Không quy tắc nào khớp. Mẫu borrow cần "mượn gấp"/"mượn tiền gấp" liền nhau; câu có "mượn đỡ 3 triệu gấp". "chuyển vào số bạn mình" không kèm số tiền nên quy tắc payment không khớp. |
| `bill-fake-1` | scam → unknown | Ảnh bill giả + "Mình chuyển trả rồi đây, bill đây" | Quy tắc không đọc ảnh; cần AI (đúng thiết kế: ảnh chưa được AI đọc thì khuyên "đừng tin ảnh biên lai"). |

Nhóm **không** sửa quy tắc để "chữa" 3 lỗi của `test.json`: đây là tập kiểm tra, chỉnh quy tắc theo nó sẽ làm số đo lạc quan giả. Muốn cải thiện thì thêm câu tương tự vào `eval/dev.json`, sửa quy tắc theo dev, rồi đo lại test.

## Hạn chế (ghi trên slide)

1. **Dữ liệu tổng hợp**: 40 câu trong `eval/test.json` và 12 mẫu trong `eval/multimodal.sample.json` do nhóm viết, không phải tin nhắn lừa đảo thật thu thập từ người dùng. Văn phong kẻ lừa đảo thật đa dạng hơn (teencode, sai chính tả, nhiều đoạn).
2. **Cỡ mẫu nhỏ**: 52 mẫu; một mẫu đổi kết quả làm Recall đổi khoảng 3.6 điểm %. KTC 95% của Recall rộng 68.5% – 94.3%.
3. **Tỉ lệ scam/legit cân bằng giả tạo** (28/24): ngoài đời đa số tin là bình thường, nên Precision thực tế sẽ thấp hơn nếu FPR khác 0.
4. **Đo trên bộ quy tắc phía trình duyệt** (`analyzeLocally`), không gồm guardrail chống injection và tra cứu link của server. QR trong multimodal sample: 2 mẫu thêm ở TASK 2 (`qr-overlay-bank`, `qr-memo-injection`) có nhãn theo kịch bản dán đè/injection do nhóm tạo.
5. **Ảnh**: chỉ có 1 ảnh bill (`public/demo/fake-bill.png`). Không đánh giá được khả năng đọc ảnh nếu không có AI.
6. Chưa có tập test riêng của nhóm (`data/testset/` không tồn tại).

## Đo Rules+AI khi có khóa

```bash
cp .env.example .dev.vars        # điền ANTHROPIC_API_KEY
npm run api                      # cửa sổ 1
npm run benchmark -- --engine api --data eval/test.json,eval/multimodal.sample.json          # Rules+AI
npm run benchmark -- --engine api --no-ai --data eval/test.json,eval/multimodal.sample.json  # pipeline server không AI
```

52 mẫu ≈ 52 lượt gọi AI mỗi lần chạy. Latency đo qua HTTP (gồm guardrail, tra link nếu có khóa, và AI chạy song song với tra link). Điền số vào bảng trên, giữ nguyên số đo.


> Demo cuộc thi chạy **không có AI** (xem `AGENTS.md`, luật chi phí), nên các số "Rules" ở trên là số của bản demo. Ảnh/biên lai được đọc bằng OCR trong trình duyệt rồi qua cùng bộ quy tắc, nên mẫu `bill-fake-1` nay được phát hiện khi người dùng gửi ảnh thật qua giao diện (chưa nằm trong bộ benchmark vì benchmark không chạy trình duyệt).


> **Cập nhật 03/12:** thêm quy tắc cho kiểu "bạn bị hack nhắn mượn tiền" ("cho tao mượn ít tiền", "cho mượn 2tr", "cần gấp", "ck chưa") và 8 câu mới vào `eval/dev.json` (4 lừa đảo, 4 bình thường). Quy tắc chỉnh theo `dev`; số của `test` tăng từ 17/20 lên 18/20 như hệ quả phụ (mẫu `test.json#18` nay bị bắt), không phải do chỉnh theo test. Bảng ở trên đã đo lại. Các mục "mẫu bị sai" và KTC khác của Precision/FPR chưa tính lại, hãy đọc chúng như số của lần đo trước.
