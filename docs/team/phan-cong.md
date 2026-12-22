# Phân công nhóm G — Hanoi Artisan Bridge

Số liệu lấy từ Git và GitHub ngày 22/12/2026, cập nhật lần cuối trên `main` sau PR #445 (`8a9e13e5`; `git shortlog -sn --no-merges`, `gh pr list --state merged`, tổng 322 PR đã merge).
Phần "phần chính" lấy từ [team-allocation.md](../team-allocation.md), bảng owner của [Alpha checklist](../build/mvp-alpha-checklist.md) và [build log](../build/build-log.md).
Thay thế file `PCCV - GROUP G.docx` (file cũ vẫn còn trong lịch sử Git, xem build log Entry 199).

## Cách đếm

- **Commit:** commit không phải merge, gộp theo người. Một người có thể có nhiều tên Git:
  Nguyễn Thị Minh Thư = `Ng Thu` + `nguyenthu-0505` + 3 commit tên Git `x` trong PR #398 do `nguyenthu-0505` tạo; Vũ Minh Thư = `thuvutp-prog` (hai biến thể email);
  Vũ Việt Hoàng = `JustACertainBlue` + `A Certain Blue`, kèm 2 commit mang email `noreply@anthropic.com`
  nằm trong PR #416 do `JustACertainBlue` tạo; Vũ Khánh Linh = `linhkhanh-vu`; Đào Trúc Linh = `linh-daotruc`; Đỗ Tiến Quang = `mizaki311`.
- **PR tác giả:** số PR đã merge do tài khoản GitHub của người đó mở.
- **PR đã duyệt:** số PR đã merge của người khác mà người đó đã kiểm theo một trong ba cách: review trên GitHub (duyệt, yêu cầu sửa), bình luận trong PR, hoặc tự bấm merge. Mỗi PR tính một lần. Lúc đầu nhóm không dùng nút duyệt file thay đổi, mà bình luận rồi merge, nên lượt bấm merge được tính. Trong ngoặc là số PR của người khác mà người đó bấm merge.
- Commit mang tên `Claude` hoặc `Claude Code` (48) được tính cho người mở PR chứa commit đó (quyết định của nhóm ngày 22/12/2026). Xem phần cuối.

## Bảng 1. Giai đoạn build (Git, đến 22/12/2026)

| Thành viên | Vai trò | Phần chính (module, tài liệu, test) | Commit | PR tác giả | PR đã duyệt |
|---|---|---|---|---|---|
| Vũ Khánh Linh | Tích hợp, backend, hạ tầng | Booking và lịch (BKG), chat (IAC), cơ sở dữ liệu và lưu trữ, deploy và giám sát, tích hợp các module; `AGENTS.md`, tài liệu vận hành; hầu hết PR sửa lỗi sau test chéo | 462 | 239 | 23 (merge 22) |
| Nguyễn Thị Minh Thư | Module Hồ sơ, AI và Admin, tài liệu chung | Hồ sơ (PRF), AI Tour Matching (AIT), Admin dashboard (ADM), README, user guide, PRD, test report, AI process; test tay AI | 141 (gồm 3 commit tên Git x và 48 commit Claude trong PR của mình) | 36 | 17 (merge 14) |
| Vũ Minh Thư | Module Explore | Tìm kiếm và ô ngày, làm spec. Theo phiếu ngày 22/12, Vũ Minh Thư ghi việc chính là "Explore cho Guest, Explore cho Agency, phần Agency" và phụ trách "Explore cho Agency, UBND" | 42 | 21 | 12 (merge 12) |
| Đào Trúc Linh | Module Tài khoản | Tài khoản (AUT: đăng ký, đăng nhập, quản lý tài khoản), lịch, hủy và hoàn tiền | 41 | 8 | 13 (merge 5) |
| Vũ Việt Hoàng | Module Explore và dữ liệu | Explore (EXP), email tài khoản, tích hợp AUT, gói dữ liệu mẫu (`data/`) | 50 | 18 | 9 (merge 6) |
| Đỗ Tiến Quang | Spec chat | Spec chat và bản chat đầu tiên (PR #16, đã đóng vì được thay bằng #44) | 1 | 0 | 3 (merge 0; phiếu kể thêm #164, #173, không có dấu vết trên GitHub) |

## Bảng 2. Test chéo 20/12/2026

Theo kế hoạch test chéo 20/12. Hai cặp đóng hai phía: cặp 1 (Nguyễn Thị Minh Thư, Vũ Minh Thư) và cặp 2 (Vũ Khánh Linh, Đào Trúc Linh); trong mỗi cặp một người đóng công ty lữ hành, một người đóng xưởng.
Kết quả chạy: [test report, mục 6](../test/test-report.md#6-cross-test-of-20-december).

| Người test | Phần (mã case) | Số case | Vai đóng |
|---|---|---|---|
| Nguyễn Thị Minh Thư | EX-01 đến EX-21 | 21 | Cặp 1, đóng công ty lữ hành |
| Vũ Minh Thư | BK-01 đến BK-29 | 29 | Cặp 1, đóng xưởng |
| Vũ Khánh Linh | HC-01 đến HC-16 | 16 | Cặp 2, đóng công ty lữ hành |
| Đào Trúc Linh | PQ-01 đến PQ-28 | 28 | Cặp 2, đóng xưởng |
| Vũ Việt Hoàng | AI-01 đến AI-25 | 25 | Làm một mình. Claude bấm các case trên web thật bằng tài khoản công ty của Vũ Việt Hoàng; Vũ Việt Hoàng xem lại kết quả (phiếu ngày 22/12) |
| Đỗ Tiến Quang | Không có case trong đợt này | 0 | |
| **Tổng** | | **119** | |

## Bảng 3. Việc không thấy qua Git

Theo phiếu của từng thành viên ngày 22/12/2026; các dòng Phỏng vấn người dùng, Video và Thuyết trình, booth do Nguyễn Thị Minh Thư khai ngày 22/12/2026.

| Việc | Ai làm | Ghi chú |
|---|---|---|
| Thiết kế (UI, mockup) | Vũ Khánh Linh, Nguyễn Thị Minh Thư | Vũ Khánh Linh: thiết kế UI v3; Nguyễn Thị Minh Thư: thiết kế UI trang admin |
| Test tay | Nguyễn Thị Minh Thư, Vũ Minh Thư, Vũ Khánh Linh, Đào Trúc Linh, Vũ Việt Hoàng, Đỗ Tiến Quang | Đỗ Tiến Quang: test lần 1; Nguyễn Thị Minh Thư: test tay AI và kiểm tra trang admin; Vũ Minh Thư: kiểm tra trang admin của UBND; Đào Trúc Linh: QA và kiểm thử chấp nhận; Vũ Việt Hoàng: rà màn xưởng và tài khoản ngày 27/11; cả năm người test chéo 20/12 |
| Phỏng vấn người dùng | Nguyễn Thị Minh Thư, Vũ Minh Thư, Vũ Khánh Linh, Đào Trúc Linh, Vũ Việt Hoàng, Đỗ Tiến Quang | Khoảng tháng 10/2026, trước khi có sản phẩm hoàn chỉnh. Làng nghề: Nguyễn Thị Minh Thư, Vũ Minh Thư, Vũ Khánh Linh, Đào Trúc Linh; công ty lữ hành: Vũ Việt Hoàng, Đào Trúc Linh; người thuộc UBND: Đỗ Tiến Quang |
| Duyệt tài liệu | Đào Trúc Linh, Đỗ Tiến Quang | Đào Trúc Linh: System Configuration, User Flow, kiểm tra ERD và cơ sở dữ liệu; Đỗ Tiến Quang: kiểm tra danh sách màn hình |
| Video | Nguyễn Thị Minh Thư | Video demo, 22/12/2026 |
| Thuyết trình, booth | Cả nhóm | Làm ở giai đoạn 2 |

## Lưu ý khi đọc các con số

Số commit chưa phản ánh hết công sức: thiết kế, test tay, phỏng vấn, thảo luận và thuyết trình để lại rất ít dấu vết trong Git, và kích thước các PR chênh nhau nhiều.
Nhiều commit do agent (Claude) tạo thay người: 48 commit mang tên `Claude` hoặc `Claude Code` được tính cho người mở PR chứa chúng, và nhiều commit khác có dòng `Co-Authored-By: Claude`.
Người chịu trách nhiệm cho commit của agent là người đã khởi động agent và mở PR, được ghi trong [ai-use-log](../ai-use-log.md).

48 commit `Claude` / `Claude Code` đều nằm trong PR của `nguyenthu-0505` (#398: 39, #426: 4, #419: 2, #436: 2, #362: 1; tra bằng `gh pr list --search <commit>`), nên được tính cho Nguyễn Thị Minh Thư. 3 commit tên Git `x` (`26922da2`, `81656cd3`, `1c527316`, ngày 12–14/12) cùng thuộc PR #398 của `nguyenthu-0505`, nên được tính cho Nguyễn Thị Minh Thư.
