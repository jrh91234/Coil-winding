# Coil-winding QC Dashboard — AI Development Guide

## Project Structure
- `js/charts/` — Chart rendering (split into modules):
  - `helpers.js` (64 lines) — parseSetupType(), separateSetupData(), **getWppStrict()**, **getKgFromPcs()** (shared, strict no-fallback)
  - `models.js` (399 lines) — FG by model, simulator, model chart, daily output
  - `ng-trend.js` (329 lines) — NG symptom trend chart
  - `main.js` (835 lines) — renderCharts: Pareto (with paretoViewSelector + paretoMachineSelector + coil change tooltip), NG by Machine, qcTrend (Daily NG Rate Trend + coil change data), doughnut
  - `table-machine.js` (533 lines) — renderTable, machine detail/switch
  - `popups.js` (196 lines) — showDailyNgBreakdown, showTrendDayBreakdown (NG+pending sort+coil changes per machine), image viewer
  - `audit.js` (393 lines) — exportNgRateAudit, downloadAuditCSV, printAuditReport
- `js/report/` — Report & dashboard (split into modules):
  - `widgets.js` (57 lines) — Widget manager (open/save/apply visibility)
  - `auto-report.js` (1158 lines) — renderAutoReportContent (full report generation)
  - `export.js` (131 lines) — printAutoReport, exportCSV
  - `dashboard.js` (171 lines) — loadDashboard
  - `tv-production.js` — **📺 TV ยอดผลิต** (ปุ่มบน Dashboard / เปิดตรง `index.html?tv=1` หลัง login): overlay เต็มจอ ดึง `GET_DASHBOARD` ของวันทำงานปัจจุบันเอง (ไม่ยุ่งตัวกรอง Dashboard) รีเฟรชทุก 5 นาที · กราฟรายชั่วโมง stack ตามเครื่อง (`machineData[m].hourlyFg`) + ยอดสะสม vs เป้าสะสม (`productionTarget` กระจายตามช่วง 24 ช่อง, ช่วง OT 17:30 = 0.5) · การ์ด 16 เครื่อง (RUN = มียอดในช่วงนี้/ช่วงก่อน, ซ่อม = `maintenanceLogs` ที่ไม่มี endTime) · แผง **สรุปแยกรุ่น** ข้างกราฟ (`renderModels`: `productData[p].fg`, เทียบ `productionPlanByModel`, NG % ตามน้ำหนักผ่าน `getKgFromPcs`, นับเครื่องจาก `machineData[m].byModel`, แสดงสูงสุด 5 รุ่น) · CSS `.tvp-*` ใน `css/style.css` · **สลับหน้าทุก 5 นาที** ลงยอด ⇄ สไลด์ "กะ A VS กะ B" (`swapView` → `CrewEval.tvShow(#tvp-crew)`, `?rotate=0` ปิด / `?rotate=N` นาที, ปุ่ม 🔁 สลับหน้า + ปุ่ม ⏸ ปิดการสลับ (จำใน localStorage `cwm_tv_rotate`); โหลดไม่ได้ = อยู่หน้าลงยอดต่อ) · ปุ่มเดิม `startTVMode` (สไลด์ซ่อม/RTV ใน index.html) ยังอยู่
  - `crew-eval.js` — **👥 เปรียบเทียบกะ A/B & ประเมินพนักงาน** (ปุ่มบน Dashboard เฉพาะ Admin `#btn-crew-eval`, เปิดด้วย `openCrewEval()`): overlay 8 แท็บ · ดึง POST `GET_CREW_EVAL` {username,start,end} (backend `getCrewEvalData_` ตรวจ Role จากชีต Users, ส่งข้อมูลย่อของ Production_Data/Machine_Check/Daily_Check/FiveSEndLog/Maintenance_Log/Maintenance_Data/Sort_Log/Attendance_JR/Users(ไม่มีรหัสผ่าน)/Crew_Eval) แล้วคำนวณฝั่งหน้าเว็บ (`CrewEval.compute` / `finalize`) · ผลผลิตเทียบที่ระดับ เครื่อง×กะ ด้วย Productivity Index = FG ÷ ค่าเฉลี่ยของ รุ่น+กะเช้า/ดึก+มี/ไม่มี OT (กะ B ลงยอดรวม 2 ชม.ในช่องเดียว จึงห้ามเทียบรายชั่วโมง) · NG % ตามน้ำหนัก แยก NG เปลี่ยนม้วน · รวมชื่อคนเดียวกันจากรหัส 5 หลัก/NCN/username/ชื่อ (`tokensOf`, `NAME_MERGE`; มี NCN แล้วไม่ใช้เลข 5 หลักในสตริงเดียวกัน) · คะแนนหัวหน้า 5 หัวข้อ → ชีต `Crew_Eval` (`SAVE_CREW_EVAL`, คีย์ Year+Person_Key) · น้ำหนัก/เกณฑ์เกรดจำใน localStorage `cwm_crew_eval_settings` · สไลด์ TV `CrewEval.tvShow(host)` ใช้ `GET_CREW_EVAL` แบบ `teamOnly:true` (ทุก Role ที่มีใน Users ได้, backend ตัดชื่อคน/เกรดรายคน/Users/Sort/Attendance/Crew_Eval ออก) ข้อมูล 1 ม.ค.→วันนี้ แคช 30 นาที · CSS `.tvc-*` / `.tvp-crew`
  - `pptx-export.js` — Executive/Customer PowerPoint (โครงสไลด์ดูหัวข้อ `js/report/pptx-export.js` ด้านล่าง) · เทมเพลตแบบเดียวกับระบบ H1 Lug&Screw: slide master แถบน้ำเงิน + ท้ายหน้า/เลขหน้า, ปก/สไลด์ปิดพื้นเข้ม, การ์ด KPI, กราฟจริงของ PowerPoint, ตารางหัวเข้มแถวสลับสี · โหลด PptxGenJS จาก `js/vendor/`
- `js/form.js` (907 lines) — NG input form, Setup sub-symptom selection
- `js/tabs.js` — **แถบแท็บแบบ browser** ใต้ Navbar: ห่อ `window.switchTab` (โหลดเป็นไฟล์สุดท้าย), จำแท็บใน localStorage `cwm_browser_tabs`, ปุ่ม + เปิด `section-newtab` (หน้าเปล่าให้เลือกเมนู สร้างด้วย JS), Ctrl/⌘+คลิก หรือคลิกกลางที่เมนู = แท็บใหม่ · CSS `.cwm-tab*` ใน `css/style.css`
- `js/i18n.js` + `js/i18n-dict.js` — **เปลี่ยนภาษา ไทย/English/中文** (dropdown `.lang-switcher` ใน Navbar + หน้า Login, จำใน localStorage `CWM_LANG`). โค้ดเขียนภาษาไทยตามเดิม — i18n.js แปลตอนแสดงผล: ข้อความ/placeholder/title ใน DOM (MutationObserver), ตัวหนังสือบน canvas กราฟ (fillText/measureText), alert/confirm/prompt, ไฟล์ส่งออก CSV (ห่อ `Blob` type text/csv) และหน้าพิมพ์/PDF ที่เปิดด้วย `window.open` + `document.write` (แปล HTML ก่อนเขียน) · PDF ประวัติ PM สร้างฝั่ง backend: ภาษาอื่นขอ HTML (`htmlOnly`) มาแปลด้วย `i18n.html()` แล้วส่ง `HTML_TO_PDF` · แปลจาก `I18N_DICT` (ทั้งประโยค `{"ไทย": ["EN","中文"]}`) ก่อน ถ้าไม่ตรงแทนทีละวลี/คำ (+`I18N_GLOSSARY`) · **ข้อความไทยใหม่ที่เพิ่มในหน้าเว็บ → เพิ่มคำแปลใน `js/i18n-dict.js`** · ห้ามเขียน logic ที่เทียบ textContent/title กับข้อความไทย (จะพังเมื่อเปลี่ยนภาษา) · ยกเว้นส่วนที่ไม่ต้องแปลด้วย `data-no-i18n` / `translate="no"`
- `js/report/pptx-export.js` — **PowerPoint นำเสนอ** (ปุ่ม 📊 สร้าง PowerPoint, ใช้ข้อมูลชุดที่ค้นหาบน Dashboard). โครงเรื่องเดียว ~8-11 สไลด์ไม่ว่ามีกี่รุ่น: ปก → สรุปผู้บริหาร (KPI เทียบเป้า/เดือนก่อน + ประเด็นสำคัญที่ `buildMessages` เขียนให้) → แนวโน้มรายเดือน (+ตารางไตรมาส) → เทียบรายรุ่น → Pareto อาการ → เครื่อง NG สูง* → Sorting → Job Order* → ประเด็นที่ต้องติดตาม* → ภาคผนวก → (เลือกได้) เจาะรายรุ่นรุ่นละ 1 สไลด์ (*เฉพาะชุดผู้บริหาร). หัวข้อทุกสไลด์เป็นข้อสรุปจากตัวเลข · ตัวเลขทุกหน้ามาจาก `analyze()` ชุดเดียว · NG %/Yield ตามน้ำหนักทั้ง deck · เป้า NG เริ่มต้น 0.5% ทุกครั้งที่เปิดหน้าต่าง (`DEFAULT_NG_TARGET`, แก้ได้เฉพาะไฟล์นั้น) · ข้อความ 3 ภาษาใน `TEXT.th/en/zh` (ภาษาเริ่มต้นตามภาษาหน้าเว็บ) · ชื่ออาการรวม "Setup - X" เข้ากับ X ผ่าน `separateSetupData` (แบบ Dashboard) · ชื่ออาการภาษาอังกฤษใช้คำในวงเล็บจากชีตก่อน, จีนใช้ `I18N_DICT`
- **อาการชื่อต่างกันแต่เป็นอาการเดียวกัน**: เพิ่มใน `DEFECT_ALIASES` (`js/charts/helpers.js`) — `parseSetupType` แปลงเป็นชื่อหลัก จึงรวมกันในทุกกราฟ/Auto Report/PowerPoint (ไม่แก้ข้อมูลที่บันทึก)
- `js/calc.js` — **เมนู 🧮 คำนวณ ชิ้น ⇄ กิโล** (`tab-calc` / `section-calc`, ทุก Role): เลือกรุ่น แล้วพิมพ์ชิ้นหรือ kg ช่องใดก็ได้ อีกช่องคำนวณให้ + ตารางเทียบทุกรุ่น · ใช้ `getWppStrict`/`getKgFromPcs`/`getPcsFromKg` จาก helpers.js (ไม่มีตาราง WPP ซ้ำ) · รุ่นมาจาก `productList`
- `js/globals.js` (426 lines) — Global variables (ngSymptoms, machineMapping, getShiftDateStr with 08:00 cutoff)
- `js/auth.js` (318 lines) — Authentication (+ Super App SSO auto-login via `SUPERAPP_SSO`)
- `js/packing.js` (366 lines) — Packing module
- `js/planning.js` — **แผนการผลิต / Job Order**: ฟอร์มสร้าง Job Order, ตารางติดตามความคืบหน้า, ตัวเลือก Job Order ในฟอร์มบันทึกผลิต, การ์ด Job Order บน Dashboard
- `js/parts.js` (299 lines) — **Parts tracking**: Parts Master CRUD, Installation tracking, Shot Counter, Machine parts tab
- `scr/backend.gs` (2296 lines) — Google Apps Script backend
- `index.html` (2018 lines) — Main HTML layout + modals (Parts Manager modal, Daily NG breakdown modal widened to max-w-lg)

## Key Technical Rules (MUST follow)
1. WPP (Weight Per Piece): 10A=0.00228, 16A=0.00279, 20A=0.00357, 25/32A=0.005335
2. NG Rate = NG Kg / (FG Kg + NG Kg) x 100 — weight-based, NOT piece-based
3. NO fallback WPP — getWppStrict() returns null for unknown products, skip that machine
4. NO global sort ratio fallback — skip symptoms without sort data, re-normalize
5. Setup format: "Setup - {symptom}" stored in NG_Details_JSON
6. **Day cutoff 08:00-07:59** — before 08:00 counts as previous day (Production form, Sorting form, backend read, RawMaterial)
   - **Sorting_Data.Date is already the locked production day** (the Sorting form shifts it back before saving, keeping the real time, e.g. `2026-11-05 03:00`). Every backend path that reads it — dashboard read AND the QC-approval write to Production_Data (`SORT-<Job_ID>` rows) — must use the date as stored and use the time only for shift/hour slot. Never apply the 08:00 cutoff to it again (it put night-time Sorting rows one day early until Nov 2026)
   - One-off repair of old `SORT-` rows (from 2026-10-01): run `repairSortProductionDatesDryRun`, check sheet `Sort_Date_Repair_Log`, then `repairSortProductionDatesApply` in the Apps Script editor. Tests: `node --test tests/sort-date-repair.test.js`
7. **getWppStrict/getKgFromPcs** — defined ONLY in helpers.js, all other files use shared version (no local duplicates)

## Data Flow
- Backend `sortResultByMachine[mac|date]` = { fgPcs, ngPcs, pendingPcs, pendingBySymptom }
- `data.sortingTrend[]` = daily Sorting results with total FG/NG/Pending and `byModel[model] = {fgPcs, ngPcs, pendingPcs}` for presentation exports
- `data.machineData[machine].byModel[model]` = {fg, ngPcs, ngKg} for model-specific machine NG slides
- Frontend `data.machineData[mac].sortData[date]` = above object
- Frontend `data.machineData[mac].daily[date]` = { fg, ngPcs, ngBreakdown: {symptom: count} }
- `data.dynamicSymptomWeights` = { symptom: fgRate } from sort history
- **งานรอ Sort ในกราฟ Daily Output**: `dailyTrend[].pendingSortFromFg` / `pendingSortFromNg` / `pendingSortByModel[model] = {qty, fromFg, fromNg}`
  - แยกที่มาด้วย remark `พบที่: FG|RTV` (กติกาเดียวกับตอน QC อนุมัติที่หัก FG) → `fromFg`, ที่เหลือ = `fromNg`
  - กราฟ Daily Output (`js/charts/models.js`) หักเฉพาะ `fromFg` ออกจากแท่ง FG (งานผลิต) ส่วน `fromNg` (= พบระหว่างผลิต) เป็นยอดใหม่ ไม่หักจากที่ไหน แล้วแสดงรวมเป็นก้อน **"รอ Sort (ยังไม่รู้ผล)"** สีม่วง
  - หัก FG ได้ไม่เกินยอด FG ของช่วงนั้น (ใบงานอาจลงคนละวันกับวันผลิต) ส่วนที่หักไม่ได้ = `pendExtra` แจ้งใน tooltip
  - สลับโหมดได้ที่ `dailyOutputPendingSelector` (`split` = ค่าเริ่มต้น / `merge` = แบบเดิม)
- **Coil changes**: `data.dailyTrend[].coilChanges` (total), `data.dailyTrend[].coilChangesByMachine` (per machine) — from RawMaterial sheet

## มุมมองช่วงเวลาของกราฟ (วัน / สัปดาห์ / เดือน / ไตรมาส / ปี) — แบบกราฟหุ้น
- Helper กลางใน `js/charts/helpers.js`: `getPeriodKey`, `formatPeriodLabel`, `formatPeriodTitle`, `groupRowsByPeriod`, `mergeNumberMap`, `getChartPeriod`, `setChartPeriod`, `registerChartPeriod`, `renderPeriodSwitches`
- ปุ่มสลับ = `<div class="chart-period-switch" data-period-chart="KEY" [data-periods="month,quarter,year"]>` (helper วาดปุ่มให้) · ค่าที่เลือกเก็บใน localStorage `chartPeriods`
- `KEY = '__all'` (แถบตัวกรองบน Dashboard) = เปลี่ยนทุกกราฟพร้อมกัน
- กราฟที่รองรับ: `qcTrend` (main.js), `ngTrend` (ng-trend.js), `dailyOutput` (models.js), `machineDaily` (table-machine.js), `costTrend` (cost.js — ข้อมูลรายเดือน เลือกได้ เดือน/ไตรมาส/ปี)
- กติกา: รวมยอด (Kg / ชิ้น) ของทุกวันในช่วงก่อน แล้วค่อยคำนวณ % ใหม่จากยอดรวม — **ห้ามเฉลี่ย % รายวัน**
- กราฟใหม่ที่มีแกนเวลา: ใช้ `getChartPeriod(KEY)` + `groupRowsByPeriod` แล้ว `registerChartPeriod(KEY, renderFn)` และวางปุ่มใน index.html

## Spare Parts Tracking System
- **Parts_Master sheet**: Part_ID, Part_Name, Category, Life_Shots (adjustable), Unit_Cost, Supplier, Remark
- **Parts_Installation sheet**: Install_ID, Machine, Part_ID, Part_Name, Install_Date, Install_Shot, Life_Shots, Status (Active/Replaced), Maint_Job_ID, Recorder, Replaced_Date
- **Shot Counter**: cumulative FG+NG per machine since install date → % life used → color status (green/yellow/red)
- Backend actions: GET_PARTS_MASTER, SAVE_PARTS_MASTER, DELETE_PARTS_MASTER, GET_PARTS_INSTALLATION, SAVE_PARTS_INSTALLATION, UPDATE_PARTS_LIFE, GET_MACHINE_SHOTS
- **เพิ่มหลายชิ้น** (`SAVE_PARTS_MASTER` mode new): `quantity` 1–50 (ไม่ส่ง = 1) → N แถว รหัสเรียงต่อกัน คืน `partIds` · LockService + `requestId`
- **ตัวย่อรหัส** (`prefix`, ช่อง `parts-prefix`): BF=Body fixed tool, CT=Cutter, BT=Bending tool, SD=Spindle, SDR=Retractable Spindle, SC=Stripper Cutter · เติมอัตโนมัติจาก `suggestPartPrefix` ใน parts.js แก้เองได้ · ไม่ส่ง = อักษรแรกของแต่ละคำ
- **กันติดตั้งซ้ำ** (`SAVE_PARTS_INSTALLATION`): LockService + `requestId` (CacheService 6 ชม. — ส่งซ้ำได้ผลเดิม) · โหมด replace ต้องให้รายการเดิมยัง `Active` · ห้าม Part_ID เดียวกัน Active ซ้ำบนเครื่องเดียวกัน (code: `DUPLICATE_ACTIVE` / `ALREADY_CHANGED` / `NOT_FOUND` / `BUSY`)
- Frontend: `js/parts.js`, menu "⚙️ จัดการอะไหล่", Machine Detail tab "⚙️ อะไหล่"

## Production Plan / Job Order System
- **Plan_Data sheet**: Date, Product, Target_Qty, Shift, Timestamp (5 คอลัมน์แรก = รูปแบบเดิม ห้ามสลับลำดับ) + Job_Order, Status, Recorder, Updated_At
- ฟิลด์ที่ผู้ใช้กรอกมีแค่: Job Order (เว้นว่างได้), วันที่แผน, รุ่น, จำนวน, กะ
- **Production_Data** เพิ่มคอลัมน์ `Job_Order` (syncHeaders เติมให้อัตโนมัติ)
- เลข Job Order สร้างอัตโนมัติรูปแบบ `JO-YYMM-001` (running ต่อเดือน) หรือกรอกเองก็ได้ (ห้ามซ้ำ)
- สถานะ: Open → In Progress → Completed (คำนวณจากยอดผลิตจริง) / Closed, Cancelled (ตั้งค่าเอง) — แผนที่ Cancelled ไม่ถูกนับเป็น Target
- Backend actions: `GET_JOB_ORDERS` (GET), `SAVE_PLAN`, `UPDATE_PLAN`, `DELETE_PLAN` (POST)
- Dashboard payload เพิ่ม `jobOrders` (แผน + ยอดสะสม) และ `jobOrderData` (ยอดผลิตเฉพาะช่วงที่เลือก แยกตามเลข Job Order)
- แสดงผลใน: หน้า Plan (ตาราง + progress bar), การ์ด `card-job-orders` บน Dashboard, Auto Report (ตารางความคืบหน้า), Export CSV, ตาราง Production by Timestamp

### การนับยอด Job Order แบบกันซ้ำ (งานรอ Sorting + NG)
- Sorting_Data มีคอลัมน์ `Job_Order`; เมื่อ QC อนุมัติ ระบบสร้างแถวใน Production_Data `Batch_ID = "SORT-<Job_ID>"` และผูก `Job_Order` ลงไปด้วยเสมอ
  - ถ้าใบงาน Sorting ไม่ได้ระบุเลข → ย้อนหาแถวผลิตล่าสุดของ **เครื่อง + รุ่น** เดียวกัน (ไม่เกิน 60 วันก่อนวันคัด, ข้ามแถว `SORT-`) แล้วใช้เลขนั้น พร้อม backfill กลับไปที่ใบงาน Sorting
- Backend: `getProducedByJobOrder_()` แยกยอดแถวปกติ (`fgProd`, `ngPcsProd`) ออกจากแถว SORT- (`fgSort`, `ngPcsSort`)
- Sorting_Data มีคอลัมน์ `Found_At` (ขั้นตอนที่พบ) — ส่งมาจากระบบ Sorting (`jrh91234/CWM-sorting-system-`) ผ่าน `SAVE_SORTING`/`EDIT_SORTING`
  - ค่าที่มีคำว่า FG/RTV = เคยนับเป็น FG แล้ว → หักออกจาก FG · ค่าอื่น (เช่น "ระหว่างกระบวนการผลิต") = ยอดใหม่
  - ถ้าแถวเก่าไม่มีค่า ระบบ fallback ไปอ่าน `[พบที่: ...]` ใน Remark เหมือนเดิม
- Backend: `getSortingByJobOrder_(opts)` รวมยอด Sorting ต่อ Job Order — **กันซ้ำด้วย `Job_ID` (1 งานนับครั้งเดียว)**
  - `Pending`/`Rejected` → `pendingPcs` (รอคัด) · `Wait QC` → `waitQcPcs` (คัดแล้วรอ QC) · `Completed` → เก็บอ้างอิงเท่านั้น (ยอดอยู่ในแถว SORT- แล้ว)
  - `Deleted` (ลบจากหน้างานรอ Sort ผ่าน `DELETE_SORTING`, เฉพาะงาน `Pending`) → ไม่นับที่ไหนเลย แถวยังอยู่ในชีตพร้อม `Deleted_By`/`Deleted_Date`/`Delete_Reason`; โค้ดใหม่ที่อ่าน Sorting_Data ต้องข้ามสถานะนี้
  - งานที่ยังไม่ผูกเลข Job Order รวมไว้ที่คีย์ `__NO_JO__`
- Backend: `summarizeJobOrderQty_(act, sort)` — สูตรกลาง (ห้ามคำนวณซ้ำที่อื่น) **ยึด "ขั้นตอนที่พบของเสีย"**:
  - พบ**ระหว่างผลิต** → ยังไม่เคยบันทึกเป็น FG หรือ NG → ยอดรอคัดเป็นก้อนใหม่ ไม่หักจากที่ไหน
  - พบที่ **FG/RTV** → เคยนับเป็น FG แล้ว → หักออกจาก FG ของจ๊อบนั้น
  - **คัดเสร็จ (QC อนุมัติ)** → แถว SORT- ลง FG ที่คัดได้ + NG จริง และงานออกจากก้อนรอคัดเอง
  - `producedFg = (fgProd + fgSort) − (pendingFromFg + waitQcFromFg)`
  - `ngNetPcs = ngPcsProd + ngPcsSort` (คนละก้อน ไม่ทับกัน)
  - `sortingOpenPcs = pendingPcs + waitQcPcs`
  - `accountedPcs = producedFg + ngNetPcs + sortingOpenPcs` → ใช้ตัดสิน "ยอดครบหรือไม่" เทียบกับ `targetQty`
  - ตรวจแล้วทุกสถานะ (ผลิตล้วน / รอคัด / คัดเสร็จ / พบที่ FG / รอ QC) ผลรวมคงที่เท่ายอดที่ออกจากเครื่อง
- Payload: `jobOrders[]` เพิ่ม `ngPcsFromMachine/ngPcsFromSort/pendingSortPcs/waitQcPcs/sortingOpenPcs/accountedPcs/qtyComplete`, dashboard เพิ่ม `jobOrderSortData`, GET_JOB_ORDERS เพิ่ม `unlinkedSorting`
- PowerPoint Sorting trend uses Dashboard `sortingTrend[]` (`date`, `fgPcs`, `ngPcs`, `pendingPcs`) grouped by Sorting record date; Completed/Wait QC outputs and Pending/Rejected quantities stay separate from production totals.
- Frontend: `window.getJobOrderQty(j)` ใน `js/planning.js` เป็นตัวกลางอ่านค่าเหล่านี้ (มี fallback สำหรับข้อมูลเก่า) — ใช้ทั้งตาราง Plan, การ์ด Dashboard, Auto Report, CSV

## Daily Check (OK 1st Part Workstation Check list)
- Frontend: `js/dailycheck.js` + `section-dailycheck` ใน index.html, เมนู `tab-dailycheck` (Admin / Production / QC)
- ตรวจทุกเครื่อง CWM-01..16 ทุกกะ (Day 08:00-20:00 / Night 20:00-08:00, วันที่กะตัดรอบ 08:00 ตาม getShiftDateStr) — ตารางสถานะเครื่องต่อกะ (เขียว OK / แดง NOK / เทา ยังไม่ตรวจ)
- 11 ข้อตรวจตามแบบฟอร์ม (C1..C10 + C11 ชิ้นงานตัวสุดท้าย) ค่า OK / NOK / N/A · มี NOK → ผล NOK และต้องกรอก Remark (Recovery plan)
- Sheet `Daily_Check`: Check_ID, Timestamp, Shift_Date, Shift, Check_Time, Machine, Product, Check_Type, C1..C11, Result, Inspector, Recorded_By, Remark, Supervisor, Confirmed_At (สร้างอัตโนมัติ)
- Backend actions (POST): `SAVE_DAILY_CHECK`, `GET_DAILY_CHECKS` (dateFrom/dateTo/machine), `CONFIRM_DAILY_CHECK` (หัวหน้างานยืนยัน), `DELETE_DAILY_CHECK` (Admin)

## Daily Check Machine (AM) — tab ย่อยในหน้า Daily Check
- Frontend: `js/machinecheck.js` + `#dc-sub-machine` ใน `section-dailycheck` (ปุ่มสลับ `dc-subtab-ok1st` / `dc-subtab-machine`, จำ tab ล่าสุดใน localStorage `cwm_dc_subtab`)
- หัวข้อคัดลอกตาม Google Form เดิม (B-CWMxx): Select Line (`S/A.. CoilWinding`), Select Machine, 1. AM1 Emergency Stop, 2. AM2 ระบบลม 5-7 bar (ตัวเลข, นอกสเปค = FAIL), 3. AM3 ไฟ Power on/จอ, 4. AM4 หล่อลื่น/ชุดปอก wire, 5.สิ่งผิดปกติ (บังคับเมื่อ FAIL), 6. ผลการตรวจ PASS/FAIL (คำนวณอัตโนมัติ แก้ได้), 7. SESA ผู้ตรวจ (ดึงอัตโนมัติจากผู้ใช้ที่ login: username ที่เป็นตัวเลข หรือเลขนำหน้าชื่อ เช่น "65003 พีรพล" → ช่องล็อกแก้ไม่ได้; ถ้าหาไม่ได้ให้กรอกเอง)
- ตารางสถานะ 16 เครื่อง **แยกตามกะ** (`mk-grid-shift` Day/Night, ค่าเริ่มต้น = กะปัจจุบัน) — เปลี่ยนกะอัตโนมัติทุก 08:00/20:00 (เช็คทุก 1 นาที) เฉพาะตอนผู้ใช้ยังดูวัน/กะปัจจุบันและไม่ได้เปิดฟอร์มค้าง · ฟอร์มใช้กะตามตาราง
- ตารางสถานะ 16 เครื่องต่อวัน + ตารางรายเดือน (เครื่อง × วัน) + ประวัติ/CSV (หัวคอลัมน์แบบ response sheet เดิม)
- Sheet `Machine_Check`: Check_ID (`MK-yyyyMMdd-XXXXXXXX`), Timestamp, Shift_Date, Shift, Check_Time, Line, Machine, AM1, AM2, AM3, AM4, Abnormal, Result, Inspector (= "SESA ชื่อ" ผ่าน `machineCheckInspector_`), Entry_Type (`Realtime`/`Backfill`), Backfill_Ref (+ "(บันทึกโดย/นำเข้าโดย user)") (สร้างอัตโนมัติ) · **ไม่มีคอลัมน์ SESA / Recorded_By แล้ว** — GET คืน `SESA` ที่ดึงจากเลขนำหน้า Inspector · ลบคอลัมน์เก่าด้วย `removeMachineCheckSesaColumns()` (ย้าย SESA เข้า Inspector ก่อน)
- **Check_Time = ข้อความ `HH:mm:ss` ทั้งคอลัมน์** (`normalizeCheckTime_`): ฟอร์ม `mk-time` มีวินาที (step=1), CSV รับ HH:mm → เติม `:00` · `fixMachineCheckTimeColumn_` แปลงแถวเก่า (ค่าเวลาแบบ Date จาก Google Form / ข้อความ HH:mm) อัตโนมัติหลัง SAVE/IMPORT (อ่านจาก display value) หรือรัน `fixMachineCheckTimes()` เองใน editor · GET คืน HH:mm:ss เสมอ
- Backend actions (POST): `SAVE_MACHINE_CHECK`, `GET_MACHINE_CHECKS` (dateFrom/dateTo/machine), `DELETE_MACHINE_CHECK` (Admin)
- **รายงาน การผลิต vs Daily Check** (ปุ่ม `btn-mk-gap` → `mk-gap-card`): `GET_MACHINE_CHECK_GAPS` (dateFrom/dateTo) จับคู่ Production_Data (Date+Machine+Shift_Type, ไม่นับ Batch_ID `SORT-*`, แปลงปี พ.ศ./ชื่อเครื่อง CWM02→CWM-02) กับ Machine_Check (Shift_Date+Machine+Shift) → สรุป % ครบถ้วน, รายเครื่อง, รายการที่ขาด + CSV
- **บันทึกย้อนหลัง (Backfill)**: ปุ่ม `✍️ ลงย้อนหลัง` ในแถวที่ขาดของรายงาน → เปิดฟอร์มพร้อม วันที่/เครื่อง/กะ (`#mk-backfill-box`) · ผู้ตรวจจริงต้องกรอก เวลาตรวจจริง + SESA + ผลตรวจ + แหล่งที่มา/หลักฐาน (`backfillRef`) เอง — **ระบบไม่สุ่ม/เติมค่าให้** · Timestamp = เวลาที่กรอกจริง · `Entry_Type = Backfill` แสดงป้าย "ย้อนหลัง" ในประวัติ/รายงาน/CSV · GAPS คืน `backfill: true` เมื่อกะนั้นมีแต่รายการย้อนหลัง
- GAPS คืนเพิ่ม `firstTs`/`lastTs` (Timestamp ลงยอดผลิตแรก–ล่าสุดของกะ), `recorders` (ผู้ลงยอดผลิต) · ปุ่ม `btn-mk-gap-all` = ดึงตั้งแต่วันแรกที่มีข้อมูล (dateFrom ว่าง)
- **นำเข้าหลายแถว**: `btn-mk-bf-template` ดาวน์โหลดแม่แบบ CSV (เฉพาะกะที่ขาด มีแค่ วันที่/กะ/เครื่อง ช่องผลตรวจว่าง) → กรอกจากใบตรวจจริง → `btn-mk-bf-import` · แถวที่ไม่ได้กรอกถูกข้าม · ตรวจครบทุกแถวก่อนส่ง (เวลา, AM1–4 OK/NG, AM2 bar, SESA, หลักฐาน) · Backend `IMPORT_MACHINE_CHECKS` (rows[], ≤2000, all-or-nothing เมื่อมี error, ข้ามกะที่มีผลตรวจแล้ว, Entry_Type=Backfill, Timestamp=เวลานำเข้า, Recorded_By=ผู้ login)
- **รูปแนบประกอบหัวข้อ** (Admin แนบ/ลบ, ทุกคนเห็น): ต่อหัวข้อ `FORM` (บนสุดของฟอร์ม) / `AM1`..`AM4`, เลือกใช้กับทุกเครื่องหรือเฉพาะเครื่อง · ย่อ 1600px JPEG · Sheet `Machine_Check_Images` (Image_ID, Item, Machine ว่าง=ทุกเครื่อง, Url, Caption, Uploaded_By, Uploaded_At) รูปเก็บ Drive ผ่าน `saveImageToDrive` · actions `GET_MACHINE_CHECK_IMAGES`, `SAVE_MACHINE_CHECK_IMAGE`, `DELETE_MACHINE_CHECK_IMAGE` (ลบไฟล์ใน Drive ด้วย)

## 5ส. หลังเลิกงาน (Production)
- Frontend: `js/fives.js` + `section-fives` (+ กล้องเต็มจอ `fs-cam`, หน้าต่างดูรูป `fs-photo-modal`) ใน index.html, เมนู `tab-fives` (Admin / Production) · CSS `.fs-*` ใน `css/style.css`
- ทุกกะ (A/B) ทำวันละ 1 ครั้ง จ.–ส. (วันอาทิตย์ไม่มี) วันทำงานตัดรอบ 08:00 · ผู้ใช้เลือก "กะของฉัน" เอง (จำใน localStorage `cwm_fives_crew`)
- ถ่ายรูปครบ 3 รูป (บังคับ): 1) พื้นที่ทำงาน/พื้นรอบเครื่อง 2) โต๊ะงาน/เครื่องมือเก็บเข้าที่ 3) ถังขยะ/ถังเศษ/จุดวางงาน NG — กล้องในหน้าเว็บเท่านั้น (fallback `<input capture>` ไม่รับไฟล์เก่ากว่า 5 นาที) ย่อ 1280px JPEG 0.75 ประทับแถบ กะ/(n/3)/เวลา/ชื่อ
- รูปตัวอย่างจางในช่องว่าง: `img/fives/end-1..3.jpg` (ดู `img/fives/README.md`)
- **ให้คะแนนย้อนหลัง / แก้คะแนน**: `SCORE_FIVES` (entryId, score, scoreNote) เฉพาะงาน confirmed, ห้ามให้คะแนนงานตัวเอง (ยกเว้น Admin) · บันทึก `ScoredBy`/`ScoredAt` · GET คืน `unscored` (ยืนยันแล้วไม่มีคะแนน ย้อน 60 วัน) → การ์ด `fs-unscored-card` ในแท็บสรุปรายสัปดาห์ · ปุ่ม `fs-photo-score` ในหน้าต่างดูรูปของงานที่ยืนยันแล้ว
- **คะแนน 5ส.**: Leader ต้องให้คะแนน 0–10 (บังคับ) + ความเห็น (ไม่บังคับ) ตอนยืนยัน (ยืนยันทั้งหมด = คะแนนเดียวกัน) → คอลัมน์ `Score`, `ScoreNote` · แท็บสรุปรายสัปดาห์มีการ์ด "คะแนนประเมินพนักงานประจำกะ" เฉลี่ยทั้งเดือนต่อกะ A/B และต่อผู้ถ่าย (`monthScored` จาก GET_FIVES_WEEK) · ถูกตีกลับแล้วส่งใหม่ คะแนนเดิมถูกล้าง
- Leader (role Admin / Production) ยืนยัน หรือ "ให้ทำใหม่" พร้อมเหตุผล — คนถ่ายยืนยัน/ตีกลับงานตัวเองไม่ได้ (ยกเว้น Admin) · งานที่ถูกตีกลับถ่ายใหม่ครบ 3 รูปแล้วบันทึกทับแถวเดิม
- Sheet `FiveSEndLog`: EntryID (`5SE-yyyyMMdd-XXXXXX`), Timestamp, Date, Day, Shift, DoneBy, DoneByName, Photos (URL คั่น ", "), Remark, Status (done/confirmed/rejected), ConfirmedBy, ConfirmedName, ConfirmedAt, RejectReason, ClientRequestID, Score, ScoreNote, ScoredBy, ScoredAt (สร้าง/เติมคอลัมน์อัตโนมัติ) · รูปเก็บ Drive โฟลเดอร์ `5S_Photos` (Script Property `FIVES_PHOTOS_FOLDER_ID`)
- Backend actions (POST): `GET_FIVES_WEEK` (date → endEntries/endToday/pending ย้อน 31 วัน/canConfirm), `SAVE_FIVES_END` (shift, photos[3], remark, clientRequestId กันส่งซ้ำ), `CONFIRM_FIVES` (entryIds[], score 0–10, scoreNote), `REJECT_FIVES` (entryId, reason)

## แผน PM — หมุนเวียนกะ A/B (Inbox + Gantt)
- Frontend: `js/inbox.js` (Inbox แผน PM, Gantt `renderGanttChart`, พิมพ์ Chart `printPmPlan`) · Backend: `scr/backend.gs` (`ensurePmPlanShifts`, `COMPLETE_PM_TASK`, `GET_PM_SUMMARY`)
- หัวข้อ = ชื่องาน + ความถี่ (`pmGroupKey`) · ทุกเครื่องในหัวข้อใช้ตารางรอบเดียวกัน (วันครบกำหนด + ความถี่ ไม่ขึ้นกับวันที่ทำจริง)
- **สลับกะทุกรอบตามเวลา**: ถึงวันครบกำหนดรอบถัดไปแล้วรอบเดิมยังไม่ทำ → `ensurePmPlanShifts` บันทึก `Maintenance_Log` Status=`Missed` (Assigned_Shift = กะเจ้าของรอบ, `Closed_Date` = วันที่โอน) แล้วเลื่อนไปรอบใหม่ + โอนอีกกะทันที (ย้อนหลังได้หลายรอบ, กันซ้ำด้วย Plan_ID+Due_Date, ใช้ script lock)
- กะของแต่ละรอบยึด "รอบล่าสุดที่มีบันทึกใน Log" ของหัวข้อ แล้วสลับ A/B ตามจำนวนรอบ (`pmRoundsBetween`) — ไม่ต้องรอทำครบทุกเครื่อง
- ทำเสร็จ (`COMPLETE_PM_TASK`): เครื่องนั้นเลื่อนไปรอบถัดไป + กะถัดไปทันที · ทำโดยอีกกะ = "แทน" (Done_Shift ≠ Assigned_Shift)
- **ชุดงาน** (`Maintenance_Plan.Group_Name`): หลายหัวข้อในชุดเดียวกันใช้คีย์ `set:<ชื่อชุด>` (`pmPlanKey`) → ตารางรอบ/กะเดียวกัน · `SET_PM_GROUP` (topics, groupName, mainTopic, frequency) จัดเข้ารอบปัจจุบันของหัวข้อหลัก (ค้างรอบของอีกกะ → Missed) / groupName ว่าง = ยกเลิกชุด · `COMPLETE_PM_TASK` รับ `planIds` (ทำเสร็จหลายหัวข้อของเครื่องเดียวพร้อมกัน รูปเดียว) · `ADD_PM_PLAN` รับ `groupName` (ใช้ความถี่/รอบ/กะของชุด) · UI: ปุ่ม "🧩 ชุดงาน" หน้า Gantt, การ์ดชุดใน Inbox (`renderPmSetCard`)
- Gantt: ✕ + ป้าย "B ขาด" = ขาดรอบ, เส้นประแดงถึงวันที่โอน · สถิติ `stats.missed`, `shiftStats[s].missedMonth` · ประวัติ PM ไม่รวมรายการ Missed

## Manpower (เข้างาน / OT) ใน Auto Report PDF
- ที่มา: ไฟล์ JR Organize แท็บ `Attendance` → ดึงเข้ามาที่แท็บ `Attendance_JR` ของ Spreadsheet นี้ด้วย `=IMPORTRANGE("1LxRYOtg0LL6_VSuNsaNuNuBUHal_T4eOYgy4tOrHNfE","Attendance!A:J")` ที่ A1 (โค้ดห้ามเปิดไฟล์ JR Organize ตรงๆ, **ห้ามใส่แท็บนี้ใน ensureColumns/syncHeaders**)
- Config: `APP_CONFIG.ATTENDANCE = { SHEET, SUB_DEPARTMENT }` บนสุดของ `scr/backend.gs`
- Backend: `getManpowerReport(username, {start,end}|'all')` + `parseReportDateRange_` + `normalizeAttendanceDate_` · action (POST) `GET_MANPOWER_REPORT` (ต้องส่ง `username`) → `{subDepartment, sheet, missing, message?, people[{employeeId,name,position,workDays,otDays}], byDate[{date,work,ot}], workCount, otCount}` (หาคอลัมน์จากชื่อหัว, ตัดซ้ำ วัน+รหัส+Type, Leader ขึ้นก่อน, count = จำนวนคน)
- Frontend กลาง: `js/report/manpower.js` — `window.fetchManpower(start,end,{all,force})` (cache ต่อช่วงวัน ใช้ร่วม Dashboard + Report), `renderManpowerDashCard`, `loadManpowerDashCard` (เรียกจาก `loadDashboard` หลังโหลดข้อมูล ไม่ block; All Time → range all)
- Dashboard: การ์ด `card-manpower` (index.html ถัดจาก `card-job-orders`, อยู่ใน WIDGET_LIST ซ่อน/แสดงได้) — สรุปเข้างาน/OT/OT ratio, by day (หลายวัน), รายชื่อ
- Report: `js/report/auto-report.js` (`manpowerPromise` ใช้ `fetchManpower`, `manpowerKpiHtml` ในกรอบ KPI หน้าแรก, `manpowerHtml` ต่อท้าย Section 1) — ดึงไม่ได้/missing รายงานยังออกได้

## Architecture Notes
- All chart functions use `window.functionName` — no ES modules, no imports
- Shared state: `currentDashboardData`, `charts` object, `machineMapping`
- Script load order matters: helpers → models → ng-trend → main → table-machine → popups → audit → parts
- Google Apps Script backend deploys separately from frontend
- GET_DASHBOARD performance: `getAdvancedDashboardData` เปิด memo ต่อ request → ใช้ `readSheetValues_(sheet)` แทน `getDataRange().getValues()` ในฟังก์ชันที่ Dashboard เรียก (อ่านชีตละครั้ง) · วันที่ใช้ `isoDateGMT7_(d)` แทน `Utilities.formatDate(d,"GMT+7","yyyy-MM-dd")` ในลูปใหญ่ (ช้ามาก)
- Menu visibility controlled by role in `js/globals.js` (allMenus array includes tab-parts)

## Common Tasks
- **Add new chart**: Create new file in `js/charts/`, add script tag in `index.html`
- **Modify Pareto**: Edit `js/charts/main.js` (search `paretoViewSelector`)
- **Modify NG Rate Trend**: Edit `js/charts/main.js` (search `qcTrend`)
- **Modify NG Symptom Trend**: Edit `js/charts/ng-trend.js`
- **Modify audit export**: Edit `js/charts/audit.js`
- **Modify PowerPoint export**: Edit `js/report/pptx-export.js` and its modal in `index.html`
- **Modify popup/breakdown**: Edit `js/charts/popups.js`
- **Modify data collection**: Edit `scr/backend.gs`
- **Modify NG form**: Edit `js/form.js`
- **Modify parts tracking**: Edit `js/parts.js`
- **Modify menu/role access**: Edit `js/globals.js` (search `allMenus` / `allowedMenus`)
- **Modify production plan / Job Order**: Edit `js/planning.js` (frontend) + `scr/backend.gs` (search `SAVE_PLAN` / `getJobOrders_`)
