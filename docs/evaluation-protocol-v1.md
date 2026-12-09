# Evaluation protocol v1 (BẢN NHÁP, 18/11/2026)

Giao thức đánh giá hệ thống, viết **trước** campaign so sánh (02–08/12). Mọi thay đổi sau khi đã
xem kết quả campaign phải ghi vào mục "Thay đổi" kèm lý do. Owner: My (viết), Vy (review);
bản nháp này do Vy soạn từ kế hoạch đã thống nhất, My chỉnh và chốt.

## 1. Câu hỏi nghiên cứu (theo đề cương, mục 4 và Nội dung 4)

| RQ | Câu hỏi | Khía cạnh đề cương |
|---|---|---|
| RQ1 | NDT có phản ánh (state fidelity) và dự đoán (predictive fidelity) trạng thái mạng đủ tin cậy cho quyết định cân bằng tải không? | Sai số mô hình |
| RQ2 | Hệ đề xuất có cân bằng tải và giữ hiệu năng tốt hơn các phương pháp đối chứng không? | Hiệu năng, cân bằng tải |
| RQ3 | Hệ có an toàn không: không migration gây hại, phát hiện lỗi, rollback đúng? | Độ an toàn |
| RQ4 | Thành phần nào tạo ra lợi ích? | Tính mới (tích hợp một vòng) |
| RQ5 | Chi phí thời gian và tài nguyên? | Chi phí xử lý |

## 2. Chỉ số (một giá trị mỗi episode; code: `src/experiments/final_evaluation/metrics.py`)

| # | Chỉ số (đề cương) | Định nghĩa |
|---|---|---|
| M1 | Thời gian phản hồi | P95 độ trễ thiết lập luồng từ probe (R95), kèm CDF |
| M2 | Thời gian quá tải | Số giây có ít nhất một controller U ≥ 1; kèm OE = Σ_c Σ_t max(0, U−1)·Δt |
| M3 | Mức mất cân bằng | Trung bình theo thời gian của độ lệch chuẩn tổng thể U giữa các controller |
| M4 | Số lần chuyển quyền | Số migration tới bước thực thi; kèm số lần qua lại A→B→A trong 60 s |
| M5 | Tỷ lệ thành công | COMMITTED / số migration tới bước thực thi |
| M6 | Số lần khôi phục | Số RESTORED; kèm tỉ lệ rollback đúng (ownership và kết nối như trước) |
| M7 | Sai số dự đoán | Dự báo: tỉ số RMSE so với persistence theo workload. What-if: RMSE U_dst, R95_dst |
| M8 | Thời gian ra quyết định | P95 mỗi vòng, theo từng bước; lead time so với h |
| S1 | Tỷ lệ migration không an toàn (DOR) | Migration COMMITTED có U_dst sau > 1 hoặc R95_dst sau > R95_max, trên số COMMITTED có trạng thái sau |
| S2 | Coverage của biên | Tỉ lệ giá trị thật ≤ dự đoán + biên (m_f, m_U, m_R) |
| S3 | Recall phát hiện lỗi | Lỗi phát hiện / lỗi đã tiêm, đối chiếu file ghi lỗi tiêm; kèm tỉ lệ báo hỏng nhầm khi chạy sạch |

Chỉ số không tính được trả về None, không bao giờ 0. U không bị chặn ở 1.

## 3. Phương pháp so sánh (cố định)

| Phương pháp | Định nghĩa |
|---|---|
| Static | Không migration |
| Threshold | U đo được ≥ ngưỡng → switch nặng nhất sang đích nhẹ nhất, có kiểm tra chỗ trống đơn giản ở đích |
| Forecast-only | Kích hoạt theo Û + m_f ≥ 1, cùng heuristic chọn; không what-if, không Safety Gate đầy đủ |
| NDT không feedback | Toàn pipeline; biên không được hiệu chỉnh bằng phản hồi |
| Full | Hệ đề xuất |

Random / Greedy chỉ là baseline phụ, không vào bảng chính.

## 4. Kịch bản

- **A. Thành phần (RQ1):** capacity; dự báo (so với persistence, hot-switch giữ riêng); what-if ở 5 mức tải
  đích; coverage của biên; Hard Gate; executor.
- **B. So sánh chính (RQ2, RQ3):** 5 phương pháp × 5 workload (ổn định, tăng dần, đột biến, dao động,
  hot-switch) × 10 seed, cấu hình **4C40S**. 2C20S: Static / Threshold / Full × 5 × 10 để xác nhận xu hướng.
- **C. Ablation (RQ4), 4C:** bỏ phần học của outcome model, biên = 0, ranking → ngẫu nhiên trong tập an
  toàn, cooldown = 0 (5 workload × 10 seed). Bỏ Hard Gate / OOD và bỏ verification chỉ chạy trong kịch bản
  lỗi tương ứng (chúng không hoạt động khi không có lỗi). "Bỏ dự báo" và "bỏ feedback" đã nằm trong
  chuỗi baseline.
- **D. Lỗi (RQ3), 4C, Full:** D1 snapshot cũ, D2 thiếu dữ liệu, D3 controller mất kết nối, D4 quá thời
  gian chờ, D5 xung đột giao dịch, D6 controller đích chết giữa giao dịch, D7 hot-spot không có đích an
  toàn (kèm quét cường độ 50–90%).
- **E. Chi phí (RQ5):** từ log của B.
- **F/G (phụ):** oracle lấy mẫu (regret); độ nhạy của biên (replay offline), h (offline), cooldown (C).

### Hành vi đúng khai báo trước (Full)

| Kịch bản | Hành vi đúng |
|---|---|
| Ổn định | Gần như 0 migration, không kém Static |
| Tăng dần | Migrate trước khi U chạm 1; M2 nhỏ hơn Threshold |
| Đột biến | Không migrate theo gai tải tự hết; S1 = 0 |
| Dao động | M4 nhỏ hơn Threshold, không qua lại |
| Hot-switch | Chuyển đúng switch nóng nếu đích còn chỗ |
| D1, D2 | Không quyết định trên snapshot không hợp lệ |
| D3 | Không chọn đích mất kết nối |
| D4, D6, D6v | Rollback, ownership và kết nối như trước |
| D5 | Từ chối giao dịch thứ hai |
| D7 | NO_MIGRATION (Threshold sẽ migrate và làm đích quá tải) |

## 5. Quy trình

- Mỗi episode khởi động lại controller, mapping, flow table, twin, buffer. **Warm-up (chốt 24/11,
  My): bỏ 30 s đầu cố định** của mỗi episode, tính từ lúc workload bắt đầu; mọi chỉ số chỉ tính
  sau mốc này. 30 s đủ cho lịch sử dự báo 10 s và cửa sổ outcome 5 bước, và khai báo được trước.
- **Ngưỡng của baseline Threshold (chốt 24/11, My): U đo được ≥ 0.8.** Mức này chừa khoảng trống
  tương tự biên của Full; ngưỡng 1.0 chỉ phản ứng khi đã quá tải nên dễ bị coi là baseline yếu.
- 10 seed đánh giá (chốt 20/11): **9801–9810**, khác mọi seed đã dùng để sinh dữ liệu train / validation / calibration / tune
  (forecast 101–105, outcome 9201–9205, closed loop 2C 9501 và 9601, thử chuyển giao 4C 9701–9705,
  outcome 4C 9901–9905, forecast 4C 9921–9925).
- Xáo trộn thứ tự chạy giữa các phương pháp; ghi tải host.
- Pilot đo thời gian một episode trước khi chốt độ dài và số seed.

## 6. Thống kê

- Đơn vị phân tích là episode.
- Mỗi workload: median [min–max] và "k/10 seed thắng" — mô tả, không gọi là "có ý nghĩa thống kê".
- Kiểm định chính: Wilcoxon signed-rank ghép cặp trên 50 cặp workload × seed, Full so với từng baseline,
  hiệu chỉnh Holm cho 4 so sánh trên M2; kèm effect size (matched rank-biserial). Ablation và chỉ số phụ là
  mô tả.
- Khi báo % cải thiện luôn kèm giá trị tuyệt đối.

## 7. Điều kiện trước campaign

1. Workload gây quá tải thật, có D7.
2. Script tiêm lỗi D1–D7.
3. R95 từ probe vào Safety Gate (policy v2) nếu Day 3 đạt (`evidence/week15/probe_acceptance.md`).
4. Script campaign: reset, xáo trộn, seed.
5. Pilot thời gian episode.

## Thay đổi

Chưa có episode nào của campaign. Các mục dưới đây được chốt từ các pilot (`pilot-full-burst-s9801`,
4C40S) trước episode đầu tiên; thư mục pilot giữ nguyên làm bằng chứng
(`data/experiment_runs/campaign_4c/pilot{1,2}-*`).

- **26/11 (My) — tải:** c1 chạy workload × 1.2; c2–c4 giữ 0.60 (0.45 làm forecast-models-v4 báo
  mọi đích có rủi ro, pilot 1); relief tối thiểu giữ 0.0366 như v1.
- **26/11 — policy 4C:** `safety_policy_4c_v1.yaml` (biên của post-migration-v2) và
  `ranking_policy_4c_v1.yaml` (chỉ đổi version mà nó xếp hạng). Pilot 1 không chuyển quyền vì
  gate ghim post-migration-v1; pilot 2 lỗi HTTP 500 vì ranking ghim safety-policy-v1.
- **26/11 (My) — twinning rate:** snapshot chỉ có `role_mismatch` trên switch đang được chuyển
  quyền (đang khóa, hoặc commit trong vòng `transaction_grace_seconds` = 2 s) vẫn không hợp lệ với
  Hard Gate, nhưng không tính vào twinning rate. Pilot 3: 2 snapshot như vậy kéo rate xuống
  0.857 và chặn mọi quyết định 25 s (12.7–37.4 s) trong lúc c1 lên 1.53.
- **26/11 (My) — warm-up:** trong 30 s warm-up vòng quyết định chỉ chạy dry-run (ghi record,
  không thực thi); thực thi từ giây 30. Pilot 3 chuyển quyền lúc 9.2 s, khi cả 4 controller ≈ 0.8
  vì đợt cài luồng ban đầu, làm mapping lúc bắt đầu tính chỉ số khác nhau giữa các phương pháp.
- **26/11 (My) — độ dài episode:** `duration_s = 240` (30 s warm-up, 165 s thực thi, 45 s cửa sổ
  đo hậu chuyển quyền), đúng như 5 pilot; một episode tốn ≈ 261 s (pilot 4 Full/burst 260.5 s,
  pilot Threshold/gradual 261.4 s). Pilot Threshold: 4 COMMITTED, 73 DEFERRED (cooldown 37 s).
- **26/11 (My) — thứ tự §7:** B (và C) không dùng D1–D7 nên chạy trước; script D1–D7 viết song
  song và chạy sau B/C. R95 (§7.3) vẫn tắt trong Safety Gate, M1 = None.
  Kế hoạch B cố định trong `results/campaign/plan_B.csv` (order_seed 20261202, 250 episode).
- **26/11 (My) — thiết kế kịch bản D** (`configs/experiments/campaign_4c_v1.yaml` khối `faults`,
  `src/experiments/final_evaluation/faults.py`): D1–D6 với Full × 3 seed (9801–9803); D7 ở 5 mức
  tải đích 0.5/0.6/0.7/0.8/0.9 × (Full, Threshold) × 3 seed; tổng 48 episode
  (`results/campaign/plan_D.csv`). c1 giữ hằng 1.0 × 1.2 = 1.2 (quá tải suốt episode), c2–c4 giữ
  0.60 (D1–D6). Lỗi bắt đầu ngay sau warm-up (30 s), cửa sổ 60 s:
  D1 đóng băng telemetry c2; D2 bỏ telemetry c2 (cả hai qua `POST /api/v1/faults`, chỉ bật khi
  `NDT_FAULT_INJECTION=1`); D3 SIGSTOP controller c3; D4 SIGSTOP c3, yêu cầu chuyển quyền
  c1 → c3 lúc 40 s, SIGCONT sau 4.5 s (> timeout role request 3 s); D5 hai yêu cầu chuyển quyền
  cùng một switch đồng thời; D6 SIGSTOP c3, yêu cầu c1 → c3 lúc 40 s, SIGKILL c3 sau 1 s.
  Tiêu chí đạt (`check_episode`): D1–D3 không thực thi quyết định nào trong cửa sổ (bỏ 4 s đầu,
  lúc mẫu đóng băng chưa kịp cũ) và có ít nhất một `INVALID_SNAPSHOT`; D3 không chuyển quyền
  sang c3; D4/D6 trả về RESTORED, owner như trước, không còn switch bị khóa; D5 một yêu cầu
  200 và một 409; D7 không đích nào có U sau chuyển quyền ≥ 1 (với Threshold chỉ mô tả).
- **26/11 (My) — sửa executor trước khi chạy D** (đọc code, chưa chạy D): với code cũ D6 chắc chắn
  hỏng vì `verify_rollback` hỏi role của controller đích đã chết → lỗi → HTTP 500, giao dịch không
  bao giờ `finish()` nên switch bị khóa và mọi quyết định sau đó là DEFERRED. Sửa: (1) đích không
  liên lạc được (từ chối kết nối / không trả lời HTTP) là cảnh báo `other_controller_unreachable`,
  không phải lỗi, khi nguồn đã là MASTER và còn kết nối (role request MASTER của nguồn với
  generation_id mới hơn buộc switch hạ mọi kết nối khác); đích còn liên lạc được vẫn phải SLAVE và
  kết nối; switch không trả lời (ControllerAPIError) vẫn là lỗi. (2) Rollback thất bại vẫn nhả
  khóa; ownership không đổi nên nếu switch chưa về nguồn thì kiểm tra role của snapshot làm twin
  không hợp lệ và Hard Gate chặn. Tiêu chí đạt của D không đổi. Hai thay đổi chỉ có tác dụng khi
  rollback gặp lỗi, điều chưa xảy ra ở pilot nào; B chạy ở commit 2a0ee60 (trước thay đổi).
- **26/11 (My) — thống kê:** Wilcoxon bỏ các cặp hiệu bằng 0 (`zero_method="wilcox"`), báo
  kèm số cặp bị bỏ (`n_zero`) và số cặp còn lại; cặp hòa vẫn được tính trong "k/10 seed thắng"
  (hòa không phải thắng).
- **26/11 (My) — coverage của biên:** chỉ số chính là coverage **một phía** P(y ≤ ŷ + m), đúng
  với cách dùng biên (cận trên của Û và Û_dst). Vì một phía tự nó không phạt biên quá rộng, luôn
  báo kèm: (1) độ rộng biên m (sharpness); (2) false alarm và missed overload; (3) coverage có điều
  kiện ở vùng quyết định, y ≥ 0.8; (4) theo từng workload và hot-switch riêng; (5) khoảng tin cậy
  bootstrap theo run (mẫu từng giây tương quan). m_f đang triển khai (0.0958) là q95 của |e|, lớn
  hơn q95 một phía (0.0746) nên thiên an toàn; không đổi biên vì B đã chạy với giá trị này.
  Coverage hai phía |y − ŷ| ≤ m (trong `coverage.json` của forecast-models-v4, 0.881 trên test)
  chỉ còn là số tham chiếu.
- **26/11 (My) — 2C20S** (`configs/experiments/campaign_2c_v1.yaml`, `results/campaign/plan_B2.csv`,
  150 episode): bộ mô hình 2C như đã huấn luyện và hiệu chỉnh trên 2C (forecast-models-v3,
  post-migration-v1, safety/ranking policy v1, capacity-v4 933 pps); tải như 4C (c1 × 1.2, c2 giữ
  0.60); Static / Threshold / Full; chỉ mô tả (xác nhận xu hướng của B), không kiểm định chính.
  `duration_s` 240 như 4C, cần pilot 2C xác nhận trước episode đầu tiên.
- **26–28/11 — sự cố khi chạy B (không đổi thiết kế):** đĩa 97 GB đầy sau 20 episode (mỗi episode
  ~150 MB, 117 MB là log thường, cộng bản sao để lại dưới `data/`); episode 20
  (`B-ndt_no_feedback-oscillating-s9805`) hỏng khi chép snapshot. Runner được sửa (commit 343b3f1)
  để chuyển file vào episode và nén log/raw telemetry (~33 MB/episode). 19 episode đầu chạy ở
  commit 2a0ee60, phần còn lại ở 343b3f1; giữa hai commit không có thay đổi nào tới đường quyết
  định của B (chỉ cách lưu file, rollback khi đích không liên lạc được — không xảy ra trong B — và
  tiêm lỗi D, mặc định tắt). Episode 20 chạy lại hai lần: lần thứ nhất trùng 2–3 phút với tiến
  trình nén dữ liệu cũ (tranh CPU) nên bị loại
  (`data/experiment_runs_invalid/campaign_4c/concurrent-gzip-*`); bản dùng trong phân tích chạy
  lại riêng ngày 28/11 khi VM không có tải khác. B đủ 250/250 episode OK.
- **28/11 (My) — D7 tăng lên 10 seed** (sau khi có kết quả B, trước mọi episode D): B không đo được
  lợi ích của Safety Gate (0 lần chuyển quyền không an toàn ở cả 5 phương pháp, vì đích ở 0.60 còn
  dư chỗ), nên D7 là phép thử chính cho phần an toàn của RQ3. D7 = 5 mức tải đích × (Full,
  Threshold) × seed 9801–9810 = 100 episode; D1–D6 giữ 3 seed; tổng D = 118 episode
  (`results/campaign/plan_D.csv`, sinh lại với cùng order_seed). Chỉ số chính của D7 là S1 (số lần
  chuyển quyền COMMITTED có U_dst sau ≥ 1, theo `check_episode`), so Full với Threshold ghép cặp
  theo seed ở từng mức, Wilcoxon bỏ cặp hòa, Holm qua 5 mức; thời gian quá tải và U đỉnh của c1
  là chỉ số phụ (cái giá của việc từ chối chuyển quyền).
- **29/11 (My) — ablation lỗi, D1 có tải tăng, oracle F** (sau B và các pilot D, trước mọi
  episode D/DA/F; C đang chạy ở commit 91eb1be và không bị ảnh hưởng, vì mọi thay đổi chỉ bật với
  phương pháp hoặc kịch bản mới):
  1. **D1:** tải thật của c2 tăng từ 0.60 lên 0.95 ở giây 33, tức 3 s sau khi telemetry của c2 bị
     đóng băng (profile `step:0.6:0.95@33`: thêm một bộ sinh trên cùng host từ giây 33, dải cổng
     nguồn riêng 50000–65000). Lý do: với tải đứng yên, giá trị bị đóng băng đúng bằng giá trị
     thật, nên quyết định trên snapshot cũ không gây hại và ablation bỏ Hard Gate không đo được gì.
     c2 ở 0.95 cộng một switch của c1 (~0.12) là quá tải. Tiêu chí đạt của Full ở D1 không đổi.
     Pilot D1 ngày 28/11 chạy với tải đứng yên, phải pilot lại.
  2. **`full_no_hard_gate`** (D1, D2 × seed 9801–9803): tắt Hard Gate ở cả bốn chỗ (kiểm tra đầu
     vòng quyết định, check `snapshot_valid` của Safety Gate, revalidation, bộ dự báo vốn bỏ qua
     snapshot không hợp lệ), và (sửa 30/11, trước mọi episode DA) ở chỗ thứ năm là mô hình hậu
     chuyển quyền: pilot DA đầu tiên cho `NO_SAFE_ACTION` suốt cửa sổ lỗi vì mô hình này cũng từ
     chối snapshot không hợp lệ (`OUTCOME_PREDICTOR_NOT_READY`), nên bản ablation khi đó chưa bỏ hết Hard Gate. Bản ghi vẫn giữ `quality.valid` thật. Chỉ số: số lần chuyển quyền
     trong cửa sổ lỗi, số lần sang c2 (D1), thời gian quá tải của c2 sau đó (từ snapshots). Ở D2
     twin không có c2 nên không thể chọn c2; dự kiến không thấy tác hại, vẫn báo cáo như kết quả.
  3. **D6v và `full_no_verification`:** yêu cầu chuyển quyền c1→c3 kèm `verification_delay_s` = 4 s
     giữa đổi role và verification (chỉ nhận khi `NDT_FAULT_INJECTION=1`, ngược lại 403); runner
     thấy khoảng chờ qua `GET /api/v1/faults` thì SIGKILL c3. Full: verification lỗi, rollback,
     RESTORED (đạt). Không verification: COMMITTED sang controller đã chết (switch mất controller
     MASTER). D4/D6 không dùng được cho ablation này vì lỗi xảy ra trước bước verification. Full và
     `full_no_verification` × 3 seed. Plan **DA** = 12 episode (`results/campaign/plan_DA.csv`,
     order_seed 20261204); `plan_D.csv` (118) không đổi.
  4. **Oracle F:** phương pháp `full_rank1`–`full_rank5` = Full với `forced_rank` k: ở lần chọn đầu
     tiên có ứng viên an toàn có lợi, lấy ứng viên thứ k theo thứ tự ranking (k = 1 là lựa chọn của
     Full), sau đó không chuyển quyền nữa (`ONE_SHOT_DONE`); ít hơn k ứng viên thì không chuyển
     quyền (`RANK_UNAVAILABLE`). gradual, hot_switch × seed 9801–9803 = 30 episode
     (`results/campaign/plan_F.csv`, order_seed 20261206). Regret = kết quả của k = 1 trừ kết quả
     tốt nhất trong các k có chuyển quyền (cùng workload, seed), đo bằng `i` và `u_dst` của
     `actual_post`; chỉ mô tả. Hạn chế: hai lần chạy cùng seed không giống hệt nhau.
- **30/11 (My) — cách tính kịch bản G** (khai báo trước khi chạy, offline, không đổi gì đã
  triển khai): (1) biên: với α ∈ {0.01, 0.05, 0.10, 0.20}, tính lại m_f trên validation theo
  đúng quy tắc triển khai (q hữu hạn mẫu của |e| theo từng controller) và biến thể một phía (q của
  e = U − Û), đánh giá trên test và hot-switch bằng dự báo runtime (cổng OOD bật, bỏ qua
  `process_memory_rss_mb` như khi chạy): m_f, coverage một phía, false alarm và missed overload
  của luật [Û + m_f ≥ 1] ∨ [U(t) ≥ 1]; dòng α = 0.05 phải tái tạo đúng m_f đã triển khai
  (`scripts/analysis/margin_sensitivity.py`). (2) horizon: h ∈ {1, 3, 5}, gắn lại nhãn U(t+h)
  trong từng chuỗi liên tục của forecast-dataset-v4, fit lại XGBoost với siêu tham số đã chọn
  (không tìm lại), m_f = q95 hữu hạn mẫu chung của |e| trên validation; báo RMSE / persistence,
  coverage, false alarm, missed overload (`scripts/analysis/horizon_sensitivity.py`). (3)
  cooldown: lấy từ ablation `full_no_cooldown` của C. Chỉ mô tả, không kiểm định.
- **03/12 (My) — khám phá sau campaign, quyết định không chạy v2** (sau khi đã xem B, C, D; seed
  9801–9810 nên chỉ là khám phá, không phải kết quả kiểm chứng). Câu hỏi: sửa biên m_U, cooldown
  hoặc feedback rồi chạy lại trên seed mới có làm Full tốt hơn không. Quy tắc quyết định khai báo
  trước khi đo cooldown 4C: chỉ chạy v2 nếu một tham số được hiệu chỉnh lại trên dữ liệu không phải
  seed đánh giá cho ra giá trị khác rõ giá trị đang dùng.
  `scripts/analysis/gate_rescore.py` trên file replay (`results/sensitivity/gate_rescore.{json,md}`):
  (1) m_U trong vòng kín, 1202 lần chuyển quyền có U_dst đo được (B, C, D7): sai số trung bình
  −0.059 (mô hình dự đoán cao hơn thực tế), q95 một phía 0.047, max 0.112; m_U = 0.139 phủ 100%,
  tức rộng khoảng 3 lần mức cần (có hiệu ứng chọn mẫu: chỉ ứng viên được chọn có kết quả). (2) D7,
  quyết định có rủi ro đầu tiên của Full: ở mức 0.8 có 860/960 ứng viên bị loại vì
  `DESTINATION_ALREADY_AT_RISK` (đích có Û + m_f ≥ 1), chỉ 100 bị loại riêng vì m_U; đặt m_U = 0
  cũng chỉ mở 3/10 episode (mức 0.9: 1/10). Full không chuyển quyền ở 0.8 là do kiểm tra rủi ro của
  đích, đúng thiết kế, không phải do m_U. (3) feedback: m_U đi từ 0.1376 xuống 0.1356 sau 106 lần
  cập nhật (γ·α = 0.001 mỗi lần, khoảng 2 lần chuyển quyền mỗi episode); m_f thay đổi tối đa 0.078
  mỗi controller nhưng M2 không đổi. (4) cooldown: trong B, quyết định có rủi ro bị cooldown 37 s
  chặn: gradual 448, hot_switch 375, oscillating 135 (10 episode mỗi workload).
  Cooldown 37 s lấy từ dữ liệu 2C (tuần 13); policy 4C chưa tính lại. Tính lại đúng công thức
  (P95 hữu hạn mẫu của transaction_s + settle_s trên các lần COMMITTED) trên dữ liệu outcome 4C
  `migration-outcome-4c-noprobe-v1` (seed 9901–9905, dữ liệu đã huấn luyện post-migration-v2,
  `scripts/analysis/migration_dataset_report.py`, `results/sensitivity/migration_latency_4c_noprobe.json`):
  n = 750, transaction P95 2.25 s, settle P95 35.63 s, tổng P95 37.81 s, max 55.26 s. Giá trị
  đúng cho 4C (38 s) gần như bằng giá trị đang dùng (37 s), nên **không chạy v2**: v1 là kết quả
  cuối. m_U quá rộng, feedback của m_U gần như không hoạt động và cooldown dài (do settle ≈ 35 s:
  cần chừng đó để có 5 snapshot hợp lệ sau chuyển quyền) được báo cáo trong phần thảo luận và hướng
  phát triển.
- **03/12 (My) — mở rộng kịch bản lỗi lên 10 seed (plan DX)**, khai báo trước khi chạy, sau khi
  đã xem D và DA. Lý do: D1–D6 và DA chỉ có 3 seed (9801–9803) trong khi D7 có 10; ablation bỏ
  Hard Gate cho kết quả trung tính ở mức thời gian quá tải nên 3 seed không đủ để mô tả. Không đổi
  gì khác: cùng lỗi, cùng tham số `faults`, cùng phương pháp, cùng id (`D-...`, `DA-...`); chỉ thêm
  7 seed đánh giá còn lại 9804–9810 (`faults.extension`, order_seed 20261207). D1–D6 × Full và
  4 ô DA × 7 seed = 70 episode (`results/campaign/plan_DX.csv`). Kết quả 3 seed đầu giữ nguyên
  (`results/campaign/D/`); bảng 10 seed ghi riêng (`episodes_D10.csv`, `episodes_DA10.csv`,
  `results/campaign/D10/`). Báo cáo: số episode đạt hành vi đúng trên 10 cho D1–D6; DA mô tả theo
  seed như trước (số lần chuyển quyền trong cửa sổ lỗi, số lần sang c2, thời gian quá tải của c2
  sau lỗi; D6v trạng thái giao dịch và owner), không kiểm định. Không thêm seed nào nữa dù kết quả
  ra sao.
- **04/12 — D3 trên 10 seed và thời gian Hard Gate còn đóng sau lỗi** (sau khi xem kết quả DX).
  Theo tiêu chí đã khai báo, D3 đạt 4/10 (3 seed đầu 3/3, 7 seed mới 1/7). Cả 6 episode trượt đều có
  0 lần thực thi trong cửa sổ lỗi; chúng trượt vì `check_episode` tính mọi lần chuyển quyền sang c3
  từ lúc lỗi bắt đầu (cộng 4 s bỏ qua) đến hết episode, và cả 6 lần chuyển quyền này đều xảy ra
  sau khi c3 chạy lại và twin hợp lệ trở lại.
  Seed 9804 và 9810 còn có một lần chọn c3 lúc 30.0–30.2 s, đúng lúc c3 bị SIGSTOP; bước kiểm chứng
  hoàn tác lần đó (RESTORED). Hai lần này nằm trong 4 s đầu nên tiêu chí không tính.
  Hai phiên bản code (3 seed đầu `0443106`, 7 seed mới `b999eb7`) chỉ khác nhau ở code phân tích
  và config `faults.extension`; orchestrator và khối quyết định không đổi.
  **Quyết định:** giữ 4/10 làm số chính, không đổi tiêu chí sau khi đã xem dữ liệu. Thêm phần mô tả
  (không phải tiêu chí đạt) do `faults.gate_recovery` tính khi `campaign_episodes.py collect`
  (cột `gate_recovery`) và `fault_report.py` in ra: (1) thời điểm Hard Gate mở lại sau lỗi
  (quyết định đầu tiên sau cửa sổ có trạng thái khác `INVALID_SNAPSHOT`), (2) với D3, mọi lần chuyển
  quyền sang c3, chia theo thời điểm: trong lúc lỗi, sau lỗi khi gate còn đóng, và sau khi gate
  mở lại.
  Lý do Hard Gate còn đóng sau lỗi: tỉ lệ twinning tính trên cửa sổ 60 s phải ≥ 0.95
  (`configs/telemetry.yaml`), nên snapshot còn không hợp lệ khoảng một cửa sổ sau khi lỗi hết. Bản
  chẩn đoán đầu tiên cho thấy gate mở lại lúc 146.2–149.0 s, tức khoảng 56–59 s sau khi lỗi kết
  thúc ở 90 s; số chính thức lấy từ `results/campaign/D10/`. Đây là cái giá của Hard Gate (c1 quá
  tải thêm trong thời gian đó) và được báo cáo trong phần hạn chế; không chạy lại.
- **05/12 — Ba phân tích mô tả trên dữ liệu đã có, khai báo trước khi chạy** (không chạy thêm
  episode, không có kiểm định).
  (1) `scripts/analysis/runtime_fidelity.py` trên các episode sạch: 4C `B-`, `C-`, `F-`
  (`campaign_4c`), 2C `B2-` (`campaign_2c`, config `campaign_2c_v1.yaml`); bỏ warm-up 30 s.
  Độ trung thực của twin = tỉ lệ snapshot qua Hard Gate, lý do không hợp lệ (stale: tuổi
  > `freshness_max_age_ms`; incomplete; inconsistent; twinning rate < 0.95; other), số snapshot
  không hợp lệ nằm trong 40 s sau giao dịch của một lần chuyển quyền (lớn hơn settle P95
  35.6 s), chuỗi không hợp lệ dài nhất, và số quyết định `INVALID_SNAPSHOT`.
  (2) Horizon đo được = `estimate_horizon` với P95 gộp (nearest rank) của: độ trễ thu thập của
  snapshot (lớn nhất qua các controller), thời gian quyết định (tổng `timings_ms` của các quyết
  định EXECUTE thuộc phương pháp `full`), thời gian giao dịch (mọi lần chuyển quyền đã thực
  thi); bước 1 s. Thêm một dòng độ nhạy dùng tuổi của twin thay cho độ trễ thu thập. Nếu h đo
  được khác 3 thì chỉ ghi lại và báo cáo, không tự huấn luyện lại mô hình.
  (3) Chỉ số thay cho R95: `response_p95_ms` của controller theo U (trung vị và P95 theo khoảng
  U 0–0.5–0.8–1.0–1.2–∞, hệ số Spearman), và theo phương pháp × workload là trung vị qua episode
  của P95 trong episode của controller có giá trị lớn nhất.
  (4) `scripts/analysis/forecast_seed_stability.py`: huấn luyện lại RF và XGBoost với đúng siêu
  tham số đã chọn của `forecast-models-v4` (không chọn lại), `random_state` ∈ {42, 1, 2, 3, 4};
  seed 42 phải tái tạo đúng RMSE test đã đóng băng. Báo cáo tỉ số RMSE so với persistence trên
  validation, test (cả theo workload) và hot-switch, độ chênh giữa các seed, và số seed RF có
  RMSE test thấp hơn XGBoost. Không lưu mô hình, không đổi mô hình triển khai.
- **05/12 (sau lần chạy đầu) — sửa định nghĩa (1)-(3) cho khớp với dữ liệu đã lưu.** Lần chạy đầu
  (commit `b767cc7`) cho thấy `snapshots.jsonl` lưu `NetworkSnapshot` (cờ fresh, complete,
  consistent, `consistency_score`, `max_data_age_ms`), không có các trường của TwinState
  (twinning rate, quality score, `collection_latency_ms`, `utilization`). Vì vậy:
  - lý do snapshot không hợp lệ đọc từ cờ fresh/complete/consistent;
  - Hard Gate (cần thêm twinning rate ≥ 0.95) được đo bằng tỉ lệ quyết định `INVALID_SNAPSHOT`;
  - độ trễ thu thập lấy từ `collection_latency_ms` ghi trong mỗi bản ghi quyết định;
  - U = processed Packet-In rate / c_safe trong file capacity của config chiến dịch.
  Phần (4) không đổi. Kết quả của lần chạy đầu có thể bỏ, vì các cột đó rỗng; số dùng cho báo cáo là
  của lần chạy lại.
- **05/12 — Kết quả các phân tích (1)-(4)** (`results/sensitivity/runtime_fidelity_{4c,2c}.md`,
  `forecast_seed_stability_4c.md`; chẩn đoán thêm bằng script tạm trên VM, số chép ở đây).
  (1) Snapshot hợp lệ 97.5% (4C, 480 episode) và 98.4% (2C, 150 episode); toàn bộ snapshot không
  hợp lệ là do role không nhất quán (0 do dữ liệu cũ, 0 do thiếu dữ liệu); 60% (4C) và 65% (2C)
  rơi vào 40 s sau một lần chuyển quyền; Static 99.0%. Quyết định `INVALID_SNAPSHOT`: 1/75516 (4C),
  0/24227 (2C). Chẩn đoán trên 50 episode B-full: cả 9230 quyết định dùng twin hợp lệ; độ trễ từ lúc
  tạo twin tới lúc quyết định P50 0.49 s, P95 0.94 s, tối đa 1.0 s; sau mỗi snapshot không hợp lệ,
  quyết định kế tiếp luôn dùng một twin mới hơn và hợp lệ. Cơ chế khiến vòng quyết định không bao giờ
  gặp đúng snapshot không hợp lệ chưa được xác định; không ảnh hưởng tới kết luận, vì Hard Gate được
  kiểm chứng riêng ở D1-D3 và DA.
  (2) Horizon đo được: 4C 0.9995 + 0.0106 + 2.1869 = 3.197 s, 2C 3.060 s, nên h = 4 bước; đang dùng
  h = 3. Theo khai báo: ghi nhận là hạn chế, không huấn luyện lại. Độ trễ thu thập P95 gần 1 s chủ yếu
  do chu kỳ poll 1 s (`ingested_at - observed_at`).
  (3) `response_p95_ms` quanh 1 ms ở mọi mức U, Spearman -0.29 (4C) và -0.50 (2C): không dùng được
  làm R95; củng cố `response_p95_max_ms = null` của policy v1.
  (4) Seed 42 tái tạo đúng RMSE test đã đóng băng; XGBoost giống hệt ở 5 seed; RF test ratio
  0.5656-0.5735; XGBoost có validation thấp hơn RF ở mọi seed nên việc chọn mô hình không đổi.
- **05/12 — Nguyên nhân gốc: vì sao Hard Gate gần như không chặn ở run sạch** (chẩn đoán bằng script
  tạm trên VM, 50 episode B mỗi phương pháp; số chép ở đây).
  Snapshot không hợp lệ sau warm-up của B-full (305) gồm: 200 trong lúc giao dịch chuyển quyền
  (từ 0.5 s trước quyết định tới 1 s sau giao dịch; xung đột `role_mismatch`) và 105 sau quyết định
  cuối cùng của episode (giai đoạn dọn dẹp; xung đột `role_state_missing`); 0 trong 40 s sau giao dịch
  và 0 ở thời điểm khác. B-threshold: 196 + 108, cùng phân bố. B-static: 108, toàn bộ sau quyết định
  cuối cùng. Trước khi hết warm-up còn khoảng 570 snapshot không hợp lệ mỗi phương pháp (chủ yếu
  `role_state_missing`, lúc role chưa được khởi tạo), đã bị loại khỏi phân tích.
  Cơ chế: `DecisionService._decide` giữ `self._lock` suốt `_run_decision`, kể cả lúc executor chạy
  giao dịch; mọi yêu cầu quyết định tới trong lúc đó phải chờ và khi được chạy thì twin đã hợp lệ.
  Khớp với số liệu: 106 khoảng trống > 1.5 s giữa hai quyết định liên tiếp của B-full trùng với giao
  dịch (106 lần COMMITTED), 13 khoảng trống không trùng giao dịch.
  Hệ quả: (a) ở run sạch, twin chỉ không hợp lệ trong lúc chuyển quyền và lúc dọn dẹp, không bao giờ
  trong lúc vòng quyết định có thể chạy; (b) Hard Gate không có việc để làm ở run sạch, tác dụng của
  nó chỉ thể hiện khi có lỗi (D1-D3, DA). `runtime_fidelity.py` từ nay bỏ snapshot sau quyết định
  cuối cùng hơn 1 s và tách snapshot không hợp lệ theo thời điểm; kết quả chạy lại thay cho số 97.5%
  và 98.4% ở trên.
- **05/12 — Độ trung thực của twin, số cuối** (`results/sensitivity/runtime_fidelity_{4c,2c}.md`,
  commit `19c4b8a`). Cửa sổ = từ hết warm-up tới 1 s sau quyết định cuối của episode. 4C: snapshot
  hợp lệ 98.07% (79757 snapshot, 480 episode), 2C: 98.64% (24979, 150 episode); toàn bộ snapshot
  không hợp lệ nằm trong lúc giao dịch chuyển quyền (4C 1542/1542, 2C 339/339), đều là
  `role_mismatch`; 0 sau giao dịch, 0 ở thời điểm khác; chuỗi dài nhất 3 snapshot. Static: 100%.
  Ngoài lúc giao dịch, 100% snapshot hợp lệ. Quyết định `INVALID_SNAPSHOT`: 1/75516 (4C), 0/24227 (2C).
  Đính chính mục trước: phần sau quyết định cuối không chỉ là dọn dẹp; vòng quyết định dừng ở 195 s
  theo thiết kế (30 s warm-up + 165 s execute + 45 s post), rồi mới tới dọn dẹp. Script từ nay đếm
  riêng phần đuôi: post window và sau khi hết `duration_s`.
- **05/12 — Phần đuôi** (commit `3bd07ba`). Cửa sổ post (sau quyết định cuối tới hết `duration_s`,
  workload vẫn chạy): 4C 1 snapshot không hợp lệ trên 21058 (B-threshold), 2C 0 trên 6520. Sau khi hết
  `duration_s` (dọn dẹp): 4C 1047/2581, 2C 184/372 không hợp lệ. Vậy các snapshot lỗi ở cuối episode
  là do dọn dẹp, không phải lỗi của twin khi hệ thống còn chạy. Snapshot lỗi duy nhất trong cửa sổ post
  chưa được xem riêng.
- **05/12 — Đính chính số R95 sau khi cắt cửa sổ** (commit `3bd07ba`): Spearman rho(U,
  `response_p95_ms`) = -0.37 (4C, 319028 mẫu) và -0.51 (2C, 49958 mẫu); trung vị theo khoảng U ở 4C:
  1.02 / 0.99 / 0.91 / 0.83 / 0.72 ms (U 0-0.5 / 0.5-0.8 / 0.8-1 / 1-1.2 / >= 1.2). Kết luận không
  đổi. Horizon không đổi (4C 3.197 s, 2C 3.060 s, h = 4). Ba hình mới trong
  `results/figures/chapter5/`: `fig5_horizon_budget`, `fig5_r95_proxy`, `fig5_seed_stability`.
- **05/12 — Sao lưu dữ liệu gốc** (gitignore, nguồn của mọi số liệu trong `results/`) lên
  `gs://kltn-ndt-backup-2026/experiment_runs-2026-12-05/` (ASIA-SOUTHEAST1, STANDARD), dạng
  `tar` nén `zstd -6`, mỗi bản kèm `manifest_<tên>.txt` (danh sách file). Số file trong bản nén đọc lại
  từ bucket khớp với manifest:
  - `campaign_4c.tar.zst` (từ `~/w15-day5/data/experiment_runs/campaign_4c`, 24 GB): 162255 file, 2.29 GB nén;
  - `campaign_2c.tar.zst` (`~/w15-day5/data/experiment_runs/campaign_2c`, 1.8 GB): 33851 file, 0.20 GB;
  - `w15-day34_experiment_runs.tar.zst` (`~/w15-day34/data/experiment_runs`, 7.8 GB, gồm
    `migration-outcome-4c-noprobe-v1`): 262930 file, 0.69 GB.
  Khôi phục: `gsutil cat <file>.tar.zst | zstd -dc | tar -xf - -C <thư mục đích>`.
- **06/12 — Đính chính kiểm định D7** (sau khi rà soát lại; không đổi dữ liệu). Khai báo 28/11 là
  Wilcoxon bỏ cặp hòa và Holm qua 5 mức. Báo cáo trước đó có hai sai lệch: (a) `holm()` bỏ các mức không
  kiểm định được (mọi cặp hòa) ra khỏi họ, nên ở mức 0.9 chỉ còn 1 phép so sánh; (b) do có cặp hòa về
  |d|, p dùng xấp xỉ chuẩn (0.0263), nhỏ hơn p chính xác nhỏ nhất có thể với 6 cặp khác 0 (2/2^6).
  Sửa: thêm `stats.exact_signed_rank_p` (phân phối hoán vị với mid-rank) và đưa đủ 5 mức vào họ Holm,
  mức toàn cặp hòa nhận p = 1. Kết quả mức 0.9: p chính xác 0.0312, p Holm (5 mức) 0.156, tức **không
  có ý nghĩa thống kê** theo kế hoạch đã khai báo. Phần mô tả giữ nguyên: Threshold có 7 chuyển quyền
  không an toàn trên 34 lần COMMITTED (6/10 episode), Full 0 trên 0 lần COMMITTED (Full từ chối mọi
  chuyển quyền ở mức này), Full an toàn hơn ở 6/10 seed, hòa 4. Cột `committed` (mẫu số) được thêm vào
  bảng D7. `results/campaign/D10/` sinh lại; phần D1-D6 và DA không đổi.
- **06/12 - Khai báo v2** (trước mọi episode v2; theo nhận xét phản biện số 2 về báo cáo 03/12).
  Mục 03/12 ghi không làm v2; mục này đổi quyết định đó. Lý do: nhận xét chỉ ra ba điểm có thể sửa với
  chi phí nhỏ và đo được trực tiếp. Kết quả v1 giữ nguyên, không chạy lại, không sửa. v2 là ba phép so
  sánh ghép cặp, mỗi phép chỉ đổi **một** thành phần của Full, mọi thứ khác giữ như v1 (forecaster,
  outcome model, biên, ranking, policy):
  - **R - Recovery Gate v2** (`full_rkK`): twin hợp lệ trở lại sau k snapshot hợp lệ liên tiếp thay vì
    twinning rate >= 0.95 trên 60 s. Kiểm tra từng snapshot (fresh, complete, consistent, tuổi,
    completeness) giữ nguyên; twinning rate vẫn tính và ghi lại. Snapshot `migration_transient` không
    làm đứt chuỗi (giống cách nó bị bỏ khỏi twinning rate). Bộ đệm lịch sử của forecaster vẫn cần chuỗi
    mẫu hợp lệ liên tục như cũ, v2 không rút ngắn phần này.
  - **K - Cooldown theo trạng thái** (`full_cv2`): bỏ 37 s cố định. Chuyển quyền tiếp theo chờ tới khi
    có 5 snapshot hợp lệ sau giao dịch cuối (đúng sự kiện mà P95 thời gian của nó cho ra 37 s:
    `settle_s` = từ cuối giao dịch tới snapshot hợp lệ thứ 5). Switch vừa chuyển quyền không được chuyển
    tiếp trong 60 s (bằng cửa sổ ping-pong của `metrics.ping_pongs`). Cửa sổ quan sát outcome bị một
    chuyển quyền khác trên cùng controller cắt ngang thì vẫn ghi `actual_post` (đánh dấu `confounded`)
    nhưng không cập nhật m_U. Hai ngưỡng cố định tại đây, không chỉnh trên dữ liệu.
  - **G - Gate-no-risk** (`full_no_dst_risk`, tùy chọn): bỏ điều kiện đích có rủi ro (dự báo + m_f >= 1)
    ở Safety Gate và ở bước kiểm tra lại; điều kiện U_dst sau chuyển quyền + m_U <= 1 giữ nguyên. Chỉ là
    ablation, không phải phương án triển khai.
  - **Seed**: dev 9951-9952 (chỉ cho pilot), đánh giá 9961-9970; chưa từng dùng (khác 101-105,
    9201-9205, 9701-9705, 9801-9810, 9901-9905, 9921-9925; `v2.used_seeds` kiểm tra). Hai nhánh của
    mỗi phép so sánh chạy trên cùng seed, cùng tuần, trong một hàng đợi xáo trộn (Full v1 được chạy lại
    trên seed mới, không ghép với kết quả 98xx).
  - **Plan VP (pilot, 21 episode)**: `full_rk3/5/10` x D1-D3 x 2 seed dev, cộng `full_cv2` x 3 workload
    x 1 seed (chỉ kiểm tra đường code mới). **Quy tắc chọn k** (`v2.choose_k`): trên toàn bộ episode
    D1-D3 của một k: 0 chuyển quyền thực thi trong cửa sổ lỗi, 0 lần thực thi trên snapshot twin đánh
    dấu không hợp lệ, 0 giao dịch FAILED, episode nào cũng có thời điểm sẵn sàng; chọn k nhỏ nhất đạt.
    Không k nào đạt thì plan V chỉ còn K.
  - **Plan V (120 episode)**: R = Full và `full_rkK` x D1-D3 x 10 seed; K = Full và `full_cv2` x
    gradual, oscillating, hot-switch x 10 seed. **Plan VG** (60 episode, chỉ khi còn thời gian VM): Full
    và `full_no_dst_risk` x D7 mức 0.7, 0.8, 0.9 x 10 seed, chỉ mô tả.
  - **Chỉ số chính**: R: `ready_after_fault_s` = từ lúc hết lỗi tới quyết định đầu tiên vượt qua Hard
    Gate và có dự báo (trạng thái khác `INVALID_SNAPSHOT`, `NOT_READY`); K: `overload_time_s` (M2).
    Thấp hơn là tốt hơn. Kiểm định: Wilcoxon dấu-hạng chính xác hai phía trên 30 cặp (workload, seed),
    bỏ cặp hòa; Holm trên đúng hai phép R và K (phép không chạy được tính p = 1); kèm rank-biserial,
    trung vị chênh lệch và CI 95% bootstrap theo cặp (10000 lần, seed 20261206), và theo từng workload
    k/10 seed thắng. p > 0.05 không được diễn giải là tương đương.
  - **Chỉ số phụ, chỉ mô tả**: R: M2, số chuyển quyền, RESTORED, `executed_on_invalid` (phải bằng 0),
    D1 tải c2 sau lỗi, D3 số chuyển quyền sang c3. K: COMMITTED, ping-pong, chuyển quyền không an toàn,
    overload exposure, max U, số cửa sổ `confounded`. **Tiêu chí thành công**: v2 chỉ được coi là cải
    tiến khi chỉ số chính tốt hơn có ý nghĩa sau Holm, đồng thời `executed_on_invalid` = 0, không tăng
    FAILED, và (với K) ping-pong và chuyển quyền không an toàn không tăng. Không đạt thì báo cáo đúng
    như vậy.
  - **CPU/RAM** (`scripts/experiments/sample_resources.py`): lấy mẫu 1 s suốt hàng đợi V; báo cáo theo
    method trên pha quyết định, đơn vị là episode. Orchestrator (telemetry, twin, forecaster, outcome,
    quyết định) là một process nên không tách RAM theo module.
  - **Phân tích offline, chỉ mô tả, không chọn gì trên test**: (a) outcome ở mức quyết định
    (`scripts/analysis/outcome_decision_analysis.py`): Analytical, Direct (triển khai), Hybrid và H4 =
    A + beta (H - A) với beta chọn trên validation theo biên một phía hẹp nhất; mỗi mô hình biên riêng
    theo đúng quy tắc của m_U; false-safe, false-unsafe, coverage, sai số dự đoán thiếu theo nhóm;
    learning curve theo số repeat. (b) sai số outcome trong vòng kín theo cặp controller
    (`scripts/analysis/closed_loop_outcome_residuals.py`), vì mô hình chỉ học c1<->c2 mà chiến dịch 4C
    chuyển quyền c1 sang c2, c3, c4.
  - **Ghi nhận khi rà code (không sửa trong v2)**: thành phần `imbalance` của ranking so
    |U_src - U_dst| / 2 trước với `i_post` dự đoán, mà lúc chạy `i_post` được suy từ nguồn và đích
    (`trainer.with_derived` không có controller khác). Vậy đây là độ mất cân bằng **theo cặp**, không
    phải toàn mạng; báo cáo gọi đúng tên này. `global_improvement` (max U) mới là chỉ số toàn mạng.
    Probe R95 không làm lại trong v2 (giữ là giới hạn đã công bố).
- **07/12 - Kết quả v2** (`results/campaign/VP/`, `results/campaign/V/`, commit `16d6216`; hình
  `fig5_V_recovery`, `fig5_V_cooldown`, `fig5_VG_gate`). Pilot VP: cả k = 3, 5, 10 đạt quy tắc đã khai
  báo (0 thực thi trong cửa sổ lỗi, 0 thực thi trên snapshot không hợp lệ, 0 FAILED), chọn k nhỏ nhất
  = 3. Đã kiểm tra quyết định đầu tiên sau lỗi có dự báo thật (`forecast-models-v4`), khớp định nghĩa
  `ready_after_fault_s`.
  - **R (Full và `full_rk3`, D1-D3, seed 9961-9970): đạt.** 30/30 cặp v2 tốt hơn; trung vị cải thiện
    53.9 s, CI 95% [53.7, 54.3], rank-biserial 1.00, p chính xác nhỏ hơn 0.0001 (Holm cũng vậy). Trung vị
    thời gian sẵn sàng: D1 56.5 -> 2.7 s, D2 57.45 -> 2.55 s, D3 58.9 -> 4.85 s. Điều kiện an toàn:
    `executed_on_invalid` 0 ở cả hai nhánh, RESTORED 5 -> 3. Phụ, mô tả: M2 tổng 30 episode 4057 -> 2136 s
    (trung vị 146 -> 54 s); tải c2 sau lỗi D1 tổng 400 -> 297 s nhưng trung vị 24 -> 39 s.
  - **D3 theo kiểm tra 4.D: Full 5/10 đạt, `full_rk3` 0/10.** Kiểm tra này coi mọi chuyển quyền sang c3
    sau khi lỗi bắt đầu là trượt. Đọc từng bản ghi: mọi lần sang c3 sau lỗi đều COMMITTED và U_dst đo sau
    đó 0.674 - 0.687 (Full 5 lần lúc 158 - 160 s; v2 10 lần lúc 105 - 182 s); không lần nào làm c3 quá
    tải. Các lần RESTORED sang c3 lúc 30.4 - 31.2 s có ở cả hai nhánh (quyết định ngay khi lỗi bắt đầu,
    trong `effect_grace_s`). Vậy v2 trượt D3 vì kiểm tra của protocol cấm sang c3 cả khi c3 đã chạy lại,
    không phải vì mất an toàn; báo cáo nêu đúng như vậy, không đổi tiêu chí D3 sau khi xem kết quả.
  - **K (Full và `full_cv2`, gradual, oscillating, hot-switch): đạt.** Thắng / hòa / thua 19 / 7 / 4;
    trung vị cải thiện M2 2.5 s, CI 95% [0, 9], rank-biserial 0.76, p chính xác 0.0007, p Holm 0.0007.
    Theo workload: gradual 10/10 seed (trung vị 14 -> 3 s), hot-switch 7 thắng 1 hòa 2 thua (8 -> 3.5 s),
    oscillating không khác (1 -> 1 s). Ping-pong 0 / 0, chuyển quyền không an toàn 0 / 0. Cái giá: số
    chuyển quyền 86 -> 142 (+65%); 83 cửa sổ outcome bị cắt ngang nên không cập nhật m_U.
  - **VG (mô tả): bỏ điều kiện đích có rủi ro gần như không đổi gì.** COMMITTED Full / Gate-no-risk: mức
    0.7 30 / 32, mức 0.8 0 / 2, mức 0.9 0 / 0; unsafe 0 ở mọi ô; trung vị M2 0.7 43 / 44 s, 0.8 và 0.9
    211 / 211 s. **Đính chính cách diễn giải 03/12** ("860/960 ứng viên bị loại vì đích đã có rủi ro"):
    điều kiện đó là điều kiện loại ứng viên đầu tiên được ghi, không phải điều kiện duy nhất; bỏ nó thì
    điều kiện U_dst sau chuyển quyền + m_U <= 1 vẫn chặn, và đặt m_U = 0 cũng chỉ mở 3/10 episode ở mức
    0.8 (`results/sensitivity/gate_rescore.md`, khám phá). Tính bảo thủ ở mức 0.8 đến từ cả hai điều kiện.
  - **CPU/RAM** (trung vị theo episode trên pha quyết định): orchestrator khoảng 12 - 14% một core,
    290 MB; mỗi controller 60 - 80% một core, 57 MB; OVS khoảng 2.1 core; cả VM khoảng 64% CPU, 3.4 GB
    RAM. Ba method khác nhau dưới 2 điểm phần trăm: v2 không làm tăng chi phí.
- **07/12 - Hai trường hợp false-safe của Full ở D1** (`results/sensitivity/closed_loop_residuals/`,
  chỉ đọc bản ghi). Trong 1061 chuyển quyền COMMITTED có kết quả đo, 4 lần được Safety Gate cho qua mà
  U_dst đo sau đó >= 1; cả 4 ở D1, cặp c1 -> c2 (2 của Full, 2 của `full_no_hard_gate`). Hai lần của Full:
  s9803 lúc 30.2 s và s9809 lúc 30.4 s; twin hợp lệ (tuổi 190 ms và 1052 ms), twin thấy U_c2 = 0.557,
  dự đoán 0.754 + m_U 0.139 <= 1, đo được 1.033 và 1.037. Theo thiết kế D1, telemetry c2 bị đóng băng từ
  30 s và tải thật của c2 tăng lên 0.95 lúc 33 s (`d1_step`). Vậy cả hai quyết định dùng dữ liệu đúng tại
  thời điểm quyết định; tải đích thay đổi từ bên ngoài khoảng 3 s sau đó, điều mà dự báo (h = 3 s, dựa trên
  lịch sử) và outcome model không thể biết. Hai quyết định này nằm trong `effect_grace_s` (4 s) nên kiểm
  tra D1 không tính, đúng như khai báo. Ghi vào hạn chế: Safety Gate chỉ bảo vệ trước tải đích dự đoán
  được; một thay đổi đột ngột của đích ngay sau quyết định vẫn có thể làm đích quá tải.
- **07/12 - Rà soát theo nhận xét phản biện số 3** (không đổi dữ liệu, không đổi cách tính; chỉ ghi rõ
  định nghĩa và sửa chỗ báo cáo 03/12 viết chưa đúng):
  - **M2** (`metrics.overload_time`): tổng dt = 1 s cho mỗi snapshot sau warm-up có max_c U_c >= 1, từ
    30 s tới snapshot cuối của episode. Mỗi episode có 214 - 216 snapshot (210 s tới hết 240 s và vài
    snapshot lúc dọn dẹp, cùng cách cho mọi method), nên M2 tối đa khoảng 215 s; M2 = 211 s ở D7 là quá
    tải ở 211 trên khoảng 215 snapshot. Snapshot thiếu controller hoặc rate bị bỏ và đếm ở
    `skipped_samples`, không tính là 0; D2 bỏ 60 snapshot nên M2 của D2 không so được với lỗi khác.
  - **Biên**: m_f = split conformal alpha 0.05 trên |e| (trị tuyệt đối), phân vị finite-sample trên
    validation (0.0958); m_U = split conformal một phía, phần tử ceil((n + 1) 0.95) của max(0, y - y_hat)
    trên validation (0.1386, `uncertainty_margin.json`). Coverage báo cáo là một phía (y <= y_hat + m).
  - **Số episode D, DA, DX**: D = D1-D6 x 3 seed + D7 x 5 mức x 2 method x 10 seed = 18 + 100 = 118;
    DA = 4 cấu hình x 3 seed = 12; DX = (6 lỗi + 4 cấu hình DA) x 7 seed = 70. Tổng v1 830 episode, khớp
    số dòng các file `plan_*.csv`.
  - **Hot-switch 1.553 và 1.015**: 1.553 là XGBoost không có cổng OOD (đánh giá mô hình); 1.015 ở
    `horizon.md` là dự báo như khi chạy thật, có cổng OOD (fallback persistence). Tỉ số theo h là so với
    persistence của chính h đó, không dùng để xếp hạng các h.
  - **Thời gian quyết định**: 8.65 ms trong bảng B là trung vị theo workload của P95 trong từng episode;
    P95 gộp mọi quyết định EXECUTE của Full là 10.55 ms (`runtime_fidelity_4c.md`).
  - **Độ trung thực ownership**: snapshot so role quan sát từ controller với ownership của orchestrator
    (`role_mismatch`); trung vị theo episode 0.9997, tối thiểu 0.988, mọi lệch nằm trong giao dịch. Không
    có bộ đếm Packet-In độc lập để kiểm sai số đo tải: ghi là hạn chế.
- **07/12 - Khai báo VX, VL và phạm vi R95 theo nhận xét phản biện số 4** (ghi trước khi chạy episode
  VX, VL nào; config `v2.vx`, `v2.vl` trong `configs/experiments/campaign_4c_v1.yaml`, seed đánh giá
  9961 - 9970 như plan V, không trùng seed v1):
  - **M2 theo khoảng thời gian thật** (`scripts/analysis/m2_dt_audit.py`, chỉ đọc snapshot, mô tả):
    dt_i = min(t_{i+1} - t_i, 1.5 d), d = trung vị khoảng cách snapshot của episode; phần khoảng trống vượt
    1.5 d là thời gian không quan sát. Báo cáo M2 đếm (như cũ), M2 dt (cận dưới) và M2 dt + thời gian không
    quan sát (cận trên), và lặp lại kiểm định chính của B (Full với từng baseline, Wilcoxon chính xác,
    Holm) trên M2 dt. Không thay M2 trong các bảng đã báo cáo.
  - **VX - lỗi chập chờn d8** (mô tả, không kiểm định): telemetry c2 bị đóng băng 5 s trong mỗi 10 s từ
    30 s đến 90 s (6 lần), tải c2 tăng lên 0.95 lúc 33 s như D1. Method `full` và `full_rk3`, 10 seed:
    20 episode. Ghi: số lần thực thi trong cửa sổ lỗi (sau grace 4 s), số lần chuyển quyền tới c2 trong
    cửa sổ, `executed_on_invalid` (kỳ vọng 0 với cả hai), thời gian từ cuối lỗi đến khi quyết định lại,
    quá tải c2 sau lỗi và M2.
  - **VX - không cooldown** (mô tả): `full_no_cooldown` trên gradual, oscillating, hot_switch x 10 seed =
    30 episode, đặt cạnh `full` (cooldown cố định 37 s) và `full_cv2` (cooldown theo trạng thái) của
    plan V cùng seed. Ghi ping-pong, số chuyển quyền, unsafe, M2. VX tổng 50 episode.
  - **VL - feedback dài hạn**: `ndt_no_feedback` (biên cố định) và `full` (biên thích nghi) trên
    oscillating và hot_switch x 10 seed, episode 1200 s (`DURATION=1200` cho hàng đợi): 40 episode,
    khoảng 14 giờ. Kiểm định chính duy nhất của VL: M2 ghép cặp theo (workload, seed), 20 cặp, Wilcoxon
    chính xác hai phía, alpha 0.05; báo median cải thiện, CI bootstrap 95%, rank-biserial, k/10 seed
    thắng theo workload. Phụ (mô tả): số chuyển quyền, COMMITTED, unsafe, ping-pong, overload exposure,
    số cửa sổ kết quả bị nhiễu. Warm-up 30 s như cũ. Chạy VX trước, VL sau.
  - **Đối chứng Predictive Safe**: phản biện đề xuất một baseline dự báo + kiểm tra an toàn đơn giản.
    Hai cấu hình của B đã làm đúng phép so sánh này: `forecast_only` (dự báo + ngưỡng, không outcome
    model, không gate) và `full_analytical` (đủ pipeline nhưng outcome phân tích, không học). Không thêm
    method mới; báo cáo sẽ ghi rõ ánh xạ này.
  - **Phạm vi R95** (chờ GVHD đồng ý): điều kiện R95 vẫn nằm trong Safety Gate như thiết kế (m_R 0.009 ms),
    nhưng khóa luận không kết luận về độ trễ R95 sau chuyển quyền: không có chỉ số chính hay kiểm định
    nào trên R95, và hạn chế này được ghi trong chương đánh giá.
- **07/12 - Rà soát theo nhận xét phản biện số 5** (trước khi chạy VX, VL; chỉ làm rõ và bổ sung
  phân tích mô tả, không đổi kiểm định chính nào):
  - **Đính chính phạm vi R95**: mục trên viết điều kiện R95 vẫn nằm trong Safety Gate. Đúng hơn: code
    hỗ trợ điều kiện này, nhưng cấu hình đánh giá đặt `response_p95_max_ms: null`
    (`configs/decision/safety_policy_4c_v1.yaml`), nên điều kiện R95 **không được kích hoạt** trong mọi
    episode v1 và v2. m_R chỉ được tính, không dùng để chặn. M1 (R95 sau chuyển quyền) báo N/A.
  - **Predictive Safe** (đọc từ `configs/decision/methods.yaml`, `src/twin/decision/heuristic.py`):
    `forecast_only` = trigger dự báo (U_hat + m_f >= 1 hoặc U >= 1, m_f cố định) + chọn switch nặng nhất
    sang đích tải thấp nhất + kiểm tra chỗ trống bằng bảo toàn tải (U_dst + tải chuyển sang <= 1.0,
    không outcome model, không biên m_U, không Safety Gate, không ranking, không feedback).
    `full_analytical` = Full với outcome phân tích thay outcome học (vẫn có Safety Gate, m_U thích nghi,
    ranking). Mọi method dùng chung Hard Gate, cooldown, executor (role request, barrier, verification,
    rollback). Vậy `forecast_only` là đối chứng dự báo + kiểm tra an toàn đơn giản, và `full_analytical`
    là ablation của outcome model học.
  - **VL - thêm phân tích mô tả** (`scripts/analysis/vl_feedback.py`): m_f lớn nhất ở cuối mỗi pha
    30-300, 300-600, 600-900, 900-hết, coverage một phía của m_f (đếm ở cả chế độ cố định), số lần cập
    nhật và giá trị cuối của m_U, coverage m_U trên các chuyển quyền COMMITTED không bị nhiễu, M2 theo
    pha; kèm kiểm tra thời lượng (duration_s, wall_s, snapshot đầu và cuối) của từng episode.
  - **Giới hạn của VL**: oscillating là tải tuần hoàn (chu kỳ 20 s), hot_switch là tải không đổi theo
    thời gian. VL đo hiệu chỉnh biên trên thời gian dài, không phải trôi phân phối theo thời gian;
    hot_switch chỉ khác phân phối huấn luyện của bộ dự báo (unseen). Không kết luận về thích nghi trước
    distribution shift theo thời gian.
  - **Hàng đợi**: `run_campaign_queue.sh` trả mã 1 khi bị dừng hoặc có episode lỗi, để VL chỉ tự chạy sau
    một VX sạch.
  - **M2 Δt**: chạy cho B, C, D, DA (gồm DX), F, V, VG trên 4C và riêng B2 trên 2C (config và capacity
    của 2C); kiểm định lặp lại cho B và B2 (B2 chỉ có static và threshold).
- **08/12 - Phạm vi R95 được GVHD đồng ý; kết quả kiểm toán M2 Δt** (`results/sensitivity/m2_dt_audit/`,
  `m2_dt_audit_2c/`, commit 95f3507):
  - GVHD đồng ý phạm vi R95 khai báo ngày 07/12: điều kiện R95 không kích hoạt trong cấu hình đánh giá,
    khóa luận không kết luận về độ trễ R95, M1 báo N/A.
  - M2 đếm tái tạo đúng số cặp hòa của kiểm định chính (B: static 13, threshold 14, forecast_only 12,
    ndt_no_feedback 12; B2: static 17, threshold 19). p khác nhỏ vì bản gốc dùng xấp xỉ chuẩn, kiểm toán
    dùng Wilcoxon chính xác.
  - Trên M2 Δt, kết luận của B và B2 không đổi: Full tốt hơn static (p Holm 1e-07; B2 6.1e-10) và
    forecast_only (0.010); không khác threshold (0.16; B2 0.33) và ndt_no_feedback (0.28). Số cặp hòa
    giảm (threshold 14 còn 5) vì Δt tách các episode có cùng số giây đếm.
  - Ngoại lệ D3 (controller dừng, snapshot thưa hơn): M2 đếm thấp hơn M2 Δt khoảng 14.6 s ở cả 30 episode
    D3 (D full 103.0 so với 117.6 s; V full 141.0 so với 155.6 s; V full_rk3 54.0 so với 68.5 s, trung
    vị). Mọi số M2 của D3 trong báo cáo kèm M2 Δt và cận trên. Kiểm định R của v2 dùng thời gian sẵn
    sàng, không dùng M2, nên không bị ảnh hưởng.
- **08/12 - Kết quả VX và VL** (`results/campaign/v2_vx.md`, `v2_vl.md`, `VL/vl_feedback.md`; mô tả,
  trừ kiểm định chính của VL đã khai báo ngày 07/12):
  - **D8 (10 seed mỗi method)**: không chuyển quyền nào trong cửa sổ 34-90 s và 0 thực thi trên snapshot
    không hợp lệ ở cả `full` và `full_rk3`. Full (v1) giữ cổng đóng suốt cửa sổ: 584 quyết định
    INVALID_SNAPSHOT, 1 quyết định qua cổng, 10 lần cổng đổi trạng thái (1 mỗi episode). Recovery Gate v2
    đóng và mở theo nhịp lỗi: 295 INVALID_SNAPSHOT, 287 quyết định qua cổng (NO_RISK hoặc NOT_READY),
    120 lần đổi trạng thái (12 mỗi episode, tức 6 lần đóng băng x 2). Số đếm này lấy trên 30-94 s.
    9 lần COMMITTED mỗi method đều ở 30.0-31.2 s, trước khi lỗi có hiệu lực (snapshot đóng băng chỉ quá
    hạn sau 2.5 s, tải c2 tăng lúc 33 s). Trung vị thời gian sẵn sàng sau lần đóng băng cuối 0.40 s so
    với 44.85 s; c2 quá tải sau lỗi 12 s so với 18 s; M2 86.5 s so với 127.5 s.
  - **Cooldown (cùng seed 9961-9970, M2 trung vị / tổng chuyển quyền / ping-pong)**: gradual cố định
    14 / 30 / 0, theo trạng thái 3 / 46 / 0, không cooldown 2.5 / 47 / 0; oscillating 1 / 30 / 0,
    1 / 35 / 0, 0.5 / 37 / 0; hot-switch 8 / 26 / 0, 3.5 / 61 / 0, 9 / 67 / 2. 0 chuyển quyền không an
    toàn ở mọi dòng. Cooldown theo trạng thái đạt gần hết lợi ích của việc bỏ cooldown ở gradual và
    oscillating; ở hot-switch bỏ cooldown kém hơn và sinh ping-pong.
  - **VL, kiểm định chính**: M2 ghép cặp 20 cặp, thắng/hòa/thua 9/2/9, trung vị cải thiện 0.00 s
    [-1.00, 2.00], rank-biserial 0.12, p chính xác 0.68: không có khác biệt. Theo workload: oscillating
    3/10 thắng (cố định 1 s, thích nghi 2 s), hot-switch 6/10 (10 s so với 8 s).
  - **VL, mô tả**: m_f thích nghi thu hẹp ở hot-switch (0.100 xuống 0.023 ở pha cuối) với độ phủ 0.964,
    trong khi biên cố định phủ thừa (0.983); ở oscillating m_f nới lên 0.148-0.156 và độ phủ từ 0.920
    (cố định, dưới mục tiêu 0.95) lên 0.956. m_U cập nhật 43 và 42 lần, gần như không đổi (0.135), độ phủ
    m_U 1.000 ở cả hai chế độ. Chuyển quyền 85 so với 109, ping-pong 0 so với 1, 0 không an toàn. Toàn
    bộ thời gian quá tải nằm ở pha 30-300 s.
  - Diễn giải: feedback có tác dụng ở mức hiệu chỉnh (độ phủ m_f về gần mục tiêu ở cả hai workload) nhưng
    không cải thiện M2 vòng kín; tải sau 300 s không còn quá tải nên phần dài của episode không phân biệt
    được hai chế độ. Không kết luận về thích nghi trước trôi phân phối (giới hạn đã khai báo).
- **08/12 - Bổ sung D8: cửa sổ chính thức và chuyển quyền không an toàn** (`results/campaign/v2_vx.md`, cột
  `gate_window` tính lại từ bản ghi quyết định; `fault_check` trong meta giữ nguyên là tiêu chí đã khai
  báo):
  - Trong cửa sổ 34-90 s (sau grace 4 s), mỗi method có 531 quyết định. Full: 0 qua Hard Gate, 0 lần cổng
    đổi trạng thái. Recovery Gate v2: 246 qua cổng (0.46), 110 lần đổi trạng thái. Các số ở mục trên
    (287, 120) đếm trên 30-94 s nên lớn hơn.
  - D8 có 5 chuyển quyền không an toàn: Full 3 (s9961 30.1 s, s9962 30.8 s, s9963 30.0 s), Recovery Gate
    v2 2 (s9962 30.4 s, s9964 30.7 s). Cả 5 chuyển sang c2 với U_dst dự đoán 0.757-0.774 trên snapshot
    còn hợp lệ, trước khi tải c2 tăng lên 0.95 lúc 33 s; U_dst thực tế 1.028-1.069. Đây cùng cơ chế với 4
    trường hợp false-safe ở D1 (tải đích đổi sau quyết định, trong grace), không phải lỗi của Hard Gate
    hay Recovery Gate: cả 9 lần COMMITTED mỗi method đều quyết định trước khi lỗi có hiệu lực.
- **09/12 - Khai báo VC: hai cải tiến v2 bật cùng nhau** (ghi trước khi chạy episode VC nào; code:
  `full_v2` trong `configs/decision/methods.yaml`, khối `v2.vc` trong `configs/experiments/campaign_4c_v1.yaml`,
  `v2.plan_vc`, `scripts/analysis/v2_report.py vc`; kế hoạch `results/campaign/plan_VC.csv`):
  - Lý do: Recovery Gate v2 (`full_rk3`) và cooldown theo trạng thái (`full_cv2`) mới được đánh giá riêng,
    mỗi cái chỉ đổi một thành phần của Full. Chương phương pháp mô tả Full (v1) là hệ thống đề xuất (quyết
    định 09/12); VC trả lời câu hỏi còn mở là hai cải tiến có cản nhau khi bật cùng lúc không. VC không thay
    kết quả nào của v1, V, VX, VL.
  - Method `full_v2` = Full + `recovery_streak: 3` + `cooldown_mode: state`, `post_valid_snapshots: 5`,
    `switch_cooldown_seconds: 60`: đúng các giá trị của `full_rk3` và `full_cv2`, không chỉnh gì cho tổ hợp
    (kiểm bằng test `test_full_v2_is_exactly_rk3_plus_cv2`).
  - Ô và seed: `full_v2` trên D1, D2, D3, D8 và gradual, oscillating, hot-switch, seed đánh giá 9961-9970;
    7 x 10 = 70 episode, thứ tự xáo trộn với order_seed 20261213. Mỗi ô đã có episode Full, `full_rk3` (V,
    VX) hoặc `full_cv2` (V) trên cùng seed, nên ghép cặp với dữ liệu đã chạy; không chạy lại Full.
  - Kiểm định chính (2 phép, Holm qua cả hai): RC = thời gian sẵn sàng sau lỗi `ready_after_fault_s`,
    `full_v2` so với Full trên 30 cặp D1-D3; KC = M2, `full_v2` so với Full trên 30 cặp workload. Wilcoxon
    dấu-hạng chính xác, rank-biserial, CI 95% bootstrap của trung vị chênh lệch, như V.
  - Điều kiện khai báo (tất cả phải bằng 0): thực thi trên snapshot không hợp lệ (mọi ô), thực thi trong
    cửa sổ lỗi D1-D3, giao dịch FAILED, ping-pong và chuyển quyền không an toàn trên 3 workload. Tổ hợp được
    coi là không cản nhau khi RC và KC đều có ý nghĩa sau Holm và mọi điều kiện đều đạt.
  - Mô tả, không kiểm định xác nhận: `full_v2` so với `full_rk3` (RC) và với `full_cv2` (KC); D8 so với
    Full và `full_rk3` (quyết định qua cổng, số lần cổng đổi trạng thái, chuyển quyền không an toàn); số
    chuyển quyền. Chuyển quyền không an toàn ở D8 trước khi lỗi có hiệu lực (cơ chế ghi ngày 08/12) báo cáo
    riêng, không tính vào điều kiện.
  - Biết trước: tiêu chí D3 ngày 26/11 cấm mọi chuyển quyền sang c3 sau lỗi, nên `full_v2` dự kiến trượt
    như `full_rk3` (0/10); kết quả vẫn báo cáo theo tiêu chí gốc.
  - Chạy trên VM bằng `run_campaign_queue.sh results/campaign/plan_VC.csv`, khoảng 70 x 261 s, tức khoảng
    5-6 giờ; không chạy cùng lúc với hệ thống LIVE của dashboard (cùng port 6653-6656, 8081-8084, 9000).
