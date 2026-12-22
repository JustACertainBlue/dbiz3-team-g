# Phân công nhóm G — Hanoi Artisan Bridge

Số liệu lấy từ Git và GitHub ngày 22/12/2026, cập nhật lần cuối trên `main` tại `6c1ce1ac` (sau PR #436; `git shortlog -sn --no-merges`, `gh pr list --state merged`, tổng 315 PR đã merge).
Phần "phần chính" lấy từ [team-allocation.md](../team-allocation.md), bảng owner của [Alpha checklist](../build/mvp-alpha-checklist.md) và [build log](../build/build-log.md).
Thay thế file `PCCV - GROUP G.docx` (file cũ vẫn còn trong lịch sử Git, xem build log Entry 199).

## Cách đếm

- **Commit:** commit không phải merge, gộp theo người. Một người có thể có nhiều tên Git:
  Ng Thư = `Ng Thu` + `nguyenthu-0505` + 3 commit tên Git `x` trong PR #398 do `nguyenthu-0505` tạo; Vũ Thư = `thuvutp-prog` (hai biến thể email);
  Việt Hoàng = `JustACertainBlue` + `A Certain Blue`, kèm 2 commit mang email `noreply@anthropic.com`
  nằm trong PR #416 do `JustACertainBlue` tạo; Khánh Linh = `linhkhanh-vu`; Trúc Linh = `linh-daotruc`; Tiến Quang = `mizaki311`.
- **PR tác giả:** số PR đã merge do tài khoản GitHub của người đó mở.
- **PR đã duyệt:** số PR đã merge của người khác mà người đó có ít nhất một review (duyệt, yêu cầu sửa hoặc bình luận), mỗi PR tính một lần.
- Không tính cho ai: 48 commit mang tên `Claude` hoặc `Claude Code`. Xem phần cuối.

## Bảng 1. Giai đoạn build (Git, đến 22/12/2026)

| Thành viên | Vai trò | Phần chính (module, tài liệu, test) | Commit | PR tác giả | PR đã duyệt |
|---|---|---|---|---|---|
| Khánh Linh | Tích hợp, backend, hạ tầng | Booking và lịch (BKG), chat (IAC), cơ sở dữ liệu và lưu trữ, deploy và giám sát, tích hợp các module; `AGENTS.md`, tài liệu vận hành; hầu hết PR sửa lỗi sau test chéo | 461 | 238 | 1 |
| Ng Thư | Module Hồ sơ và AI, tài liệu chung | Hồ sơ (PRF), AI Tour Matching (AIT), README, user guide, PRD, test report, AI process; bố cục trang admin; test tay AI | 84 (gồm 3 commit tên Git x trong PR #398) | 30 | 5 |
| Vũ Thư | Module Admin, Explore | Admin dashboard (ADM), tìm kiếm và ô ngày, làm spec. Theo phiếu ngày 22/12, Vũ Thư ghi việc chính là "Explore cho Guest, Explore cho Agency, phần Agency" và phụ trách "Explore cho Agency, UBND" | 42 | 21 | 8 |
| Trúc Linh | Module Tài khoản | Tài khoản (AUT: đăng ký, đăng nhập, quản lý tài khoản), lịch, hủy và hoàn tiền | 41 | 8 | 10 |
| Việt Hoàng | Module Explore và dữ liệu | Explore (EXP), email tài khoản, tích hợp AUT, gói dữ liệu mẫu (`data/`) | 50 | 18 | 5 |
| Tiến Quang | Spec chat | Spec chat và bản chat đầu tiên (PR #16, đã đóng vì được thay bằng #44) | 1 | 0 | 2 |

## Bảng 2. Test chéo 20/12/2026

Theo kế hoạch test chéo 20/12. Hai cặp đóng hai phía: cặp 1 (Ng Thư, Vũ Thư) và cặp 2 (Khánh Linh, Trúc Linh); trong mỗi cặp một người đóng công ty lữ hành, một người đóng xưởng.
Kết quả chạy: [test report, mục 6](../test/test-report.md#6-cross-test-of-20-december).

| Người test | Phần (mã case) | Số case | Vai đóng |
|---|---|---|---|
| Ng Thư | EX-01 đến EX-21 | 21 | Cặp 1, đóng công ty lữ hành |
| Vũ Thư | BK-01 đến BK-29 | 29 | Cặp 1, đóng xưởng |
| Khánh Linh | HC-01 đến HC-16 | 16 | Cặp 2, đóng công ty lữ hành |
| Trúc Linh | PQ-01 đến PQ-28 | 28 | Cặp 2, đóng xưởng |
| Việt Hoàng | AI-01 đến AI-25 | 25 | Làm một mình. Claude bấm các case trên web thật bằng tài khoản công ty của Hoàng; Hoàng xem lại kết quả (phiếu ngày 22/12) |
| Tiến Quang | Không có case; gom phản hồi người dùng, thử README trên Windows | 0 | |
| **Tổng** | | **119** | |

## Bảng 3. Việc không thấy qua Git

Theo phiếu của từng thành viên ngày 22/12/2026. Ô trống là chưa ai khai.

| Việc | Ai làm | Ghi chú |
|---|---|---|
| Thiết kế (UI, mockup) | Khánh Linh | Thiết kế UI v3 |
| Test tay | Ng Thư, Vũ Thư, Khánh Linh, Trúc Linh, Việt Hoàng | Ng Thư: test tay AI; Trúc Linh: QA và kiểm thử chấp nhận; Việt Hoàng: rà màn xưởng và tài khoản ngày 27/11; cả năm người test chéo 20/12 |
| Phỏng vấn người dùng | | |
| Duyệt tài liệu | Trúc Linh, Tiến Quang | Trúc Linh: System Configuration, User Flow, kiểm tra ERD và cơ sở dữ liệu; Tiến Quang: kiểm tra danh sách màn hình |
| Video | | |
| Thuyết trình, booth | | |

## Lưu ý khi đọc các con số

Số commit chưa phản ánh hết công sức: thiết kế, test tay, phỏng vấn, thảo luận và thuyết trình để lại rất ít dấu vết trong Git, và kích thước các PR chênh nhau nhiều.
Nhiều commit do agent (Claude) tạo thay người: 48 commit mang tên `Claude` hoặc `Claude Code` không được tính cho ai ở Bảng 1, và nhiều commit khác có dòng `Co-Authored-By: Claude`.
Người chịu trách nhiệm cho commit của agent là người đã khởi động agent và mở PR, được ghi trong [ai-use-log](../ai-use-log.md).

48 commit `Claude` / `Claude Code` chưa gán cho ai (chờ nhóm quyết). 3 commit tên Git `x` (`26922da2`, `81656cd3`, `1c527316`, ngày 12–14/12) cùng thuộc PR #398 của `nguyenthu-0505`, nên được tính cho Ng Thư.
