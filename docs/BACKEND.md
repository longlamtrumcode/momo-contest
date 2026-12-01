# Backend ShieldMate (phần của Phúc)

Chỉ thêm/sửa file phía server và thư viện dùng chung. Frontend giữ nguyên.

## Chạy nhanh

```bash
npm install
cp .env.example .dev.vars          # điền ANTHROPIC_API_KEY nếu muốn bật AI
npm run api                        # API trên http://localhost:8787/api/analyze
npm test                           # 90 test, không gọi mạng thật
npm run benchmark                  # Precision/Recall/F1/Latency của bộ quy tắc trên eval/test.json
npm run benchmark -- --engine api  # đo qua API thật (AI bật nếu server có khóa)
```

Deploy: `npx wrangler pages secret put ANTHROPIC_API_KEY --project-name momo-shieldmate` rồi `npm run deploy`.

## Kiến trúc pipeline

```
input (chữ | link | chuỗi QR | ảnh) ──► Guardrail ──► Kiểm tra cứng ──► Tra link ║ AI 3 lớp ──► Hợp nhất   (║ = song song)
                                        ký tự ẩn      quy tắc VN       Safe Browsing  Claude,      điểm = max(cứng, AI)
                                        prompt        VietQR: TLV,     URLhaus        JSON schema  trích dẫn phải nguyên văn
                                        injection     CRC16, BIN,      (tùy chọn)     cố định      luật chỉ từ verified_facts
                                        thẻ ngẫu nhiên người nhận
```

| File | Vai trò |
| --- | --- |
| `server/analyze.js` | Pipeline, validate request, hợp nhất điểm, trace có thời gian từng bước |
| `server/guardrail.js` | Làm sạch, phát hiện prompt injection (Việt + Anh), bọc dữ liệu, validate output AI |
| `server/ai.js` | Gọi Claude (`@anthropic-ai/sdk`), structured output, đọc ảnh bill/công văn |
| `src/lib/qr.js` | Parser EMVCo, CRC-16/CCITT-FALSE, `checkPaymentQr` (BIN, định dạng, so người nhận mong đợi) |
| `src/lib/rules.js` | Quy tắc tiếng Việt + link giả, dùng chung trình duyệt và server |
| `src/lib/layers.js` | Lớp 2 (định vị câu thao túng nguyên văn) và lớp 3 (sự thật pháp lý) |
| `data/verified_facts.json` | Nguồn sự thật pháp lý. **Phúc thay bằng bản đã kiểm chứng** |
| `eval/benchmark.js` | Precision/Recall/F1/Accuracy/FPR/Latency p50-p95, xuất `eval/results/*.md` cho slide |
| `functions/api/analyze.js` | Handler Cloudflare + rate limit 20 request/phút/IP (`cf-connecting-ip`) |
| `tests/helpers/vietqr.js` | Sinh chuỗi VietQR có CRC đúng cho test |
| `docs/BENCHMARK.md` | Số đo cho slide (Rules; Rules+AI chờ chạy có khóa) |
| `docs/API_CONTRACT.md`, `docs/api/*.json` | Hợp đồng API và file mẫu Input/Output |

Biến môi trường server: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (mặc định `claude-opus-5-5`), `ANTHROPIC_EFFORT` (mặc định `low`), `AI_TIMEOUT_MS` (mặc định 25000), `AI_DISABLED=true`, `GEMINI_API_KEY` (dùng Gemini thay Claude khi không có `ANTHROPIC_API_KEY`), `GEMINI_MODEL` (mặc định `gemini-2.5-flash`), `AI_PROVIDER` (`anthropic`|`gemini`, ép chọn), `GOOGLE_SAFE_BROWSING_KEY`, `URLHAUS_AUTH_KEY`.

## File đã đụng

- Mới: `server/analyze.js`, `server/ai.js`, `server/guardrail.js`, `server/dev-server.js`, `src/lib/layers.js`, `data/verified_facts.json`, `eval/benchmark.js`, `eval/multimodal.sample.json`, `tests/pipeline.test.js`, `docs/API_CONTRACT.md`, `docs/api/*.json`, `public/demo/fake-bill.png` (ảnh bill mô phỏng cho demo/benchmark).
- Sửa: `functions/api/analyze.js` (gọi pipeline mới), `src/lib/qr.js` (thêm `checkPaymentQr`, chỉ thêm), `src/lib/rules.js` (`analyzeLocally(content, options)` vẫn tương thích cách gọi cũ; thêm `qr_checks`, `layers`, `rule_ids`; sửa quy tắc authority/payment), `package.json` (thêm `@anthropic-ai/sdk`, script `api`, `benchmark`), `.env.example`, `.gitignore`.
- Không đụng: `src/App.jsx`, `src/components/*`, `src/styles.css`, `src/lib/api.js`, `src/data/demos.js`, `vite.config.js`.
