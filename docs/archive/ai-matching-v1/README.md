# AI matching v1 (lưu trữ)

Từ 16/12/2026 "não" AI matching được viết lại ở `src/lib/ait/v2/` (bật bằng `AIT_BRAIN=v2`, mặc định vẫn là v1).
Tài liệu và rule của v1 **không bị xoá**; file nhóm đang dùng chung (spec, PRD) giữ nguyên chỗ cũ, thư mục này chỉ ghi
v1 nằm ở đâu để đối chiếu.

| Phần v1 | Vị trí |
|---|---|
| Spec chức năng AIT | `docs/spec/specs/spec-AIT.md` |
| Đọc câu bằng LLM + prompt | `src/lib/ai/llm-turn.ts`, `src/lib/ai/llm-service.ts`, `src/lib/ai/prompt-templates.ts` |
| Gộp trạng thái | `src/lib/ait/conversation-delta.ts`, `src/lib/ait/quick-refinement.ts`, `src/lib/ait/turn-delta.ts` |
| Câu trả lời | `src/lib/ai/follow-up-text.ts`, `src/lib/ai/postcheck.ts`, `src/app/ai-matching/matching-view.ts` |

Thiết kế v2 và 3 bảng đã duyệt (hành vi, từ điển tiếng Việt, luật gộp nhiều lượt) nằm trong Claude Docs của dự án.
Bộ test nghiệm thu: `tests/contract/ai-matching/` (baseline v2: `baseline-code.snapshot.v2.json`).
