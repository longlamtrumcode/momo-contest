# API contract: `POST /api/analyze` (v2, chốt 30/11)

Một endpoint duy nhất, JSON vào, JSON ra. Cùng một handler chạy trên Cloudflare Pages (`functions/api/analyze.js`) và Node (`npm run api`, cổng 8787). File mẫu thật trong `docs/api/`.

## Request

```json
{
  "input_type": "message | url | qr | image",
  "content": "chữ người dùng dán (≤ 5000 ký tự, có thể rỗng nếu có image hoặc qr_payload)",
  "qr_payload": "000201… (tùy chọn, chuỗi QR đọc từ ảnh hoặc dán vào)",
  "expected_recipient": { "bank_bin": "970436", "account": "0011001234567", "name": "PHO DEMO" },
  "image": { "media_type": "image/jpeg | image/png | image/webp | image/gif", "data": "<base64>" },
  "options": { "use_ai": true },
  "source": "web"
}
```

- Bắt buộc có ít nhất một trong `content`, `qr_payload`, `image`.
- `expected_recipient` là thông tin người nhận mà người trả tiền tin là đúng (bảng giá ở quầy, hóa đơn). Có trường này thì mới bắt được QR dán đè.
- `image` tối đa khoảng 4 MB. Frontend tự thu nhỏ về cạnh dài 1568px, JPEG.
- `options.use_ai=false` để đo riêng phần kiểm tra cứng (benchmark `--no-ai`).

Lỗi: `400 invalid_json | invalid_input_type | content_required | invalid_image`, `405`, `413 too_large | image_too_large`, `415 json_required`, `429 rate_limited`, `500 internal_error`. Thân lỗi: `{ "error": "<code>" }`.

Giới hạn tần suất (Cloudflare): 20 request/phút/IP theo header `cf-connecting-ip`, cửa sổ cố định 60 giây, đếm trong bộ nhớ của từng isolate (best-effort, không chia sẻ giữa các isolate). Vượt quá thì trả `429 {"error":"rate_limited"}` kèm header `Retry-After` (giây). Request không có `cf-connecting-ip` (máy chủ Node `npm run api`, test) không bị giới hạn. Frontend nên hiện "Bạn gửi quá nhanh, thử lại sau ít giây".

Thời gian: bước tra link và bước AI chạy song song; `trace[].ms` vẫn đo riêng từng bước, nên tổng các `ms` có thể lớn hơn `latency_ms`.

## Response (rút gọn)

```json
{
  "risk_level": "unknown | low | medium | high | critical",
  "risk_score": 95,
  "confidence": 88,
  "category": "Giả danh công an, bắt cóc online",
  "headline": "…", "summary": "…",
  "analyzed_text": "chữ đã phân tích (content + chữ AI đọc từ ảnh); offset trong layers tính trên chuỗi này",

  "layers": {
    "risk": { "score": 95, "level": "critical", "confidence": 88, "engine": "rules+ai" },
    "manipulation": [
      { "quote": "Không được kể với gia đình…", "start": 120, "end": 176,
        "tactic": "isolation", "tactic_label": "Cô lập, bắt giữ bí mật",
        "explanation": "…", "source": "rules | ai | guardrail" }
    ],
    "legal_facts": [
      { "id": "police-no-phone-transfer", "statement": "…", "source_title": "…",
        "source_url": "https://… | null", "verified": false, "why_relevant": "…" }
    ]
  },

  "qr": { "bin": "970407", "bank": "Techcombank", "account": "…", "name": "…", "amount": "", "crcValid": true, "vietqr": true, "reusable": true, "…": "…" },
  "qr_checks": [ { "id": "tlv | crc | vietqr | bin | account-format | initiation | name-length | additional-data | currency | country | amount | expected-account | expected-bank | expected-name", "pass": false, "detail": "…", "points": 80 } ],
  "image_findings": [ { "finding": "Ngày 31/11 không tồn tại", "severity": "info | warning | danger" } ],
  "guardrail": { "injection_detected": true, "patterns": ["ignore-instructions"], "invisible_chars_removed": 0, "dropped_quotes": 1 },

  "evidence": [ { "quote": "…", "signal": "…", "points": 35 } ],
  "breakdown": { "rules": 65, "osint": null, "behavior": 95 },
  "osint": { "status": "exact | partial | unverified | none | not_run", "detail": "…" },
  "recommendations": ["…"], "questions": ["…"], "trusted_contact_message": "…",
  "references": [ { "publisher": "Bộ Công an", "title": "…", "url": "https://…" } ],

  "engine": "rules | rules+ai", "model": "claude-opus-5-5 | null", "ai_error": null,
  "latency_ms": 4120,
  "trace": [ { "stage": "Guardrail", "status": "Sạch", "detail": "…", "ms": 1 } ]
}
```

## Bất biến (test trong `tests/pipeline.test.js`)

1. `risk_score = max(điểm quy tắc + link, điểm AI)`: AI chỉ nâng, không hạ được kết quả kiểm tra cứng. Không khớp gì và không có AI thì `unknown`, không bao giờ "an toàn".
2. Mọi `layers.manipulation[i].quote` đều bằng `analyzed_text.slice(start, end)`. Trích dẫn AI bịa bị loại và đếm vào `guardrail.dropped_quotes`.
3. `layers.legal_facts` chỉ lấy từ `data/verified_facts.json`. AI chỉ chọn `id`; id lạ bị bỏ.
4. Nội dung người dùng được bọc trong thẻ `<untrusted_xxxxxxxxxxxx>` ngẫu nhiên mỗi request; câu lệnh cài bẫy được trích ra như một câu thao túng (`tactic: injection`).
5. AI lỗi, hết giờ hoặc từ chối thì trả kết quả quy tắc, `engine: "rules"`, `ai_error` ghi lý do.
