@AGENTS.md

# Ghi chú riêng cho Claude Code

- Repo này là ShieldMate (React + Vite + Cloudflare Pages). Nó không phải SiteReady; bỏ qua `../../CLAUDE.md` (Next.js/Prisma) nếu có.
- **Luật số 1 trong AGENTS.md: demo không tốn tiền API.** OCR dùng `tesseract.js` chạy trong trình duyệt (`src/lib/ocr.js`), QR dùng `jsqr`. Không thêm API trả phí. AI mô hình ngôn ngữ chỉ chạy khi `AI_ENABLED=true` và có khóa; mặc định tắt.
- Không đổi model mặc định trong `server/ai.js` (`DEFAULT_MODEL`) nếu chủ repo không yêu cầu.
- Không chạy `git push`, `npm run deploy`, `wrangler` khi chưa được hỏi và đồng ý trong lượt đó.
- Khi cần chạy thử trình duyệt: `npm run build:cf`, `node server/dev-server.js` (nền) và `npx vite preview --port 4173`. Nhớ tắt các tiến trình nền khi xong.
- File trong repo dùng CRLF; công cụ sửa nhiều dòng có thể làm hỏng chuỗi có `\n`. Sau khi sửa `.jsx`/`.js` hãy chạy `npm run build`.
