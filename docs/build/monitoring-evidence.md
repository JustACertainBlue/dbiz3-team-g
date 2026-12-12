# Minh chứng giám sát và logging

Đối chiếu checklist 10 mục ở trang 19 của tài liệu "Monitoring and Logging Standards" (25/11), theo đúng thứ tự và tên. Trạng thái: **Đạt**, **Thay thế** (làm bằng cách khác, có lý do), **Chưa**. Vận hành: [`van-hanh-giam-sat.md`](van-hanh-giam-sat.md). Công cụ: [`tools/observability/`](../../tools/observability/README.md). Build log: Entry 152 (M1), Entry 154 (M3), Entry 158 (M4), Entry 173 (M5).

Ảnh chụp màn hình được Khánh Linh nộp riêng, ngoài repo (không commit ảnh); danh sách ở cuối tài liệu. Trong bảng dưới, "ảnh NN" trỏ tới dòng NN của danh sách đó.

| # | Mục checklist | Trạng thái | Bằng chứng |
|---|---|---|---|
| 1 | JSON logs with UTC time, level, service, message, request id | Đạt | `src/lib/log/index.ts`, `context.ts`; test `tests/unit/obs-logger.test.ts` (trường bắt buộc, `timestamp` UTC kết thúc `Z`, `request_id` chỉ trong ngữ cảnh request); PR #344. Ảnh minh chứng 03 (nộp riêng) |
| 2 | No secrets in logs: no passwords, tokens or personal data | Đạt | `src/lib/log/redact.ts`; tests `obs-redact.test.ts`, `obs-logger.test.ts` ("never writes secrets or chat content", message cũng được che); dòng truy cập không có query, người dùng, IP; M1 còn bỏ nội dung lỗi của OpenRouter và `quota-manager` khỏi log (Entry 152). Giới hạn: kiểm bằng test và rà code, chưa rà toàn bộ log thật trên Render |
| 3 | Request id or traceparent passed on and logged | Đạt (phần nhận và ghi) | `src/lib/observability/request-id.ts`, `http-hook.ts`; tests `obs-request-id.test.ts`, `obs-http-hook.test.ts`: giữ `X-Request-Id` hợp lệ (≤ 64 ký tự `[A-Za-z0-9_-]`) hoặc `traceparent` W3C hợp lệ, thay nếu sai, trả lại trong phản hồi, ghi vào mọi dòng log của request. Giới hạn: app không gọi dịch vụ nào khác bằng HTTP mang `traceparent` đi tiếp (DB và Storage không nhận trace id) |
| 4 | RED metrics per route with Prometheus names | Đạt | `http_requests_total{method,route,status}` và `http_request_duration_seconds{method,route}` (`src/lib/observability/metrics.ts`); `route` là template, tối đa 150 cặp (`route-label.ts`); tests `obs-metrics.test.ts`, `obs-route-label.test.ts`. Ảnh minh chứng 02, 05 (nộp riêng) |
| 5 | One dashboard: golden signals with p50, p95, p99 | Đạt | `tools/observability/grafana-dashboard.json` (12 ô: traffic, lỗi 5xx, p95, lag, p50/p95/p99, p95 theo route, 5xx theo route, pool DB, scanner, DB up, SLO, error budget). Ảnh minh chứng 06 (nộp riêng). Ghi chú: JSON đã parse được; nhập vào Grafana của nhóm đã làm ngày 08/12 |
| 6 | /livez and /readyz with honest status codes | Đạt | `src/app/livez/route.ts` (200, không DB), `src/app/readyz/route.ts` (`SELECT 1`, 503 khi lỗi hoặc timeout 2 s); test `obs-endpoints.test.ts`; Entry 152 ghi lần chạy thật: dừng proxy DB cục bộ thì `/readyz` 503, khôi phục thì 200 trong 10 s. Cảnh 4 của video 25/11 (DB sập mà trang vẫn 200) xử lý ở đây |
| 7 | One SLO with an error budget | Đạt | `van-hanh-giam-sat.md` mục 7 (99,5% không 5xx trong 30 ngày, SLI PromQL, budget 0,5%, chính sách); ô 11 và 12 của dashboard. Giới hạn: Grafana Free chỉ lưu 14 ngày metrics nên ô 30 ngày chỉ đủ dữ liệu của 14 ngày |
| 8 | Two or three symptom alerts, each with severity and runbook | Đạt (6 luật đã tạo tay; luật thứ 7 và 2 ô SLO: Khánh Linh tạo/kiểm tay, xem `van-hanh-giam-sat.md` mục 8) | `tools/observability/alert-rules.yaml` (7 luật, mỗi luật có `severity` page/ticket và `runbook_url`); runbook từng luật ở `van-hanh-giam-sat.md` mục 3. Trên Grafana Cloud 6 luật đã tạo tay ngày 08/12; `HoldExpiryStalledAbsent` là luật thứ 7, thêm tay sau. **Đã kiểm cả chuỗi** bằng cách tạm hạ ngưỡng `HighLatencyP95`: e-mail cảnh báo nhận được với A = 0,80 s; rồi trả về 1 s / 10 m. Ảnh minh chứng 07, 08, 09 (nộp riêng) |
| 9 | Errors with stack traces in an error tracker, e.g. Sentry | **Thay thế** (M4 đã sửa chỗ thiếu) | Không dùng error tracker. Lỗi ghi ở mức ERROR dạng JSON với `error {type, message, stack}`, đọc trong Render Logs và lọc bằng `request_id`. **M4 (Entry 158):** trước đó chỉ 1 route ghi stack; nay mọi nhánh trả 500 trong `src/app/api` đi qua `src/lib/log/route-error.ts` (`logRouteError`, `internalErrorBody`): một dòng ERROR có `route`, `op`, `request_id`, stack đã che (e-mail, URL, token), và body 500 có thêm `reference` = `request_id` = header `X-Request-Id` (code cũ giữ nguyên). **M5 (Entry 173):** body 500 không còn trả `err.message` thô ở 9 nhánh của 7 route (`adm/dashboard`, `ait/preferences/[agencyId]` GET/POST, `ait/sessions` POST/GET, `ait/sessions/[id]`, `prf/agency/[agencyId]` GET, `prf/experience` GET, `demo/handoff`); người dùng thấy "Đã có lỗi hệ thống. Vui lòng thử lại." kèm `reference`, chi tiết chỉ còn trong log; phiên Explore hết hạn thành `ExploreSessionError` (400 như cũ) nên không còn ghi ERROR. Tests M5: `route-error-no-leak.test.ts`, `explore-session-error.test.ts`, luật quét thứ hai trong `route-error-coverage.test.ts`. Lỗi nghiệp vụ (`BookingError`, `MediaError`, `RegistrationError`, `ChatError`, `AuthError`, `HandoffError` 4xx, status khác 500, và lỗi nhập liệu `ZodError`/`SyntaxError`) **không** ghi ERROR. `error.tsx` hiện "Mã lỗi: {digest}". Tests: `tests/unit/route-error.test.ts` (helper: stack, che, request_id), `route-error-routes.test.ts` (BKG, PRF, AIT cũ, `errorResponse`, `chatErrorResponse`, `authResult`), `route-error-coverage.test.ts` (quét: không nhánh 500 nào bỏ qua helper, in file:dòng), `error-page.test.ts`. **Kiểm thật** (`next build` + `next start`, PostgreSQL cục bộ `hab_tmp_m4` qua proxy TLS, 09/12): xem bảng dưới. **Khác nhau theo nhóm, nói đúng thực tế:** (a) nhánh đi qua helper: có stack đã che + `request_id` trong cùng một dòng ERROR; (b) route không có try/catch (16 route, không bọc theo quyết định 09/12): Next in lỗi ra stderr dạng **văn bản thường, không che, không `request_id`**, và dòng truy cập ERROR có `request_id` nhưng không có stack, nối với nhau chỉ bằng thời gian; (c) lỗi server component: Next in message, stack và `digest` ra stderr (cũng không che), trang trả HTTP 200 nên dòng truy cập là INFO. Hạn chế: không gom nhóm lỗi, không đếm lần lặp, chỉ 7 ngày; các giới hạn còn lại sau M5 ở `van-hanh-giam-sat.md` mục 8. Nếu sau này cần: Sentry Free là lựa chọn, phải xin duyệt dependency |
| 10 | A written retention period for each kind of log | Đạt (có một chỗ còn mở) | `van-hanh-giam-sat.md` mục 6: log ứng dụng 7 ngày (Render); metrics 14 ngày (Grafana Free, link nguồn, cần kiểm lại trên trang trực tiếp); `audit_logs` 12 tháng, chưa có xoá tự động (quyết định nhóm 08/12, chưa có trong spec). **Còn mở:** log tương tác EXP (`explore_interactions`, spec-EXP FR-005) chưa có thời hạn được quyết |

### Mục 9: kiểm thật 09/12 (M4)

`next build && next start` (production, Next 14.2.35) trên PostgreSQL cục bộ `hab_tmp_m4` (Postgres.app, proxy TLS, CA tạm, role `hab_app.m4`, không `.env`). Dùng hai file thử tạm (một route handler, một server component) đã gỡ trước khi commit. Số liệu là kết quả đo, không suy luận.

| Trường hợp | stderr / stdout của `next start` | Người dùng thấy |
|---|---|---|
| Route qua helper, ném lỗi lạ | 1 dòng JSON ERROR: `route`, `op`, `request_id`, `error.stack`; e-mail và URL trong message hiện `<email>`, `<url>`; thêm dòng truy cập ERROR cùng `request_id` | HTTP 500, body cũ + `"reference"` bằng `X-Request-Id` |
| Route qua helper, lỗi có `statusCode` 409 | Không có dòng ERROR | HTTP 409, body cũ, không có `reference` |
| Route **không** try/catch ném lỗi lạ | Dòng ` ⨯ Error: …` + stack, **văn bản thường, message còn nguyên e-mail và URL**, không `request_id`; một dòng JSON truy cập ERROR có `request_id`, `status` 500 | HTTP 500 chung của Next |
| Server component ném lỗi lạ | `Error: … { digest: '…' }` + stack, văn bản thường, không che, in 4 lần cho một lần tải; dòng truy cập INFO (trang trả 200) | Trang `error.tsx`: "Mã lỗi: {digest}", không có message; HTML chỉ chứa digest |

### Mục 9: kiểm thật 13/12 (M5)

`next build && next start` (production) trên PostgreSQL cục bộ `hab_tmp_m5` (Postgres.app, migrations đã áp, role tạm `hab_app.m5`, kết nối localhost không TLS theo `scripts/db/config.mjs`, không `.env`, bộ quét tắt). Gây lỗi DB thật bằng cách tạm `REVOKE SELECT ON public.sessions FROM hab_app` rồi gửi cookie `hab_session` tổng hợp (mọi request có cookie này đều đọc bảng `sessions`); trả lại quyền ngay sau đó. DB và role đã xoá. Số liệu là kết quả đo.

| Trường hợp | Log của `next start` | Người dùng thấy |
|---|---|---|
| `GET /api/prf/experience`, `GET /api/ait/sessions`, `POST /api/demo/handoff` khi DB báo lỗi quyền | Mỗi request 1 dòng JSON ERROR `api route failed` có `route`, `request_id`, `error.message` = lỗi Postgres, `error.stack`; thêm dòng truy cập ERROR `status` 500 cùng `request_id` | HTTP 500, body chỉ có "Đã có lỗi hệ thống. Vui lòng thử lại." (handoff: trong `error.message`, `code` `HANDOFF_FAILED` giữ nguyên) và `reference` = `X-Request-Id`. Trước M5 body này chứa nguyên câu lỗi của Postgres |
| `POST /api/explore/events` với cookie `explore_session` không còn tồn tại | Chỉ 1 dòng truy cập INFO `status` 400; **không** có dòng ERROR | HTTP 400, body `{"error":"Unknown Explore session"}` như trước |

## Mục 3 đi cùng lỗi trong video đánh giá 25/11: sửa ở đâu

| Cảnh video | Hiện tượng | Sửa ở | Trạng thái |
|---|---|---|---|
| 1 | Bình thường, lưu lượng khách | Không cần sửa | Làm mốc so sánh |
| 2 | 10 người đăng nhập cùng lúc: p95 `/explore` của khách 28 ms lên 2,8 s, event-loop lag 1,1 s (bcrypt chặn luồng chính) | **M2** (PR #345): bcrypt vào worker thread, kiểm OTP ra ngoài transaction, 503 "Hệ thống đang bận" khi hàng chờ đầy; giám sát bằng `HighEventLoopLag`, `HighErrorRate` | Đã merge (PR #345) |
| 3 | Bảng `sessions` lớn làm trang chậm dần | **#307** (`fix: cut Supabase pooler egress`, đã merge): tra phiên theo `token_hash` | Đã merge; M2 đo lại: 26 / 23,1 / 22,1 ms với 0 / 10.000 / 50.000 dòng phụ |
| 4 | DB sập mà trang vẫn trả 200 | **M1** (PR #344, đã merge): `/readyz` 503, `hab_db_up`, luật `DatabaseUnavailable` | Đã kiểm cục bộ bằng cách dừng proxy DB (Entry 152); chưa thử trên Render |

### Số đo trước/sau của M2

Nguồn: build log Entry của M2 trên nhánh `fix/m2-bcrypt-off-main-thread` (PR #345). Chạy trên máy cục bộ (`next build && next start`, PostgreSQL cục bộ qua proxy TLS, cùng dữ liệu); máy không có k6 nên dùng trình điều khiển Node có cùng lưu lượng (5 khách lặp `/explore` và một trang trải nghiệm, 10 người đăng nhập lặp với mật khẩu đúng; p95 của một lần chạy 25 đến 30 s). **Số này không nói gì về tốc độ trên Render.** Khi PR #345 đổi số entry, đối chiếu lại với bản đã merge.

| Phép đo | Trước (code cũ) | Sau (M2) |
|---|---|---|
| Kịch bản 1, 5 khách: p95 khách | 34 đến 39 ms | 38 đến 40 ms |
| Kịch bản 2, thêm 10 người đăng nhập: p95 khách | **7.369 ms** | **38 đến 55 ms** |
| Kịch bản 2: lag event loop lớn nhất trong cửa sổ 1 s | **1.002 ms** | 206 ms |
| Kịch bản 2: số lượt đăng nhập xong trong 30 s | 20 (p95 17 s) | 128 đến 144 (p95 2,3 đến 2,9 s) |
| Kịch bản 3, trang đã đăng nhập, thêm 0 / 10.000 / 50.000 dòng `sessions` | 28 / 24,5 / 22,2 ms | 26 / 23,1 / 22,1 ms (không đổi do M2; do #307) |
| Test `password-event-loop` (10 lần xác minh cost-12 đồng thời), p99 lag | **1.010 ms** (đỏ) | 11,1 đến 23,5 ms |

Chưa làm: chạy thật 4 kịch bản k6 (`tools/k6/`), mẫu p99 phía server dưới tải, thử pool worker trên CPU thật của Render.

### Ảnh minh chứng (nộp riêng, ngoài repo)

Chín ảnh do Khánh Linh nộp riêng, không nằm trong repo. Tên file và nội dung:

| Ảnh | Chụp gì |
|---|---|
| `01-metrics-401-browser` | Mở `/api/metrics` bằng trình duyệt, không token: 401 (đúng) |
| `02-metrics-curl-200` | `curl` có Bearer vào `/api/metrics`: 200, văn bản Prometheus |
| `03-render-logs-json` | Render Logs: dòng JSON có `timestamp`, `level`, `request_id` |
| `04-grafana-up` | Truy vấn `up` = 1 cho `scrape_job="hanoi-artisan-bridge"` |
| `05-metrics-endpoint-overview` | Trang Metrics Endpoint trong Grafana: đang kéo thành công |
| `06-dashboard-golden-signals` | Dashboard Golden Signals có số liệu |
| `07-alert-rules-normal` | Danh sách luật alert ở trạng thái Normal |
| `08-alert-firing-email` | E-mail khi luật kêu (lần tạm hạ ngưỡng `HighLatencyP95`, A = 0,80 s) |
| `09-alert-resolved-email` | E-mail khi luật hồi phục (đã trả ngưỡng 1 s / 10 m) |
