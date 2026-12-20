# Vận hành và giám sát

Tài liệu cho người trực (hiện là Khánh Linh, nhóm G). Mỗi alert trong `tools/observability/alert-rules.yaml` có `runbook_url` trỏ tới một mục ở phần 3. Cách tạo luật và dashboard trong Grafana: [`tools/observability/README.md`](../../tools/observability/README.md). Bằng chứng đối chiếu checklist môn học: [`monitoring-evidence.md`](monitoring-evidence.md).

## 1. Kiến trúc giám sát trên một trang

```
Người dùng ──► app (Render free, Next.js) ──► Supabase PostgreSQL / Storage
                 │  │
                 │  └─ log JSON (stdout) ───────────────► Render Logs (7 ngày)
                 │
   GET /api/metrics (Bearer METRICS_TOKEN, chỉ đọc bộ nhớ của tiến trình)
                 ▲
                 │ mỗi 60 s
        Grafana Cloud (Metrics Endpoint) ──► dashboard "Golden Signals"
                                         └─► Alerting ──► e-mail (thành viên tổ chức Grafana)

   GET /livez  ──► Render health check (và ping ngoài nếu nhóm đặt): không đụng DB
   GET /readyz ──► người kiểm tay: SELECT 1, timeout 2 s, cache 30 s
```

| Thành phần | Việc | Ghi chú |
|---|---|---|
| App → `/api/metrics` | Metrics Prometheus: `http_requests_total`, `http_request_duration_seconds`, `db_pool_connections`, `hab_hold_expiry_*`, `hab_db_up`, `nodejs_*` | 404 nếu chưa đặt `METRICS_TOKEN`; 401 nếu thiếu hoặc sai Bearer |
| Grafana Cloud | Kéo metrics 60 s/lần, vẽ dashboard, chấm luật alert | Gói Free (xem phần 6) |
| Render Logs | Nơi đọc log JSON | Lọc theo `request_id` hoặc `message` |
| `/livez` | 200 `{"status":"pass"}`, không DB | Render health check trỏ vào đây |
| `/readyz` | 200 hoặc 503 `{"status":"fail","checks":{...}}` | Có `SELECT 1`, tối đa 2 lần/phút nhờ cache 30 s; không dùng cho health check |

**Vì sao giám sát gần như không đọc DB.** Supabase tính egress (dữ liệu ra khỏi DB) và nhóm đã phải cắt egress của pooler (PR #307). Vì vậy: `/api/metrics` chỉ đọc bộ nhớ của tiến trình (cả `db_pool_connections` đọc từ đối tượng pool, không truy vấn); `/livez` không chạm DB; `hab_db_up` lấy từ kết quả của lần quét hold-expiry vốn đã chạy mỗi 60 s và từ `/readyz`. Chi phí DB thêm vào chỉ là một `SELECT 1` khi có người gọi `/readyz`.

## 2. Các điểm cuối: kiểm tay

| Gọi | Kỳ vọng | Nếu khác |
|---|---|---|
| `GET /livez` | 200 | App không chạy hoặc đang khởi động |
| `GET /readyz` | 200; 503 là DB lỗi (`database: error` hoặc `timeout`) hoặc thiếu `DATABASE_APP_URL` (`config: missing`) | Kết quả lỗi được cache 30 s |
| `GET /api/metrics` mở bằng trình duyệt, không token | **401 là đúng** | 404 = chưa có `METRICS_TOKEN` |
| `curl -H "Authorization: Bearer <token>" <url>/api/metrics` | 200, văn bản Prometheus | 401 = token sai, xem mục dưới |

### `/api/metrics` trả 401 cho Grafana

Nguyên nhân hay gặp nhất là token dán vào Render có ký tự xuống dòng ở cuối. Từ M3, server cắt khoảng trắng đầu/cuối của `METRICS_TOKEN` trước khi so, nhưng vẫn nên tạo token sạch:

```bash
openssl rand -hex 32 | tr -d '\n' | pbcopy
```

Dán giá trị đó vào Render (`METRICS_TOKEN`) và vào cấu hình Metrics Endpoint của Grafana (Bearer token), **Save changes + deploy**, rồi **chờ trạng thái "Deploy live"** (biến môi trường mới chỉ có hiệu lực sau deploy). Sau đó `curl` có Bearer phải trả 200. Không bao giờ ghi token vào repo, ảnh chụp hoặc chat.

## 3. Runbook theo alert

Quy ước: **page** = xử lý ngay, kể cả ngoài giờ; **ticket** = xử lý trong giờ làm việc. Mọi truy vấn PromQL dưới đây chạy ở Grafana > Explore. "Báo nhóm" = nhắn nhóm G (hiện nhóm làm một mình, nên là ghi vào build log).

### AppDown

- **Ý nghĩa:** `up{scrape_job="hanoi-artisan-bridge"} == 0` trong 3 phút: Grafana không kéo được `/api/metrics`. Nhãn `job` thật do Grafana đặt (`integrations/metrics_endpoint/<id>-metrics-endpoint-hanoi-artisan-bridge`), tên của nhóm nằm trong `scrape_job`. Mức **page**. Luật này đặt "No data" = Alerting.
- **Kiểm trước:** mở `/livez` bằng trình duyệt. Dashboard: ô Traffic về 0? Render Dashboard: service ở trạng thái Live, Deploying hay Failed? Nếu `/livez` 200 mà Grafana vẫn không kéo được: `curl` có Bearer vào `/api/metrics` (401 = token, xem phần 2). Truy vấn: `up{scrape_job="hanoi-artisan-bridge"}`.
- **Xử lý:** (1) đang deploy hoặc vừa khởi động nguội: chờ 5 phút (xem "App sập và cold start" bên dưới). (2) Service Failed: đọc Render Logs dòng ERROR cuối trước khi sập, rollback về deploy trước. (3) `/livez` 200 nhưng 401 ở metrics: tạo lại token như phần 2. (4) Render free tự ngủ khi không có truy cập: một lần gọi `/livez` đánh thức.
- **Báo nhóm khi:** sập quá 15 phút, hoặc phải rollback.

### DatabaseUnavailable

- **Ý nghĩa:** `hab_db_up == 0` trong 2 phút: lần quét hold-expiry hoặc `/readyz` gần nhất không tới được DB. Mức **page**.
- **Kiểm trước:** `/readyz` (503 với `database: error`, `timeout` hay `config: missing`?). Render Logs, lọc `message` chứa `hold-expiry` hoặc mức ERROR. Supabase Dashboard: project có Paused không, có cảnh báo egress/quota không? Truy vấn: `hab_db_up`, `db_pool_connections`.
- **Xử lý:** xem mục "DB/Supabase không kết nối hoặc hết egress" bên dưới.
- **Báo nhóm khi:** quá 10 phút, hoặc nghi hết quota.

### HighErrorRate

- **Ý nghĩa:** hơn 2% request trả 5xx trong 10 phút, và có tải tối thiểu (hơn 0,01 req/s trong 10 phút) để một request lỗi lúc vắng không làm báo động. Mức **page**.
- **Kiểm trước:** ô "5xx by route" trên dashboard cho biết route nào. Truy vấn: `topk(5, sum by (route) (rate(http_requests_total{status=~"5.."}[5m])))`. Render Logs: lọc mức ERROR, lấy một `request_id` rồi lọc theo nó để xem cả chuỗi (xem phần 5). Kèm theo `hab_db_up` có phải 0 không.
- **Xử lý:** lỗi tập trung một route sau deploy mới: rollback. Lỗi mọi route kèm DB lỗi: coi như DatabaseUnavailable. 503 "Hệ thống đang bận" ở route đăng nhập: xem mục riêng bên dưới.
- **Báo nhóm khi:** cần rollback hoặc lỗi chưa rõ nguyên nhân sau 30 phút.

### HighLatencyP95

- **Ý nghĩa:** p95 hơn 1 s trong 10 phút (không tính `static`). Mức **ticket**.
- **Kiểm trước:** ô "p95 by route (top 8)". Truy vấn: `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{route!="static"}[5m])))`. Có vừa deploy không (cold start, xem bên dưới)? `db_pool_connections{state="waiting"}` khác 0 nghĩa là chờ DB. Event-loop lag có cao không (HighEventLoopLag)?
- **Xử lý:** vừa khởi động nguội: tự hết. Chờ pool: tìm truy vấn chậm hoặc đọc cả bảng (dòng log `legacy full-table write path`). Route cụ thể chậm kéo dài: mở ticket.
- **Báo nhóm khi:** kéo dài quá 1 giờ ngoài giờ deploy.

### HighEventLoopLag

- **Ý nghĩa:** `max(nodejs_eventloop_lag_p99_seconds) > 0.5` trong 5 phút: có việc CPU chặn luồng chính (điển hình là băm mật khẩu bcrypt). Mức **ticket**.
- **Kiểm trước:** có đợt đăng nhập/đăng ký đồng loạt không (`sum(rate(http_requests_total{route=~"/api/auth/.*"}[5m]))`)? p95 của các route khác tăng cùng lúc không?
- **Xử lý:** M2 (PR #345, đang merge) chuyển bcrypt sang worker thread; sau khi M2 vào `main`, lag do đăng nhập sẽ thấp, còn lag cao nghĩa là có việc CPU khác. Render free chỉ có khoảng 0,1 CPU nên lag cao khi cold start là bình thường.
- **Báo nhóm khi:** lag lặp lại ngoài lúc deploy.

### HoldExpiryStalled

- **Ý nghĩa:** `time() - max(hab_hold_expiry_last_success_timestamp_seconds) > 300` trong 5 phút: bộ quét hết hạn giữ chỗ không thành công quá 5 phút. Mức **ticket**. Việc đọc dữ liệu vẫn tự hết hạn các hold đến hạn nên chưa mất dữ liệu.
- **Kiểm trước:** ô "Hold-expiry scanner: seconds since last success". `hab_hold_expiry_runs_total{result="error"}`. Render Logs: lọc mức ERROR quanh thời điểm bắt đầu.
- **Xử lý:** xem mục "Bộ quét dừng" bên dưới.

### HoldExpiryStalledAbsent

- **Ý nghĩa:** `absent(hab_hold_expiry_last_success_timestamp_seconds)` trong 10 phút: không có chuỗi này. Gauge chỉ xuất hiện sau lần quét thành công đầu tiên, nên luật `HoldExpiryStalled` không thấy được trường hợp bộ quét chưa bao giờ chạy. Mức **ticket**. Luật thứ 7, được thêm tay vào Grafana sau 6 luật đầu.
- **Kiểm trước:** Render Logs có dòng `hold-expiry scanner on` sau lần khởi động gần nhất không? App có đang được kéo metrics (`up`)? App vừa khởi động trong 10 phút qua?
- **Xử lý:** xem mục "Bộ quét dừng" bên dưới.

### DbReadsHigh

- **Ý nghĩa:** `sum(rate(db_read_bytes_estimate_total[1h])) > 1500` trong 30 phút: app đọc từ PostgreSQL với tốc độ đủ để vượt khoảng 3,9 GB trong 30 ngày (Supabase Free cho 5 GB egress mỗi kỳ). Mức **ticket**. Số byte là ước lượng của app (giá trị + 4 byte mỗi ô), không phải đồng hồ của Supabase; so lại với Supabase > Usage khi cần.
- **Kiểm trước:** ô 14 "DB read bytes per day by table" chỉ ra bảng nào; ô 13 cho số dòng. Tách theo thao tác: `sum by (table, op) (rate(db_rows_read_total[1h]))`. `op="all"` hay `legacy_*` tăng theo lượt xem trang là có chỗ đọc cả bảng; `select`/`where` tăng theo số tab đang mở là do AutoRefresh / polling.
- **Xử lý:** tìm chỗ đọc trong code (`grep -rn "all('<bảng>')" src`), đổi sang `where` / `select` / `countBy` hoặc `catalogRows` (cache 5 phút). Supabase > Reports > Query Performance cho câu SQL cụ thể. Egress đã vượt quota: xem 4.1.

## 4. Bốn tình huống riêng

### 4.1 DB/Supabase không kết nối hoặc hết egress

Dấu hiệu: DatabaseUnavailable; `/readyz` 503; HighErrorRate; `hab_db_up 0`.

1. `/readyz`: `database: timeout` (DB chậm hoặc mạng), `database: error` (từ chối hoặc sai thông tin), `config: missing` (thiếu `DATABASE_APP_URL`, lỗi cấu hình sau deploy).
2. Supabase Dashboard: project Paused? Có thông báo vượt egress hoặc quota? Hết egress thường làm truy vấn lỗi hoặc rất chậm.
3. Render Logs: lỗi đã được che thông tin nhạy cảm (không có chuỗi kết nối). Lọc theo mức ERROR.
4. Xử lý: project Paused thì Restore trong Supabase; hết egress thì đợi chu kỳ tính phí hoặc nâng gói, và tìm nguồn đọc quá nhiều (dòng `legacy full-table write path`, kiểm `egress-budget` và `docs/build/drafts/egress-audit.md`). Sai thông tin kết nối sau khi đổi mật khẩu: cập nhật biến môi trường rồi deploy lại (không dán vào chat/repo).
5. Phục hồi: `/readyz` về 200 trong tối đa 32 s sau khi DB trở lại (cache 30 s); `hab_db_up` về 1 ở lần quét kế tiếp; không cần restart app. Điều này đã kiểm trên bản chạy thật cục bộ (build log Entry 152).
6. Trong lúc DB mất, trang tĩnh vẫn có thể 200 nhưng chức năng ghi/đọc dữ liệu lỗi: người dùng thấy lỗi, nên `/readyz` mới là chỉ báo đúng, không phải `/livez`.

### 4.2 App sập và cold start

- Render free tự ngủ khi không có truy cập và khi thức dậy hoặc vừa deploy sẽ chạy nguội: chậm, vài request đầu có thể bị chậm hàng giây.
- **Cold start sau deploy (quan sát 08/12, 18:42–18:46):** p95 khoảng 4 s, p99 khoảng 5 s; `/login`, `/register`, `/api/auth/session` khoảng 8 s; pool tăng lên 5 kết nối; tự hồi phục sau vài phút. `HighLatencyP95` có pending 10 phút nên **không báo** trong trường hợp này; đó là hành vi mong muốn.
- Phân biệt: chậm rồi hết = cold start (không làm gì); `/livez` không trả lời quá 3 phút = AppDown (mục 3).
- Nếu service Failed sau deploy: Render Logs, dòng cuối trước khi thoát; rollback deploy trước.

### 4.3 Bộ quét hold-expiry dừng

- Bộ quét chỉ bật trên Render production hoặc khi `HAB_ENABLE_SCHEDULERS=1` (và `HAB_DISABLE_SCHEDULERS=1` luôn tắt). Dòng log lúc khởi động `hold-expiry scanner on` có trường `reason` nêu công tắc nào quyết định.
- `HoldExpiryStalled` (có chuỗi nhưng quá cũ): lần quét lỗi liên tục, thường do DB (mục 4.1). Xem `hab_hold_expiry_runs_total{result="error"}` tăng không và log ERROR đã che thông tin.
- `HoldExpiryStalledAbsent` (không có chuỗi): bộ quét chưa bao giờ thành công. Kiểm công tắc ở trên, kiểm dòng `hold-expiry scanner on`, kiểm app mới khởi động.
- Hậu quả thực: các booking On hold quá hạn không tự Cancelled ở nền, nhưng đường đọc vẫn hết hạn khi có người xem; không mất dữ liệu.
- Xử lý: khắc phục nguyên nhân (thường là DB) hoặc restart service; bộ quét tự chạy lại và tự hồi phục trong cùng tiến trình.

### 4.4 Nhiều người đăng nhập cùng lúc: 503 "Hệ thống đang bận"

- Bối cảnh: video đánh giá 25/11 cảnh 2: 10 người đăng nhập cùng lúc làm p95 trang khách từ 28 ms lên 2,8 s và lag event loop lên 1,1 s, vì bcrypt chạy trên luồng chính. M2 (PR #345, **đang merge**) đưa bcrypt vào pool worker thread; khi hàng chờ (32) đầy hoặc quá 10 s, trả **503 + `Retry-After` + "Hệ thống đang bận, vui lòng thử lại"** (không bao giờ trả "sai thông tin đăng nhập"). Nội dung này chỉ đúng sau khi M2 vào `main`.
- Đây là hành vi bảo vệ, không phải lỗi: nó giữ trang khách mượt. Nhưng nhiều 503 ở `/api/auth/*` làm `HighErrorRate` kêu.
- **Kiểm trước:** `sum by (route, status) (rate(http_requests_total{route=~"/api/auth/.*"}[5m]))`; lag event loop; có đợt đăng ký/đăng nhập đồng loạt (sự kiện, demo) không?
- **Xử lý:** không cần restart. Báo người dùng chờ vài giây rồi thử lại. Render free chỉ khoảng 0,1 CPU: worker giữ trang khách mượt nhưng không làm đăng nhập nhanh hơn. Nếu lặp lại thường xuyên: ticket nâng gói hoặc chỉnh kích thước pool/hàng chờ.

## 5. Cách đọc log

Mỗi sự kiện là một dòng JSON trên stdout/stderr, đọc trong Render Dashboard > Logs.

| Field | Ý nghĩa |
|---|---|
| `timestamp` | UTC, kết thúc bằng `Z` |
| `level` | DEBUG, INFO, WARN, ERROR (mặc định ghi từ INFO, đổi bằng `LOG_LEVEL`) |
| `service`, `env`, `version` | Dịch vụ, môi trường, phiên bản |
| `message` | Câu cố định để lọc |
| `request_id` | Mã của request; cũng có trong header phản hồi `X-Request-Id` |
| các field khác | Ví dụ `method`, `route`, `status`, `duration_ms` ở dòng truy cập |
| `error {type, message, stack}` | Có khi là lỗi, kèm stack trace |

Dòng truy cập không chứa query, người dùng hay IP. Mật khẩu, token, cookie, nội dung chat, nội dung file, e-mail và số điện thoại đã được che (`src/lib/log/redact.ts`). Không có dòng truy cập cho `/api/metrics`, `/livez`, `/readyz` và file tĩnh; status 5xx ghi ở mức ERROR.

**Ví dụ lọc.** (Cách tìm theo mã tham chiếu: mục 5.1.) Người dùng báo lỗi: lấy `X-Request-Id` từ phản hồi (hoặc từ dòng ERROR), rồi trong ô tìm của Render Logs gõ giá trị đó. Sẽ thấy dòng truy cập và mọi dòng log cùng request. Lọc theo `message`: gõ `legacy full-table write path` hoặc `hold-expiry scanner on`. Lọc lỗi: gõ `"level":"ERROR"`. Cách này đúng với tìm chuỗi trong Render; không cần cú pháp truy vấn.

**Hai chuỗi bắt buộc khi deploy.** Sau mỗi deploy kiểm hai chuỗi trong log khởi động và vận hành:

1. `hold-expiry scanner on`: bộ quét đã bật (nếu thiếu: mục 4.3).
2. `legacy full-table write path`: **không được thấy** trong lưu lượng bình thường; nếu có, một nơi trong code đang ghi theo đường cũ đọc cả bảng (tốn egress); dòng này nêu `kind`, `table`, `where` để tìm nơi gọi.

### 5.1 Tìm lỗi theo mã tham chiếu

Người dùng báo một mã (hoặc bạn thấy `reference` trong phản hồi 500). Có hai loại mã; **kết quả dưới đây đo ngày 09/12 bằng `next build && next start` trên PostgreSQL cục bộ** (xem `monitoring-evidence.md`, mục 9).

| Người dùng báo | Là gì | Cách tìm trong Render Logs |
|---|---|---|
| `reference` trong body JSON của một API 500 (hoặc header `X-Request-Id`) | `request_id` | Gõ giá trị đó vào ô tìm. Thấy dòng `"message":"api route failed"` (có `route`, `op`, `error.type`, `error.message`, `error.stack` đã che) và dòng `"message":"http request"` của cùng request. Từ M5, người dùng chỉ thấy câu chung "Đã có lỗi hệ thống. Vui lòng thử lại." kèm `reference`; chi tiết lỗi **chỉ** nằm trong dòng log này |
| "Mã lỗi: 1234567890" trên trang "Không thể tải nội dung" | `digest` của Next | Gõ số đó vào ô tìm: Next in `digest: '1234567890'` kèm message và stack ra stderr, đúng một mã cho một lỗi (một lần tải có thể in nhiều lần). **Không có `request_id`** và dòng này **không phải JSON, không được che**: không dán nguyên dòng vào chat hay ticket |

Ba giới hạn cần biết:

1. Lỗi server component trả **HTTP 200** (trang truyền dần), nên dòng truy cập là INFO và **không vào số 5xx** của `HighErrorRate`. Chỉ tìm được bằng `digest`.
2. 16 route không có try/catch (`explore`, `auth/*-password`, `adm/villages`, …) không đi qua helper: stack do Next in ra **không che, không `request_id`**. Tìm bằng thời gian của dòng truy cập ERROR (`request_id`, `status` 500) rồi xem dòng ` ⨯ Error:` ngay gần nó. Chưa bọc vì đổi nhiều file; ghi nhận là việc sau.
3. Lỗi nghiệp vụ (409, 403, 503 "Email chưa được cấu hình", lỗi nhập liệu) **không** có dòng `api route failed`; chúng là câu trả lời bình thường, chỉ có dòng truy cập. Từ M5, phiên Explore hết hạn (`Unknown Explore session`, 400 ở `/api/explore/events`) cũng thuộc nhóm này (`ExploreSessionError`), nên không còn dòng ERROR cho cookie `explore_session` cũ.

### 5.2 Người dùng thấy gì khi API lỗi 500 (M5)

Mọi nhánh 500 trong `src/app/api` trả câu chung **"Đã có lỗi hệ thống. Vui lòng thử lại."** (hằng `INTERNAL_ERROR_MESSAGE` trong `src/lib/log/route-error.ts`), giữ nguyên tên field, `code`, status, và thêm `reference`. Không bao giờ trả `err.message` thô (có thể chứa chuỗi kết nối, SQL, đường dẫn). Lỗi nghiệp vụ có status khác 500 (ví dụ `AgencyError` 404, `HandoffError` 403, "Forbidden" của dashboard ADM 403) giữ nguyên message của nó. Riêng AIT `errorResponse` và IAC `chatErrorResponse` đã có câu chung riêng từ trước, giữ nguyên. Test giữ luật này: `tests/unit/route-error-no-leak.test.ts` (ném `Error("postgres://…")` ở 9 nhánh của 7 route: body không chứa chuỗi đó, có `reference`, log có stack đã che) và luật quét thứ hai trong `route-error-coverage.test.ts` (in `file:dòng` nếu một nhánh 500 dùng `err.message || …` hoặc `error instanceof Error ? error.message : …`).

## 6. Thời hạn lưu

Có ba loại "log" khác nhau, không lẫn lộn:

| Loại | Dùng để | Nằm ở đâu | Lưu bao lâu | Ghi chú |
|---|---|---|---|---|
| Log kỹ thuật của ứng dụng (JSON) | Chẩn đoán lỗi | Render Logs | **7 ngày** (gói Hobby/Free của Render) | Không chứa dữ liệu cá nhân; không tự lưu ở nơi khác |
| Metrics | Dashboard, alert, SLO | Grafana Cloud Free | **14 ngày** (xem nguồn bên dưới) | Gói trả phí 13 tháng |
| Audit nghiệp vụ (`audit_logs`) | Ai làm gì trên dữ liệu nghiệp vụ | Bảng `audit_logs` trong DB | **12 tháng**; **chưa có xoá tự động** | Quyết định của nhóm (08/12), chưa có trong spec; tham khảo ví dụ 12 tháng cho audit log trong tài liệu môn học |
| Log tương tác EXP (`explore_interactions`) | Gợi ý cá nhân hoá (spec-EXP FR-005) | Bảng trong DB | **Chưa có thời hạn được quyết** | Spec không nêu số ngày; cần nhóm quyết, xem câu hỏi mở ở đầu build log Entry 154 |

Nguồn thời hạn Grafana: [Grafana Pricing](https://grafana.com/pricing/) (gói Free: 10.000 chuỗi hoạt động, lưu 14 ngày; gói trả phí 13 tháng) và [tài liệu giá log](https://grafana.com/docs/grafana-cloud/platform/pricing-and-usage/logs/) (tối thiểu 14 ngày cho tài khoản Free, đã dùng khi tra cứu 08/12). Số này lấy từ kết quả tra cứu ngày 08/12 và các trang giá có thể đổi: **kiểm lại trên trang trực tiếp trước khi nộp**. Trạng thái: đã tra, chưa kiểm bằng giao diện Grafana của nhóm.

Hệ quả: truy vấn 30 ngày (SLO) ở Grafana Free chỉ có dữ liệu thật của 14 ngày gần nhất.

## 7. SLO và error budget

**SLO:** 99,5% request không trả 5xx trong cửa sổ 30 ngày. Không tính `/livez`, `/readyz`, `/api/metrics` và file tĩnh (`static`).

**SLI (PromQL):**

```promql
100 * (1 - (
  (sum(increase(http_requests_total{status=~"5..",route!~"/livez|/readyz|/api/metrics|static"}[30d])) or vector(0))
  / sum(increase(http_requests_total{route!~"/livez|/readyz|/api/metrics|static"}[30d]))
))
```

**Error budget:** 0,5% số request trong 30 ngày. Phần còn lại (%) = `100 × (1 − tỉ lệ_5xx / 0,005)`; 100% là chưa tiêu gì, 0% là hết, âm là vượt. Ví dụ 100.000 request trong 30 ngày cho phép tối đa 500 request 5xx; đã có 120 thì còn 76%. Hai ô tương ứng ở cuối dashboard: "SLO: requests without 5xx (30 d)" và "Error budget left (30 d)".

**Chính sách:**
- Còn budget: làm tính năng mới như bình thường.
- Hết budget (còn ≤ 0%): dừng tính năng mới, ưu tiên sửa ổn định (nguyên nhân 5xx hàng đầu theo `topk(5, sum by (route) (increase(http_requests_total{status=~"5.."}[30d])))`) cho đến khi budget dương lại.
- Còn dưới 25%: ô chuyển cam; không đưa thay đổi rủi ro cao (migration, đổi pipeline đăng nhập) trong giai đoạn này.

**Hạn chế (nói thẳng):** counter về 0 mỗi lần restart/deploy, `increase()` xử lý được điều đó, nhưng khoảng thời gian app ngủ hoặc không được kéo metrics không có số; Grafana Free chỉ giữ 14 ngày nên ô 30 ngày chỉ phản ánh tối đa 14 ngày dữ liệu; và 503 do chủ ý ("Hệ thống đang bận") cũng tính là 5xx.

## 8. Giới hạn còn lại (sau M5, 13/12)

Những điểm dưới đây đã biết và **chưa** sửa; ghi để người trực không đi tìm sai chỗ.

1. **stderr của Next không được che.** Route không có try/catch và lỗi server component được Next in ra stderr dạng văn bản thường, không qua `src/lib/log/redact.ts`, không có `request_id` (mục 5.1). Muốn che phải có hook `onRequestError`, chỉ có từ Next 15; dự án ở lại Next 14.2.35 đến sau MVP RC theo `docs/adr/0002-next14-advisories.md`, nên chỉ sửa được khi nâng cấp. Đến lúc đó: không dán nguyên dòng ` ⨯ Error:` vào chat hay ticket.
2. **Lỗi server component trả HTTP 200.** Trang truyền dần nên dòng truy cập là INFO, không vào số 5xx của `HighErrorRate` và SLO. Bù bằng `/readyz` (503 khi DB lỗi) và luật `DatabaseUnavailable`; lỗi trang lẻ chỉ tìm được bằng `digest` (mục 5.1).
3. **Grafana: việc làm tay.** Luật thứ 7 `HoldExpiryStalledAbsent` (trong `tools/observability/alert-rules.yaml`) và hai ô SLO "SLO: requests without 5xx (30 d)" và "Error budget left (30 d)" của dashboard cần Khánh Linh tạo hoặc kiểm tay trên Grafana Cloud; repo không đẩy được cấu hình lên Grafana.
4. **Explore còn vài lỗi nhập liệu không có kiểu.** `ExploreRuntime.recordEvent` vẫn ném `Error` thường cho "Experience is not eligible for discovery", "Protected action requires Agency permission" và "Invalid duration"; `/api/explore/events` trả 400 với message đó (không đổi) nhưng vẫn ghi một dòng ERROR. M5 chỉ đổi phiên hết hạn (trường hợp hay gặp nhất). Cũng ở route này: một lỗi lạ (ví dụ DB) vẫn trả **400 kèm message thô**, vì nhánh đó không phải 500 nên nằm ngoài phạm vi M5.
5. **`authResult`** (AUT) trả 400 "Không thể hoàn tất yêu cầu." cho lỗi lạ: không lộ message, nhưng lỗi hạ tầng bị tính là 4xx, không vào 5xx.
