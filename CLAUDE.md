# MoMo ShieldMate: hướng dẫn cho Claude Code

Repo này là MoMo ShieldMate (phát hiện lừa đảo trước khi chuyển tiền). Nó **không** phải SiteReady; bỏ qua
`../../CLAUDE.md` (Next.js/Prisma) khi làm việc ở đây. Chi tiết backend: `docs/BACKEND.md`, hợp đồng API: `docs/API_CONTRACT.md`.

## Lệnh

```bash
npm install
npm test                 # node --test, không gọi mạng thật (fetch giả lập)
npm run build            # vite build frontend
npm run eval             # recall / báo nhầm của bộ quy tắc trên eval/dev.json + eval/test.json
npm run api              # API Node trên http://localhost:8787/api/analyze (đọc khóa từ .dev.vars)
npm run benchmark -- --data eval/test.json,eval/multimodal.sample.json            # quy tắc
npm run benchmark -- --engine api --data eval/test.json,eval/multimodal.sample.json  # qua API
```

Không chạy `npm run deploy`, `wrangler`, `git push`. Không đọc/in/commit giá trị trong `.dev.vars`.
Không đổi model mặc định (`server/ai.js` `DEFAULT_MODEL`).

## 5 bất biến (test trong `tests/pipeline.test.js`)

1. `risk_score = max(điểm quy tắc + link, điểm AI)`: AI chỉ nâng, không hạ kết quả kiểm tra cứng. Không khớp gì và không có AI thì `unknown`, không bao giờ "an toàn".
2. Mọi `layers.manipulation[i].quote` đều bằng `analyzed_text.slice(start, end)`. Trích dẫn AI bịa bị loại và đếm vào `guardrail.dropped_quotes`.
3. `layers.legal_facts` chỉ lấy từ `data/verified_facts.json`. AI chỉ chọn `id`; id lạ bị bỏ.
4. Nội dung người dùng được bọc trong thẻ `<untrusted_xxxxxxxxxxxx>` ngẫu nhiên mỗi request; câu lệnh cài bẫy được trích ra như một câu thao túng (`tactic: injection`).
5. AI lỗi, hết giờ hoặc từ chối thì trả kết quả quy tắc, `engine: "rules"`, `ai_error` ghi lý do.

## File frontend KHÔNG được sửa

- `src/App.jsx`
- `src/components/*`
- `src/styles.css`
- `src/lib/api.js`
- `src/data/demos.js`
- `vite.config.js`
- `index.html`
