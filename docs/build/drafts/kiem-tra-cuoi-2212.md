# Kiểm tra cuối trước khi nộp (22/12/2026)

Đã kiểm `origin/main` = `0c280bdb` (CI trên main xanh). Chỉ đọc: không sửa, push hay comment, không chạm database hay `.env*`.
Số dòng trong bảng là theo sha này.

## Bảng kết quả

| Mục | KQ | Chi tiết | file:dòng | Việc cần làm | Phút |
|---|---|---|---|---|---|
| **A1** README | **Thiếu** | Link video còn `TODO`. Có link web, cách thầy nhận tài khoản và đủ bước chạy local. Script và biến trong README đều tồn tại. Vài biến chỉnh AI/test dùng trong code không có ở `.env.example`, không cần để chạy | `README.md:11` | Quay và gắn link video | 2 (chưa tính quay) |
| **A2** User guide | **Lỗi** | Đủ 4 vai, không còn mô tả chức năng đã xoá. Dòng 133 nói chọn thêm tệp thì mất tệp, trái dòng 71 và code chat | `docs/user-guide.md:133` | Ghi rõ chỉ form đăng ký/bổ sung hồ sơ bị thay tệp | 2 |
| **A2** User guide | **Thiếu** | Gửi yêu cầu đặt chỗ còn hộp thoại có nút "Gửi yêu cầu"; "Đoàn đã đến" còn bước "Xác nhận đoàn đã đến" | `docs/user-guide.md:47`, `:91` | Thêm 2 bước | 4 |
| **A2** User guide | **Thiếu** (agent phụ đọc code, chưa kiểm lại) | Cách mở chat, bổ sung hồ sơ khi Sở yêu cầu, xem Lịch, sửa/xoá trải nghiệm | `docs/user-guide.md` | Thêm mỗi mục 1–2 câu | 10 |
| **A3** Spec Kit | **Đạt** | Constitution 1.1.0; 21/21 `plan.md` có ghi chú runtime; 21 `spec.md` khớp `docs/spec/specs/`. Còn 1 task mở (T028), đã ghi trạng thái. `--check` không chạy được trên clone mới (chưa chọn feature) nên so từng file | `specs/001-aut-registration/tasks.md:198` | Không | 0 |
| **A4** ERD, data | **Đạt**, lệch nhỏ | `schema.sql` và 25 migration cùng 51 bảng, cột khớp; data dictionary đủ; `schema-sql-sync` 4/4 pass. `06-physical-data-model.md` thiếu 7 bảng; README data còn ghi 47 | `data/README.md:10` | Sửa số hoặc ghi giới hạn | 5 |
| **A5** Spec khớp hệ thống | **Lỗi** | Spec nói `Booked` trước giờ bắt đầu có nút Update; code không cho | `spec-BKG.md:378`, `function-list.md:70` | Bỏ `[Update]`, rồi refresh 4 snapshot BKG | 10 |
| **A5** Spec khớp hệ thống | **Lỗi** (agent phụ) | Spec nói thẻ đặt chỗ không có người gửi, lời trung tính; code lưu người gửi và đổi lời theo người xem | `spec-IAC.md:279` | Sửa BR-022, refresh 3 snapshot IAC | 8 |
| **A5** Spec khớp hệ thống | **Lỗi** (agent phụ) | Màn sửa đặt chỗ còn nói cập nhật trạng thái | `screen-spec-BKG144.md:15` | Xoá câu đó | 3 |
| **A5** Spec khớp hệ thống | **Đạt** | Giữ chỗ 72h/24h, huỷ và hoàn tiền, popup tạo tài khoản đúng. Thẻ trạng thái đã bỏ rồi **khôi phục**, spec khớp. 5 chức năng đã xoá không còn. Hành vi AI **chưa đối chiếu** | | | |
| **A5** UI deviations | **Thiếu** | Không dòng nào trong 71 dòng có dấu "đã đưa vào spec" riêng; chỉ có ghi chú chung cho dòng 1–59, còn 11 dòng (M1–M2, V2-*) nằm ngoài, đều về giao diện. Dòng 52, 53, 55 bị lặp | `docs/build/ui-v3-spec-deviations.md:7`, `:68-76` | Xoá dòng lặp | 5 |
| **A6** Test report | **Đạt**, thiếu phản hồi thật | Đủ số test, 119 case (97 pass, 18 fail, 2 blocked, 2 not run), PR sửa, lỗi còn lại. Đường dẫn test ở bảng tiêu chí đều tồn tại (kiểm hết). Chưa có phản hồi từ công ty/xưởng thật, và còn chữ `TODO (team)` | `docs/test/test-report.md:447` | Bỏ chữ TODO, giữ câu "chưa có" | 2 |
| **A7** AI log | **Lỗi số liệu** | Đếm được 322 dòng, 202 có Checked by, 120 trống hoặc pending. Tài liệu ghi "190 of the 320" còn trống | `docs/ai-native-process.md:85-86` | Sửa thành 120/322 | 2 |
| **A7** AI process | **Lỗi số liệu** | "227 entries" đã cũ: số Entry lớn nhất là 208, có 248 tiêu đề Entry. Dòng "Counts were taken" còn ở `cddb8837` | `docs/ai-native-process.md:4`, `:14` | Cập nhật | 3 |
| **A8** Phân công, video | **Thiếu** video | `docs/team/phan-cong.md` có, không thấy MSSV; file PCCV không còn | `README.md:11` | Như A1 | – |
| **B** Secret, MSSV, PII | **Đạt** | Không thấy key, token, connection string. Các "password" bị bắt là dữ liệu giả trong `tests/`; email là `noreply`; SĐT nằm trong test/CSV test | | Không | 0 |
| **B** Build log | **Lỗi** | Nhiều số trùng (vd. 199, 198, 163, 108), thiếu 72, 109, 111–113 | `docs/build/build-log.md:109`, `:137` | Ghi giới hạn, không đánh số lại | 3 |
| **B** Link nội bộ | **Đạt** | Không có link hay anchor hỏng | | | |
| **C** Chạy thử | **Đạt** | Node 22.22.3: `npm ci` 10s; lint 15s; test 126s (595 file pass, 36 skip; 4832 test pass, 0 fail, 222 skip); build 43s. CI trong report ghi 4827/227 | | Không | 0 |
| **C** Web thật | **Đạt** | `/` chuyển sang `/explore`; `/login`, `/explore`, `/register` đều 200. Cả 4 trang cùng một tiêu đề; `/register` hiện đúng "Đăng ký tài khoản công ty lữ hành". Không đăng nhập | | | |
| **D** GitHub | **Đạt** | 0 PR mở. 16 PR merge hôm nay (423–439, trừ 429) đều có review của người khác tác giả; không kiểm loại và nội dung review | | | |

## Sửa được trước 23:00 (theo thứ tự)

1. Video demo và link trong README.
2. Số liệu trong `docs/ai-native-process.md` (5 phút).
3. User guide dòng 133, 47, 91 (6 phút), rồi các bước còn thiếu (10 phút).
4. BKG FR-007 và F-SCHED-07, IAC BR-022, BKG144, kèm refresh snapshot (khoảng 20 phút).
5. Bỏ chữ `TODO (team)`, xoá dòng deviations lặp, sửa số bảng (12 phút).

## Ghi vào báo cáo là giới hạn

- Chưa có phản hồi từ người dùng thật.
- 120/322 dòng AI log chưa ghi người kiểm.
- Build log trùng và thiếu số.
- `06-physical-data-model.md` chưa đủ bảng, nếu không kịp sửa.
- Chưa đối chiếu lại hành vi AI Tour Matching với spec-AIT.
- AI-25 chưa chạy trên iPhone.
