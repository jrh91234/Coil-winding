/**
 * ปรับปรุง v3.55 + ระบบ Authentication & Maintenance (Job ID) & RTV & Widget Manager & Packing: 
 * - แก้ไข GET_SORTING ให้รองรับการทำงานร่วมกับ Frontend UI (ส่ง Completed, Closed_By, Closed_Date และรองรับ filterBy)
 * - เพิ่มระบบ Login, เช็คสิทธิ์ Role (Admin, Production, QC, Planning, Viewer)
 * - เพิ่มระบบเก็บ Log Action ของผู้ใช้
 * - คงฟังก์ชันเดิมทั้งหมด (บันทึกผลิต, แผน, สรุปกราฟ Dashboard ฯลฯ)
 * - เพิ่มระบบ Admin จัดการผู้ใช้ (เพิ่ม/แก้ไข/ลบ)
 * - เพิ่มระบบ แจ้งซ่อม/บันทึกปัญหา (Maintenance Log) แบบมี Job_ID (รองรับการซ่อมข้ามวัน กันกดเบิ้ล)
 * - เพิ่มระบบ บันทึกงานเคลม RTV
 * - เพิ่มระบบ Admin ซ่อน/แสดง กราฟบน Dashboard (Widget Manager)
 * - เพิ่มระบบ บันทึกข้อมูล Packing & Pallet
 */

const REQUIRED_COLUMNS = [
  "Timestamp", "Date", "Machine", "Shift", "Recorder", 
  "Product", "Hour", "FG", "NG_Total", "NG_Details_JSON", "Shift_Type", "Batch_ID", "Job_Order"
];

// คอลัมน์ของชีตแผนการผลิต (Plan_Data)
// 5 คอลัมน์แรกต้องคงลำดับเดิมไว้ เพื่อให้ชีตเก่าที่มีอยู่แล้วอ่านได้ตามปกติ
const PLAN_COLUMNS = [
  "Date", "Product", "Target_Qty", "Shift", "Timestamp",
  "Job_Order", "Status", "Recorder", "Updated_At"
];

// ==================================================
// ⚙️ APP_CONFIG — ค่าตั้งค่าของระบบ
// ==================================================
// ATTENDANCE: รายชื่อพนักงานเข้างาน / เข้า OT สำหรับ Auto Report (PDF)
//   ข้อมูลมาจากไฟล์ JR Organize แท็บ "Attendance" แต่โค้ดนี้ "ไม่เปิดไฟล์นั้นตรงๆ"
//   วิธีตั้งค่า (ทำครั้งเดียว ใน Spreadsheet ของเว็บนี้):
//     1) สร้างแท็บชื่อ "Attendance_JR"
//     2) ที่เซลล์ A1 ใส่สูตร
//        =IMPORTRANGE("1LxRYOtg0LL6_VSuNsaNuNuBUHal_T4eOYgy4tOrHNfE","Attendance!A:J")
//     3) กด "อนุญาตการเข้าถึง" (Allow access) ที่เซลล์ A1 หนึ่งครั้ง
//   หัวคอลัมน์ (แถว 1) มาจาก IMPORTRANGE: WorkDate | Timestamp | Username | Name | Department |
//   Type | CheckedByUsername | CheckedByName | SubDepartment | Position
//   ⚠️ ห้ามเอาแท็บนี้ไปใส่ ensureColumns/syncHeaders หรือ schema ที่เติมหัวคอลัมน์อัตโนมัติ
//   SUB_DEPARTMENT = ค่าในคอลัมน์ SubDepartment ที่จะนับ (ไม่สนตัวพิมพ์เล็กใหญ่/ช่องว่าง)
const APP_CONFIG = {
  ATTENDANCE: { SHEET: 'Attendance_JR', SUB_DEPARTMENT: 'Coil winding' }
};

const PLAN_STATUS_OPEN = "Open";
const PLAN_STATUS_CLOSED = "Closed";
const PLAN_STATUS_CANCELLED = "Cancelled";

function capitalizeFirst(str) {
  if (!str) return "";
  let strTrimmed = String(str).trim();
  if (strTrimmed.length > 0) {
    return strTrimmed.charAt(0).toUpperCase() + strTrimmed.slice(1);
  }
  return strTrimmed;
}

function normalizeNgSymptomName(str) {
  const text = String(str || "").trim();
  if (!text) return "";
  const setupMatch = text.match(/^setup\s*-\s*(.+)$/i);
  if (setupMatch) return capitalizeFirst(setupMatch[1]);
  if (text.toLowerCase() === "setup") return "Setup";
  return capitalizeFirst(text);
}

// แยก URL รูปหลายรูปที่เก็บรวมในเซลล์เดียว (คั่นด้วย , หรือ |)
function splitPhotoUrls(raw) {
  return String(raw || "").split(/[,|]/).map(function(s) { return s.trim(); }).filter(String);
}

// ==================================================
// 🔄 PM หมุนเวียนกะ A/B — กะที่ทำรอบนี้ รอบหน้าจะส่งต่อให้อีกกะ เพื่อความยุติธรรม
// ==================================================
const PM_SHIFTS = ["A", "B"];

function normalizePmShift(v) {
  const s = String(v || "").replace(/กะ/g, "").trim().toUpperCase();
  return PM_SHIFTS.indexOf(s) > -1 ? s : "";
}

function nextPmShift(shift) {
  return shift === "A" ? "B" : "A";
}

// แผนที่ชื่องาน+ความถี่เดียวกัน = "กลุ่มงาน" เดียวกัน (เช่น อัดจารบี ทุกเครื่อง)
// กลุ่มเดียวกันถึงกำหนดพร้อมกัน และสลับกะทุกรอบตามวันครบกำหนด (ไม่ต้องรอทำครบทุกเครื่อง)
function pmGroupKey(taskName, frequency) {
  return String(taskName || "").trim().toLowerCase() + "|" + String(frequency || "").trim().toLowerCase();
}

// คีย์หัวข้อของแผน 1 แถว: ถ้ามี "ชุดงาน" (Group_Name) ใช้ชื่อชุด → หลายหัวข้อในชุดเดียวกันใช้ตารางรอบ + กะเดียวกัน
function pmPlanKey(row, ix) {
  const g = ix("Group_Name") > -1 ? String(row[ix("Group_Name")] || "").trim() : "";
  return g ? "set:" + g.toLowerCase() : pmGroupKey(row[ix("Task_Name")], row[ix("Frequency")]);
}

function pmDateStr(v) {
  return (v instanceof Date) ? Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd") : String(v || "").trim().substring(0, 10);
}

// วันครบกำหนดถัดไป = วันครบกำหนดของรอบนี้ + ความถี่ (ไม่ขึ้นกับวันที่ช่างทำจริง เพื่อให้ทุกเครื่องเข้ารอบพร้อมกัน)
function pmAddFrequency(dateStr, frequency, interval) {
  const d = new Date(dateStr + "T00:00:00+07:00");
  const f = String(frequency || "").trim().toLowerCase();
  if (f === "daily") d.setDate(d.getDate() + 1);
  else if (f === "weekly") d.setDate(d.getDate() + 7);
  else if (f === "monthly") d.setMonth(d.getMonth() + 1);
  else if (f === "quarterly") d.setMonth(d.getMonth() + 3);
  else if (f === "yearly") d.setFullYear(d.getFullYear() + 1);
  else d.setDate(d.getDate() + (parseInt(interval) || 30));
  return Utilities.formatDate(d, "GMT+7", "yyyy-MM-dd");
}

// รอบถัดไปบนตารางรอบเดิม (base + ความถี่ ซ้ำ ๆ) ที่เลยวัน afterStr ไปแล้ว
// กันกรณีรอบเกินกำหนดนานกว่า 1 ความถี่ → ถ้าบวกแค่รอบเดียว ทำเสร็จแล้วก็ยังถึงกำหนดอยู่
function pmNextDueAfter(base, frequency, interval, afterStr) {
  let d = pmAddFrequency(base, frequency, interval);
  for (let n = 0; d <= afterStr && n < 1000; n++) d = pmAddFrequency(d, frequency, interval);
  return d;
}

function pmMajorityShift(list) {
  let a = 0, b = 0;
  list.forEach(s => { if (s === "A") a++; else if (s === "B") b++; });
  if (!a && !b) return "";
  return a >= b ? "A" : "B";
}

// จำนวนรอบระหว่างวันที่ 2 วัน บนตารางความถี่ของแผน (ใช้หา "คู่/คี่" ของรอบ เพื่อสลับกะ A/B ให้ถูก)
function pmRoundsBetween(d1, d2, frequency, interval) {
  if (!d1 || !d2 || d1 === d2) return 0;
  let from = d1 < d2 ? d1 : d2, to = d1 < d2 ? d2 : d1, n = 0;
  while (from < to && n < 1000) { from = pmAddFrequency(from, frequency, interval); n++; }
  return n;
}

// 🔄 จัดรอบ/กะของแผน PM ให้ถูกต้องทุกครั้งที่อ่านข้อมูล (เรียกจาก GET_INBOX / GET_PM_SUMMARY / COMPLETE_PM_TASK ฯลฯ)
//  กฎ: แต่ละหัวข้อ (ชื่องาน+ความถี่) สลับกะ A → B → A ทุกรอบตามวันครบกำหนด ไม่ต้องรอทำครบทุกเครื่อง
//   1) ซิงค์วันครบกำหนดให้ทุกเครื่องในหัวข้ออยู่บนตารางรอบเดียวกัน (แก้ข้อมูลเก่าที่วันไม่ตรงกัน)
//   2) ถึงวันครบกำหนดของรอบถัดไปแล้วแต่รอบเดิมยังไม่ทำ → บันทึก "Missed" (ขาดรอบ) ในชื่อกะเดิม
//      แล้วเลื่อนเครื่องนั้นไปรอบใหม่ + โอนให้อีกกะทันที (ย้อนหลังได้หลายรอบ สลับกะไปตามรอบ)
//   3) เครื่องที่อยู่รอบเดียวกัน (วันครบกำหนดเดียวกัน) ต้องเป็นกะเดียวกัน — แผนใหม่/ข้อมูลเก่าที่กะปนกันถูกจัดให้อัตโนมัติ
function ensurePmPlanShifts(pmSheet) {
  ensureColumns(pmSheet, ["Assigned_Shift", "Group_Name"]);
  const lock = LockService.getScriptLock();
  let locked = false;
  try { locked = lock.tryLock(15000); } catch (e) { locked = false; }
  try {
    return ensurePmPlanShiftsLocked(pmSheet, locked);
  } finally {
    if (locked) lock.releaseLock();
  }
}

function ensurePmPlanShiftsLocked(pmSheet, canWrite) {
  const rows = pmSheet.getDataRange().getValues();
  const h = rows[0].map(x => String(x).trim());
  const col = h.indexOf("Assigned_Shift");
  const ix = (n) => h.indexOf(n);
  const dueCol = ix("Next_Due_Date");
  const lastDoneIx = ix("Last_Done_Date");
  const todayStr = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
  const freqOf = (i) => rows[i][ix("Frequency")];
  const ivOf = (i) => rows[i][ix("Interval_Value")];
  if (!canWrite || dueCol < 0) return rows; // ไม่ได้ล็อก → อ่านอย่างเดียว (กันบันทึก "ขาดรอบ" ซ้ำ)

  const groups = {};
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][ix("Status")] || "").trim() !== "Active") continue;
    const key = pmPlanKey(rows[i], ix);
    (groups[key] = groups[key] || []).push(i);
  }
  const origDue = rows.map(r => pmDateStr(r[dueCol]));
  const origShift = rows.map(r => normalizePmShift(r[col]));

  // 1) ซิงค์วันครบกำหนดทั้งกลุ่ม
  //  - ยังไม่ถึงกำหนดเลย: ทุกเครื่อง = วันที่เร็วสุดของกลุ่ม
  //  - ถึงกำหนดแล้ว: เครื่องที่ทำรอบนี้ไปแล้ว (วันเลยรอบนี้) คงไว้, เครื่องที่วันถูกดึงกลับแต่ Last_Done_Date อยู่ในรอบนี้ → เลื่อนไปรอบถัดไป
  Object.keys(groups).forEach(key => {
    const idxs = groups[key];
    let cycleDue = "";
    idxs.forEach(i => { const d = pmDateStr(rows[i][dueCol]); if (d && (!cycleDue || d < cycleDue)) cycleDue = d; });
    if (!cycleDue) return;
    idxs.forEach(i => {
      const cur = pmDateStr(rows[i][dueCol]);
      const lastDone = lastDoneIx > -1 ? pmDateStr(rows[i][lastDoneIx]) : "";
      let want = cycleDue;
      if (cycleDue <= todayStr) {
        if (cur > cycleDue) want = cur;
        else if (lastDone && lastDone >= cycleDue) {
          want = pmNextDueAfter(cycleDue, freqOf(i), ivOf(i), lastDone);
          if (origShift[i]) rows[i][col] = nextPmShift(origShift[i]); // ทำรอบนี้แล้ว → รอบถัดไปเป็นของอีกกะ
        }
      }
      if (cur !== want) rows[i][dueCol] = want;
    });
  });

  // 2) ขึ้นรอบใหม่ตามเวลา — รอบเดิมที่ไม่ได้ทำ = ขาดรอบ (บันทึกในชื่อกะเจ้าของรอบ)
  const rolled = {};
  const missed = [];
  Object.keys(groups).forEach(key => {
    groups[key].forEach(i => {
      let due = pmDateStr(rows[i][dueCol]);
      if (!due) return;
      let sh = normalizePmShift(rows[i][col]);
      let next = pmAddFrequency(due, freqOf(i), ivOf(i));
      let n = 0;
      while (next <= todayStr && n < 500) {
        missed.push({ i: i, due: due, shift: sh, closed: next });
        due = next;
        sh = sh ? nextPmShift(sh) : "";
        next = pmAddFrequency(due, freqOf(i), ivOf(i));
        n++;
      }
      if (n) { rows[i][dueCol] = due; rows[i][col] = sh; rolled[i] = true; }
    });
  });

  // อ่าน Maintenance_Log ครั้งเดียว: ใช้กันบันทึกขาดรอบซ้ำ + หา "รอบล่าสุดที่รู้เจ้าของ" ของแต่ละหัวข้อ
  const ss = pmSheet.getParent();
  let logSheet = ss.getSheetByName("Maintenance_Log");
  const logVals = logSheet && logSheet.getLastRow() > 0 ? logSheet.getDataRange().getValues() : [[]];
  const lH = logVals[0].map(x => String(x).trim());
  const li = (n) => lH.indexOf(n);
  const planGroup = {};
  Object.keys(groups).forEach(key => groups[key].forEach(i => { planGroup[String(rows[i][ix("Plan_ID")] || "")] = key; }));
  const latestRound = {}; // groupKey → { due, shift } ของรอบล่าสุดที่มีบันทึก (ทำแล้ว/ขาดรอบ)
  const noteRound = (key, due, shift) => {
    if (!key || !due || !shift) return;
    if (!latestRound[key] || due > latestRound[key].due) latestRound[key] = { due: due, shift: shift };
  };
  const seenMissed = {};
  for (let r = 1; r < logVals.length; r++) {
    const st = String(logVals[r][li("Status")] || "");
    const pid = String(logVals[r][li("Plan_ID")] || "");
    const due = pmDateStr(logVals[r][li("Due_Date")]);
    if (st === "Missed") seenMissed[pid + "|" + due] = true;
    if (st === "Rejected" || li("Assigned_Shift") < 0) continue;
    noteRound(planGroup[pid], due, normalizePmShift(logVals[r][li("Assigned_Shift")]));
  }

  // 3) กะของแต่ละรอบในหัวข้อ: ยึด "รอบล่าสุดที่มีบันทึก" เป็นหลัก แล้วสลับ A/B ตามจำนวนรอบที่ห่างกัน
  //    (ไม่มีบันทึกเลย → ใช้กะเดิมของเครื่องที่ไม่ได้ถูกเลื่อนรอบ, แผนใหม่ทั้งหัวข้อ → กระจายให้สองกะสมดุล)
  const load = { A: 0, B: 0 };
  const undecided = [];
  const groupAnchor = {};
  const decideGroup = (key, seedShift) => {
    const idxs = groups[key];
    const buckets = {};
    idxs.forEach(i => { const d = pmDateStr(rows[i][dueCol]) || ""; (buckets[d] = buckets[d] || []).push(i); });
    const dues = Object.keys(buckets).sort();
    let anchorDue = "", anchorShift = "";
    if (latestRound[key]) { anchorDue = latestRound[key].due; anchorShift = latestRound[key].shift; }
    if (!anchorShift) {
      for (let k = 0; k < dues.length && !anchorShift; k++) {
        const b = buckets[dues[k]];
        const stable = b.filter(i => !rolled[i]).map(i => normalizePmShift(rows[i][col])).filter(Boolean);
        anchorShift = pmMajorityShift(stable.length ? stable : b.map(i => normalizePmShift(rows[i][col])).filter(Boolean));
        if (anchorShift) anchorDue = dues[k];
      }
    }
    if (!anchorShift) {
      if (!seedShift) return false;
      anchorDue = dues[0]; anchorShift = seedShift;
    }
    const f = freqOf(idxs[0]), iv = ivOf(idxs[0]);
    groupAnchor[key] = { due: anchorDue, shift: anchorShift, f: f, iv: iv };
    dues.forEach(d => {
      const sh = d && pmRoundsBetween(anchorDue, d, f, iv) % 2 ? nextPmShift(anchorShift) : anchorShift;
      buckets[d].forEach(i => { rows[i][col] = sh; });
    });
    load[normalizePmShift(rows[idxs[0]][col]) || "A"] += idxs.length;
    return true;
  };
  Object.keys(groups).forEach(key => { if (!decideGroup(key, "")) undecided.push(key); });
  undecided.sort().forEach(key => decideGroup(key, load.A <= load.B ? "A" : "B"));

  // บันทึกขาดรอบลง Maintenance_Log (กันซ้ำด้วย Plan_ID + Due_Date)
  if (missed.length) {
    if (!logSheet) {
      logSheet = ss.insertSheet("Maintenance_Log");
      logSheet.appendRow(["Log_ID", "Plan_ID", "Machine", "Task_Name", "Due_Date", "Done_Date", "Done_By", "Status", "Approved_By", "Approved_Date", "Photo_URLs", "Note", "Days_Diff", "Done_Shift", "Assigned_Shift"]);
    }
    ensureColumns(logSheet, ["Done_Shift", "Assigned_Shift", "Closed_Date"]);
    const outH = logSheet.getRange(1, 1, 1, logSheet.getLastColumn()).getValues()[0].map(x => String(x).trim());
    const oi = (n) => outH.indexOf(n);
    const seen = seenMissed;
    const stamp = Utilities.formatDate(new Date(), "GMT+7", "yyMMddHHmmss");
    const out = [];
    missed.forEach((m, k) => {
      const planId = String(rows[m.i][ix("Plan_ID")] || "");
      // กะเจ้าของรอบที่ขาด: นับรอบจากจุดยึดของหัวข้อ ให้สลับ A/B ต่อเนื่องเหมือนรอบอื่น ๆ
      const an = groupAnchor[planGroup[planId]];
      if (an) m.shift = pmRoundsBetween(an.due, m.due, an.f, an.iv) % 2 ? nextPmShift(an.shift) : an.shift;
      if (seen[planId + "|" + m.due]) return;
      seen[planId + "|" + m.due] = true;
      const row = new Array(outH.length).fill("");
      const set = (n, v) => { const c = oi(n); if (c > -1) row[c] = v; };
      set("Log_ID", "PMX-" + stamp + "-" + k + "-" + Math.random().toString(36).substring(2, 5).toUpperCase());
      set("Plan_ID", planId);
      set("Machine", String(rows[m.i][ix("Machine")] || ""));
      set("Task_Name", String(rows[m.i][ix("Task_Name")] || ""));
      set("Due_Date", m.due);
      set("Status", "Missed");
      set("Note", "ขาดรอบ — ไม่ได้ทำจนถึงรอบถัดไป " + m.closed + " ระบบโอนให้" + (m.shift ? "กะ " + nextPmShift(m.shift) : "อีกกะ"));
      set("Days_Diff", daysBetween(m.due, m.closed));
      set("Assigned_Shift", m.shift);
      set("Closed_Date", m.closed);
      out.push(row);
    });
    if (out.length) logSheet.getRange(logSheet.getLastRow() + 1, 1, out.length, outH.length).setValues(out);
  }

  // เขียนกลับเฉพาะคอลัมน์ที่เปลี่ยน
  let dueChanged = false, shiftChanged = false;
  for (let i = 1; i < rows.length; i++) {
    if (pmDateStr(rows[i][dueCol]) !== origDue[i]) dueChanged = true;
    if (normalizePmShift(rows[i][col]) !== origShift[i]) shiftChanged = true;
  }
  if (rows.length > 1) {
    if (dueChanged) pmSheet.getRange(2, dueCol + 1, rows.length - 1, 1).setValues(rows.slice(1).map(r => [r[dueCol]]));
    if (shiftChanged) pmSheet.getRange(2, col + 1, rows.length - 1, 1).setValues(rows.slice(1).map(r => [r[col]]));
  }
  if (dueChanged || shiftChanged || missed.length) SpreadsheetApp.flush();
  return rows;
}

// ตรวจหาแผน PM ที่ช่างทำไปแล้วแต่วันครบกำหนดถูกดึงกลับมา (ยังค้างใน Inbox) — อ่านอย่างเดียว ไม่แก้ชีท
// วิธีใช้: เปิด Apps Script → เลือกฟังก์ชัน auditPmResetPlans → Run → ดูผลใน Execution log
function auditPmResetPlans() {
  const pmSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Maintenance_Plan");
  if (!pmSheet) { Logger.log("ไม่พบชีท Maintenance_Plan"); return []; }
  const rows = pmSheet.getDataRange().getValues();
  const h = rows[0].map(x => String(x).trim());
  const ix = (n) => h.indexOf(n);
  const todayStr = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
  const found = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][ix("Status")] || "").trim() !== "Active") continue;
    const due = pmDateStr(rows[i][ix("Next_Due_Date")]);
    const lastDone = ix("Last_Done_Date") > -1 ? pmDateStr(rows[i][ix("Last_Done_Date")]) : "";
    if (!due || due > todayStr || !lastDone || lastDone < due) continue;
    found.push({
      row: i + 1,
      planId: String(rows[i][ix("Plan_ID")] || ""),
      machine: String(rows[i][ix("Machine")] || ""),
      taskName: String(rows[i][ix("Task_Name")] || ""),
      shift: ix("Assigned_Shift") > -1 ? normalizePmShift(rows[i][ix("Assigned_Shift")]) : "",
      dueDate: due,
      lastDone: lastDone
    });
  }
  found.sort((a, b) => a.taskName.localeCompare(b.taskName) || a.machine.localeCompare(b.machine));
  Logger.log("พบ " + found.length + " แผนที่ทำแล้วแต่ยังค้างใน Inbox");
  found.forEach(f => Logger.log([f.machine, f.taskName, "กะ " + (f.shift || "-"), "กำหนด " + f.dueDate, "ทำล่าสุด " + f.lastDone, f.planId, "แถว " + f.row].join(" | ")));
  return found;
}

// ==================================================
// 🗂️ ประวัติงาน PM — ใช้ร่วมกันระหว่าง GET_PM_HISTORY และ EXPORT_PM_HISTORY_PDF
// ==================================================
function collectPmHistory(ss, data) {
  const fromDate = String(data.fromDate || "").trim().substring(0, 10);
  const toDate = String(data.toDate || "").trim().substring(0, 10);
  const machineFilter = String(data.machine || "").trim();
  const shiftFilter = normalizePmShift(data.shift);
  const keyword = String(data.keyword || "").trim().toLowerCase();
  const logIdFilter = String(data.logId || "").trim();
  const limit = parseInt(data.limit) || 500;

  // ข้อมูลแผนไว้เติมประเภท/ความถี่/วิธีทำ ให้ log แต่ละรายการ
  const planInfo = {};
  try {
    const pmSheet = ss.getSheetByName("Maintenance_Plan");
    if (pmSheet && pmSheet.getLastRow() > 1) {
      const pmRows = pmSheet.getDataRange().getValues();
      const pmH = pmRows[0].map(h => String(h).trim());
      const pi = (n) => pmH.indexOf(n);
      for (let i = 1; i < pmRows.length; i++) {
        const pid = String(pmRows[i][pi("Plan_ID")] || "").trim();
        if (!pid) continue;
        planInfo[pid] = {
          planType: String(pmRows[i][pi("Plan_Type")] || ""),
          frequency: String(pmRows[i][pi("Frequency")] || ""),
          instruction: pi("Instruction") > -1 ? String(pmRows[i][pi("Instruction")] || "") : "",
          referencePhotos: pi("Reference_Photo_URL") > -1 ? splitPhotoUrls(pmRows[i][pi("Reference_Photo_URL")]) : []
        };
      }
    }
  } catch (e) { console.error("PM history plans err: " + e); }

  const logs = [];
  const machineSet = {};
  try {
    const logSheet = ss.getSheetByName("Maintenance_Log");
    if (logSheet && logSheet.getLastRow() > 1) {
      const logRows = logSheet.getDataRange().getValues();
      const lH = logRows[0].map(h => String(h).trim());
      const li = (n) => lH.indexOf(n);
      const asDate = (v) => (v instanceof Date) ? Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd") : String(v || "").trim().substring(0, 10);
      for (let i = 1; i < logRows.length; i++) {
        if (String(logRows[i][li("Status")] || "") === "Missed") continue; // ขาดรอบ ไม่ใช่งานที่ทำแล้ว (ดูได้ใน Gantt)
        const planId = String(logRows[i][li("Plan_ID")] || "").trim();
        const machine = String(logRows[i][li("Machine")] || "").trim();
        const logId = String(logRows[i][li("Log_ID")] || "").trim();
        if (machine) machineSet[machine] = true;

        // ขอเจาะจง Log เดียว (เปิดรายละเอียดจาก Gantt) — ข้ามตัวกรองช่วงวันที่
        if (logIdFilter) {
          if (logId !== logIdFilter) continue;
        } else {
          const doneD = asDate(logRows[i][li("Done_Date")]);
          if (fromDate && doneD && doneD < fromDate) continue;
          if (toDate && doneD && doneD > toDate) continue;
          if (machineFilter && machine !== machineFilter) continue;
        }

        const doneDate = asDate(logRows[i][li("Done_Date")]);
        const taskName = String(logRows[i][li("Task_Name")] || "");
        const doneBy = String(logRows[i][li("Done_By")] || "");
        const note = li("Note") > -1 ? String(logRows[i][li("Note")] || "") : "";
        const doneShift = li("Done_Shift") > -1 ? normalizePmShift(logRows[i][li("Done_Shift")]) : "";
        const shiftLabel = doneShift ? "กะ " + doneShift : "";
        if (!logIdFilter && shiftFilter && doneShift !== shiftFilter) continue;
        if (keyword && (taskName + " " + machine + " " + doneBy + " " + shiftLabel + " " + note + " " + planId + " " + logId).toLowerCase().indexOf(keyword) === -1) continue;

        const info = planInfo[planId] || {};
        logs.push({
          logId: logId,
          planId: planId,
          machine: machine,
          taskName: taskName,
          planType: info.planType || "",
          frequency: info.frequency || "",
          instruction: info.instruction || "",
          referencePhotos: info.referencePhotos || [],
          dueDate: asDate(logRows[i][li("Due_Date")]),
          doneDate: doneDate,
          doneBy: doneBy,
          doneShift: doneShift,
          assignedShift: li("Assigned_Shift") > -1 ? normalizePmShift(logRows[i][li("Assigned_Shift")]) : "",
          status: String(logRows[i][li("Status")] || ""),
          approvedBy: li("Approved_By") > -1 ? String(logRows[i][li("Approved_By")] || "") : "",
          approvedDate: li("Approved_Date") > -1 ? asDate(logRows[i][li("Approved_Date")]) : "",
          note: note,
          photoUrls: li("Photo_URLs") > -1 ? splitPhotoUrls(logRows[i][li("Photo_URLs")]) : [],
          daysDiff: parseInt(logRows[i][li("Days_Diff")]) || 0
        });
      }
    }
  } catch (e) { console.error("PM history logs err: " + e); }

  // ใหม่สุดอยู่บนสุด
  logs.sort(function(a, b) {
    if (a.doneDate === b.doneDate) return a.logId < b.logId ? 1 : -1;
    return a.doneDate < b.doneDate ? 1 : -1;
  });

  const onTime = logs.filter(function(l) { return l.daysDiff <= 0; }).length;
  const withPhoto = logs.filter(function(l) { return l.photoUrls.length > 0; }).length;

  return {
    logs: logs,
    limit: limit,
    machines: Object.keys(machineSet).sort(),
    stats: { total: logs.length, onTime: onTime, late: logs.length - onTime, withPhoto: withPhoto }
  };
}

function pmHtmlEscape(v) {
  return String(v === null || v === undefined ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ดึง thumbnail ของ Google Drive เพื่อฝังในรายงาน (ตรงกับ getThumbUrl ฝั่งหน้าเว็บ)
function pmDriveThumb(url) {
  const s = String(url || "");
  let id = "";
  const mD = s.match(/\/d\/(.+?)\//);
  const mId = s.match(/id=([^&]+)/);
  if (mD && mD[1]) id = mD[1];
  else if (mId && mId[1]) id = mId[1];
  return id ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w400" : "";
}

// HTML ของรายงานประวัติ PM (ใช้แปลงเป็น PDF)
function buildPmHistoryReportHtml(logs, stats, meta) {
  const adherence = stats.total > 0 ? Math.round(stats.onTime / stats.total * 1000) / 10 : 0;
  const filterLine = "ช่วงวันที่: " + (meta.fromDate || "ทั้งหมด") + " ถึง " + (meta.toDate || "ทั้งหมด") +
    " · เครื่องจักร: " + (meta.machine || "ทุกเครื่อง") + " · กะ: " + (meta.shift ? meta.shift : "ทุกกะ") + (meta.keyword ? " · คำค้น: " + meta.keyword : "");
  const printedAt = Utilities.formatDate(new Date(), "GMT+7", "dd/MM/yyyy HH:mm");

  const rows = logs.map(function(l, idx) {
    const photos = (l.photoUrls || []).slice(0, 4).map(function(u) {
      const t = pmDriveThumb(u);
      return t ? '<img class="ph" src="' + pmHtmlEscape(t) + '">' : "";
    }).join("");
    return '<tr>' +
      '<td class="c">' + (idx + 1) + '</td>' +
      '<td class="c">' + pmHtmlEscape(l.doneDate) + '</td>' +
      '<td class="c">' + pmHtmlEscape(l.machine) + '</td>' +
      '<td>' + pmHtmlEscape(l.taskName) + (l.planType ? ' <span class="tag">' + pmHtmlEscape(l.planType) + '</span>' : '') +
        (l.frequency ? '<div class="sub">ความถี่: ' + pmHtmlEscape(l.frequency) + '</div>' : '') + '</td>' +
      '<td class="c">' + pmHtmlEscape(l.dueDate) + '</td>' +
      '<td class="c">' + pmHtmlEscape(l.doneBy) + (l.doneShift ? '<div class="sub">กะ ' + pmHtmlEscape(l.doneShift) + '</div>' : '') + '</td>' +
      '<td class="c ' + (l.daysDiff > 0 ? 'late' : 'ontime') + '">' + (l.daysDiff > 0 ? 'ช้า ' + l.daysDiff + ' วัน' : 'ตรงเวลา') + '</td>' +
      '<td>' + pmHtmlEscape(l.note) + '</td>' +
      '<td class="c">' + (photos || '<span class="sub">ไม่มีรูป</span>') + '</td>' +
    '</tr>';
  }).join("");

  return '<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>รายงานประวัติการซ่อมบำรุง (PM)</title><style>' +
    'body{font-family:"Sarabun","TH Sarabun New",Tahoma,sans-serif;color:#1f2937;font-size:11px;padding:10px}' +
    'h1{font-size:16px;margin:0 0 4px}' +
    '.meta{font-size:10px;color:#6b7280;margin-bottom:10px;line-height:1.6}' +
    // table-layout:fixed + ความกว้างเป็น % เพื่อไม่ให้ช่อง "งานที่ทำ" ถูกบีบจนตัดคำทีละบรรทัด
    'table{width:100%;border-collapse:collapse}' +
    'table.data{table-layout:fixed}' +
    'th,td{border:1px solid #d1d5db;padding:4px 5px;vertical-align:top;word-wrap:break-word;overflow-wrap:break-word}' +
    'th{background:#eef2ff;font-size:10px}' +
    'td.c{text-align:center}' +
    'tr{page-break-inside:avoid}' +
    'thead{display:table-header-group}' +
    '.sub{font-size:9px;color:#6b7280}' +
    '.tag{background:#eef2ff;color:#4338ca;border-radius:8px;padding:1px 4px;font-size:9px}' +
    '.late{color:#c2410c;font-weight:bold}.ontime{color:#15803d;font-weight:bold}' +
    '.ph{width:44px;height:44px;max-width:48%;margin:1px;border:1px solid #e5e7eb}' +
    '.cards{width:100%;border-collapse:collapse;margin-bottom:10px}' +
    '.cards td{text-align:center;border:1px solid #e5e7eb}' +
    '.cards .n{font-size:16px;font-weight:bold}.cards .l{font-size:9px;color:#6b7280}' +
    '.sign{margin-top:26px;width:100%}' +
    '.sign td{text-align:center;font-size:10px;color:#6b7280;border-top:1px dotted #9ca3af;padding-top:4px}' +
    '</style></head><body>' +
    '<h1>รายงานประวัติการซ่อมบำรุง (PM / AM)</h1>' +
    '<div class="meta">' + pmHtmlEscape(filterLine) + '<br>พิมพ์โดย: ' + pmHtmlEscape(meta.printedBy || "-") +
      ' · วันที่พิมพ์: ' + printedAt + ' · จำนวน ' + logs.length + ' รายการ</div>' +
    '<table class="cards"><tr>' +
      '<td><div class="n">' + stats.total + '</div><div class="l">งานที่ทำแล้ว</div></td>' +
      '<td><div class="n" style="color:#15803d">' + stats.onTime + '</div><div class="l">ตรงเวลา</div></td>' +
      '<td><div class="n" style="color:#c2410c">' + stats.late + '</div><div class="l">ช้ากว่ากำหนด</div></td>' +
      '<td><div class="n" style="color:#4338ca">' + adherence + '%</div><div class="l">On-time Rate</div></td>' +
    '</tr></table>' +
    '<table class="data"><colgroup>' +
      '<col style="width:3%"><col style="width:9%"><col style="width:7%"><col style="width:27%"><col style="width:9%">' +
      '<col style="width:11%"><col style="width:8%"><col style="width:14%"><col style="width:12%">' +
    '</colgroup><thead><tr>' +
      '<th>#</th><th>วันที่ทำ</th><th>เครื่อง</th><th>งานที่ทำ</th><th>กำหนด</th>' +
      '<th>ผู้ทำ</th><th>สถานะ</th><th>หมายเหตุ</th><th>รูปหลังทำเสร็จ</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table>' +
    '<table class="sign"><tr><td>ผู้จัดทำ</td><td>หัวหน้าแผนก</td><td>ผู้อนุมัติ</td></tr></table>' +
    '</body></html>';
}

// ==================================================
// 🌟 ฟังก์ชันสำหรับเซฟรูปภาพลง Google Drive
// ==================================================
function saveImageToDrive(base64Data, filename) {
  if (!base64Data) return "";
  try {
    // รองรับทั้ง data URL เต็ม ("data:image/jpeg;base64,...") และ base64 ล้วนๆ
    const splitBase = String(base64Data).split(',');
    const hasPrefix = splitBase.length > 1 && splitBase[0].indexOf('base64') > -1;
    const type = hasPrefix ? splitBase[0].split(';')[0].replace('data:', '') : 'image/jpeg';
    const byteCharacters = Utilities.base64Decode(hasPrefix ? splitBase[1] : splitBase[0]);
    const blob = Utilities.newBlob(byteCharacters, type, filename);

    const folderId = "1GcY_XvQTaBTE75dkrWdh8SnABXfUc6G4"; // เปลี่ยน ID โฟลเดอร์เป็นของคุณ
    const folder = DriveApp.getFolderById(folderId);

    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    return file.getUrl();
  } catch (e) {
    console.error("Save image error: " + e);
    return "";
  }
}

// ==================================================
// 🌟 โฟลเดอร์แยกสำหรับรูปการตรวจเช็คอะไหล่
// ==================================================
function getOrCreateCheckPhotosFolder() {
  const props = PropertiesService.getScriptProperties();
  let folderId = props.getProperty("PARTS_CHECK_PHOTOS_FOLDER_ID");
  if (folderId) {
    try { return DriveApp.getFolderById(folderId); } catch (e) { /* fall through */ }
  }
  // สร้างเป็น sibling ของโฟลเดอร์ NG เดิม (หา parent ของ folder NG)
  try {
    const ngFolder = DriveApp.getFolderById("1GcY_XvQTaBTE75dkrWdh8SnABXfUc6G4");
    const parents = ngFolder.getParents();
    const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    const newFolder = parent.createFolder("Parts_Check_Photos");
    newFolder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    props.setProperty("PARTS_CHECK_PHOTOS_FOLDER_ID", newFolder.getId());
    return newFolder;
  } catch (e) {
    console.error("Create check folder error: " + e);
    // Fallback: ใช้โฟลเดอร์ NG เดิม
    return DriveApp.getFolderById("1GcY_XvQTaBTE75dkrWdh8SnABXfUc6G4");
  }
}

function saveCheckImageToDrive(base64Data, filename) {
  if (!base64Data) return "";
  try {
    // รองรับทั้ง data URL เต็ม ("data:image/jpeg;base64,...") และ base64 ล้วนๆ
    const splitBase = String(base64Data).split(',');
    const hasPrefix = splitBase.length > 1 && splitBase[0].indexOf('base64') > -1;
    const type = hasPrefix ? splitBase[0].split(';')[0].replace('data:', '') : 'image/jpeg';
    const byteCharacters = Utilities.base64Decode(hasPrefix ? splitBase[1] : splitBase[0]);
    const blob = Utilities.newBlob(byteCharacters, type, filename);
    const folder = getOrCreateCheckPhotosFolder();
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (e) {
    console.error("Save check image error: " + e);
    return "";
  }
}

// ==================================================
// 🧹 5ส. หลังเลิกงาน — ชีต FiveSEndLog + โฟลเดอร์รูป 5S_Photos (action อยู่ใน doPost: GET_FIVES_WEEK / SAVE_FIVES_END / CONFIRM_FIVES / REJECT_FIVES)
// ==================================================
var FIVES_END_SHEET = "FiveSEndLog";
var FIVES_END_HEADERS = ["EntryID", "Timestamp", "Date", "Day", "Shift",
  "DoneBy", "DoneByName", "Photos", "Remark", "Status",
  "ConfirmedBy", "ConfirmedName", "ConfirmedAt", "RejectReason", "ClientRequestID",
  "Score", "ScoreNote", "ScoredBy", "ScoredAt"];
var FIVES_END_PHOTOS = 3;   // งานหลังเลิกงานต้องมีรูปครบเท่านี้พอดี
var FIVES_SCORE_MAX = 10;   // คะแนนที่ Leader ให้ตอนยืนยัน (0..10) ใช้ประเมินพนักงานประจำกะ

/** วันทำงาน yyyy-MM-dd (ตัดรอบ 08:00 เวลาไทย) */
function fiveSWorkDate_(d) {
  const t = new Date(d.getTime());
  if ((parseInt(Utilities.formatDate(t, "GMT+7", "H"), 10) || 0) < 8) t.setTime(t.getTime() - 24 * 3600 * 1000);
  return Utilities.formatDate(t, "GMT+7", "yyyy-MM-dd");
}

/** 1 = จันทร์ .. 7 = อาทิตย์ */
function fiveSDayOfWeek_(dateStr) {
  const d = new Date(dateStr + "T12:00:00Z").getUTCDay();
  return d === 0 ? 7 : d;
}

function fiveSAddDays_(dateStr, n) {
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return Utilities.formatDate(d, "UTC", "yyyy-MM-dd");
}

function mapFiveSEndRow_(r) {
  const photos = String(r.Photos || "").split(/\s*,\s*/).filter(u => u);
  return {
    kind: "end",
    entryId: String(r.EntryID),
    timestamp: String(r.Timestamp || ""),
    date: String(r.Date || "").substring(0, 10),
    day: Number(r.Day) || 0,
    shift: String(r.Shift || ""),
    doneBy: String(r.DoneBy || ""),
    doneByName: String(r.DoneByName || ""),
    photos: photos,
    photo: photos[0] || "",
    remark: String(r.Remark || ""),
    status: String(r.Status || "done"),
    confirmedBy: String(r.ConfirmedBy || ""),
    confirmedName: String(r.ConfirmedName || ""),
    confirmedAt: String(r.ConfirmedAt || ""),
    rejectReason: String(r.RejectReason || ""),
    score: r.Score === "" || r.Score === null || r.Score === undefined ? null : Number(r.Score),
    scoreNote: String(r.ScoreNote || ""),
    scoredBy: String(r.ScoredBy || ""),
    scoredAt: String(r.ScoredAt || "")
  };
}

function getOrCreateFiveSPhotosFolder() {
  const props = PropertiesService.getScriptProperties();
  const folderId = props.getProperty("FIVES_PHOTOS_FOLDER_ID");
  if (folderId) {
    try { return DriveApp.getFolderById(folderId); } catch (e) { /* fall through */ }
  }
  // สร้างเป็น sibling ของโฟลเดอร์ NG เดิม
  const ngFolder = DriveApp.getFolderById("1GcY_XvQTaBTE75dkrWdh8SnABXfUc6G4");
  try {
    const parents = ngFolder.getParents();
    const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    const newFolder = parent.createFolder("5S_Photos");
    newFolder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    props.setProperty("FIVES_PHOTOS_FOLDER_ID", newFolder.getId());
    return newFolder;
  } catch (e) {
    console.error("Create 5S folder error: " + e);
    return ngFolder;
  }
}

function saveFiveSImageToDrive(base64Data, filename) {
  if (!base64Data) return "";
  try {
    const splitBase = String(base64Data).split(',');
    const hasPrefix = splitBase.length > 1 && splitBase[0].indexOf('base64') > -1;
    const type = hasPrefix ? splitBase[0].split(';')[0].replace('data:', '') : 'image/jpeg';
    const byteCharacters = Utilities.base64Decode(hasPrefix ? splitBase[1] : splitBase[0]);
    const blob = Utilities.newBlob(byteCharacters, type, filename);
    const file = getOrCreateFiveSPhotosFolder().createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (e) {
    console.error("Save 5S image error: " + e);
    return "";
  }
}

// เพิ่ม column ที่ขาดหายไปใน sheet (backward compat helper)
function ensureColumns(sheet, requiredCols) {
  let headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
  requiredCols.forEach(function(col) {
    if (headers.indexOf(col) === -1) {
      sheet.getRange(1, sheet.getLastColumn() + 1).setValue(col);
      headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    }
  });
}

// ค้น Check_Interval_Shots default จาก Parts_Master
function lookupPartsMasterCheckInterval(ss, partId) {
  if (!partId) return 0;
  const sheet = ss.getSheetByName("Parts_Master");
  if (!sheet) return 0;
  const rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return 0;
  const headers = rows[0].map(h => String(h).trim());
  const pidIdx = headers.indexOf("Part_ID");
  const ciIdx = headers.indexOf("Check_Interval_Shots");
  if (pidIdx === -1 || ciIdx === -1) return 0;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][pidIdx] || "").trim() === partId) {
      return parseInt(rows[i][ciIdx]) || 0;
    }
  }
  return 0;
}

// ==================================================
// 🌟 GET ROUTE (ดึงข้อมูล)
// ==================================================
function doGet(e) {
  try {
    const action = e.parameter.action;
    
    if (action === "GET_DASHBOARD") {
      return ContentService.createTextOutput(JSON.stringify(getAdvancedDashboardData(e.parameter.start, e.parameter.end, e.parameter.shift, e.parameter.shiftType))).setMimeType(ContentService.MimeType.JSON);
    }
    
    if (action === "GET_OPTIONS") {
      return ContentService.createTextOutput(JSON.stringify(getUniqueOptionsFromHistory())).setMimeType(ContentService.MimeType.JSON);
    }

    // 📅 รายการ Job Order / แผนการผลิต (พร้อมยอดผลิตจริงและ % ความคืบหน้า)
    if (action === "GET_JOB_ORDERS") {
      const jobs = getJobOrders_({
        start: e.parameter.start || "",
        end: e.parameter.end || "",
        includeOpen: String(e.parameter.includeOpen || "true") !== "false"
      });
      let unlinkedSorting = null;
      try {
        const sortingAll = getSortingByJobOrder_();
        unlinkedSorting = sortingAll["__NO_JO__"] || null;
      } catch (sortErr) { unlinkedSorting = null; }
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        jobOrders: jobs,
        unlinkedSorting: unlinkedSorting   // งานรอ Sort ที่ยังไม่ผูกเลข Job Order
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 🌟 ดึงข้อมูลงานรอ Sort (ปรับปรุงใหม่ให้เข้ากับ Frontend) 🌟
    if (action === "GET_SORTING") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName("Sorting_Data");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: [], summaryData: []})).setMimeType(ContentService.MimeType.JSON);
      // เพิ่มหัวคอลัมน์ Job_Order ให้ชีตทันทีถ้ายังไม่มี (ไม่ต้องรอให้มีคนบันทึก/แก้ไขงานก่อน)
      ensureColumns(sheet, ["Job_Order", "Found_At"]);
      
      const startDateStr = e.parameter.start || "";
      const endDateStr = e.parameter.end || "";
      const filterBy = e.parameter.filterBy || "reported"; // ค่าจาก UI: 'reported' หรือ 'closed'

      const rows = sheet.getDataRange().getValues();
      const headers = rows[0];
      const activeJobs = [];
      const summaryJobs = [];
      
      // ป้องกันปัญหาตั้งชื่อคอลัมน์ผิดเล็กน้อย (Case-insensitive)
      const getCol = (name) => headers.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());

      let jobCol = getCol("Job_ID");
      let dateCol = getCol("Date");
      let prodCol = getCol("Product");
      let sympCol = getCol("Symptom");
      let qtyCol = getCol("Qty");
      let remCol = getCol("Remark");
      let recCol = getCol("Recorder");
      let statCol = getCol("Status");
      let fgCol = getCol("FG_Qty");
      let ngCol = getCol("NG_Qty");
      let closedByCol = getCol("Closed_By"); 
      let closedDateCol = getCol("Closed_Date");
      let sorterCol = getCol("Sorter");
      let jobOrderCol = getCol("Job_Order");
      let foundAtCol = getCol("Found_At");
      let rejectTargetCol = getCol("Reject_Target");
      let qcFgApprovedCol = getCol("QC_FG_Approved");
      let qcNgApprovedCol = getCol("QC_NG_Approved");

      if (jobCol === -1 || statCol === -1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: [], summaryData: []})).setMimeType(ContentService.MimeType.JSON);

      const todayObj = new Date();
      const todayISO = Utilities.formatDate(todayObj, "GMT+7", "yyyy-MM-dd");

      for (let i = 1; i < rows.length; i++) {
        let r = rows[i];
        let currentStatus = String(r[statCol]).trim();
        if(!currentStatus || currentStatus === "Deleted") continue; // Deleted = ถูกลบจากหน้างานรอ Sort (DELETE_SORTING)
        
        // 1. จัดการวันที่แจ้ง (Reported Date) - ป้องกันบั๊ก พ.ศ. 2569
        let dDate = r[dateCol];
        let dDateISO = "";
        
        if (dDate instanceof Date) {
            let yyyy = dDate.getFullYear();
            if (yyyy > 2500) yyyy -= 543; // แปลง พ.ศ. เป็น ค.ศ.
            let mm = String(dDate.getMonth() + 1).padStart(2, '0');
            let dd = String(dDate.getDate()).padStart(2, '0');
            dDateISO = `${yyyy}-${mm}-${dd}`;
            dDate = `${dDateISO} ${Utilities.formatDate(dDate, "GMT+7", "HH:mm")}`;
        } else {
            dDate = String(dDate);
            let dStr = dDate.split(' ')[0];
            if(dStr.includes('/')) {
                let parts = dStr.split('/');
                if(parts.length === 3) {
                    let yyyy = parts[2];
                    if(yyyy.length === 2) yyyy = "20" + yyyy;
                    else if(parseInt(yyyy) > 2500) yyyy = String(parseInt(yyyy) - 543);
                    dDateISO = `${yyyy}-${parts[1].padStart(2,'0')}-${parts[0].padStart(2,'0')}`;
                }
            } else if (dStr.includes('-')) {
                let parts = dStr.split('-');
                if(parts.length >= 3) {
                    let yyyy = parts[0];
                    if(parseInt(yyyy) > 2500) yyyy = String(parseInt(yyyy) - 543);
                    dDateISO = `${yyyy}-${parts[1]}-${parts[2]}`;
                }
            } else {
                dDateISO = dStr.substring(0, 10);
            }
        }

        // 2. จัดการวันที่ปิดงาน (Closed Date) - ป้องกันบั๊ก พ.ศ. 2569
        let cDate = closedDateCol > -1 ? r[closedDateCol] : "";
        let cDateISO = "";
        
        if (cDate) {
            if (cDate instanceof Date) {
                let yyyy = cDate.getFullYear();
                if (yyyy > 2500) yyyy -= 543; // แปลง พ.ศ. เป็น ค.ศ.
                let mm = String(cDate.getMonth() + 1).padStart(2, '0');
                let dd = String(cDate.getDate()).padStart(2, '0');
                cDateISO = `${yyyy}-${mm}-${dd}`;
                cDate = `${cDateISO} ${Utilities.formatDate(cDate, "GMT+7", "HH:mm")}`;
            } else {
                cDate = String(cDate);
                let cStr = cDate.split(' ')[0];
                if(cStr.includes('/')) {
                   let parts = cStr.split('/');
                   if(parts.length === 3) {
                       let yyyy = parts[2];
                       if(yyyy.length === 2) yyyy = "20" + yyyy;
                       else if(parseInt(yyyy) > 2500) yyyy = String(parseInt(yyyy) - 543);
                       cDateISO = `${yyyy}-${parts[1].padStart(2,'0')}-${parts[0].padStart(2,'0')}`;
                   }
                } else if (cStr.includes('-')) {
                   let parts = cStr.split('-');
                   if (parts.length >= 3) {
                       let yyyy = parts[0];
                       if (parseInt(yyyy) > 2500) yyyy = String(parseInt(yyyy) - 543);
                       cDateISO = `${yyyy}-${parts[1]}-${parts[2]}`;
                   }
                } else {
                   cDateISO = cStr.substring(0, 10);
                }
            }
        }

        // 3. กรองตารางหลัก 
        let targetDateISO = dDateISO; 
        if (filterBy === "closed" && cDateISO) {
            targetDateISO = cDateISO; // ถ้ากรองด้วยวันปิดงาน ให้ใช้วันปิดงานเป็นเกณฑ์
        }

        let isActiveDateMatch = true;
        if (startDateStr && endDateStr) {
             if (targetDateISO < startDateStr || targetDateISO > endDateStr) {
                 isActiveDateMatch = false;
             }
        }

        // ดึงข้อมูลสถานะทั้งหมดกลับไป (รวมถึง Completed) ให้ Frontend ไปแยก Tab เอง
        if (isActiveDateMatch) {
          activeJobs.push({
            jobId: r[jobCol],
            date: dDate,
            product: r[prodCol],
            symptom: r[sympCol],
            qty: r[qtyCol],
            remark: r[remCol],
            recorder: r[recCol],
            status: currentStatus,
            fgQty: fgCol > -1 ? r[fgCol] : "",
            ngQty: ngCol > -1 ? r[ngCol] : "",
            closedBy: closedByCol > -1 ? r[closedByCol] : "",
            closedDate: cDate,
            sorter: sorterCol > -1 ? r[sorterCol] : "",
            jobOrder: jobOrderCol > -1 ? String(r[jobOrderCol] || "") : "",
            foundAt: foundAtCol > -1 ? String(r[foundAtCol] || "") : "",
            rejectTarget: rejectTargetCol > -1 ? r[rejectTargetCol] : "",
            qcFgApproved: qcFgApprovedCol > -1 ? String(r[qcFgApprovedCol] || "").toUpperCase() === "TRUE" : false,
            qcNgApproved: qcNgApprovedCol > -1 ? String(r[qcNgApprovedCol] || "").toUpperCase() === "TRUE" : false
          });
        }

        // 4. กรองกล่องสรุปผลงาน (Summary Jobs) -> วัดจากงานที่คัดเสร็จแล้วเท่านั้น
        let isSummaryDateMatch = false;
        let summaryTargetISO = cDateISO || dDateISO;

        if (startDateStr && endDateStr) {
             if (summaryTargetISO >= startDateStr && summaryTargetISO <= endDateStr) {
                 isSummaryDateMatch = true;
             }
        } else {
             if (summaryTargetISO === todayISO) isSummaryDateMatch = true; // ค่าเริ่มต้นคือวันนี้
        }

       if ((currentStatus === "Wait QC" || currentStatus === "Completed" || currentStatus === "Rejected") && isSummaryDateMatch) {
            summaryJobs.push({
                jobId: r[jobCol],
                product: r[prodCol],
                symptom: r[sympCol] || "",
                fgQty: fgCol > -1 ? r[fgCol] : "",
                ngQty: ngCol > -1 ? r[ngCol] : "",
                status: currentStatus,
                sortDate: summaryTargetISO,
                sorter: sorterCol > -1 ? r[sorterCol] : "",
                jobOrder: jobOrderCol > -1 ? String(r[jobOrderCol] || "") : ""
            });
        }
      }
      
      activeJobs.sort((a, b) => b.date.localeCompare(a.date));
      return ContentService.createTextOutput(JSON.stringify({
          status: "success", 
          data: activeJobs,
          summaryData: summaryJobs
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ดึงข้อมูลแจ้งซ่อมที่ยังไม่เสร็จ (ค้างข้ามวัน)
    if (action === "GET_PENDING_MAINTENANCE") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName("Maintenance_Data");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
      
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0];
      const pendingJobs = [];
      
      const getCol = (name) => headers.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());
      let jobCol = getCol("Job_ID");
      let dateCol = getCol("Date");
      let macCol = getCol("Machine");
      let issueCol = getCol("Issue_Type");
      let startCol = getCol("Start_Time");
      let endCol = getCol("End_Time");
      let remarkCol = getCol("Remark");

      if (jobCol === -1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);

      for (let i = 1; i < rows.length; i++) {
        let r = rows[i];
        if (r[jobCol] && (!r[endCol] || String(r[endCol]).trim() === "")) {
          let dDate = (r[dateCol] instanceof Date) ? Utilities.formatDate(r[dateCol], "GMT+7", "yyyy-MM-dd") : String(r[dateCol]).substring(0, 10);
          let sTime = (r[startCol] instanceof Date) ? Utilities.formatDate(r[startCol], "GMT+7", "HH:mm") : String(r[startCol]).substring(0, 5);
          
          pendingJobs.push({
            jobId: r[jobCol],
            date: dDate,
            machine: r[macCol],
            issueType: r[issueCol],
            startTime: sTime,
            remark: r[remarkCol]
          });
        }
      }
      
      pendingJobs.sort((a, b) => a.date.localeCompare(b.date));
      return ContentService.createTextOutput(JSON.stringify({status: "success", data: pendingJobs})).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === "DEBUG") {
      return ContentService.createTextOutput(JSON.stringify(debugSheetData())).setMimeType(ContentService.MimeType.JSON);
    }

    // 🌟 ดึงรายการ NG จาก Production_Data สำหรับระบบนับ Stock 🌟
    if (action === "GET_STOCK_ITEMS") {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const items = [];

      // ดึงจาก Production_Data (เฉพาะแถวที่มี NG > 0)
      const prodSheet = ss.getSheetByName("Production_Data");
      if (prodSheet && prodSheet.getLastRow() > 1) {
        const pRows = prodSheet.getDataRange().getValues();
        const pH = pRows[0];
        const pCol = (name) => pH.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());
        const cDate = pCol("Date"), cMachine = pCol("Machine"), cProduct = pCol("Product");
        const cFG = pCol("FG"), cNG = pCol("NG_Total"), cNGJson = pCol("NG_Details_JSON");
        const cRecorder = pCol("Recorder"), cShift = pCol("Shift"), cBatchId = pCol("Batch_ID");
        const cTimestamp = pCol("Timestamp");

        for (let i = 1; i < pRows.length; i++) {
          const r = pRows[i];
          const ngTotal = parseFloat(r[cNG]) || 0;
          if (ngTotal <= 0) continue;

          let dateStr = "";
          if (cDate > -1) {
            const d = r[cDate];
            if (d instanceof Date) {
              let y = d.getFullYear(); if (y > 2500) y -= 543;
              dateStr = y + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
            } else { dateStr = String(d).split(" ")[0]; }
          }

          // parse NG breakdown
          let ngDetails = [];
          if (cNGJson > -1 && r[cNGJson]) {
            try {
              const parsed = JSON.parse(r[cNGJson]);
              if (Array.isArray(parsed)) {
                ngDetails = parsed.filter(d => parseFloat(d.qty) > 0);
              }
            } catch(e) {}
          }

          // ถ้ามี breakdown ให้สร้างรายการแยกตามอาการ
          if (ngDetails.length > 0) {
            ngDetails.forEach(detail => {
              items.push({
                source: "Production_Data",
                refId: cBatchId > -1 ? String(r[cBatchId] || "") : ("ROW-" + (i+1)),
                rowNum: i + 1,
                date: dateStr,
                machine: cMachine > -1 ? String(r[cMachine]) : "",
                product: cProduct > -1 ? String(r[cProduct]) : "",
                symptom: detail.type || "",
                qty: String(detail.qty) + " kg",
                fg: cFG > -1 ? String(r[cFG]) : "0",
                ngTotal: String(ngTotal),
                recorder: cRecorder > -1 ? String(r[cRecorder]) : "",
                shift: cShift > -1 ? String(r[cShift]) : ""
              });
            });
          } else {
            // ไม่มี breakdown ให้แสดงยอดรวม
            items.push({
              source: "Production_Data",
              refId: cBatchId > -1 ? String(r[cBatchId] || "") : ("ROW-" + (i+1)),
              rowNum: i + 1,
              date: dateStr,
              machine: cMachine > -1 ? String(r[cMachine]) : "",
              product: cProduct > -1 ? String(r[cProduct]) : "",
              symptom: "รวม NG",
              qty: String(ngTotal) + " kg",
              fg: cFG > -1 ? String(r[cFG]) : "0",
              ngTotal: String(ngTotal),
              recorder: cRecorder > -1 ? String(r[cRecorder]) : "",
              shift: cShift > -1 ? String(r[cShift]) : ""
            });
          }
        }
      }

      // ดึงประวัติ Stock Count ล่าสุด
      let history = [];
      const scSheet = ss.getSheetByName("Stock_Count");
      if (scSheet && scSheet.getLastRow() > 1) {
        const scRows = scSheet.getDataRange().getValues();
        const scH = scRows[0];
        const scCol = (name) => scH.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());
        for (let i = 1; i < scRows.length; i++) {
          const r = scRows[i];
          history.push({
            countId: scCol("Count_ID") > -1 ? String(r[scCol("Count_ID")]) : "",
            timestamp: scCol("Timestamp") > -1 ? String(r[scCol("Timestamp")]) : "",
            refId: scCol("Ref_ID") > -1 ? String(r[scCol("Ref_ID")]) : "",
            product: scCol("Product") > -1 ? String(r[scCol("Product")]) : "",
            symptom: scCol("Symptom") > -1 ? String(r[scCol("Symptom")]) : "",
            expectedQty: scCol("Expected_Qty") > -1 ? String(r[scCol("Expected_Qty")]) : "",
            actualQty: scCol("Actual_Qty") > -1 ? String(r[scCol("Actual_Qty")]) : "",
            diff: scCol("Diff") > -1 ? String(r[scCol("Diff")]) : "",
            status: scCol("Status") > -1 ? String(r[scCol("Status")]) : "",
            pallet: scCol("Pallet") > -1 ? String(r[scCol("Pallet")]) : "",
            counter: scCol("Counter") > -1 ? String(r[scCol("Counter")]) : "",
            remark: scCol("Remark") > -1 ? String(r[scCol("Remark")]) : ""
          });
        }
      }

      return ContentService.createTextOutput(JSON.stringify({
        status: "success", items: items, history: history
      })).setMimeType(ContentService.MimeType.JSON);
    }

    const url = ScriptApp.getService().getUrl();
    const html = `<div style="font-family:sans-serif;text-align:center;padding:50px;"><h1>🚀 System v3.55 (Auth + QC Inbox) Online</h1><a href="${url}?action=DEBUG" target="_blank" style="background:#007bff;color:white;padding:15px 30px;text-decoration:none;border-radius:5px;font-weight:bold;">🔍 กดปุ่มนี้เพื่อดูข้อมูล Debug</a></div>`;
    return HtmlService.createHtmlOutput(html);

  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({error: err.toString()})).setMimeType(ContentService.MimeType.JSON);
  }
}

// ==================================================
// 🌟 POST ROUTE (บันทึกข้อมูล)
// ==================================================
function doPost(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  let data = {};
  try {
    data = JSON.parse(e.postData.contents);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Invalid JSON" })).setMimeType(ContentService.MimeType.JSON);
  }

  const action = data.action;

  // 👥 เปรียบเทียบกะ A/B + ประเมินพนักงาน (js/report/crew-eval.js)
  if (action === "GET_CREW_EVAL" || action === "SAVE_CREW_EVAL") {
    try {
      const res = action === "GET_CREW_EVAL" ? getCrewEvalData_(data) : saveCrewEval_(data);
      return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: String(err && err.message || err) })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // 👥 Manpower เข้างาน / OT (read action, ต้อง login) — ใช้ใน Auto Report PDF
  if (action === "GET_MANPOWER_REPORT") {
    try {
      const mp = getManpowerReport(data.username, { start: data.start, end: data.end, all: data.all === true || data.range === "all" });
      return ContentService.createTextOutput(JSON.stringify(mp)).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: String(err && err.message || err) })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "GET_SORTING_PROD_SUMMARY") {
    try {
      const sheet = ss.getSheetByName("Production_Data");
      if (!sheet) {
        return ContentService.createTextOutput(JSON.stringify({ status: "success", summary: {}, totals: { fg: 0, ng: 0, jobs: 0 } })).setMimeType(ContentService.MimeType.JSON);
      }

      const rows = sheet.getDataRange().getValues();
      if (rows.length <= 1) {
        return ContentService.createTextOutput(JSON.stringify({ status: "success", summary: {}, totals: { fg: 0, ng: 0, jobs: 0 } })).setMimeType(ContentService.MimeType.JSON);
      }

      const headers = rows[0].map(h => String(h || "").trim());
      const getCol = (name) => headers.findIndex(h => h.toLowerCase() === String(name).toLowerCase());
      const productCol = getCol("Product");
      const fgCol = getCol("FG");
      const ngKgCol = getCol("NG_Total");
      const batchIdCol = getCol("Batch_ID");
      const timestampCol = getCol("Timestamp");

      if (productCol === -1 || fgCol === -1 || ngKgCol === -1 || batchIdCol === -1 || timestampCol === -1) {
        return ContentService.createTextOutput(JSON.stringify({ status: "success", summary: {}, totals: { fg: 0, ng: 0, jobs: 0 } })).setMimeType(ContentService.MimeType.JSON);
      }

      const start = String(data.start || "").trim();
      const end = String(data.end || "").trim();
      const filterShift = String(data.shift || "All").trim();
      const filterShiftType = String(data.shiftType || "All").trim();
      const shiftCol = getCol("Shift");
      const shiftTypeCol = getCol("Shift_Type");

      // แปลง Timestamp (Date object หรือ Thai locale "d/m/พ.ศ. HH:mm:ss") → yyyy-MM-dd (ค.ศ.)
      const toCalendarDate = (rawVal) => {
        if (!rawVal) return "";
        if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
          const formatted = Utilities.formatDate(rawVal, "GMT+7", "yyyy-MM-dd");
          const y = parseInt(formatted.substring(0, 4)) || 0;
          if (y > 2500) return (y - 543) + formatted.substring(4);
          return formatted;
        }
        const text = String(rawVal).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
          const y = parseInt(text.substring(0, 4)) || 0;
          if (y > 2500) return (y - 543) + text.substring(4, 10);
          return text.substring(0, 10);
        }
        const datePart = text.split(/[\s,]+/)[0] || "";
        if (datePart.includes("/")) {
          const dp = datePart.split("/");
          if (dp.length === 3) {
            let year = parseInt(dp[2]) || 0;
            if (year > 2500) year -= 543;
            return year + "-" + String(parseInt(dp[1]) || 1).padStart(2, "0") + "-" + String(parseInt(dp[0]) || 1).padStart(2, "0");
          }
        }
        return "";
      };

      const getWppStrict = (productName) => {
        const p = String(productName || "");
        if (p.includes("10A")) return 0.00228;
        if (p.includes("16A")) return 0.00279;
        if (p.includes("20A")) return 0.00357;
        if (p.includes("25/32A")) return 0.005335;
        return null;
      };

      const summary = {};
      let totalFg = 0;
      let totalNg = 0;
      let totalJobs = 0;
      const seenBatchIds = {};

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const batchId = String(row[batchIdCol] || "").trim();
        if (!batchId || batchId.indexOf("SORT-") !== 0) continue;

        // กันนับซ้ำกรณีมีแถว Batch_ID เดิมซ้ำใน Production_Data
        if (seenBatchIds[batchId]) continue;
        seenBatchIds[batchId] = true;

        // ใช้ Timestamp (วันที่อนุมัติ/เขียนลง Production_Data) เป็นตัว filter
        const targetDateISO = toCalendarDate(row[timestampCol]);
        if (!targetDateISO) continue;
        if (start && targetDateISO < start) continue;
        if (end && targetDateISO > end) continue;

        if (filterShift !== "All" && shiftCol !== -1) {
          const rowShift = String(row[shiftCol] || "").trim();
          if (rowShift !== filterShift) continue;
        }
        if (filterShiftType !== "All") {
          const tsRaw = row[timestampCol];
          let tsHour = -1;
          if (tsRaw instanceof Date && !isNaN(tsRaw.getTime())) {
            tsHour = parseInt(Utilities.formatDate(tsRaw, "GMT+7", "HH")) || 0;
          } else {
            const tsParts = String(tsRaw || "").match(/(\d{1,2}):(\d{2})/);
            if (tsParts) tsHour = parseInt(tsParts[1]) || 0;
          }
          const derivedType = (tsHour >= 8 && tsHour < 20) ? "Day" : "Night";
          if (derivedType !== filterShiftType) continue;
        }

        const model = String(row[productCol] || "").trim();
        if (!model) continue;

        const wpp = getWppStrict(model);
        const fg = parseFloat(row[fgCol]) || 0;
        const ngKg = parseFloat(row[ngKgCol]) || 0;
        const ng = (ngKg > 0 && wpp) ? Math.round(ngKg / wpp) : 0;

        if (!summary[model]) summary[model] = { fg: 0, ng: 0, jobs: 0 };
        summary[model].fg += fg;
        summary[model].ng += ng;
        summary[model].jobs += 1;

        totalFg += fg;
        totalNg += ng;
        totalJobs += 1;
      }

      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        summary: summary,
        totals: { fg: totalFg, ng: totalNg, jobs: totalJobs }
      })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // --- ส่วนที่ 1: ระบบ Authentication & Admin ---
  if (action === "LOGIN") {
    const sheet = ss.getSheetByName("Users");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบ Sheet 'Users' ในฐานข้อมูล"})).setMimeType(ContentService.MimeType.JSON);
    
    const sheetData = sheet.getDataRange().getValues();
    for (let i = 1; i < sheetData.length; i++) {
      if (String(sheetData[i][0]) === String(data.username) && String(sheetData[i][1]) === String(data.password)) {
        logUserAction(sheetData[i][0], sheetData[i][2], "LOGIN", "เข้าสู่ระบบสำเร็จ");
        return ContentService.createTextOutput(JSON.stringify({
          success: true,
          user: { username: String(sheetData[i][0]), role: sheetData[i][2], name: sheetData[i][3], shift: String(sheetData[i][4] || '') }
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }
    return ContentService.createTextOutput(JSON.stringify({success: false, message: "Username หรือ Password ไม่ถูกต้อง"})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "LOG_ACTION") {
    logUserAction(data.username, data.role, data.logType, data.details);
    return ContentService.createTextOutput(JSON.stringify({success: true})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "CHANGE_PASSWORD") {
    const sheet = ss.getSheetByName("Users");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบ Sheet 'Users'"})).setMimeType(ContentService.MimeType.JSON);

    const sheetData = sheet.getDataRange().getValues();
    let foundRow = -1;
    for (let i = 1; i < sheetData.length; i++) {
      if (String(sheetData[i][0]) === String(data.username) && String(sheetData[i][1]) === String(data.oldPassword)) {
        foundRow = i + 1; 
        break;
      }
    }

    if (foundRow > 1) {
      sheet.getRange(foundRow, 2).setValue(data.newPassword);
      logUserAction(data.username, data.role || "User", "CHANGE_PASSWORD", "ผู้ใช้งานเปลี่ยนรหัสผ่านด้วยตนเอง");
      return ContentService.createTextOutput(JSON.stringify({success: true, message: "เปลี่ยนรหัสผ่านสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
    } else {
      return ContentService.createTextOutput(JSON.stringify({success: false, message: "รหัสผ่านเดิมไม่ถูกต้อง หรือไม่พบข้อมูลผู้ใช้"})).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "GET_USERS") {
    const sheet = ss.getSheetByName("Users");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบ Sheet 'Users'"})).setMimeType(ContentService.MimeType.JSON);
    
    const sheetData = sheet.getDataRange().getValues();
    const users = [];
    for(let i = 1; i < sheetData.length; i++) {
        users.push({ username: sheetData[i][0], role: sheetData[i][2], name: sheetData[i][3], shift: String(sheetData[i][4] || '') });
    }
    return ContentService.createTextOutput(JSON.stringify({success: true, users: users})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "ADD_USER") {
    const sheet = ss.getSheetByName("Users");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบ Sheet 'Users'"})).setMimeType(ContentService.MimeType.JSON);
    
    const sheetData = sheet.getDataRange().getValues();
    for (let i = 1; i < sheetData.length; i++) {
      if (String(sheetData[i][0]) === String(data.newUsername)) {
        return ContentService.createTextOutput(JSON.stringify({success: false, message: "มี Username นี้ในระบบแล้ว"})).setMimeType(ContentService.MimeType.JSON);
      }
    }
    
    sheet.appendRow([data.newUsername, data.newPassword, data.newRole, data.newName, data.newShift || '']);
    logUserAction(data.adminUsername || "Admin", "Admin", "ADD_USER", "เพิ่มผู้ใช้ใหม่: " + data.newUsername);
    return ContentService.createTextOutput(JSON.stringify({success: true, message: "เพิ่มผู้ใช้สำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "EDIT_USER") {
    const sheet = ss.getSheetByName("Users");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบ Sheet 'Users'"})).setMimeType(ContentService.MimeType.JSON);
    
    const sheetData = sheet.getDataRange().getValues();
    let foundRow = -1;
    for (let i = 1; i < sheetData.length; i++) {
      if (String(sheetData[i][0]) === String(data.targetUsername)) {
        foundRow = i + 1; 
        break;
      }
    }
    
    if (foundRow > 1) {
      if (data.newUsername) sheet.getRange(foundRow, 1).setValue(data.newUsername);
      if (data.newPassword) sheet.getRange(foundRow, 2).setValue(data.newPassword);
      if (data.newRole) sheet.getRange(foundRow, 3).setValue(data.newRole);
      if (data.newName) sheet.getRange(foundRow, 4).setValue(data.newName);
      // คอลัมน์ E = กะประจำตัว (A/B) — ค่าว่าง = ไม่ระบุกะ (ส่งมาเสมอจากฟอร์มจัดการผู้ใช้)
      if (data.newShift !== undefined) sheet.getRange(foundRow, 5).setValue(data.newShift || '');
      
      logUserAction(data.adminUsername || "Admin", "Admin", "EDIT_USER", "แก้ไขผู้ใช้: " + data.targetUsername);
      return ContentService.createTextOutput(JSON.stringify({success: true, message: "แก้ไขข้อมูลผู้ใช้สำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
    } else {
      return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบผู้ใช้ที่ต้องการแก้ไข"})).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "DELETE_USER") {
    const sheet = ss.getSheetByName("Users");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบ Sheet 'Users'"})).setMimeType(ContentService.MimeType.JSON);
    
    const sheetData = sheet.getDataRange().getValues();
    let foundRow = -1;
    for (let i = 1; i < sheetData.length; i++) {
      if (String(sheetData[i][0]) === String(data.targetUsername)) {
        foundRow = i + 1;
        break;
      }
    }
    
    if (foundRow > 1) {
      sheet.deleteRow(foundRow);
      logUserAction(data.adminUsername || "Admin", "Admin", "DELETE_USER", "ลบผู้ใช้: " + data.targetUsername);
      return ContentService.createTextOutput(JSON.stringify({success: true, message: "ลบผู้ใช้สำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
    } else {
      return ContentService.createTextOutput(JSON.stringify({success: false, message: "ไม่พบผู้ใช้ที่ต้องการลบ"})).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // --- ส่วนที่ 2: ระบบแจ้งซ่อม (Maintenance) ---
  if (action === "SAVE_MAINTENANCE") {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000); 

      let sheet = ss.getSheetByName("Maintenance_Data");
      if (!sheet) {
          sheet = ss.insertSheet("Maintenance_Data");
          sheet.appendRow(["Timestamp", "Date", "Machine", "Issue_Type", "Start_Time", "End_Time", "Remark", "Image_URL", "Recorder", "Job_ID", "End_Date"]);
      }

      let headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      
      if (headers.indexOf("Job_ID") === -1) {
          sheet.getRange(1, headers.length + 1).setValue("Job_ID");
          headers.push("Job_ID");
      }
      if (headers.indexOf("End_Date") === -1) {
          sheet.getRange(1, headers.length + 1).setValue("End_Date");
          headers.push("End_Date");
      }

      const now = new Date();
      const dateStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
      const timeStr = Utilities.formatDate(now, "GMT+7", "HHmmss");

      // กรณีปิดจ๊อบค้าง
      if (data.jobId) {
        const rows = sheet.getDataRange().getValues();
        let foundRow = -1;
        
        let jobCol = headers.indexOf("Job_ID");
        let endDateCol = headers.indexOf("End_Date") + 1; 
        let endTimeCol = headers.indexOf("End_Time") + 1;
        let remarkCol = headers.indexOf("Remark") + 1;
        let imgCol = headers.indexOf("Image_URL") + 1;

        for (let i = 1; i < rows.length; i++) {
          if (rows[i][jobCol] === data.jobId) {
            foundRow = i + 1; 
            break;
          }
        }

        if (foundRow > -1) {
          if (data.endDate) sheet.getRange(foundRow, endDateCol).setValue(data.endDate);
          if (data.endTime) sheet.getRange(foundRow, endTimeCol).setValue(data.endTime);
          
          let oldRemark = sheet.getRange(foundRow, remarkCol).getValue();
          let newRemarkText = ` | ปิดจ๊อบโดย: ${data.username || "Unknown"}`;
          if (data.remark && String(data.remark).trim() !== "") {
              newRemarkText += ` (อัปเดตตอนปิด: ${data.remark})`;
          }
          sheet.getRange(foundRow, remarkCol).setValue(oldRemark + newRemarkText);

          if (data.imageBase64 && imgCol > 0) {
              let closeImageUrl = saveImageToDrive(data.imageBase64, `MaintClose_${data.machine}_${dateStr}_${timeStr}.jpg`);
              if (closeImageUrl) {
                  let oldImg = sheet.getRange(foundRow, imgCol).getValue();
                  sheet.getRange(foundRow, imgCol).setValue(oldImg ? oldImg + "|" + closeImageUrl : closeImageUrl);
              }
          }

          SpreadsheetApp.flush();
          logUserAction(data.username || "System", data.role || "User", "CLOSE_MAINTENANCE", `ปิดจ๊อบ ${data.jobId} เครื่อง ${data.machine}`);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: `ปิดจ๊อบ ${data.jobId} สำเร็จ!`})).setMimeType(ContentService.MimeType.JSON);
        } else {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: `ไม่พบจ๊อบ ${data.jobId} ในฐานข้อมูล`})).setMimeType(ContentService.MimeType.JSON);
        }
      } 
      // กรณีเปิดจ๊อบใหม่ (กันเบิ้ล)
      else {
        const rows = sheet.getDataRange().getValues();
        let isDuplicate = false;
        
        let dateCol = headers.indexOf("Date");
        let macCol = headers.indexOf("Machine");
        let startCol = headers.indexOf("Start_Time");

        let inDate = data.date || dateStr;
        let inStartMatch = String(data.startTime).match(/(\d{1,2}:\d{2})/);
        let inStart = inStartMatch ? inStartMatch[1].padStart(5, '0') : String(data.startTime).substring(0, 5);

        let startCheck = Math.max(1, rows.length - 50);
        for (let i = startCheck; i < rows.length; i++) {
          let rDateVal = rows[i][dateCol];
          let rDate = (rDateVal instanceof Date) ? Utilities.formatDate(rDateVal, "GMT+7", "yyyy-MM-dd") : String(rDateVal).substring(0, 10);
          
          let rMac = String(rows[i][macCol]).trim();
          
          let rStartVal = rows[i][startCol];
          let rStart = "";
          if (rStartVal instanceof Date) {
              rStart = Utilities.formatDate(rStartVal, "GMT+7", "HH:mm");
          } else if (rStartVal) {
              let match = String(rStartVal).match(/(\d{1,2}:\d{2})/);
              if (match) rStart = match[1].padStart(5, '0');
          }

          if (rDate === inDate && rMac === data.machine && rStart === inStart) {
              isDuplicate = true;
              break;
          }
        }

        if (isDuplicate) {
            return ContentService.createTextOutput(JSON.stringify({status: "success", message: `บันทึกข้อมูลเรียบร้อยแล้ว`})).setMimeType(ContentService.MimeType.JSON);
        }

        let imageUrl = data.imageBase64 ? saveImageToDrive(data.imageBase64, `Maint_${data.machine}_${dateStr}_${timeStr}.jpg`) : "";

        const newJobId = "MT-" + Utilities.formatDate(now, "GMT+7", "yyMMdd") + "-" + Math.random().toString(36).substring(2, 6).toUpperCase();
        
        let newRow = new Array(headers.length).fill("");
        const mapValue = (colName, val) => {
            let idx = headers.indexOf(colName);
            if (idx > -1) newRow[idx] = val;
        };

        mapValue("Timestamp", now.toLocaleString('th-TH'));
        mapValue("Date", inDate);
        mapValue("Machine", data.machine);
        mapValue("Issue_Type", data.issueType);
        mapValue("Start_Time", data.startTime);
        mapValue("End_Time", data.endTime || "");
        mapValue("Remark", data.remark || "-");
        mapValue("Image_URL", imageUrl);
        mapValue("Recorder", data.username || "Unknown");
        mapValue("Job_ID", newJobId);
        mapValue("End_Date", data.endDate || "");

        sheet.appendRow(newRow);
        SpreadsheetApp.flush();

        logUserAction(data.username || "System", data.role || "User", "SAVE_MAINTENANCE", `เปิดจ๊อบใหม่ ${newJobId} เครื่อง ${data.machine}`);
        return ContentService.createTextOutput(JSON.stringify({status: "success", message: `เปิดจ๊อบ ${newJobId} สำเร็จ!`, imageUrl: imageUrl})).setMimeType(ContentService.MimeType.JSON);
      }

    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock(); 
    }
  }

  // --- ส่วนที่ 2.6: ระบบบันทึกขยะ / วัสดุเหลือใช้ (Waste / Scrap Log) ---
  // port มาจาก Lug-Screw-management-system (WasteService.gs) → เก็บลง Google Sheet จริง
  if (action === "GET_WASTE_TYPES") {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      let sheet = ss.getSheetByName("WasteTypes");
      if (!sheet) {
        sheet = ss.insertSheet("WasteTypes");
        sheet.appendRow(["TypeID", "TypeName", "Active", "CreatedAt", "CreatedBy"]);
        const defaults = ["ขยะอันตราย", "ขยะรีไซเคิล", "ขยะอุตสาหกรรมไม่อันตราย", "อื่น ๆ"];
        const nowStr = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
        const rowsToAdd = defaults.map(function(name) {
          return ["WT-" + Utilities.getUuid().substring(0, 8).toUpperCase(), name, true, nowStr, "System"];
        });
        sheet.getRange(2, 1, rowsToAdd.length, 5).setValues(rowsToAdd);
        SpreadsheetApp.flush();
      }
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const idCol = headers.indexOf("TypeID");
      const nameCol = headers.indexOf("TypeName");
      const activeCol = headers.indexOf("Active");
      const types = [];
      for (let i = 1; i < rows.length; i++) {
        const rawActive = activeCol === -1 ? "" : String(rows[i][activeCol]).trim().toLowerCase();
        const isActive = rawActive === "" || rawActive === "true" || rows[i][activeCol] === true;
        if (!isActive) continue;
        const name = String(rows[i][nameCol] || "").trim();
        if (!name) continue;
        types.push({ typeId: String(rows[i][idCol] || "").trim(), typeName: name });
      }
      return ContentService.createTextOutput(JSON.stringify({status: "success", data: types})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "ADD_WASTE_TYPE") {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      let sheet = ss.getSheetByName("WasteTypes");
      if (!sheet) {
        sheet = ss.insertSheet("WasteTypes");
        sheet.appendRow(["TypeID", "TypeName", "Active", "CreatedAt", "CreatedBy"]);
      }
      const name = String(data.typeName || "").trim();
      if (!name) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณากรอกชื่อชนิดขยะ"})).setMimeType(ContentService.MimeType.JSON);
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const nameCol = headers.indexOf("TypeName");
      const activeCol = headers.indexOf("Active");
      for (let i = 1; i < rows.length; i++) {
        const rawActive = activeCol === -1 ? "" : String(rows[i][activeCol]).trim().toLowerCase();
        const isActive = rawActive === "" || rawActive === "true" || rows[i][activeCol] === true;
        if (isActive && String(rows[i][nameCol] || "").trim().toLowerCase() === name.toLowerCase()) {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ชนิดขยะนี้มีอยู่แล้ว"})).setMimeType(ContentService.MimeType.JSON);
        }
      }
      const typeId = "WT-" + Utilities.getUuid().substring(0, 8).toUpperCase();
      sheet.appendRow([typeId, name, true, Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss"), data.recorder || "System"]);
      SpreadsheetApp.flush();
      logUserAction(data.recorder || "System", data.role || "User", "ADD_WASTE_TYPE", "เพิ่มชนิดขยะ: " + name);
      return ContentService.createTextOutput(JSON.stringify({status: "success", typeId: typeId, message: "เพิ่มชนิดขยะสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "DELETE_WASTE_TYPE") {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = ss.getSheetByName("WasteTypes");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบข้อมูลชนิดขยะ"})).setMimeType(ContentService.MimeType.JSON);
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const idCol = headers.indexOf("TypeID");
      const activeCol = headers.indexOf("Active");
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][idCol] || "").trim() === String(data.typeId || "").trim() && String(data.typeId || "").trim() !== "") {
          if (activeCol !== -1) sheet.getRange(i + 1, activeCol + 1).setValue(false);
          else sheet.deleteRow(i + 1);
          SpreadsheetApp.flush();
          logUserAction(data.recorder || "System", data.role || "User", "DELETE_WASTE_TYPE", "ลบชนิดขยะ: " + data.typeId);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "ลบชนิดขยะสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชนิดขยะที่ต้องการลบ"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  // --- รายการขยะ (Waste Items) — ผูกกับชนิดขยะ (WasteTypes) ---
  if (action === "GET_WASTE_ITEMS") {
    const sheet = ss.getSheetByName("WasteItems");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const headers = rows[0].map(h => String(h).trim());
    const idCol = headers.indexOf("ItemID");
    const nameCol = headers.indexOf("ItemName");
    const typeIdCol = headers.indexOf("TypeID");
    const typeNameCol = headers.indexOf("TypeName");
    const activeCol = headers.indexOf("Active");
    const items = [];
    for (let i = 1; i < rows.length; i++) {
      const rawActive = activeCol === -1 ? "" : String(rows[i][activeCol]).trim().toLowerCase();
      const isActive = rawActive === "" || rawActive === "true" || rows[i][activeCol] === true;
      if (!isActive) continue;
      const name = String(rows[i][nameCol] || "").trim();
      if (!name) continue;
      items.push({
        itemId: String(rows[i][idCol] || "").trim(),
        itemName: name,
        typeId: typeIdCol === -1 ? "" : String(rows[i][typeIdCol] || "").trim(),
        typeName: typeNameCol === -1 ? "" : String(rows[i][typeNameCol] || "").trim()
      });
    }
    return ContentService.createTextOutput(JSON.stringify({status: "success", data: items})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "ADD_WASTE_ITEM") {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      let sheet = ss.getSheetByName("WasteItems");
      if (!sheet) {
        sheet = ss.insertSheet("WasteItems");
        sheet.appendRow(["ItemID", "ItemName", "TypeID", "TypeName", "Active", "CreatedAt", "CreatedBy"]);
      }
      const name = String(data.itemName || "").trim();
      const typeName = String(data.typeName || "").trim();
      if (!name) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณากรอกชื่อรายการขยะ"})).setMimeType(ContentService.MimeType.JSON);
      if (!typeName) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณาเลือกชนิดขยะ"})).setMimeType(ContentService.MimeType.JSON);
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const nameCol = headers.indexOf("ItemName");
      const typeNameCol = headers.indexOf("TypeName");
      const activeCol = headers.indexOf("Active");
      for (let i = 1; i < rows.length; i++) {
        const rawActive = activeCol === -1 ? "" : String(rows[i][activeCol]).trim().toLowerCase();
        const isActive = rawActive === "" || rawActive === "true" || rows[i][activeCol] === true;
        if (isActive
          && String(rows[i][nameCol] || "").trim().toLowerCase() === name.toLowerCase()
          && String(rows[i][typeNameCol] || "").trim().toLowerCase() === typeName.toLowerCase()) {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: "รายการขยะนี้มีอยู่แล้วในชนิดนี้"})).setMimeType(ContentService.MimeType.JSON);
        }
      }
      const itemId = "WI-" + Utilities.getUuid().substring(0, 8).toUpperCase();
      sheet.appendRow([itemId, name, String(data.typeId || "").trim(), typeName, true, Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss"), data.recorder || "System"]);
      SpreadsheetApp.flush();
      logUserAction(data.recorder || "System", data.role || "User", "ADD_WASTE_ITEM", "เพิ่มรายการขยะ: " + name + " (" + typeName + ")");
      return ContentService.createTextOutput(JSON.stringify({status: "success", itemId: itemId, message: "เพิ่มรายการขยะสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "DELETE_WASTE_ITEM") {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = ss.getSheetByName("WasteItems");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบข้อมูลรายการขยะ"})).setMimeType(ContentService.MimeType.JSON);
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const idCol = headers.indexOf("ItemID");
      const activeCol = headers.indexOf("Active");
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][idCol] || "").trim() === String(data.itemId || "").trim() && String(data.itemId || "").trim() !== "") {
          if (activeCol !== -1) sheet.getRange(i + 1, activeCol + 1).setValue(false);
          else sheet.deleteRow(i + 1);
          SpreadsheetApp.flush();
          logUserAction(data.recorder || "System", data.role || "User", "DELETE_WASTE_ITEM", "ลบรายการขยะ: " + data.itemId);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "ลบรายการขยะสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรายการขยะที่ต้องการลบ"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "SUBMIT_WASTE") {
    if (!data.wasteType) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณาเลือกชนิดขยะ"})).setMimeType(ContentService.MimeType.JSON);
    const weight = Number(data.weightKg);
    if (!data.weightKg || isNaN(weight) || weight <= 0) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณากรอกน้ำหนักที่ถูกต้อง"})).setMimeType(ContentService.MimeType.JSON);
    }
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      let sheet = ss.getSheetByName("WasteLog");
      if (!sheet) {
        sheet = ss.insertSheet("WasteLog");
        sheet.appendRow(["WasteID", "Timestamp", "Date", "RecordedBy", "RecorderName", "WasteType", "WasteItem", "WeightKg", "Remark"]);
      }
      // datetime-local ("2026-07-09T12:00") ไม่มี timezone offset — เติม +07:00 กันเวลาเพี้ยนตอน new Date() บนเซิร์ฟเวอร์ที่อาจรัน UTC
      let recordedAt = data.recordedAt;
      if (recordedAt && recordedAt.indexOf("T") !== -1 && recordedAt.indexOf("+") === -1 && recordedAt.indexOf("Z") === -1) {
        recordedAt += "+07:00";
      }
      const parsed = recordedAt ? new Date(recordedAt) : new Date();
      const now = isNaN(parsed.getTime()) ? new Date() : parsed;
      const dateStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
      const tsStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss");
      const wasteId = "WS-" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd") + "-" + Utilities.getUuid().substring(0, 8).toUpperCase();
      let headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      // เพิ่มคอลัมน์ WasteItem ให้ชีตเดิมที่ยังไม่มี (backward-compatible)
      if (headers.indexOf("WasteItem") === -1) {
        sheet.getRange(1, headers.length + 1).setValue("WasteItem");
        headers.push("WasteItem");
      }
      const rowMap = {
        WasteID: wasteId,
        Timestamp: tsStr,
        Date: dateStr,
        RecordedBy: data.username || data.recorder || "",
        RecorderName: data.recorder || "",
        WasteType: data.wasteType,
        WasteItem: data.wasteItem || "",
        WeightKg: weight,
        Remark: data.remark || ""
      };
      sheet.appendRow(headers.map(h => rowMap.hasOwnProperty(h) ? rowMap[h] : ""));
      SpreadsheetApp.flush();
      logUserAction(data.username || data.recorder || "System", data.role || "User", "SUBMIT_WASTE", "บันทึกขยะ: " + wasteId + " | " + data.wasteType + " | " + weight + " kg");
      return ContentService.createTextOutput(JSON.stringify({status: "success", wasteId: wasteId, message: "บันทึกข้อมูลขยะเรียบร้อย: " + wasteId})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "DELETE_WASTE") {
    const wasteId = String(data.wasteId || "").trim();
    if (!wasteId) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรหัสรายการที่ต้องการลบ"})).setMimeType(ContentService.MimeType.JSON);
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = ss.getSheetByName("WasteLog");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบข้อมูลขยะ"})).setMimeType(ContentService.MimeType.JSON);
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const idCol = headers.indexOf("WasteID");
      if (idCol === -1) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบคอลัมน์ WasteID"})).setMimeType(ContentService.MimeType.JSON);
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][idCol] || "").trim() === wasteId) {
          sheet.deleteRow(i + 1);
          SpreadsheetApp.flush();
          logUserAction(data.username || data.recorder || "System", data.role || "User", "DELETE_WASTE", "ลบรายการขยะ: " + wasteId);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "ลบรายการขยะสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรายการที่ต้องการลบ"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "GET_TODAY_WASTE" || action === "GET_WASTE_HISTORY") {
    const sheet = ss.getSheetByName("WasteLog");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const headers = rows[0].map(h => String(h).trim());
    const today = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
    const isToday = action === "GET_TODAY_WASTE";
    const dateFrom = String(data.dateFrom || "").trim();
    const dateTo = String(data.dateTo || "").trim();
    const filterType = String(data.wasteType || "").trim();
    const results = [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach(function(h, idx) {
        let v = rows[i][idx];
        if (v instanceof Date) v = Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd HH:mm:ss");
        obj[h] = v !== undefined && v !== null ? v : "";
      });
      if (!obj.WasteID) continue;
      const rowDate = String(obj.Date || "").substring(0, 10);
      if (isToday) {
        if (rowDate !== today) continue;
      } else {
        if (dateFrom && rowDate < dateFrom) continue;
        if (dateTo && rowDate > dateTo) continue;
        if (filterType && String(obj.WasteType || "").trim() !== filterType) continue;
      }
      results.push(obj);
    }
    results.sort(function(a, b) { return String(b.Timestamp || "").localeCompare(String(a.Timestamp || "")); });
    return ContentService.createTextOutput(JSON.stringify({status: "success", data: results})).setMimeType(ContentService.MimeType.JSON);
  }

  // --- Daily Check: OK 1st Part Workstation Check list (ตรวจทุกเครื่อง ทุกกะ) ---
  const DAILY_CHECK_HEADERS = ["Check_ID", "Timestamp", "Shift_Date", "Shift", "Check_Time", "Machine", "Product", "Check_Type",
    "C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "C11",
    "Result", "Inspector", "Recorded_By", "Remark", "Supervisor", "Confirmed_At"];
  const jsonOut_ = function(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); };

  if (action === "SAVE_DAILY_CHECK") {
    const machine = String(data.machine || "").trim();
    const shiftDate = String(data.shiftDate || "").trim();
    const shift = String(data.shift || "").trim();
    if (!machine || !/^\d{4}-\d{2}-\d{2}$/.test(shiftDate) || (shift !== "Day" && shift !== "Night")) {
      return jsonOut_({status: "error", message: "ข้อมูลเครื่อง/วันที่/กะ ไม่ถูกต้อง"});
    }
    const items = data.items || {};
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      let sheet = ss.getSheetByName("Daily_Check");
      if (!sheet) {
        sheet = ss.insertSheet("Daily_Check");
        sheet.appendRow(DAILY_CHECK_HEADERS);
        sheet.setFrozenRows(1);
      }
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      DAILY_CHECK_HEADERS.forEach(function(h) {
        if (headers.indexOf(h) === -1) {
          sheet.getRange(1, headers.length + 1).setValue(h);
          headers.push(h);
        }
      });
      const now = new Date();
      const checkId = "DC-" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd") + "-" + Utilities.getUuid().substring(0, 8).toUpperCase();
      const rowMap = {
        Check_ID: checkId,
        Timestamp: Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss"),
        Shift_Date: "'" + shiftDate,                       // เก็บเป็นข้อความ กันชีตแปลงเป็น Date
        Shift: shift,
        Check_Time: "'" + String(data.checkTime || Utilities.formatDate(now, "GMT+7", "HH:mm")),
        Machine: machine,
        Product: data.product || "",
        Check_Type: data.checkType || "",
        Result: data.result === "NOK" ? "NOK" : "OK",
        Inspector: data.inspector || "",
        Recorded_By: data.username || "",
        Remark: data.remark || "",
        Supervisor: "",
        Confirmed_At: ""
      };
      for (let k = 1; k <= 11; k++) rowMap["C" + k] = String(items["C" + k] || "");
      sheet.appendRow(headers.map(h => rowMap.hasOwnProperty(h) ? rowMap[h] : ""));
      SpreadsheetApp.flush();
      logUserAction(data.username || data.inspector || "System", data.role || "User", "SAVE_DAILY_CHECK", "Daily Check: " + checkId + " | " + machine + " | " + shiftDate + " " + shift + " | " + rowMap.Result);
      return jsonOut_({status: "success", checkId: checkId});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "GET_DAILY_CHECKS") {
    const sheet = ss.getSheetByName("Daily_Check");
    if (!sheet) return jsonOut_({status: "success", data: []});
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return jsonOut_({status: "success", data: []});
    const headers = rows[0].map(h => String(h).trim());
    const dateFrom = String(data.dateFrom || "").trim();
    const dateTo = String(data.dateTo || "").trim();
    const filterMc = String(data.machine || "").trim();
    const results = [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach(function(h, idx) {
        let v = rows[i][idx];
        if (v instanceof Date) {
          v = h === "Check_Time" ? Utilities.formatDate(v, ss.getSpreadsheetTimeZone(), "HH:mm")
            : h === "Shift_Date" ? Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd")
            : Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd HH:mm:ss");
        }
        obj[h] = v !== undefined && v !== null ? v : "";
      });
      if (!obj.Check_ID) continue;
      const d = String(obj.Shift_Date || "").substring(0, 10);
      if (dateFrom && d < dateFrom) continue;
      if (dateTo && d > dateTo) continue;
      if (filterMc && String(obj.Machine) !== filterMc) continue;
      results.push(obj);
    }
    results.sort(function(a, b) {
      return String(b.Shift_Date).localeCompare(String(a.Shift_Date)) || String(b.Timestamp || "").localeCompare(String(a.Timestamp || ""));
    });
    return jsonOut_({status: "success", data: results});
  }

  if (action === "CONFIRM_DAILY_CHECK" || action === "DELETE_DAILY_CHECK") {
    const checkId = String(data.checkId || "").trim();
    if (!checkId) return jsonOut_({status: "error", message: "ไม่พบรหัสรายการ"});
    if (action === "DELETE_DAILY_CHECK" && data.role !== "Admin") return jsonOut_({status: "error", message: "เฉพาะ Admin เท่านั้นที่ลบได้"});
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = ss.getSheetByName("Daily_Check");
      if (!sheet) return jsonOut_({status: "error", message: "ไม่พบชีต Daily_Check"});
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const idCol = headers.indexOf("Check_ID");
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][idCol] || "").trim() !== checkId) continue;
        if (action === "DELETE_DAILY_CHECK") {
          sheet.deleteRow(i + 1);
          logUserAction(data.username || "System", data.role || "User", "DELETE_DAILY_CHECK", "ลบ Daily Check: " + checkId);
        } else {
          const supCol = headers.indexOf("Supervisor");
          const atCol = headers.indexOf("Confirmed_At");
          if (supCol === -1 || atCol === -1) return jsonOut_({status: "error", message: "ไม่พบคอลัมน์ Supervisor/Confirmed_At"});
          if (String(rows[i][supCol] || "").trim()) return jsonOut_({status: "error", message: "รายการนี้ยืนยันไปแล้วโดย " + rows[i][supCol]});
          sheet.getRange(i + 1, supCol + 1).setValue(data.supervisor || data.username || "");
          sheet.getRange(i + 1, atCol + 1).setValue(Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss"));
          logUserAction(data.username || "System", data.role || "User", "CONFIRM_DAILY_CHECK", "ยืนยัน Daily Check: " + checkId);
        }
        SpreadsheetApp.flush();
        return jsonOut_({status: "success"});
      }
      return jsonOut_({status: "error", message: "ไม่พบรายการ"});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  // --- Daily Check Machine (AM) — js/machinecheck.js (หัวข้อตาม Google Form เดิม B-CWMxx) ---
  const MACHINE_CHECK_HEADERS = ["Check_ID", "Timestamp", "Shift_Date", "Shift", "Check_Time", "Line", "Machine",
    "AM1", "AM2", "AM3", "AM4", "Abnormal", "Result", "Inspector", "Entry_Type", "Backfill_Ref"];
  // ไม่มีคอลัมน์ SESA / Recorded_By แล้ว — SESA อยู่ในช่อง Inspector ("65003 ชื่อ"), ผู้บันทึกย้อนหลังอยู่ใน Backfill_Ref + Logs

  if (action === "SAVE_MACHINE_CHECK") {
    const machine = String(data.machine || "").trim();
    const shiftDate = String(data.shiftDate || "").trim();
    const shift = String(data.shift || "").trim();
    const sesa = String(data.sesa || "").trim();
    if (!machine || !/^\d{4}-\d{2}-\d{2}$/.test(shiftDate) || (shift !== "Day" && shift !== "Night")) {
      return jsonOut_({status: "error", message: "ข้อมูลเครื่อง/วันที่/กะ ไม่ถูกต้อง"});
    }
    if (!/^\d+$/.test(sesa)) return jsonOut_({status: "error", message: "SESA ผู้ตรวจ ต้องเป็นตัวเลข"});
    if (!data.AM1 || data.AM2 === undefined || data.AM2 === "" || !data.AM3 || !data.AM4) {
      return jsonOut_({status: "error", message: "กรุณาตอบข้อ 1-4 ให้ครบ"});
    }
    // บันทึกย้อนหลัง: ต้องมีเวลาตรวจจริง + หลักฐาน · Timestamp ยังเป็นเวลาที่กรอกจริงเสมอ (ไม่ย้อนเวลา)
    const isBackfill = data.backfill === true || data.backfill === "true";
    const backfillRef = String(data.backfillRef || "").trim();
    if (isBackfill) {
      if (!normalizeCheckTime_(data.checkTime)) return jsonOut_({status: "error", message: "บันทึกย้อนหลัง: กรุณาระบุเวลาที่ตรวจจริง"});
      if (!backfillRef) return jsonOut_({status: "error", message: "บันทึกย้อนหลัง: กรุณาระบุแหล่งที่มา/หลักฐาน"});
    }
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      let sheet = ss.getSheetByName("Machine_Check");
      if (!sheet) {
        sheet = ss.insertSheet("Machine_Check");
        sheet.appendRow(MACHINE_CHECK_HEADERS);
        sheet.setFrozenRows(1);
      }
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      MACHINE_CHECK_HEADERS.forEach(function(h) {
        if (headers.indexOf(h) === -1) {
          sheet.getRange(1, headers.length + 1).setValue(h);
          headers.push(h);
        }
      });
      const now = new Date();
      const checkId = "MK-" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd") + "-" + Utilities.getUuid().substring(0, 8).toUpperCase();
      const rowMap = {
        Check_ID: checkId,
        Timestamp: Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss"),
        Shift_Date: "'" + shiftDate,
        Shift: shift,
        Check_Time: "'" + (normalizeCheckTime_(data.checkTime) || Utilities.formatDate(now, "GMT+7", "HH:mm:ss")),
        Line: data.line || "S/A.. CoilWinding",
        Machine: machine,
        AM1: String(data.AM1),
        AM2: String(data.AM2),
        AM3: String(data.AM3),
        AM4: String(data.AM4),
        Abnormal: data.abnormal || "",
        Result: data.result === "PASS" ? "PASS" : "FAIL",
        Inspector: machineCheckInspector_(sesa, data.inspector),
        Entry_Type: isBackfill ? "Backfill" : "Realtime",
        Backfill_Ref: isBackfill ? backfillRef + " (บันทึกโดย " + (data.username || "-") + ")" : ""
      };
      sheet.appendRow(headers.map(h => rowMap.hasOwnProperty(h) ? rowMap[h] : ""));
      SpreadsheetApp.flush();
      try { fixMachineCheckTimeColumn_(sheet); } catch (fixErr) { /* ไม่ให้การบันทึกล้มเพราะจัดรูปแบบเวลา */ }
      logUserAction(data.username || data.inspector || "System", data.role || "User", "SAVE_MACHINE_CHECK", "Machine Check: " + checkId + " | " + machine + " | " + shiftDate + " " + shift + " | " + rowMap.Result + (isBackfill ? " | ย้อนหลัง: " + backfillRef : ""));
      return jsonOut_({status: "success", checkId: checkId});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  // --- นำเข้าผลตรวจย้อนหลังหลายแถว (กรอกจากใบตรวจจริงลงแม่แบบ CSV) — ทุกแถวติด Entry_Type=Backfill ---
  // Timestamp = เวลานำเข้าจริง · ผู้ที่ login นำเข้า ต่อท้ายใน Backfill_Ref · ข้ามแถวที่ วันที่+เครื่อง+กะ มีผลตรวจอยู่แล้ว
  if (action === "IMPORT_MACHINE_CHECKS") {
    const items = Array.isArray(data.rows) ? data.rows : [];
    if (!items.length) return jsonOut_({status: "error", message: "ไม่มีข้อมูลนำเข้า"});
    if (items.length > 2000) return jsonOut_({status: "error", message: "นำเข้าได้ครั้งละไม่เกิน 2000 แถว"});
    if (!data.username) return jsonOut_({status: "error", message: "กรุณา login ก่อนนำเข้า"});
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(20000);
      let sheet = ss.getSheetByName("Machine_Check");
      if (!sheet) {
        sheet = ss.insertSheet("Machine_Check");
        sheet.appendRow(MACHINE_CHECK_HEADERS);
        sheet.setFrozenRows(1);
      }
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      MACHINE_CHECK_HEADERS.forEach(function(h) {
        if (headers.indexOf(h) === -1) {
          sheet.getRange(1, headers.length + 1).setValue(h);
          headers.push(h);
        }
      });
      const existing = {};
      if (sheet.getLastRow() > 1) {
        const vals = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
        const iD = headers.indexOf("Shift_Date"), iM = headers.indexOf("Machine"), iS = headers.indexOf("Shift");
        vals.forEach(function(v) {
          let d = v[iD];
          d = d instanceof Date ? Utilities.formatDate(d, "GMT+7", "yyyy-MM-dd") : String(d || "").replace(/^'/, "").substring(0, 10);
          existing[d + "|" + String(v[iM]).trim() + "|" + String(v[iS]).trim()] = true;
        });
      }
      const now = new Date();
      const nowStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss");
      const out = [], errors = [];
      let skipped = 0;
      items.forEach(function(it, idx) {
        const line = it.line || (idx + 2);
        const machine = String(it.machine || "").trim();
        const shiftDate = String(it.shiftDate || "").trim();
        const shift = String(it.shift || "").trim();
        const time = normalizeCheckTime_(it.checkTime);
        const sesa = String(it.sesa || "").trim();
        const ref = String(it.backfillRef || "").trim();
        if (!/^CWM-\d{2}$/.test(machine) || !/^\d{4}-\d{2}-\d{2}$/.test(shiftDate) || (shift !== "Day" && shift !== "Night")) { errors.push("แถว " + line + ": เครื่อง/วันที่/กะ ไม่ถูกต้อง"); return; }
        if (!time) { errors.push("แถว " + line + ": ไม่มีเวลาตรวจจริง"); return; }
        if (!/^\d+$/.test(sesa)) { errors.push("แถว " + line + ": SESA ต้องเป็นตัวเลข"); return; }
        if (!it.AM1 || it.AM2 === undefined || it.AM2 === "" || !it.AM3 || !it.AM4) { errors.push("แถว " + line + ": AM1-AM4 ไม่ครบ"); return; }
        if (!ref) { errors.push("แถว " + line + ": ไม่มีแหล่งที่มา/หลักฐาน"); return; }
        if (it.result !== "PASS" && !String(it.abnormal || "").trim()) { errors.push("แถว " + line + ": ผล FAIL ต้องกรอกสิ่งผิดปกติ"); return; }
        const k = shiftDate + "|" + machine + "|" + shift;
        if (existing[k]) { skipped++; return; }
        existing[k] = true;
        const rowMap = {
          Check_ID: "MK-" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd") + "-" + Utilities.getUuid().substring(0, 8).toUpperCase(),
          Timestamp: nowStr,
          Shift_Date: "'" + shiftDate,
          Shift: shift,
          Check_Time: "'" + time,
          Line: it.lineName || "S/A.. CoilWinding",
          Machine: machine,
          AM1: String(it.AM1), AM2: String(it.AM2), AM3: String(it.AM3), AM4: String(it.AM4),
          Abnormal: it.abnormal || "",
          Result: it.result === "PASS" ? "PASS" : "FAIL",
          Inspector: machineCheckInspector_(sesa, it.inspector),
          Entry_Type: "Backfill",
          Backfill_Ref: ref + " (นำเข้าโดย " + data.username + ")"
        };
        out.push(headers.map(h => rowMap.hasOwnProperty(h) ? rowMap[h] : ""));
      });
      if (errors.length) return jsonOut_({status: "error", message: "พบข้อผิดพลาด " + errors.length + " แถว — ยังไม่ได้บันทึก", errors: errors.slice(0, 50)});
      if (out.length) {
        sheet.getRange(sheet.getLastRow() + 1, 1, out.length, headers.length).setValues(out);
        SpreadsheetApp.flush();
        try { fixMachineCheckTimeColumn_(sheet); } catch (fixErr) { /* ไม่ให้การนำเข้าล้มเพราะจัดรูปแบบเวลา */ }
      }
      logUserAction(data.username, data.role || "User", "IMPORT_MACHINE_CHECKS", "นำเข้า Machine Check ย้อนหลัง " + out.length + " แถว (ข้าม " + skipped + ")");
      return jsonOut_({status: "success", imported: out.length, skipped: skipped});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  if (action === "GET_MACHINE_CHECKS") {
    const sheet = ss.getSheetByName("Machine_Check");
    if (!sheet) return jsonOut_({status: "success", data: []});
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return jsonOut_({status: "success", data: []});
    const headers = rows[0].map(h => String(h).trim());
    const dateFrom = String(data.dateFrom || "").trim();
    const dateTo = String(data.dateTo || "").trim();
    const filterMc = String(data.machine || "").trim();
    const results = [];
    // Check_Time: ใช้ค่าที่แสดงในชีต (ค่าเวลาแบบ Date ของ Sheets อ่านผ่าน Apps Script แล้วเพี้ยนได้) → HH:mm:ss เสมอ
    const ctIdx = headers.indexOf("Check_Time");
    const ctDisplay = ctIdx > -1 ? sheet.getRange(1, ctIdx + 1, rows.length, 1).getDisplayValues() : [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach(function(h, idx) {
        let v = rows[i][idx];
        if (h === "Check_Time") {
          v = normalizeCheckTime_(ctDisplay[i] ? ctDisplay[i][0] : v) || (v instanceof Date ? "" : v);
        } else if (v instanceof Date) {
          v = h === "Shift_Date" ? Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd")
            : Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd HH:mm:ss");
        }
        obj[h] = v !== undefined && v !== null ? v : "";
      });
      if (!obj.Check_ID) continue;
      // SESA: แถวเก่าอาจยังมีคอลัมน์ SESA · แถวใหม่ดึงจากเลขนำหน้าในช่อง Inspector
      if (!String(obj.SESA || "").replace(/^'/, "").trim()) {
        const sm = String(obj.Inspector || "").trim().match(/^(\d{3,})\b/);
        obj.SESA = sm ? sm[1] : "";
      }
      const d = String(obj.Shift_Date || "").substring(0, 10);
      if (dateFrom && d < dateFrom) continue;
      if (dateTo && d > dateTo) continue;
      if (filterMc && String(obj.Machine) !== filterMc) continue;
      results.push(obj);
    }
    results.sort(function(a, b) {
      return String(b.Shift_Date).localeCompare(String(a.Shift_Date)) || String(b.Timestamp || "").localeCompare(String(a.Timestamp || ""));
    });
    return jsonOut_({status: "success", data: results});
  }

  if (action === "DELETE_MACHINE_CHECK") {
    const checkId = String(data.checkId || "").trim();
    if (!checkId) return jsonOut_({status: "error", message: "ไม่พบรหัสรายการ"});
    if (data.role !== "Admin") return jsonOut_({status: "error", message: "เฉพาะ Admin เท่านั้นที่ลบได้"});
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = ss.getSheetByName("Machine_Check");
      if (!sheet) return jsonOut_({status: "error", message: "ไม่พบชีต Machine_Check"});
      const ids = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();
      for (let i = 1; i < ids.length; i++) {
        if (String(ids[i][0] || "").trim() !== checkId) continue;
        sheet.deleteRow(i + 1);
        SpreadsheetApp.flush();
        logUserAction(data.username || "System", data.role || "User", "DELETE_MACHINE_CHECK", "ลบ Machine Check: " + checkId);
        return jsonOut_({status: "success"});
      }
      return jsonOut_({status: "error", message: "ไม่พบรายการ"});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  // --- รายงานช่องว่าง: เครื่อง/วัน/กะ ที่มีการผลิต (Production_Data) แต่ไม่มี Daily Check Machine (Machine_Check) ---
  if (action === "GET_MACHINE_CHECK_GAPS") {
    const dateFrom = String(data.dateFrom || "").trim();
    const dateTo = String(data.dateTo || "").trim();
    const toYmd = function(v) {
      if (v instanceof Date && !isNaN(v.getTime())) {
        const f = Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd");
        const y = parseInt(f.substring(0, 4), 10);
        return y > 2500 ? (y - 543) + f.substring(4) : f;
      }
      const t = String(v || "").trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
        const y = parseInt(t.substring(0, 4), 10);
        return y > 2500 ? (y - 543) + t.substring(4, 10) : t.substring(0, 10);
      }
      const dp = (t.split(/[\s,]+/)[0] || "").split("/");
      if (dp.length === 3) {
        let y = parseInt(dp[2], 10) || 0;
        if (y > 2500) y -= 543;
        return y + "-" + String(parseInt(dp[1], 10) || 1).padStart(2, "0") + "-" + String(parseInt(dp[0], 10) || 1).padStart(2, "0");
      }
      return "";
    };
    const normMc = function(v) {
      const m = String(v || "").toUpperCase().match(/CWM[\s\-_]*0*(\d{1,2})\b/);
      return m ? "CWM-" + String(parseInt(m[1], 10)).padStart(2, "0") : "";
    };
    const normShift = function(v) { return /night|ดึก/i.test(String(v || "")) ? "Night" : "Day"; };

    // 1) กะที่มีการผลิต (ไม่นับแถว NG ที่ระบบ Sort เขียนเพิ่ม Batch_ID "SORT-...")
    const prod = {};
    const pSheet = ss.getSheetByName("Production_Data");
    if (pSheet && pSheet.getLastRow() > 1) {
      const rows = pSheet.getDataRange().getValues();
      const hd = rows[0].map(h => String(h || "").trim().toLowerCase());
      const c = function(n) { return hd.indexOf(n.toLowerCase()); };
      const cDate = c("Date"), cMc = c("Machine"), cCrew = c("Shift"), cType = c("Shift_Type"), cFg = c("FG"), cBatch = c("Batch_ID");
      const cTs = c("Timestamp"), cRec = c("Recorder");
      const tz = ss.getSpreadsheetTimeZone();
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (cBatch !== -1 && /^SORT-/i.test(String(r[cBatch] || ""))) continue;
        const d = toYmd(r[cDate]);
        if (!d || (dateFrom && d < dateFrom) || (dateTo && d > dateTo)) continue;
        const mc = normMc(r[cMc]);
        if (!mc) continue;
        const sh = cType !== -1 ? normShift(r[cType]) : "Day";
        const k = d + "|" + mc + "|" + sh;
        if (!prod[k]) prod[k] = { date: d, machine: mc, shift: sh, crew: {}, rec: {}, fg: 0, entries: 0, firstTs: "", lastTs: "" };
        const crew = cCrew !== -1 ? String(r[cCrew] || "").trim() : "";
        if (crew) prod[k].crew[crew] = true;
        const rec = cRec !== -1 ? String(r[cRec] || "").trim() : "";
        if (rec) prod[k].rec[rec] = true;
        // เวลาที่ลงยอดจริง (Timestamp ของแถว) — ไว้เทียบว่า Daily Check ควรอยู่ช่วงไหน
        let ts = cTs !== -1 ? r[cTs] : "";
        ts = ts instanceof Date && !isNaN(ts.getTime()) ? Utilities.formatDate(ts, tz, "yyyy-MM-dd HH:mm") : String(ts || "").trim();
        if (ts) {
          if (!prod[k].firstTs || ts < prod[k].firstTs) prod[k].firstTs = ts;
          if (!prod[k].lastTs || ts > prod[k].lastTs) prod[k].lastTs = ts;
        }
        prod[k].fg += cFg !== -1 ? (parseFloat(r[cFg]) || 0) : 0;
        prod[k].entries++;
      }
    }

    // 2) Daily Check Machine ที่มีอยู่
    const checks = {}, backfilled = {}, realtime = {};
    const mSheet = ss.getSheetByName("Machine_Check");
    if (mSheet && mSheet.getLastRow() > 1) {
      const rows = mSheet.getDataRange().getValues();
      const hd = rows[0].map(h => String(h || "").trim());
      const cDate = hd.indexOf("Shift_Date"), cMc = hd.indexOf("Machine"), cSh = hd.indexOf("Shift"), cRes = hd.indexOf("Result"), cType = hd.indexOf("Entry_Type");
      for (let i = 1; i < rows.length; i++) {
        const d = toYmd(rows[i][cDate]);
        const mc = normMc(rows[i][cMc]);
        if (!d || !mc) continue;
        const k = d + "|" + mc + "|" + normShift(rows[i][cSh]);
        const res = String(rows[i][cRes] || "").toUpperCase();
        checks[k] = checks[k] === "FAIL" ? "FAIL" : (res === "PASS" ? "PASS" : "FAIL");
        if (cType !== -1 && String(rows[i][cType] || "") === "Backfill") backfilled[k] = true;
        else realtime[k] = true;
      }
    }

    const out = Object.keys(prod).map(function(k) {
      const p = prod[k];
      return { date: p.date, machine: p.machine, shift: p.shift, crew: Object.keys(p.crew).sort().join("/"),
        recorders: Object.keys(p.rec).sort().join(", "), firstTs: p.firstTs, lastTs: p.lastTs,
        fg: p.fg, entries: p.entries, check: checks[k] || "", backfill: !!(backfilled[k] && !realtime[k]) };
    });
    out.sort(function(a, b) {
      return a.date.localeCompare(b.date) || (a.shift === b.shift ? 0 : a.shift === "Day" ? -1 : 1) || a.machine.localeCompare(b.machine);
    });
    return jsonOut_({status: "success", data: out});
  }

  // --- รูปแนบประกอบหัวข้อ Daily Check Machine (Admin แนบ / ทุกคนเห็น) — sheet Machine_Check_Images ---
  const MK_IMG_HEADERS = ["Image_ID", "Item", "Machine", "Url", "Caption", "Uploaded_By", "Uploaded_At"];
  const MK_IMG_ITEMS = ["FORM", "AM1", "AM2", "AM3", "AM4"];

  if (action === "GET_MACHINE_CHECK_IMAGES") {
    const sheet = ss.getSheetByName("Machine_Check_Images");
    if (!sheet || sheet.getLastRow() <= 1) return jsonOut_({status: "success", data: []});
    const rows = sheet.getDataRange().getValues();
    const headers = rows[0].map(h => String(h).trim());
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach(function(h, idx) {
        const v = rows[i][idx];
        obj[h] = v instanceof Date ? Utilities.formatDate(v, "GMT+7", "yyyy-MM-dd HH:mm:ss") : (v == null ? "" : v);
      });
      if (obj.Image_ID && obj.Url) out.push(obj);
    }
    return jsonOut_({status: "success", data: out});
  }

  if (action === "SAVE_MACHINE_CHECK_IMAGE" || action === "DELETE_MACHINE_CHECK_IMAGE") {
    if (data.role !== "Admin") return jsonOut_({status: "error", message: "เฉพาะ Admin เท่านั้นที่แนบ/ลบรูปได้"});
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(20000);
      let sheet = ss.getSheetByName("Machine_Check_Images");
      if (!sheet) {
        sheet = ss.insertSheet("Machine_Check_Images");
        sheet.appendRow(MK_IMG_HEADERS);
        sheet.setFrozenRows(1);
      }
      if (action === "DELETE_MACHINE_CHECK_IMAGE") {
        const imageId = String(data.imageId || "").trim();
        const vals = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), 4).getValues();
        for (let i = 1; i < vals.length; i++) {
          if (String(vals[i][0]).trim() !== imageId) continue;
          const m = String(vals[i][3] || "").match(/\/d\/([^/?#]+)/);
          if (m) { try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (e) { /* ไฟล์อาจถูกลบไปแล้ว */ } }
          sheet.deleteRow(i + 1);
          SpreadsheetApp.flush();
          logUserAction(data.username || "System", data.role, "DELETE_MACHINE_CHECK_IMAGE", "ลบรูป Daily Check Machine: " + imageId);
          return jsonOut_({status: "success"});
        }
        return jsonOut_({status: "error", message: "ไม่พบรูป"});
      }
      const item = String(data.item || "").trim();
      if (MK_IMG_ITEMS.indexOf(item) === -1) return jsonOut_({status: "error", message: "หัวข้อไม่ถูกต้อง"});
      if (!data.image) return jsonOut_({status: "error", message: "ไม่พบไฟล์รูป"});
      const machine = String(data.machine || "").trim(); // "" = ใช้กับทุกเครื่อง
      const now = new Date();
      const imageId = "MKI-" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd") + "-" + Utilities.getUuid().substring(0, 6).toUpperCase();
      const url = saveImageToDrive(data.image, "MachineCheck_" + item + "_" + (machine || "ALL") + "_" + imageId + ".jpg");
      if (!url) return jsonOut_({status: "error", message: "อัปโหลดรูปไป Google Drive ไม่สำเร็จ"});
      const rowMap = { Image_ID: imageId, Item: item, Machine: machine, Url: url, Caption: String(data.caption || ""),
        Uploaded_By: data.username || "", Uploaded_At: Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss") };
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      sheet.appendRow(headers.map(h => rowMap.hasOwnProperty(h) ? rowMap[h] : ""));
      SpreadsheetApp.flush();
      logUserAction(data.username || "System", data.role, "SAVE_MACHINE_CHECK_IMAGE", "แนบรูป Daily Check Machine: " + item + " | " + (machine || "ทุกเครื่อง"));
      return jsonOut_({status: "success", image: rowMap});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  // --- 5ส. หลังเลิกงาน (Production) — js/fives.js ---
  // ทุกกะ (A/B) ปิดวันทำงาน (จ.–ส.) ด้วยรูปพื้นที่ทำงาน 3 รูป (บังคับครบ) แล้วให้ Leader ยืนยัน หรือตีกลับให้ทำใหม่
  // วันทำงานตัดรอบ 08:00 เหมือนส่วนอื่นของระบบ · EntryID = "5SE-yyyyMMdd-XXXXXX"
  if (action === "GET_FIVES_WEEK" || action === "SAVE_FIVES_END" || action === "CONFIRM_FIVES" || action === "REJECT_FIVES" || action === "SCORE_FIVES") {
    const canConfirmFiveS_ = function(role) { return role === "Admin" || role === "Production"; };
    let sheet = ss.getSheetByName(FIVES_END_SHEET);
    if (!sheet) {
      sheet = ss.insertSheet(FIVES_END_SHEET);
      sheet.appendRow(FIVES_END_HEADERS);
      sheet.setFrozenRows(1);
    }
    ensureColumns(sheet, FIVES_END_HEADERS);
    const readAll_ = function() {
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h).trim());
      const out = [];
      for (let i = 1; i < rows.length; i++) {
        const obj = { _row: i + 1 };
        headers.forEach(function(h, idx) {
          let v = rows[i][idx];
          if (v instanceof Date) v = Utilities.formatDate(v, "GMT+7", h === "Date" ? "yyyy-MM-dd" : "yyyy-MM-dd HH:mm:ss");
          obj[h] = v !== undefined && v !== null ? v : "";
        });
        if (obj.EntryID && String(obj.Status) !== "cancelled") out.push(obj);
      }
      return { headers: headers, rows: out };
    };
    const setCells_ = function(headers, rowNum, values) {
      Object.keys(values).forEach(function(k) {
        const col = headers.indexOf(k);
        if (col !== -1) sheet.getRange(rowNum, col + 1).setValue(values[k]);
      });
    };
    const today = fiveSWorkDate_(new Date());

    if (action === "GET_FIVES_WEEK") {
      const ref = /^\d{4}-\d{2}-\d{2}$/.test(String(data.date || "")) ? String(data.date) : today;
      const weekStart = fiveSAddDays_(ref, 1 - fiveSDayOfWeek_(ref));
      const weekEnd = fiveSAddDays_(weekStart, 5);
      const pendingFrom = fiveSAddDays_(today, -31);
      const all = readAll_().rows.map(mapFiveSEndRow_);
      return jsonOut_({
        status: "success",
        today: today,
        todayDay: fiveSDayOfWeek_(today),
        weekStart: weekStart,
        weekEnd: weekEnd,
        endPhotos: FIVES_END_PHOTOS,
        endEntries: all.filter(e => e.date >= weekStart && e.date <= weekEnd),
        endToday: all.filter(e => e.date === today),
        pending: all.filter(e => e.status === "done" && e.date >= pendingFrom),
        // คะแนนทั้งเดือนของสัปดาห์ที่ดู — ไว้ประเมินพนักงานประจำกะ
        month: ref.substring(0, 7),
        monthScored: all.filter(e => e.status === "confirmed" && e.score !== null && e.date.substring(0, 7) === ref.substring(0, 7)),
        // ยืนยันไปแล้วแต่ยังไม่มีคะแนน (เช่น ยืนยันก่อนมีระบบคะแนน) ย้อน 60 วัน — ให้ Leader ให้คะแนนย้อนหลัง
        unscored: all.filter(e => e.status === "confirmed" && e.score === null && e.date >= fiveSAddDays_(today, -60)),
        scoreMax: FIVES_SCORE_MAX,
        canConfirm: canConfirmFiveS_(data.role)
      });
    }

    if (action === "SAVE_FIVES_END") {
      const shift = String(data.shift || "").trim().toUpperCase();
      if (shift !== "A" && shift !== "B") return jsonOut_({status: "error", message: "กรุณาเลือกกะ (A/B)"});
      const photos = Array.isArray(data.photos) ? data.photos : [];
      const valid = photos.filter(p => typeof p === "string" && p.indexOf("data:image/") === 0);
      if (photos.length !== FIVES_END_PHOTOS || valid.length !== FIVES_END_PHOTOS) {
        return jsonOut_({status: "error", message: "กรุณาถ่ายรูปให้ครบ " + FIVES_END_PHOTOS + " รูป"});
      }
      if (fiveSDayOfWeek_(today) > 6) return jsonOut_({status: "error", message: "วันอาทิตย์ไม่มีเวร 5ส."});
      const clientRequestId = String(data.clientRequestId || "").trim();
      const remark = String(data.remark || "").trim().substring(0, 300);
      const doneName = String(data.name || data.username || "").trim();

      // เช็คซ้ำก่อนอัปโหลดรูป (ไม่ล็อค เพราะอัปโหลดรูปใช้เวลา) แล้วเช็คอีกรอบตอนเขียนชีต
      const findState_ = function() {
        const all = readAll_();
        const replay = clientRequestId ? all.rows.filter(r => String(r.ClientRequestID) === clientRequestId)[0] : null;
        const existing = all.rows.filter(r => r.Date === today && String(r.Shift) === shift)[0] || null;
        return { headers: all.headers, replay: replay, existing: existing };
      };
      const blocked_ = function(st) {
        if (st.replay) return jsonOut_({status: "success", duplicate: true, entry: mapFiveSEndRow_(st.replay), message: "บันทึกเรียบร้อย"});
        if (st.existing && String(st.existing.Status) !== "rejected") {
          return jsonOut_({status: "error", message: "5ส. หลังเลิกงาน กะ " + shift + " วันนี้บันทึกไปแล้วโดย " + (st.existing.DoneByName || st.existing.DoneBy)});
        }
        return null;
      };
      let st = findState_();
      let stop = blocked_(st);
      if (stop) return stop;

      const now = new Date();
      const entryId = st.existing ? String(st.existing.EntryID)
        : "5SE-" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd") + "-" + Utilities.getUuid().substring(0, 6).toUpperCase();
      const hhmmss = Utilities.formatDate(now, "GMT+7", "HHmmss");
      const urls = [];
      for (let i = 0; i < photos.length; i++) {
        const url = saveFiveSImageToDrive(photos[i], entryId + "_" + hhmmss + "_" + (i + 1) + ".jpg");
        if (!url) return jsonOut_({status: "error", message: "บันทึกรูปที่ " + (i + 1) + " ไม่สำเร็จ กรุณาลองใหม่"});
        urls.push(url);
      }

      const lock = LockService.getScriptLock();
      try {
        lock.waitLock(10000);
        st = findState_();
        stop = blocked_(st);
        if (stop) return stop;
        const values = {
          Timestamp: Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss"),
          DoneBy: data.username || "",
          DoneByName: doneName,
          Photos: urls.join(", "),
          Remark: remark,
          Status: "done",
          ConfirmedBy: "",
          ConfirmedName: "",
          ConfirmedAt: "",
          Score: "",
          ScoreNote: "",
          ScoredBy: "",
          ScoredAt: "",
          ClientRequestID: clientRequestId
        };
        if (st.existing) {
          if (String(st.existing.EntryID) !== entryId) return jsonOut_({status: "error", message: "ข้อมูลเปลี่ยนระหว่างบันทึก กรุณาลองใหม่"});
          setCells_(st.headers, st.existing._row, values);
        } else {
          values.EntryID = entryId;
          values.Date = "'" + today;   // เก็บเป็นข้อความ กันชีตแปลงเป็น Date
          values.Day = fiveSDayOfWeek_(today);
          values.Shift = shift;
          sheet.appendRow(st.headers.map(h => values.hasOwnProperty(h) ? values[h] : ""));
        }
        SpreadsheetApp.flush();
        logUserAction(data.username || "System", data.role || "User", "SAVE_FIVES_END", "5ส. หลังเลิกงาน: " + entryId + " | กะ " + shift + " | " + today);
        return jsonOut_({status: "success", entryId: entryId, message: "บันทึกเรียบร้อย รอ Leader ตรวจยืนยัน"});
      } catch (err) {
        return jsonOut_({status: "error", message: err.toString()});
      } finally {
        lock.releaseLock();
      }
    }

    // Leader ยืนยัน (หลายรายการได้) / ตีกลับให้ทำใหม่ — คนที่ถ่ายรูปยืนยันงานตัวเองไม่ได้ (ยกเว้น Admin)
    if (!canConfirmFiveS_(data.role)) return jsonOut_({status: "error", message: "ไม่มีสิทธิ์ยืนยันงาน 5ส."});
    const isSelf_ = function(r) { return data.role !== "Admin" && data.username && String(r.DoneBy) === String(data.username); };
    const leaderName = String(data.name || data.username || "").trim();
    const stamp = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const all = readAll_();
      // คะแนนบังคับ: จำนวนเต็ม 0..FIVES_SCORE_MAX (ยืนยันหลายรายการ = คะแนนเดียวกันทุกรายการ)
      const score = Number(data.score);
      const badScore = data.score === "" || data.score === null || data.score === undefined || !Number.isInteger(score) || score < 0 || score > FIVES_SCORE_MAX;
      const scoreNote = String(data.scoreNote || "").trim().substring(0, 300);
      if ((action === "CONFIRM_FIVES" || action === "SCORE_FIVES") && badScore) {
        return jsonOut_({status: "error", message: "กรุณาให้คะแนน 0–" + FIVES_SCORE_MAX});
      }
      if (action === "SCORE_FIVES") {
        // ให้คะแนน / แก้คะแนนย้อนหลัง ของงานที่ยืนยันไปแล้ว
        const row = all.rows.filter(r => String(r.EntryID) === String(data.entryId || ""))[0];
        if (!row) return jsonOut_({status: "error", message: "ไม่พบรายการ"});
        if (String(row.Status) !== "confirmed") return jsonOut_({status: "error", message: "ให้คะแนนย้อนหลังได้เฉพาะงานที่ยืนยันแล้ว"});
        if (isSelf_(row)) return jsonOut_({status: "error", message: "ให้คะแนนงานที่ตัวเองถ่ายไม่ได้ ให้ Leader คนอื่นให้คะแนน"});
        const before = row.Score === "" ? "-" : row.Score;
        setCells_(all.headers, row._row, { Score: score, ScoreNote: scoreNote, ScoredBy: leaderName, ScoredAt: stamp });
        SpreadsheetApp.flush();
        logUserAction(data.username || "System", data.role || "User", "SCORE_FIVES", "ให้คะแนน 5ส. ย้อนหลัง: " + row.EntryID + " | " + before + " → " + score + "/" + FIVES_SCORE_MAX);
        return jsonOut_({status: "success", message: "บันทึกคะแนน " + score + "/" + FIVES_SCORE_MAX + " แล้ว"});
      }
      if (action === "CONFIRM_FIVES") {
        const wanted = {};
        (Array.isArray(data.entryIds) ? data.entryIds : []).forEach(id => { wanted[String(id)] = true; });
        const ids = [];
        let skippedSelf = 0;
        all.rows.forEach(function(r) {
          if (!wanted[String(r.EntryID)] || String(r.Status) !== "done") return;
          if (isSelf_(r)) { skippedSelf++; return; }
          setCells_(all.headers, r._row, { Status: "confirmed", ConfirmedBy: data.username || "", ConfirmedName: leaderName, ConfirmedAt: stamp, RejectReason: "", Score: score, ScoreNote: scoreNote, ScoredBy: leaderName, ScoredAt: stamp });
          ids.push(String(r.EntryID));
        });
        SpreadsheetApp.flush();
        if (ids.length) logUserAction(data.username || "System", data.role || "User", "CONFIRM_FIVES", "ยืนยัน 5ส.: " + ids.join(", ") + " | คะแนน " + score + "/" + FIVES_SCORE_MAX);
        return jsonOut_({status: "success", confirmed: ids.length, confirmedIds: ids,
          message: (ids.length ? "ยืนยันเรียบร้อย " + ids.length + " รายการ" : "ไม่มีรายการที่รอยืนยัน") +
            (skippedSelf ? " (ข้าม " + skippedSelf + " รายการที่คุณถ่ายเอง)" : "")});
      }
      // REJECT_FIVES
      const reason = String(data.reason || "").trim().substring(0, 300);
      if (!reason) return jsonOut_({status: "error", message: "กรุณาระบุเหตุผลที่ให้ทำใหม่"});
      const row = all.rows.filter(r => String(r.EntryID) === String(data.entryId || ""))[0];
      if (!row) return jsonOut_({status: "error", message: "ไม่พบรายการ"});
      if (String(row.Status) !== "done") return jsonOut_({status: "error", message: "รายการนี้ไม่ได้รอยืนยันแล้ว"});
      if (isSelf_(row)) return jsonOut_({status: "error", message: "ตีกลับงานที่ตัวเองถ่ายไม่ได้ ให้ Leader คนอื่นตรวจ"});
      setCells_(all.headers, row._row, { Status: "rejected", ConfirmedBy: data.username || "", ConfirmedName: leaderName, ConfirmedAt: stamp, RejectReason: reason });
      SpreadsheetApp.flush();
      logUserAction(data.username || "System", data.role || "User", "REJECT_FIVES", "ตีกลับ 5ส.: " + row.EntryID + " | " + reason);
      return jsonOut_({status: "success", message: "ส่งกลับให้ทำใหม่แล้ว"});
    } catch (err) {
      return jsonOut_({status: "error", message: err.toString()});
    } finally {
      lock.releaseLock();
    }
  }

  // --- ส่วนที่ 2.5: ระบบงานเคลม RTV ---

  // --- ระบบ Tracking อะไหล่เครื่องจักร (Parts Tracking) ---
  if (action === "GET_PARTS_MASTER") {
    let sheet = ss.getSheetByName("Parts_Master");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const headers = rows[0].map(h => String(h).trim());
    const data2 = [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = rows[i][idx] !== undefined ? rows[i][idx] : ""; });
      if (obj.Part_ID) data2.push(obj);
    }
    return ContentService.createTextOutput(JSON.stringify({status: "success", data: data2})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "SAVE_PARTS_MASTER") {
    let sheet = ss.getSheetByName("Parts_Master");
    if (!sheet) {
      sheet = ss.insertSheet("Parts_Master");
      sheet.appendRow(["Part_ID", "Part_Name", "Category", "Life_Shots", "Unit_Cost", "Supplier", "Remark"]);
    }
    const d = data.part;
    const rows = sheet.getDataRange().getValues();
    const headers = rows[0].map(h => String(h).trim());
    const colIdx = (name) => headers.indexOf(name);

    // เพิ่ม column Check_Interval_Shots ใน Parts_Master ถ้ายังไม่มี (backward compat)
    if (headers.indexOf("Check_Interval_Shots") === -1) {
      sheet.getRange(1, sheet.getLastColumn() + 1).setValue("Check_Interval_Shots");
    }

    if (data.mode === "edit" && d.Part_ID) {
      // แก้ไขอะไหล่เดิม
      const newLife = parseInt(d.Life_Shots) || 0;
      const newName = d.Part_Name || "";
      const newCheckInterval = parseInt(d.Check_Interval_Shots) || 0;
      const freshHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const checkCol = freshHeaders.indexOf("Check_Interval_Shots");
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][colIdx("Part_ID")]).trim() === d.Part_ID) {
          sheet.getRange(i + 1, colIdx("Part_Name") + 1).setValue(newName);
          sheet.getRange(i + 1, colIdx("Category") + 1).setValue(d.Category || "");
          sheet.getRange(i + 1, colIdx("Life_Shots") + 1).setValue(newLife);
          sheet.getRange(i + 1, colIdx("Unit_Cost") + 1).setValue(parseFloat(d.Unit_Cost) || 0);
          sheet.getRange(i + 1, colIdx("Supplier") + 1).setValue(d.Supplier || "");
          sheet.getRange(i + 1, colIdx("Remark") + 1).setValue(d.Remark || "");
          if (checkCol !== -1) sheet.getRange(i + 1, checkCol + 1).setValue(newCheckInterval);
          // Sync: อัพเดต Life_Shots + Part_Name + Check_Interval ของ Active installation ทั้งหมดของ Part_ID นี้
          const instSheet = ss.getSheetByName("Parts_Installation");
          if (instSheet) {
            const iRows = instSheet.getDataRange().getValues();
            if (iRows.length > 1) {
              const iHdr = iRows[0].map(h => String(h).trim());
              const iPid = iHdr.indexOf("Part_ID");
              const iStatus = iHdr.indexOf("Status");
              const iLife = iHdr.indexOf("Life_Shots");
              const iName = iHdr.indexOf("Part_Name");
              const iCheckInterval = iHdr.indexOf("Check_Interval_Shots");
              if (iPid !== -1 && iLife !== -1) {
                for (let j = 1; j < iRows.length; j++) {
                  if (String(iRows[j][iPid] || "").trim() === d.Part_ID
                      && String(iRows[j][iStatus] || "").trim() === "Active") {
                    instSheet.getRange(j + 1, iLife + 1).setValue(newLife);
                    if (iName !== -1) instSheet.getRange(j + 1, iName + 1).setValue(newName);
                    if (iCheckInterval !== -1 && newCheckInterval > 0) {
                      instSheet.getRange(j + 1, iCheckInterval + 1).setValue(newCheckInterval);
                    }
                  }
                }
              }
            }
          }
          SpreadsheetApp.flush();
          logUserAction(data.recorder || "System", "User", "EDIT_PARTS_MASTER", "แก้ไขอะไหล่: " + d.Part_ID + " " + (d.Part_Name || ""));
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Updated"})).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Part_ID not found"})).setMimeType(ContentService.MimeType.JSON);
    } else {
      // เพิ่มอะไหล่ใหม่ — สร้าง Part_ID จากตัวย่อชื่อ (เช่น "Guide Roller" → "GR-001")
      // data.quantity = N → สร้าง N แถว รหัสเรียงต่อกัน (ข้อมูลอื่นเหมือนกันทุกแถว)
      // 🔒 ล็อกกันรหัสซ้ำเมื่อเพิ่มพร้อมกัน + requestId เดิม = คืนผลครั้งแรก ไม่เขียนซ้ำ
      const addOut_ = (obj) => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
      const quantity = (data.quantity === undefined || data.quantity === null || data.quantity === "") ? 1 : Number(data.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        return addOut_({status: "error", message: "จำนวนต้องเป็นเลขจำนวนเต็ม 1–50"});
      }
      // data.prefix = ตัวย่อที่ผู้ใช้กำหนด (เช่น "SDR" → SDR-001) · ว่าง = ใช้อักษรแรกของแต่ละคำในชื่อ
      const customPrefix = String(data.prefix || "").trim().toUpperCase();
      if (customPrefix && !/^[A-Z][A-Z0-9]{0,5}$/.test(customPrefix)) {
        return addOut_({status: "error", message: "ตัวย่อรหัสต้องเป็น A-Z หรือ 0-9 ไม่เกิน 6 ตัว"});
      }
      const addLock = LockService.getScriptLock();
      try { addLock.waitLock(15000); } catch (lockErr) {
        return addOut_({status: "error", code: "BUSY", message: "ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่อีกครั้ง"});
      }
      try {
        const addReqId = String(data.requestId || "").trim();
        const addCache = CacheService.getScriptCache();
        const addKey = addReqId ? "pmaster_" + addReqId : "";
        if (addKey) {
          const prev = addCache.get(addKey);
          if (prev) return ContentService.createTextOutput(prev).setMimeType(ContentService.MimeType.JSON);
        }
        const words = (d.Part_Name || "PART").trim().split(/\s+/);
        const prefix = customPrefix || words.map(function(w) { return w.charAt(0).toUpperCase(); }).join("");
        const idPattern = new RegExp("^" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "-(\\d+)$");
        // ตรวจ Parts_Installation ด้วยเพื่อป้องกัน ID ซ้ำหลังจากลบ Parts_Master
        let maxNum = 0;
        [sheet, ss.getSheetByName("Parts_Installation")].forEach(function(sh) {
          if (!sh) return;
          const idRows = sh.getDataRange().getValues(); // อ่านใหม่หลังได้ล็อก
          const pidCol = idRows[0].map(function(h) { return String(h).trim(); }).indexOf("Part_ID");
          if (pidCol === -1) return;
          for (let i = 1; i < idRows.length; i++) {
            const match = String(idRows[i][pidCol] || "").match(idPattern);
            if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
          }
        });
        const newIds = [];
        for (let n = 1; n <= quantity; n++) newIds.push(prefix + "-" + String(maxNum + n).padStart(3, "0"));
        // Build row ตาม header order (รองรับ Check_Interval_Shots)
        const freshHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
        const newRows = newIds.map(function(newId) {
          return freshHeaders.map(function(h) {
            switch(h) {
              case "Part_ID": return newId;
              case "Part_Name": return d.Part_Name || "";
              case "Category": return d.Category || "";
              case "Life_Shots": return parseInt(d.Life_Shots) || 0;
              case "Unit_Cost": return parseFloat(d.Unit_Cost) || 0;
              case "Supplier": return d.Supplier || "";
              case "Remark": return d.Remark || "";
              case "Check_Interval_Shots": return parseInt(d.Check_Interval_Shots) || 0;
              default: return "";
            }
          });
        });
        // appendRow ทีละแถว: ขยายชีตเองเมื่อแถวเต็ม (setValues จะ error)
        newRows.forEach(function(r) { sheet.appendRow(r); });
        SpreadsheetApp.flush();
        const outText = JSON.stringify({status: "success", message: "Added", partId: newIds[0], partIds: newIds});
        if (addKey) { try { addCache.put(addKey, outText, 21600); } catch (cacheErr) {} }
        const idText = newIds.length > 1 ? newIds[0] + " ถึง " + newIds[newIds.length - 1] + " (" + newIds.length + " ชิ้น)" : newIds[0];
        logUserAction(data.recorder || "System", "User", "ADD_PARTS_MASTER", "เพิ่มอะไหล่: " + idText + " " + (d.Part_Name || ""));
        return ContentService.createTextOutput(outText).setMimeType(ContentService.MimeType.JSON);
      } finally {
        addLock.releaseLock();
      }
    }
  }

  if (action === "DELETE_PARTS_MASTER") {
    let sheet = ss.getSheetByName("Parts_Master");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Sheet not found"})).setMimeType(ContentService.MimeType.JSON);
    // ตรวจสอบว่ามี Active Installation อยู่หรือไม่ก่อนลบ
    const instSheetDel = ss.getSheetByName("Parts_Installation");
    if (instSheetDel) {
      const iRowsDel = instSheetDel.getDataRange().getValues();
      if (iRowsDel.length > 1) {
        const iHdrDel = iRowsDel[0].map(function(h) { return String(h).trim(); });
        const iPidDel = iHdrDel.indexOf("Part_ID");
        const iStatusDel = iHdrDel.indexOf("Status");
        const iMacDel = iHdrDel.indexOf("Machine");
        if (iPidDel !== -1 && iStatusDel !== -1) {
          for (let i = 1; i < iRowsDel.length; i++) {
            if (String(iRowsDel[i][iPidDel] || "").trim() === data.partId &&
                String(iRowsDel[i][iStatusDel] || "").trim() === "Active") {
              const mac = iMacDel !== -1 ? String(iRowsDel[i][iMacDel] || "") : "เครื่องไม่ทราบ";
              return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่สามารถลบได้: อะไหล่นี้ยังติดตั้งอยู่ที่เครื่อง " + mac + " กรุณาถอดอะไหล่ออกก่อน"})).setMimeType(ContentService.MimeType.JSON);
            }
          }
        }
      }
    }
    const rows = sheet.getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === data.partId) {
        sheet.deleteRow(i + 1);
        SpreadsheetApp.flush();
        logUserAction(data.recorder || "System", "User", "DELETE_PARTS_MASTER", "ลบอะไหล่: " + data.partId);
        return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Deleted"})).setMimeType(ContentService.MimeType.JSON);
      }
    }
    return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Part not found"})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "GET_PARTS_INSTALLATION") {
    let sheet = ss.getSheetByName("Parts_Installation");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const headers = rows[0].map(h => String(h).trim());
    const filterMachine = data.machine || "";
    const filterPartId = data.partId || "";
    const results = [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = rows[i][idx] !== undefined ? rows[i][idx] : ""; });
      if (!obj.Install_ID) continue;
      if (filterMachine && obj.Machine !== filterMachine) continue;
      if (filterPartId && String(obj.Part_ID || "").trim() !== filterPartId) continue;
      results.push(obj);
    }
    // คำนวณทั้งยอดสะสมและยอดหลังตรวจล่าสุดให้แต่ละ Active installation
    const todayISO = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
    const installationShots = calcInstallationShotStates(ss, results, todayISO);
    let machineShots = null;
    if (!filterMachine && !filterPartId) {
      machineShots = {};
      Object.keys(installationShots).forEach(function(installId) {
        const state = installationShots[installId];
        if (state.machine && machineShots[state.machine] === undefined) {
          machineShots[state.machine] = state.totalMachineShots;
        }
      });
    }
    const response = {status: "success", data: results};
    response.installationShots = installationShots;
    if (machineShots) response.machineShots = machineShots;
    return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "SAVE_PARTS_INSTALLATION") {
    // 🔒 กันบันทึกซ้ำ: (1) ล็อกให้ทำทีละคำขอ (2) requestId เดิม = คืนผลครั้งแรก ไม่เขียนซ้ำ
    // (เคยเกิดแถว Active ซ้ำจากการส่งคำขอเดิม 2 ครั้ง เช่น เน็ตช้าแล้วกดซ้ำ)
    const jsonOut_ = (obj) => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
    const instLock = LockService.getScriptLock();
    try { instLock.waitLock(15000); } catch (lockErr) {
      return jsonOut_({status: "error", code: "BUSY", message: "ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่อีกครั้ง"});
    }
    try {
      const reqId = String(data.requestId || "").trim();
      const reqCache = CacheService.getScriptCache();
      const reqKey = reqId ? "pinst_" + reqId : "";
      if (reqKey) {
        const prev = reqCache.get(reqKey);
        if (prev) return ContentService.createTextOutput(prev).setMimeType(ContentService.MimeType.JSON);
      }
      const instOut = (function() {
        let sheet = ss.getSheetByName("Parts_Installation");
        if (!sheet) {
          sheet = ss.insertSheet("Parts_Installation");
          sheet.appendRow(["Install_ID", "Machine", "Part_ID", "Part_Name", "Install_Date", "Install_Shot", "Life_Shots", "Status", "Maint_Job_ID", "Recorder", "Replaced_Date", "Carried_Shots", "Carried_Days", "Check_Interval_Shots", "Next_Check_Shot", "Last_Check_Date", "Check_Count"]);
        }
        // ตรวจสอบว่ามีคอลัมน์ที่จำเป็นหรือยัง (backward compat)
        ensureColumns(sheet, ["Carried_Shots", "Carried_Days", "Check_Interval_Shots", "Next_Check_Shot", "Last_Check_Date", "Check_Count"]);

        const d = data.installation;
        const now = new Date();

        // หา Check_Interval_Shots default: frontend → Parts_Master → 0
        let checkInterval = parseInt(d.Check_Interval_Shots);
        if (!checkInterval || checkInterval < 0) {
          checkInterval = lookupPartsMasterCheckInterval(ss, d.Part_ID);
        }

        // รับ Install_Date จาก frontend ได้ (format: "yyyy-MM-dd" หรือ "yyyy-MM-dd HH:mm")
        // ถ้าไม่ส่งมาให้ใช้เวลาปัจจุบัน
        let installDateFull = String(d.Install_Date || "").trim();
        if (!installDateFull) {
          installDateFull = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm");
        }
        const installDateOnly = installDateFull.substring(0, 10); // "yyyy-MM-dd"

        if (data.mode === "replace" && d.Install_ID) {
          // เปลี่ยน/ย้ายอะไหล่: ปิดตัวเก่า + คำนวณ carry-over + สร้างตัวใหม่
          const rows = sheet.getDataRange().getValues();
          const headers = rows[0].map(h => String(h).trim());
          const colIdx = (name) => headers.indexOf(name);
          let oldCarried = 0, oldInstallShot = 0, oldMachine = "";
          let oldCarriedDays = 0, oldInstallDateStr = "";
          // ตรวจก่อนเขียน: (1) รายการเดิมต้องยัง Active (ถ้าถูกเปลี่ยน/ถอดไปแล้ว = คำขอซ้ำ หรือหน้าจอยังไม่รีเฟรช)
          //               (2) อะไหล่ตัวนี้ต้องไม่ Active อยู่บนเครื่องปลายทางในแถวอื่นแล้ว
          let oldStatus = null;
          for (let i = 1; i < rows.length; i++) {
            const rid = String(rows[i][colIdx("Install_ID")]).trim();
            const rStatus = String(rows[i][colIdx("Status")] || "").trim();
            if (rid === d.Install_ID) { oldStatus = rStatus; continue; }
            if (rStatus === "Active" &&
                String(rows[i][colIdx("Part_ID")] || "").trim() === String(d.Part_ID || "").trim() &&
                String(rows[i][colIdx("Machine")] || "").trim() === String(d.Machine || "").trim()) {
              return jsonOut_({status: "error", code: "DUPLICATE_ACTIVE", installId: rid,
                message: "อะไหล่ " + d.Part_ID + " ติดตั้งอยู่ที่ " + d.Machine + " แล้ว (" + rid + ") — กรุณาโหลดหน้าใหม่ก่อนทำรายการ"});
            }
          }
          if (oldStatus === null) {
            return jsonOut_({status: "error", code: "NOT_FOUND", message: "ไม่พบรายการติดตั้ง " + d.Install_ID + " — กรุณาโหลดหน้าใหม่"});
          }
          if (oldStatus !== "Active") {
            return jsonOut_({status: "error", code: "ALREADY_CHANGED", message: "รายการ " + d.Install_ID + " ถูกเปลี่ยน/ถอดไปแล้ว (สถานะ: " + oldStatus + ") — ระบบไม่บันทึกซ้ำ กรุณาโหลดหน้าใหม่"});
          }
          for (let i = 1; i < rows.length; i++) {
            if (String(rows[i][colIdx("Install_ID")]).trim() === d.Install_ID) {
              oldCarried = parseInt(rows[i][colIdx("Carried_Shots")]) || 0;
              oldInstallShot = parseInt(rows[i][colIdx("Install_Shot")]) || 0;
              oldMachine = String(rows[i][colIdx("Machine")] || "").trim();
              const cdIdx = colIdx("Carried_Days");
              oldCarriedDays = (cdIdx !== -1) ? (parseInt(rows[i][cdIdx]) || 0) : 0;
              const oldInstDateRaw = rows[i][colIdx("Install_Date")];
              if (oldInstDateRaw instanceof Date && !isNaN(oldInstDateRaw.getTime())) {
                oldInstallDateStr = Utilities.formatDate(oldInstDateRaw, "GMT+7", "yyyy-MM-dd");
              } else {
                oldInstallDateStr = String(oldInstDateRaw || "").trim().substring(0, 10);
              }
              sheet.getRange(i + 1, colIdx("Status") + 1).setValue("Replaced");
              sheet.getRange(i + 1, colIdx("Replaced_Date") + 1).setValue(installDateOnly);
              break;
            }
          }
          // คำนวณ Shot ที่ใช้ไปบนเครื่องเก่า (ถึงวันที่ถอดอะไหล่) แล้ว carry ไปยังรายการใหม่
          const oldMachineShots = oldMachine ? calcMachineShots(ss, oldMachine, "2020-01-01", installDateOnly) : 0;
          const shotsOnOld = Math.max(0, oldMachineShots - oldInstallShot);
          const newCarried = oldCarried + shotsOnOld;
          // คำนวณจำนวนวันที่ใช้บนเครื่องเก่า แล้ว carry ไปยังรายการใหม่
          const daysOnOld = (oldInstallDateStr && installDateOnly)
            ? Math.max(0, daysBetween(oldInstallDateStr, installDateOnly))
            : 0;
          const newCarriedDays = oldCarriedDays + daysOnOld;

          const newId = "INS-" + Utilities.formatDate(now, "GMT+7", "yyMMdd") + "-" + Math.random().toString(36).substr(2, 4).toUpperCase();
          // คำนวณ Install_Shot ของเครื่องใหม่ ณ วันที่ติดตั้ง (shot สะสมถึงวันนั้น)
          const newInstallShot = calcMachineShots(ss, d.Machine, "2020-01-01", installDateOnly);
          // Next_Check_Shot = shot สะสมตัวอะไหล่ ณ ปัจจุบัน + interval
          const newNextCheckShot = (checkInterval > 0) ? (newCarried + checkInterval) : 0;
          // appendRow ตาม header order (re-read headers เผื่อเพิ่ม columns ใหม่)
          const newHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
          const rowData = newHeaders.map(function(h) {
            switch(h) {
              case "Install_ID": return newId;
              case "Machine": return d.Machine;
              case "Part_ID": return d.Part_ID;
              case "Part_Name": return d.Part_Name || "";
              case "Install_Date": return installDateFull;
              case "Install_Shot": return newInstallShot;
              case "Life_Shots": return parseInt(d.Life_Shots) || 0;
              case "Status": return "Active";
              case "Maint_Job_ID": return d.Maint_Job_ID || "";
              case "Recorder": return d.Recorder || "";
              case "Replaced_Date": return "";
              case "Carried_Shots": return newCarried;
              case "Carried_Days": return newCarriedDays;
              case "Check_Interval_Shots": return checkInterval;
              case "Next_Check_Shot": return newNextCheckShot;
              case "Last_Check_Date": return "";
              case "Check_Count": return 0;
              default: return "";
            }
          });
          sheet.appendRow(rowData);
          SpreadsheetApp.flush();
          logUserAction(d.Recorder || "System", "User", "REPLACE_PARTS_INSTALLATION", "เปลี่ยน/ย้ายอะไหล่ " + (d.Part_Name || d.Part_ID) + " (" + d.Install_ID + ") จาก " + oldMachine + " ไป " + d.Machine);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Replaced", installId: newId, carriedShots: newCarried, carriedDays: newCarriedDays, installShot: newInstallShot, checkInterval: checkInterval, nextCheckShot: newNextCheckShot})).setMimeType(ContentService.MimeType.JSON);
        } else {
          // ติดตั้งอะไหล่ใหม่ — ยกยอด Shot/Day สะสมจาก Removed record ล่าสุดของ Part_ID เดียวกัน (ถ้ามี)
          let carryShots = 0;
          let carryDays = 0;
          const existRows = sheet.getDataRange().getValues();
          const existHdr = existRows[0].map(function(h) { return String(h).trim(); });
          const exPidIdx = existHdr.indexOf("Part_ID");
          const exStatusIdx = existHdr.indexOf("Status");
          const exCarriedIdx = existHdr.indexOf("Carried_Shots");
          const exCarriedDIdx = existHdr.indexOf("Carried_Days");
          const exRepDateIdx = existHdr.indexOf("Replaced_Date");
          let consumedRowNum = -1; // แถว (1-based) ของ Removed record ที่ยกยอดมา → จะ mark เป็น Archived กันยกซ้ำ
          // กันติดตั้งซ้ำ: อะไหล่ตัวเดียวกันมีรายการ Active บนเครื่องเดียวกันอยู่แล้ว → ไม่สร้างแถวใหม่
          // (เคยเกิดจากกด "ติดตั้ง" ซ้ำ ทำให้ Actual Shot ถูกนับ 2 เท่า)
          const exMacIdx = existHdr.indexOf("Machine");
          const exIdIdx = existHdr.indexOf("Install_ID");
          if (exPidIdx !== -1 && exStatusIdx !== -1 && exMacIdx !== -1) {
            for (let i = 1; i < existRows.length; i++) {
              if (String(existRows[i][exPidIdx] || "").trim() === String(d.Part_ID || "").trim() &&
                  String(existRows[i][exStatusIdx] || "").trim() === "Active" &&
                  String(existRows[i][exMacIdx] || "").trim() === String(d.Machine || "").trim()) {
                const dupId = exIdIdx !== -1 ? String(existRows[i][exIdIdx] || "") : "";
                return ContentService.createTextOutput(JSON.stringify({status: "error", code: "DUPLICATE_ACTIVE", installId: dupId,
                  message: "อะไหล่ " + d.Part_ID + " ติดตั้งอยู่ที่ " + d.Machine + " แล้ว (" + dupId + ") — ถ้าจะเปลี่ยน/ย้าย ให้กดที่ป้ายชื่อเครื่อง หรือถอดออกก่อน"})).setMimeType(ContentService.MimeType.JSON);
              }
            }
          }
          if (exPidIdx !== -1 && exStatusIdx !== -1) {
            let latestRemovedDate = "";
            for (let i = 1; i < existRows.length; i++) {
              if (String(existRows[i][exPidIdx] || "").trim() === d.Part_ID &&
                  String(existRows[i][exStatusIdx] || "").trim() === "Removed") {
                var rdRaw = exRepDateIdx !== -1 ? existRows[i][exRepDateIdx] : "";
                var rd = (rdRaw instanceof Date && !isNaN(rdRaw.getTime()))
                  ? Utilities.formatDate(rdRaw, "GMT+7", "yyyy-MM-dd")
                  : String(rdRaw || "").trim().substring(0, 10);
                if (!latestRemovedDate || rd >= latestRemovedDate) {
                  latestRemovedDate = rd;
                  carryShots = exCarriedIdx !== -1 ? (parseInt(existRows[i][exCarriedIdx]) || 0) : 0;
                  carryDays = exCarriedDIdx !== -1 ? (parseInt(existRows[i][exCarriedDIdx]) || 0) : 0;
                  consumedRowNum = i + 1;
                }
              }
            }
          }
          const newId = "INS-" + Utilities.formatDate(now, "GMT+7", "yyMMdd") + "-" + Math.random().toString(36).substr(2, 4).toUpperCase();
          const hdr = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
          const newInstallShot = calcMachineShots(ss, d.Machine, "2020-01-01", installDateOnly);
          const newNextCheckShot = (checkInterval > 0) ? (carryShots + checkInterval) : 0;
          const rowData = hdr.map(function(h) {
            switch(h) {
              case "Install_ID": return newId;
              case "Machine": return d.Machine;
              case "Part_ID": return d.Part_ID;
              case "Part_Name": return d.Part_Name || "";
              case "Install_Date": return installDateFull;
              case "Install_Shot": return newInstallShot;
              case "Life_Shots": return parseInt(d.Life_Shots) || 0;
              case "Status": return "Active";
              case "Maint_Job_ID": return d.Maint_Job_ID || "";
              case "Recorder": return d.Recorder || "";
              case "Replaced_Date": return "";
              case "Carried_Shots": return carryShots;
              case "Carried_Days": return carryDays;
              case "Check_Interval_Shots": return checkInterval;
              case "Next_Check_Shot": return newNextCheckShot;
              case "Last_Check_Date": return "";
              case "Check_Count": return 0;
              default: return "";
            }
          });
          sheet.appendRow(rowData);
          // mark Removed record ที่ยกยอดมาแล้วเป็น "Archived" กันการยกยอดซ้ำเมื่อติดตั้ง Part_ID เดิมอีกครั้ง
          if (consumedRowNum > 0 && carryShots > 0 && exStatusIdx !== -1) {
            sheet.getRange(consumedRowNum, exStatusIdx + 1).setValue("Archived");
          }
          SpreadsheetApp.flush();
          logUserAction(d.Recorder || "System", "User", "INSTALL_PARTS", "ติดตั้งอะไหล่ " + (d.Part_Name || d.Part_ID) + " กับเครื่อง " + d.Machine + (carryShots > 0 ? " (ยกยอด " + carryShots + " shot)" : ""));
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Installed", installId: newId, installShot: newInstallShot, checkInterval: checkInterval, nextCheckShot: newNextCheckShot, carriedShots: carryShots, carriedDays: carryDays})).setMimeType(ContentService.MimeType.JSON);
        }
      })();
      if (reqKey && instOut) {
        try {
          const txt = instOut.getContent();
          if (JSON.parse(txt).status === "success") reqCache.put(reqKey, txt, 21600); // จำไว้ 6 ชม.
        } catch (cacheErr) { /* ignore */ }
      }
      return instOut;
    } finally {
      instLock.releaseLock();
    }
  }

  if (action === "GET_MACHINE_SHOTS") {
    const machine = data.machine;
    const sinceDate = data.sinceDate || "2020-01-01";
    const totalShots = calcMachineShots(ss, machine, sinceDate);
    return ContentService.createTextOutput(JSON.stringify({status: "success", machine: machine, totalShots: totalShots})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "UPDATE_PARTS_LIFE") {
    // ปรับอายุการใช้งาน (Life_Shots) — sync ทั้ง Parts_Installation + Parts_Master
    let sheet = ss.getSheetByName("Parts_Installation");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Sheet not found"})).setMimeType(ContentService.MimeType.JSON);
    const newLife = parseInt(data.lifeShots) || 0;
    const rows = sheet.getDataRange().getValues();
    const headers = rows[0].map(h => String(h).trim());
    const colIdx = (name) => headers.indexOf(name);
    let targetPartId = "";
    let targetRowFound = false;
    // 1) หา row ที่ Install_ID ตรง → เก็บ Part_ID + อัพเดต Life_Shots
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][colIdx("Install_ID")]).trim() === data.installId) {
        sheet.getRange(i + 1, colIdx("Life_Shots") + 1).setValue(newLife);
        targetPartId = String(rows[i][colIdx("Part_ID")] || "").trim();
        targetRowFound = true;
        break;
      }
    }
    if (!targetRowFound) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Install_ID not found"})).setMimeType(ContentService.MimeType.JSON);
    }
    // 2) Sync: อัพเดต Active installation อื่นของ Part_ID เดียวกัน (กรณีมีหลายตัว)
    if (targetPartId) {
      const statusIdx = colIdx("Status");
      const partIdIdx = colIdx("Part_ID");
      const lifeIdx = colIdx("Life_Shots");
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][partIdIdx] || "").trim() === targetPartId
            && String(rows[i][statusIdx] || "").trim() === "Active"
            && String(rows[i][colIdx("Install_ID")]).trim() !== data.installId) {
          sheet.getRange(i + 1, lifeIdx + 1).setValue(newLife);
        }
      }
      // 3) Sync: อัพเดต Parts_Master.Life_Shots ของ Part_ID นั้นด้วย
      const masterSheet = ss.getSheetByName("Parts_Master");
      if (masterSheet) {
        const mRows = masterSheet.getDataRange().getValues();
        const mHdr = mRows[0].map(h => String(h).trim());
        const mPidIdx = mHdr.indexOf("Part_ID");
        const mLifeIdx = mHdr.indexOf("Life_Shots");
        if (mPidIdx !== -1 && mLifeIdx !== -1) {
          for (let i = 1; i < mRows.length; i++) {
            if (String(mRows[i][mPidIdx] || "").trim() === targetPartId) {
              masterSheet.getRange(i + 1, mLifeIdx + 1).setValue(newLife);
              break;
            }
          }
        }
      }
    }
    SpreadsheetApp.flush();
    logUserAction(data.recorder || "System", "User", "UPDATE_PARTS_LIFE", "ปรับอายุอะไหล่ " + targetPartId + " เป็น " + newLife + " shot (Install: " + data.installId + ")");
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Life updated", partId: targetPartId, lifeShots: newLife})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "SAVE_PARTS_CHECK") {
    // บันทึกการตรวจเช็คอะไหล่ + upload รูป + อัพเดต Parts_Installation
    let sheet = ss.getSheetByName("Parts_Checks");
    if (!sheet) {
      sheet = ss.insertSheet("Parts_Checks");
      sheet.appendRow(["Check_ID", "Install_ID", "Part_ID", "Part_Name", "Machine", "Check_Date", "Machine_Shot", "Actual_Part_Shot", "Result", "Note", "Photo_URLs", "Next_Check_Shot", "Recorder"]);
    }
    ensureColumns(sheet, ["Check_ID", "Install_ID", "Part_ID", "Part_Name", "Machine", "Check_Date", "Machine_Shot", "Actual_Part_Shot", "Result", "Note", "Photo_URLs", "Next_Check_Shot", "Recorder"]);

    const c = data.check || {};
    const now = new Date();
    let checkDate = String(c.Check_Date || "").trim();
    if (!checkDate) checkDate = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm");

    // 1) Upload รูปทีละไฟล์ (รับ array ของ base64)
    const urls = [];
    if (Array.isArray(data.photos)) {
      for (let idx = 0; idx < data.photos.length; idx++) {
        const b64 = data.photos[idx];
        if (!b64) continue;
        const fname = "CHK_" + (c.Install_ID || "NA") + "_" + Utilities.formatDate(now, "GMT+7", "yyMMdd_HHmmss") + "_" + (idx + 1) + ".jpg";
        const url = saveCheckImageToDrive(b64, fname);
        if (url) urls.push(url);
      }
    }

    // 2) Append row ใน Parts_Checks
    const checkId = "CHK-" + Utilities.formatDate(now, "GMT+7", "yyMMdd") + "-" + Math.random().toString(36).substr(2, 4).toUpperCase();
    const hdr = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const rowData = hdr.map(function(h) {
      switch(h) {
        case "Check_ID": return checkId;
        case "Install_ID": return c.Install_ID || "";
        case "Part_ID": return c.Part_ID || "";
        case "Part_Name": return c.Part_Name || "";
        case "Machine": return c.Machine || "";
        case "Check_Date": return checkDate;
        case "Machine_Shot": return parseInt(c.Machine_Shot) || 0;
        case "Actual_Part_Shot": return parseInt(c.Actual_Part_Shot) || 0;
        case "Result": return c.Result || "Passed";
        case "Note": return c.Note || "";
        case "Photo_URLs": return urls.join(",");
        case "Next_Check_Shot": return parseInt(c.Next_Check_Shot) || 0;
        case "Recorder": return c.Recorder || "";
        default: return "";
      }
    });
    sheet.appendRow(rowData);

    // 3) อัพเดต Parts_Installation: Next_Check_Shot, Last_Check_Date, Check_Count
    const instSheet = ss.getSheetByName("Parts_Installation");
    if (instSheet && c.Install_ID) {
      ensureColumns(instSheet, ["Check_Interval_Shots", "Next_Check_Shot", "Last_Check_Date", "Check_Count"]);
      const iRows = instSheet.getDataRange().getValues();
      const iHdr = iRows[0].map(h => String(h).trim());
      const iIdIdx = iHdr.indexOf("Install_ID");
      const iNextIdx = iHdr.indexOf("Next_Check_Shot");
      const iLastIdx = iHdr.indexOf("Last_Check_Date");
      const iCountIdx = iHdr.indexOf("Check_Count");
      const iStatusChkIdx = iHdr.indexOf("Status");
      for (let i = 1; i < iRows.length; i++) {
        if (String(iRows[i][iIdIdx] || "").trim() === c.Install_ID) {
          // อัพเดตเฉพาะ Active installation — ป้องกันการเขียนทับ Removed/Replaced rows
          if (iStatusChkIdx !== -1 && String(iRows[i][iStatusChkIdx] || "").trim() !== "Active") break;
          if (iNextIdx !== -1) instSheet.getRange(i + 1, iNextIdx + 1).setValue(parseInt(c.Next_Check_Shot) || 0);
          if (iLastIdx !== -1) instSheet.getRange(i + 1, iLastIdx + 1).setValue(checkDate.substring(0, 10));
          if (iCountIdx !== -1) instSheet.getRange(i + 1, iCountIdx + 1).setValue((parseInt(iRows[i][iCountIdx]) || 0) + 1);
          break;
        }
      }
    }
    SpreadsheetApp.flush();
    logUserAction(c.Recorder || "System", "User", "SAVE_PARTS_CHECK", "ตรวจเช็คอะไหล่ " + (c.Part_Name || c.Part_ID) + " บนเครื่อง " + c.Machine + " ผล: " + (c.Result || "Passed") + " (Shot: " + (c.Actual_Part_Shot || 0) + ")");
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Check saved", checkId: checkId, photoUrls: urls})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "GET_PARTS_CHECKS") {
    const sheet = ss.getSheetByName("Parts_Checks");
    if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return ContentService.createTextOutput(JSON.stringify({status: "success", data: []})).setMimeType(ContentService.MimeType.JSON);
    const headers = rows[0].map(h => String(h).trim());
    const filterInstall = data.installId || "";
    const filterPartId = data.partId || "";
    const filterMachine = data.machine || "";
    const results = [];
    for (let i = 1; i < rows.length; i++) {
      const obj = {};
      headers.forEach((h, idx) => { obj[h] = rows[i][idx] !== undefined ? rows[i][idx] : ""; });
      if (!obj.Check_ID) continue;
      if (filterPartId) {
        if (obj.Part_ID !== filterPartId) continue;
      } else if (filterInstall) {
        if (obj.Install_ID !== filterInstall) continue;
      }
      if (filterMachine && obj.Machine !== filterMachine) continue;
      results.push(obj);
    }
    // Sort by Check_Date desc
    results.sort(function(a, b) { return String(b.Check_Date).localeCompare(String(a.Check_Date)); });
    return ContentService.createTextOutput(JSON.stringify({status: "success", data: results})).setMimeType(ContentService.MimeType.JSON);
  }

  if (action === "SAVE_RTV") {
    let sheet = ss.getSheetByName("RTV_Data");
    if (!sheet) {
        sheet = ss.insertSheet("RTV_Data");
        sheet.appendRow(["Timestamp", "Date", "Product", "Qty", "Remark", "Recorder", "Customer_Ref"]);
    }

    // เพิ่มคอลัมน์ Customer_Ref ถ้ายังไม่มี
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    if (!headers.some(h => h.toString().trim() === "Customer_Ref")) {
        sheet.getRange(1, headers.length + 1).setValue("Customer_Ref");
    }

    const now = new Date();
    sheet.appendRow([
        now.toLocaleString('th-TH'),
        data.date,
        data.product,
        data.qty,
        data.remark,
        data.recorder,
        data.customerRef || ""
    ]);
    
    SpreadsheetApp.flush();
    logUserAction(data.recorder, "System", "SAVE_RTV", `รับเคลม ${data.product} จำนวน ${data.qty} ชิ้น`);
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Saved RTV"})).setMimeType(ContentService.MimeType.JSON);
  }

  // --- ระบบงานรอ Sort (บันทึก / แก้ไข / อัปเดตสถานะ QC) ---
  if (action === "SAVE_SORTING") {
      const lock = LockService.getScriptLock();
      try {
          lock.waitLock(10000);
          let sheet = ss.getSheetByName("Sorting_Data");
          if (!sheet) {
              sheet = ss.insertSheet("Sorting_Data");
              // จัดเรียงหัวคอลัมน์ให้ครบ 14 คอลัมน์ (มี Sorter เป็นคนที่ 2 และ Closed_By เป็น QC)
              sheet.appendRow(["Timestamp", "Job_ID", "Date", "Product", "Symptom", "Qty", "Remark", "Recorder", "Status", "Closed_By", "Closed_Date", "FG_Qty", "NG_Qty", "Sorter", "Job_Order"]);
              // ตั้ง format คอลัมน์ Date (C) และ Closed_Date (K) ให้แสดงเวลาแบบ 24 ชม.
              sheet.getRange("C:C").setNumberFormat("yyyy-MM-dd HH:mm");
              sheet.getRange("K:K").setNumberFormat("yyyy-MM-dd HH:mm");
          }

          const now = new Date();
          const sortData = data.data;
          let finalDate = sortData.date;
          if (typeof finalDate === 'string' && finalDate.match(/\d{2}:\d{2}:\d{2}/)) finalDate = finalDate.substring(0, finalDate.lastIndexOf(':'));
          const newJobId = "SRT-" + Utilities.formatDate(now, "GMT+7", "yyMMdd") + "-" + Math.random().toString(36).substring(2, 6).toUpperCase();

          // 1. ผู้แจ้ง (Recorder) - เติมช่องให้ครบ 14 ช่องเพื่อป้องกันข้อมูลเหลื่อม
          sheet.appendRow([now.toLocaleString('th-TH'), newJobId, finalDate, sortData.product, sortData.symptom, sortData.qty, sortData.remark, sortData.recorder, "Pending", "", "", "", "", ""]);
          // บังคับ format คอลัมน์ Date ให้แสดง 24 ชม. ป้องกัน Google Sheets แปลงเป็น 12 ชม. (เช่น 14:00 → 2:00)
          const newRow = sheet.getLastRow();
          sheet.getRange(newRow, 3).setNumberFormat("yyyy-MM-dd HH:mm");
          // เลข Job Order จากแผนการผลิต (ผูกงาน Sort เข้ากับ Job Order)
          const jobOrderVal = String(sortData.jobOrder || "").trim();
          if (jobOrderVal) {
              ensureColumns(sheet, ["Job_Order"]);
              const joColIdx = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
                  .findIndex(h => String(h).trim().toLowerCase() === "job_order") + 1;
              sheet.getRange(newRow, joColIdx).setValue(jobOrderVal);
          }
          // ขั้นตอนที่พบของเสีย — เก็บเป็นคอลัมน์จริง ไม่ต้องแกะจากข้อความใน Remark
          // (ใช้ตัดสินว่ายอดนี้เคยถูกนับเป็น FG แล้วหรือยัง → ดู getSortingByJobOrder_)
          const foundAtVal = String(sortData.foundAt || "").trim();
          if (foundAtVal) {
              ensureColumns(sheet, ["Found_At"]);
              const faColIdx = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
                  .findIndex(h => String(h).trim().toLowerCase() === "found_at") + 1;
              sheet.getRange(newRow, faColIdx).setValue(foundAtVal);
          }
          SpreadsheetApp.flush();
          logUserAction(sortData.recorder, "System", "SAVE_SORTING", `บันทึกงานรอ Sort ${sortData.product}${jobOrderVal ? " (JO: " + jobOrderVal + ")" : ""}`);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "บันทึกสำเร็จ", jobId: newJobId})).setMimeType(ContentService.MimeType.JSON);
      } catch (err) { 
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON); 
      } finally { 
          lock.releaseLock(); 
      }
  }

  if (action === "EDIT_SORTING") {
      const lock = LockService.getScriptLock();
      try {
          lock.waitLock(10000);
          let sheet = ss.getSheetByName("Sorting_Data");
          const rows = sheet.getDataRange().getValues();
          const headers = rows[0];
          
          const getCol = (name) => headers.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());
          
          let jobCol = getCol("Job_ID");
          let dateCol = getCol("Date") + 1;
          let prodCol = getCol("Product") + 1;
          let sympCol = getCol("Symptom") + 1;
          let qtyCol = getCol("Qty") + 1;
          let remCol = getCol("Remark") + 1;
          
          let foundRow = -1;
          for (let i = 1; i < rows.length; i++) { 
              if (rows[i][jobCol] === data.jobId) { foundRow = i + 1; break; } 
          }

          if (foundRow > -1) {
              // หน้าจอที่เปิดค้างไว้อาจยังเห็นงานที่ถูกลบไปแล้ว
              if (String(rows[foundRow - 1][getCol("Status")] || "").trim() === "Deleted") {
                  return ContentService.createTextOutput(JSON.stringify({status: "error", message: "งานนี้ถูกลบไปแล้ว กรุณากดรีเฟรช"})).setMimeType(ContentService.MimeType.JSON);
              }
              const sortData = data.data;
              sheet.getRange(foundRow, dateCol).setValue(sortData.date);
              // บังคับ format คอลัมน์ Date ให้แสดง 24 ชม. ป้องกัน Google Sheets แปลงเป็น 12 ชม.
              sheet.getRange(foundRow, dateCol).setNumberFormat("yyyy-MM-dd HH:mm");
              sheet.getRange(foundRow, prodCol).setValue(sortData.product);
              sheet.getRange(foundRow, sympCol).setValue(sortData.symptom);
              sheet.getRange(foundRow, qtyCol).setValue(sortData.qty);
              sheet.getRange(foundRow, remCol).setValue(sortData.remark);
              // แก้ไขเลข Job Order ที่ผูกกับงาน Sort (ส่งค่าว่างมาได้ = ยกเลิกการผูก)
              if (sortData.jobOrder !== undefined) {
                  ensureColumns(sheet, ["Job_Order"]);
                  const joColIdx = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
                      .findIndex(h => String(h).trim().toLowerCase() === "job_order") + 1;
                  sheet.getRange(foundRow, joColIdx).setValue(String(sortData.jobOrder || "").trim());
              }
              // ขั้นตอนที่พบของเสีย (คอลัมน์ Found_At)
              if (sortData.foundAt !== undefined) {
                  ensureColumns(sheet, ["Found_At"]);
                  const faColIdx = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
                      .findIndex(h => String(h).trim().toLowerCase() === "found_at") + 1;
                  sheet.getRange(foundRow, faColIdx).setValue(String(sortData.foundAt || "").trim());
              }
              SpreadsheetApp.flush();
              return ContentService.createTextOutput(JSON.stringify({status: "success", message: "แก้ไขข้อมูลสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
          } else { 
              return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรหัสงานนี้"})).setMimeType(ContentService.MimeType.JSON); 
          }
      } catch (err) { 
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON); 
      } finally { 
          lock.releaseLock(); 
      }
  }

  // --- ลบงานรอ Sort (เช่น ลงข้อมูลผิด) ---
  // ไม่ลบแถวทิ้ง: เปลี่ยน Status เป็น "Deleted" แล้วเก็บผู้ลบ/เวลา/เหตุผลไว้ — กู้คืนได้โดยแก้ Status กลับเป็น Pending
  // ลบได้เฉพาะงานสถานะ Pending (ยังไม่เคยส่งยอดให้ QC)
  if (action === "DELETE_SORTING") {
      const respond = (status, message) => ContentService.createTextOutput(JSON.stringify({status: status, message: message})).setMimeType(ContentService.MimeType.JSON);
      if (data.role !== "Production" && data.role !== "Admin") return respond("error", "เฉพาะฝ่ายผลิตหรือ Admin เท่านั้นที่ลบงานได้");
      const lock = LockService.getScriptLock();
      try {
          lock.waitLock(10000);
          const sheet = ss.getSheetByName("Sorting_Data");
          if (!sheet) return respond("error", "ไม่พบ Sheet Sorting_Data");

          ensureColumns(sheet, ["Deleted_By", "Deleted_Date", "Delete_Reason"]);
          const rows = sheet.getDataRange().getValues();
          const headers = rows[0];
          const getCol = (name) => headers.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());

          const jobId = String(data.jobId || "").trim();
          const jobCol = getCol("Job_ID");
          const statCol = getCol("Status");
          let foundRow = -1;
          for (let i = 1; i < rows.length; i++) {
              if (jobId && String(rows[i][jobCol]).trim() === jobId) { foundRow = i + 1; break; }
          }
          if (foundRow === -1) return respond("error", "ไม่พบรหัสงานนี้");

          const row = rows[foundRow - 1];
          const currentStatus = String(row[statCol] || "").trim();
          if (currentStatus === "Deleted") return respond("success", "งานนี้ถูกลบไปแล้ว");
          if (currentStatus !== "Pending") return respond("error", "ลบได้เฉพาะงานที่ยังรอ Sort เท่านั้น งานนี้ส่งให้ QC ไปแล้ว");

          const reason = String(data.reason || "").trim();
          sheet.getRange(foundRow, getCol("Deleted_By") + 1).setValue(data.deletedBy || "");
          sheet.getRange(foundRow, getCol("Deleted_Date") + 1).setValue(Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss"));
          sheet.getRange(foundRow, getCol("Delete_Reason") + 1).setValue(reason);
          sheet.getRange(foundRow, statCol + 1).setValue("Deleted");
          SpreadsheetApp.flush();

          logUserAction(data.deletedBy, data.role, "DELETE_SORTING", `ลบงานรอ Sort ${jobId} | ${row[getCol("Product")]} | ${row[getCol("Qty")]}${reason ? ' เหตุผล: ' + reason : ''}`);
          return respond("success", `ลบงาน ${jobId} แล้ว`);
      } catch (err) {
          return respond("error", err.toString());
      } finally {
          lock.releaseLock();
      }
  }

  if (action === "UPDATE_SORTING") {
      const lock = LockService.getScriptLock();
      try {
          lock.waitLock(10000);
          let sheet = ss.getSheetByName("Sorting_Data");
          const rows = sheet.getDataRange().getValues();
          let headers = rows[0]; 
          
          const getCol = (name) => headers.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());
          
          let fgColIdx = getCol("FG_Qty");
          if (fgColIdx === -1) { fgColIdx = headers.length; sheet.getRange(1, fgColIdx + 1).setValue("FG_Qty"); headers.push("FG_Qty"); }
          
          let ngColIdx = getCol("NG_Qty");
          if (ngColIdx === -1) { ngColIdx = headers.length; sheet.getRange(1, ngColIdx + 1).setValue("NG_Qty"); headers.push("NG_Qty"); }

          let closedByColIdx = getCol("Closed_By");
          if (closedByColIdx === -1) { closedByColIdx = headers.length; sheet.getRange(1, closedByColIdx + 1).setValue("Closed_By"); headers.push("Closed_By"); }

          let closedDateColIdx = getCol("Closed_Date");
          if (closedDateColIdx === -1) { closedDateColIdx = headers.length; sheet.getRange(1, closedDateColIdx + 1).setValue("Closed_Date"); headers.push("Closed_Date"); }

          let sorterColIdx = getCol("Sorter");
          if (sorterColIdx === -1) { sorterColIdx = headers.length; sheet.getRange(1, sorterColIdx + 1).setValue("Sorter"); headers.push("Sorter"); }

          let rejectTargetColIdx = getCol("Reject_Target");
          if (rejectTargetColIdx === -1) { rejectTargetColIdx = headers.length; sheet.getRange(1, rejectTargetColIdx + 1).setValue("Reject_Target"); headers.push("Reject_Target"); }

          let qcFgApprovedColIdx = getCol("QC_FG_Approved");
          if (qcFgApprovedColIdx === -1) { qcFgApprovedColIdx = headers.length; sheet.getRange(1, qcFgApprovedColIdx + 1).setValue("QC_FG_Approved"); headers.push("QC_FG_Approved"); }

          let qcNgApprovedColIdx = getCol("QC_NG_Approved");
          if (qcNgApprovedColIdx === -1) { qcNgApprovedColIdx = headers.length; sheet.getRange(1, qcNgApprovedColIdx + 1).setValue("QC_NG_Approved"); headers.push("QC_NG_Approved"); }

          let jobCol = getCol("Job_ID");
          let statCol = getCol("Status") + 1;
          let remCol = getCol("Remark") + 1;
          
          // บวก 1 เนื่องจาก getRange ของ Apps Script เริ่มนับที่คอลัมน์ 1 ไม่ใช่ 0
          let fgCol = fgColIdx + 1;
          let ngCol = ngColIdx + 1;
          let closedByCol = closedByColIdx + 1;
          let closedDateCol = closedDateColIdx + 1;
          let sorterCol = sorterColIdx + 1;
          let rejectTargetCol = rejectTargetColIdx + 1;
          let qcFgApprovedCol = qcFgApprovedColIdx + 1;
          let qcNgApprovedCol = qcNgApprovedColIdx + 1;

          let foundRow = -1;
          for (let i = 1; i < rows.length; i++) { 
              if (rows[i][jobCol] === data.jobId) { foundRow = i + 1; break; } 
          }

          if (foundRow > -1) {
              const now = new Date();

              // === ป้องกันบันทึกซ้ำ: ถ้า status ปัจจุบันเป็น Completed และไม่ได้ถูก Recall กลับมา ===
              const currentStatus = String(rows[foundRow - 1][getCol("Status")] || "").trim();
              if (currentStatus === "Deleted") {
                  return ContentService.createTextOutput(JSON.stringify({status: "error", message: "งานนี้ถูกลบไปแล้ว กรุณากดรีเฟรช"})).setMimeType(ContentService.MimeType.JSON);
              }
              if (data.status === "Completed" && currentStatus === "Completed") {
                  return ContentService.createTextOutput(JSON.stringify({status: "success", message: "งานนี้ถูกอนุมัติไปแล้ว"})).setMimeType(ContentService.MimeType.JSON);
              }
              // ป้องกัน Reject ซ้ำ: ถ้า status ปัจจุบันเป็น Rejected อยู่แล้ว ไม่ต้องทำซ้ำ
              if (data.status === "Rejected" && currentStatus === "Rejected") {
                  return ContentService.createTextOutput(JSON.stringify({status: "success", message: "งานนี้ถูกตีกลับไปแล้ว"})).setMimeType(ContentService.MimeType.JSON);
              }

              // === Batch write: รวมการเขียนหลาย cell เป็นครั้งเดียว ลด API calls ===
              const cellUpdates = []; // เก็บ {row, col, value} แล้วเขียนรวมทีเดียว
              const queueWrite = (row, col, value) => cellUpdates.push({row, col, value});

              const isPartialApprove = !!data.partialApprove;
              const approveTargets = Array.isArray(data.approveTargets) ? data.approveTargets : [];
              let finalStatus = data.status;

              if (data.status === "Wait QC") {
                  if (isPartialApprove) {
                      // QC อนุมัติบางส่วน: งานยังคงอยู่ Wait QC
                      const oldFgApproved = String(rows[foundRow - 1][qcFgApprovedColIdx] || "").toUpperCase() === "TRUE";
                      const oldNgApproved = String(rows[foundRow - 1][qcNgApprovedColIdx] || "").toUpperCase() === "TRUE";
                      const newFgApproved = oldFgApproved || approveTargets.indexOf("FG") > -1;
                      const newNgApproved = oldNgApproved || approveTargets.indexOf("NG") > -1;

                      queueWrite(foundRow, qcFgApprovedCol, newFgApproved);
                      queueWrite(foundRow, qcNgApprovedCol, newNgApproved);
                      queueWrite(foundRow, closedByCol, data.closedBy || "");
                      queueWrite(foundRow, closedDateCol, now.toLocaleString('th-TH'));
                      queueWrite(foundRow, rejectTargetCol, "");

                      // ถ้าอนุมัติครบทั้ง FG และ NG แล้ว ให้ปิดงานทันที
                      if (newFgApproved && newNgApproved) {
                          finalStatus = "Completed";
                      } else {
                          finalStatus = "Wait QC";
                          queueWrite(foundRow, statCol, finalStatus);
                          cellUpdates.forEach(u => sheet.getRange(u.row, u.col).setValue(u.value));
                          SpreadsheetApp.flush();
                          logUserAction(data.closedBy, "System", "QC_PARTIAL_APPROVE", `QC อนุมัติบางส่วนงาน: ${data.jobId} (${approveTargets.join(",")})`);
                      }
                  } else {
                      // 2. ผู้คัด (Sorter) คัดเสร็จ ส่งยอดให้ QC
                      queueWrite(foundRow, statCol, "Wait QC");
                      if (data.fgQty) queueWrite(foundRow, fgCol, data.fgQty);
                      if (data.ngQty) queueWrite(foundRow, ngCol, data.ngQty);
                      queueWrite(foundRow, sorterCol, data.closedBy);
                      queueWrite(foundRow, closedDateCol, now.toLocaleString('th-TH'));
                      queueWrite(foundRow, rejectTargetCol, "");
                      queueWrite(foundRow, qcFgApprovedCol, false);
                      queueWrite(foundRow, qcNgApprovedCol, false);

                      // Batch write ทั้งหมดในครั้งเดียว
                      cellUpdates.forEach(u => sheet.getRange(u.row, u.col).setValue(u.value));
                      SpreadsheetApp.flush();
                      logUserAction(data.closedBy, "System", "SUBMIT_QC", `ส่งงาน ${data.jobId} ให้ QC ตรวจ`);

                      // บันทึกประวัติการส่งยอดคัดลงชีต Sort_Log (ใช้ทำรายงานประเมินรายกะ) — ห้ามทำให้การส่งยอดล้ม
                      try { appendSortLog_(ss, data, rows[foundRow - 1], getCol, now); } catch (sortLogErr) { console.error("appendSortLog_ error: " + sortLogErr); }
                  }
              }
              if (finalStatus === "Completed") {
                  // 3. QC อนุมัติผ่าน (เก็บชื่อ QC ลงคอลัมน์ Closed_By)
                  queueWrite(foundRow, statCol, "Completed");
                  queueWrite(foundRow, closedByCol, data.closedBy);
                  queueWrite(foundRow, closedDateCol, now.toLocaleString('th-TH'));
                  queueWrite(foundRow, qcFgApprovedCol, true);
                  queueWrite(foundRow, qcNgApprovedCol, true);

                  // Batch write Sorting_Data ก่อน — ให้ QC เห็นผลทันที
                  cellUpdates.forEach(u => sheet.getRange(u.row, u.col).setValue(u.value));
                  SpreadsheetApp.flush();

                  logUserAction(data.closedBy, "System", "QC_APPROVE", `QC อนุมัติงาน: ${data.jobId}`);

                  // === เพิ่ม NG หลัง Sort เข้า Production_Data เป็น row ใหม่ (ทำหลัง flush เพื่อไม่บล็อก QC) ===
                  try {
                      const sortRow = rows[foundRow - 1];
                      const productStr = String(sortRow[getCol("Product")] || "");
                      const symptom = String(sortRow[getCol("Symptom")] || "");
                      const ngQtyRaw = String(sortRow[getCol("NG_Qty")] || "");
                      const fgQtyRaw = String(sortRow[getCol("FG_Qty")] || "");
                      const sortDateRaw = sortRow[getCol("Date")];
                      const recorder = String(sortRow[getCol("Sorter")] || sortRow[getCol("Recorder")] || "");
                      const sortJobOrderCol = getCol("Job_Order");
                      const sortJobOrder = sortJobOrderCol !== -1 ? String(sortRow[sortJobOrderCol] || "").trim() : "";
                      const remarkStr = String(sortRow[getCol("Remark")] || "");

                      // แยก Machine และ Product จาก "CWM-01 : S1B29288-JR (10A)"
                      const pParts = productStr.split(" : ");
                      const sortMachine = pParts[0] ? pParts[0].trim() : "-";
                      const sortProduct = pParts[1] ? pParts[1].trim() : productStr.trim();

                      // แปลง NG_Qty เป็น kg
                      let ngKg = 0;
                      const ngVal = parseFloat(ngQtyRaw) || 0;
                      if (ngVal > 0) {
                          if (String(ngQtyRaw).includes("ชิ้น")) {
                              let wpp = 0.003;
                              if (sortProduct.includes("10A")) wpp = 0.00228;
                              else if (sortProduct.includes("16A")) wpp = 0.00279;
                              else if (sortProduct.includes("20A")) wpp = 0.00357;
                              else if (sortProduct.includes("25/32A")) wpp = 0.005335;
                              ngKg = ngVal * wpp;
                          } else {
                              ngKg = ngVal;
                          }
                      }

                      // แปลง FG_Qty เป็นชิ้น (สำหรับ FG ใน Production_Data)
                      // ถ้าพบที่ FG หรือ RTV → NG มาจากของที่เคยนับเป็น FG แล้ว → ต้องหัก FG ออกเท่ากับ NG ที่พบ
                      let fgPcs = 0;
                      // ขั้นตอนที่พบ: อ่านจากคอลัมน์ Found_At ก่อน ถ้าไม่มีค่อยแกะจากข้อความใน Remark
                      const foundAtColIdx = getCol("Found_At");
                      const foundAtStr = foundAtColIdx !== -1 ? String(sortRow[foundAtColIdx] || "").trim() : "";
                      const isFoundAtFGorRTV = foundAtStr
                          ? /(FG|RTV)/i.test(foundAtStr)
                          : /พบที่:\s*[^\]]*?(FG|RTV)/i.test(remarkStr);
                      if (isFoundAtFGorRTV) {
                          // หัก FG ออก = จำนวน NG (ชิ้น) ที่พบจาก FG เดิม
                          fgPcs = -getPcsFromKg(sortProduct, ngKg);
                      } else {
                          const fgVal = parseFloat(fgQtyRaw) || 0;
                          if (fgVal > 0) {
                              if (String(fgQtyRaw).includes("kg")) {
                                  fgPcs = getPcsFromKg(sortProduct, fgVal);
                              } else {
                                  fgPcs = Math.round(fgVal);
                              }
                          }
                      }

                      // === แปลงวันที่จาก Sorting_Data ===
                      // วันที่ใน Sorting_Data ถูกล็อกเป็น "วันผลิต" แล้วจากหน้า Sorting (ก่อน 08:00 = วันก่อนหน้า)
                      // จึงใช้วันที่ตามที่เก็บไว้ ห้ามตัดวัน 08:00 ซ้ำ (เหมือน getAdvancedDashboardData)
                      // เวลาใช้หา กะ/ช่วงชั่วโมง เท่านั้น
                      let dateStr = "";
                      let hourNum = 0;
                      if (sortDateRaw instanceof Date && !isNaN(sortDateRaw.getTime())) {
                          hourNum = parseInt(Utilities.formatDate(sortDateRaw, "GMT+7", "HH")) || 0;
                          dateStr = Utilities.formatDate(sortDateRaw, "GMT+7", "yyyy-MM-dd");
                      } else if (sortDateRaw) {
                          const dateParts = String(sortDateRaw).split(" ");
                          dateStr = dateParts[0] || Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
                          hourNum = parseInt((dateParts[1] || "").split(":")[0]) || 0;
                      } else {
                          dateStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
                      }
                      const shiftType = (hourNum >= 8 && hourNum < 20) ? "Day" : "Night";

                      const hStart = String(hourNum).padStart(2, '0') + ":00";
                      const nextHour = (hourNum + 1) % 24;
                      const hEnd = String(nextHour).padStart(2, '0') + ":00";
                      const hourSlot = hStart + "-" + hEnd;

                      // === ค้นหา Shift (A/B) — รวมเป็นลูปเดียว แทนที่จะวน 2 รอบ ===
                      let matchedShift = "-";
                      let fallbackShift = "-";
                      try {
                          let prodSheet = ss.getSheetByName("Production_Data");
                          if (prodSheet && prodSheet.getLastRow() > 1) {
                              const lastRow = prodSheet.getLastRow();
                              const totalCols = prodSheet.getLastColumn();
                              const prodHeaders = prodSheet.getRange(1, 1, 1, totalCols).getValues()[0].map(h => h.toString().trim().toLowerCase());
                              const pDateIdx = prodHeaders.indexOf("date");
                              const pMachIdx = prodHeaders.indexOf("machine");
                              const pShiftIdx = prodHeaders.indexOf("shift");
                              const pHourIdx = prodHeaders.indexOf("hour");
                              const baseMachine = sortMachine.replace(/\([AB]\)$/, "").trim();

                              const formatProdDate = (val) => {
                                  if (val instanceof Date && !isNaN(val.getTime())) {
                                      return Utilities.formatDate(val, "GMT+7", "yyyy-MM-dd");
                                  }
                                  return String(val || "").trim();
                              };

                              // ขั้น 1: อ่านเฉพาะคอลัมน์ Date เพื่อหาแถวเป้าหมาย
                              let rowStart = -1, rowEnd = -1;
                              if (pDateIdx !== -1) {
                                  const dateCol = prodSheet.getRange(2, pDateIdx + 1, lastRow - 1, 1).getValues();
                                  for (let i = dateCol.length - 1; i >= 0; i--) {
                                      const d = formatProdDate(dateCol[i][0]);
                                      if (d === dateStr) {
                                          if (rowEnd === -1) rowEnd = i;
                                          rowStart = i;
                                      } else if (rowEnd !== -1 && d < dateStr) {
                                          break;
                                      }
                                  }
                              }

                              // ขั้น 2: อ่านเฉพาะแถวที่ตรงวันที่ ทุกคอลัมน์
                              if (rowStart !== -1 && pMachIdx !== -1 && pShiftIdx !== -1) {
                                  const count = rowEnd - rowStart + 1;
                                  const prodRows = prodSheet.getRange(rowStart + 2, 1, count, totalCols).getValues();
                                  for (let p = prodRows.length - 1; p >= 0; p--) {
                                      const pMach = String(prodRows[p][pMachIdx] || "").trim();
                                      const pShift = String(prodRows[p][pShiftIdx] || "").trim();
                                      if (pMach === baseMachine && (pShift === "A" || pShift === "B")) {
                                          if (fallbackShift === "-") fallbackShift = pShift;
                                          if (pHourIdx !== -1) {
                                              const pHour = String(prodRows[p][pHourIdx] || "").trim();
                                              const hParts = pHour.split("-");
                                              if (hParts.length === 2) {
                                                  const rangeStart = parseInt(hParts[0].split(":")[0]) || 0;
                                                  const rangeEnd = parseInt(hParts[1].split(":")[0]) || 0;
                                                  if (hourNum >= rangeStart && hourNum < rangeEnd) {
                                                      matchedShift = pShift;
                                                      break;
                                                  }
                                              } else {
                                                  matchedShift = pShift;
                                                  break;
                                              }
                                          } else {
                                              matchedShift = pShift;
                                              break;
                                          }
                                      }
                                  }
                                  if (matchedShift === "-") matchedShift = fallbackShift;
                              }
                              // fallback สุดท้าย: ใช้เวลาตัดสินกะ
                              if (matchedShift === "-") matchedShift = shiftType === "Day" ? "A" : "B";

                              // === เขียน/อัปเดต Production_Data — รองรับ Recall ===
                              syncHeaders(prodSheet);
                              const freshHeaders = prodSheet.getRange(1, 1, 1, prodSheet.getLastColumn()).getValues()[0];
                              const getProdCol = (name) => freshHeaders.findIndex(h => h.toString().trim().toLowerCase() === name.toLowerCase());
                              const batchId = "SORT-" + data.jobId;

                              // ค้นหาแถวเดิมที่มี Batch_ID ตรงกัน (กรณี recall)
                              const batchIdx = getProdCol("Batch_ID");
                              let existingProdRow = -1;
                              const prodAllData = prodSheet.getDataRange().getValues();
                              if (batchIdx !== -1) {
                                  for (let p = prodAllData.length - 1; p >= 1; p--) {
                                      if (String(prodAllData[p][batchIdx] || "").trim() === batchId) {
                                          existingProdRow = p + 1;
                                          break;
                                      }
                                  }
                              }

                              // เลข Job Order ที่จะบันทึกลง Production_Data
                              // 1) ใช้เลขจากใบงาน Sorting ถ้ามี
                              // 2) ถ้าใบงานไม่ได้ระบุ → ย้อนหาแถวผลิตล่าสุดของ เครื่อง+รุ่น เดียวกัน (ไม่เกิน 60 วันก่อนวันคัด)
                              //    เพื่อให้ยอดที่คัดได้/NG หลังคัด กลับไปอยู่กับ Job Order เดิมของล็อตนั้น
                              let resolvedJobOrder = sortJobOrder;
                              if (!resolvedJobOrder) {
                                  try {
                                      const jIdx = getProdCol("Job_Order");
                                      const mIdx = getProdCol("Machine");
                                      const pIdx = getProdCol("Product");
                                      const dIdx = getProdCol("Date");
                                      const bIdx = batchIdx;
                                      if (jIdx !== -1 && mIdx !== -1 && pIdx !== -1 && dIdx !== -1) {
                                          const minDate = new Date(dateStr + "T00:00:00");
                                          minDate.setDate(minDate.getDate() - 60);
                                          const minDateStr = Utilities.formatDate(minDate, "GMT+7", "yyyy-MM-dd");
                                          for (let p = prodAllData.length - 1; p >= 1; p--) {
                                              const jo = String(prodAllData[p][jIdx] || "").trim();
                                              if (!jo) continue;
                                              // ข้ามแถวที่ระบบสร้างจากการคัดแยก (ไม่ใช่แถวผลิตจริง)
                                              if (bIdx !== -1 && String(prodAllData[p][bIdx] || "").indexOf("SORT-") === 0) continue;
                                              const rowMachine = String(prodAllData[p][mIdx] || "").trim().replace(/\([AB]\)$/, "").trim();
                                              if (rowMachine !== baseMachine) continue;
                                              if (String(prodAllData[p][pIdx] || "").trim() !== sortProduct) continue;
                                              const rowDate = getSheetDateISO(prodAllData[p][dIdx]);
                                              if (!rowDate || rowDate > dateStr || rowDate < minDateStr) continue;
                                              resolvedJobOrder = jo;
                                              break;
                                          }
                                      }
                                  } catch (joErr) {
                                      console.error("Resolve Job Order for sorted lot error: " + joErr.toString());
                                  }
                                  // เขียนเลขที่หาเจอกลับไปที่ใบงาน Sorting ด้วย เพื่อให้ใบงานผูกกับ Job Order ถาวร
                                  if (resolvedJobOrder) {
                                      try {
                                          ensureColumns(sheet, ["Job_Order"]);
                                          const sortHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
                                          const joColIdx = sortHeaders.findIndex(h => String(h).trim().toLowerCase() === "job_order");
                                          if (joColIdx !== -1) sheet.getRange(foundRow, joColIdx + 1).setValue(resolvedJobOrder);
                                      } catch (backfillErr) {
                                          console.error("Backfill Job_Order to Sorting_Data error: " + backfillErr.toString());
                                      }
                                  }
                              }

                              if (ngKg > 0 || fgPcs !== 0) {
                                  const ngDetails = ngKg > 0 ? [{ type: symptom, qty: parseFloat(ngKg.toFixed(4)), unit: "kg" }] : [];

                                  if (existingProdRow > 0) {
                                      const updateCell = (colName, value) => {
                                          const idx = getProdCol(colName);
                                          if (idx !== -1) prodSheet.getRange(existingProdRow, idx + 1).setValue(value);
                                      };
                                      updateCell("Timestamp", now.toLocaleString('th-TH'));
                                      updateCell("Date", dateStr);
                                      updateCell("Machine", sortMachine);
                                      updateCell("Shift", matchedShift);
                                      updateCell("Recorder", recorder);
                                      updateCell("Product", sortProduct);
                                      updateCell("Hour", hourSlot);
                                      updateCell("FG", fgPcs);
                                      updateCell("NG_Total", parseFloat(ngKg.toFixed(4)));
                                      updateCell("NG_Details_JSON", JSON.stringify(ngDetails));
                                      updateCell("Shift_Type", shiftType);
                                      // ผูกยอดหลัง Sort กลับไปที่ Job Order เดิม (ถ้ามี) เพื่อให้ยอดของ Job Order ครบ
                                      if (resolvedJobOrder) updateCell("Job_Order", resolvedJobOrder);
                                  } else {
                                      const newRow = new Array(freshHeaders.length).fill("");
                                      const mapData = (colName, value) => { const idx = getProdCol(colName); if (idx !== -1) newRow[idx] = value; };

                                      mapData("Timestamp", now.toLocaleString('th-TH'));
                                      mapData("Date", dateStr);
                                      mapData("Machine", sortMachine);
                                      mapData("Shift", matchedShift);
                                      mapData("Recorder", recorder);
                                      mapData("Product", sortProduct);
                                      mapData("Hour", hourSlot);
                                      mapData("FG", fgPcs);
                                      mapData("NG_Total", parseFloat(ngKg.toFixed(4)));
                                      mapData("NG_Details_JSON", JSON.stringify(ngDetails));
                                      mapData("Shift_Type", shiftType);
                                      mapData("Batch_ID", batchId);
                                      if (resolvedJobOrder) mapData("Job_Order", resolvedJobOrder);

                                      prodSheet.appendRow(newRow);
                                  }
                              } else if (existingProdRow > 0) {
                                  prodSheet.deleteRow(existingProdRow);
                              }
                          }
                      } catch (lookupErr) {
                          console.error("Error looking up shift from Production_Data: " + lookupErr.toString());
                      }
                  } catch (sortErr) {
                      console.error("Error writing sorting NG to Production_Data: " + sortErr.toString());
                  }
              }
              else if (data.status === "Rejected") {
                  // 3. QC ตีกลับ
                  queueWrite(foundRow, statCol, data.status);
                  queueWrite(foundRow, qcFgApprovedCol, false);
                  queueWrite(foundRow, qcNgApprovedCol, false);
                  let oldRemark = sheet.getRange(foundRow, remCol).getValue();
                  let rejectNote = `[QC ${data.closedBy} ตีกลับ ${data.rejectTarget}: ${data.rejectReason}]`;
                  queueWrite(foundRow, remCol, `${rejectNote} | ${oldRemark}`);
                  queueWrite(foundRow, rejectTargetCol, data.rejectTarget || "");

                  cellUpdates.forEach(u => sheet.getRange(u.row, u.col).setValue(u.value));
                  SpreadsheetApp.flush();

                  logUserAction(data.closedBy, "System", "QC_REJECT", `QC ตีกลับงาน: ${data.jobId} (${data.rejectTarget})`);
              }
              return ContentService.createTextOutput(JSON.stringify({status: "success", message: "อัปเดตสถานะสำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
          } else {
              return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรหัสงานนี้"})).setMimeType(ContentService.MimeType.JSON);
          }
      } catch (err) {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
      } finally {
          lock.releaseLock();
      }
  }

  // --- ระบบ Recall งาน Sort ที่ QC อนุมัติแล้ว กลับมาแก้ไข/อนุมัติใหม่ ---
  if (action === "RECALL_SORTING") {
      const lock = LockService.getScriptLock();
      try {
          lock.waitLock(10000);
          let sheet = ss.getSheetByName("Sorting_Data");
          if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบ Sheet Sorting_Data"})).setMimeType(ContentService.MimeType.JSON);

          const rows = sheet.getDataRange().getValues();
          const headers = rows[0];
          const getCol = (name) => headers.findIndex(h => String(h).trim().toLowerCase() === name.toLowerCase());

          let jobCol = getCol("Job_ID");
          let statCol = getCol("Status") + 1;
          let closedByCol = getCol("Closed_By") + 1;
          let closedDateCol = getCol("Closed_Date") + 1;
          let remCol = getCol("Remark") + 1;

          let foundRow = -1;
          for (let i = 1; i < rows.length; i++) {
              if (rows[i][jobCol] === data.jobId) { foundRow = i + 1; break; }
          }

          if (foundRow === -1) {
              return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรหัสงานนี้"})).setMimeType(ContentService.MimeType.JSON);
          }

          const currentStatus = String(rows[foundRow - 1][getCol("Status")] || "").trim();
          if (currentStatus !== "Completed") {
              return ContentService.createTextOutput(JSON.stringify({status: "error", message: "งานนี้ยังไม่ได้อนุมัติ ไม่สามารถ Recall ได้"})).setMimeType(ContentService.MimeType.JSON);
          }

          // 1. เปลี่ยนสถานะกลับเป็น Wait QC
          sheet.getRange(foundRow, statCol).setValue("Wait QC");
          // 2. ล้าง Closed_By (QC) แต่เก็บ Sorter ไว้
          if (closedByCol > 0) sheet.getRange(foundRow, closedByCol).setValue("");
          // 3. ล้าง Closed_Date
          if (closedDateCol > 0) sheet.getRange(foundRow, closedDateCol).setValue("");
          // 3.1 ล้างสถานะอนุมัติแยก FG/NG เพื่อให้ QC อนุมัติใหม่ได้ทั้งสองด้าน
          const qcFgApprovedIdx = getCol("QC_FG_Approved");
          const qcNgApprovedIdx = getCol("QC_NG_Approved");
          if (qcFgApprovedIdx > -1) sheet.getRange(foundRow, qcFgApprovedIdx + 1).setValue(false);
          if (qcNgApprovedIdx > -1) sheet.getRange(foundRow, qcNgApprovedIdx + 1).setValue(false);
          // 4. เพิ่ม Remark ว่า Recall โดยใคร
          let oldRemark = sheet.getRange(foundRow, remCol).getValue();
          const now = new Date();
          let recallNote = `[Recall โดย ${data.recalledBy} เมื่อ ${Utilities.formatDate(now, "GMT+7", "dd/MM/yyyy HH:mm")}${data.reason ? ': ' + data.reason : ''}]`;
          sheet.getRange(foundRow, remCol).setValue(recallNote + " | " + oldRemark);

          SpreadsheetApp.flush();

          // 5. ลบ row NG ที่เขียนเข้า Production_Data ตอนอนุมัติ (Batch_ID = "SORT-" + jobId)
          try {
              let prodSheet = ss.getSheetByName("Production_Data");
              if (prodSheet && prodSheet.getLastRow() > 1) {
                  const prodRows = prodSheet.getDataRange().getValues();
                  const prodHeaders = prodRows[0];
                  const batchIdx = prodHeaders.findIndex(h => String(h).trim().toLowerCase() === "batch_id");
                  if (batchIdx !== -1) {
                      // ลบจากล่างขึ้นบนเพื่อไม่ให้ index เลื่อน
                      for (let p = prodRows.length - 1; p >= 1; p--) {
                          if (String(prodRows[p][batchIdx]).trim() === "SORT-" + data.jobId) {
                              prodSheet.deleteRow(p + 1);
                          }
                      }
                      SpreadsheetApp.flush();
                  }
              }
          } catch (prodErr) {
              console.error("Recall: ลบ Production_Data row error: " + prodErr.toString());
          }

          logUserAction(data.recalledBy, data.role || "QC", "RECALL_SORTING", `Recall งาน ${data.jobId}${data.reason ? ' เหตุผล: ' + data.reason : ''}`);
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: `Recall งาน ${data.jobId} สำเร็จ กลับสู่สถานะ Wait QC`})).setMimeType(ContentService.MimeType.JSON);

      } catch (err) {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
      } finally {
          lock.releaseLock();
      }
  }

  // --- ส่วนที่ 2.6: ระบบ Packing ลงพาเลท ---
  if (action === "SAVE_PACKING") {
      const lock = LockService.getScriptLock();
      try {
          lock.waitLock(10000);
          
          let sheet = ss.getSheetByName("Packing_Data");
          if (!sheet) {
              sheet = ss.insertSheet("Packing_Data");
              sheet.appendRow(["Timestamp", "Date", "Pallet_No", "Category", "Machine", "Product", "Qty", "Recorder"]);
          }

          const now = new Date();
          const timestamp = now.toLocaleString('th-TH');
          const packData = data.data; 
          
          const items = packData.items || [];
          
          items.forEach(item => {
              sheet.appendRow([
                  timestamp,
                  packData.date,
                  packData.palletNo,
                  packData.category,
                  item.machine,
                  item.product,
                  item.qty,
                  packData.recorder
              ]);
          });
          
          SpreadsheetApp.flush();
          logUserAction(packData.recorder, "System", "SAVE_PACKING", `บันทึกข้อมูล Packing พาเลท ${packData.palletNo} จำนวน ${items.length} รายการ`);
          
          return ContentService.createTextOutput(JSON.stringify({status: "success", message: "บันทึกข้อมูล Packing สำเร็จ!"})).setMimeType(ContentService.MimeType.JSON);
      } catch (err) {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
      } finally {
          lock.releaseLock();
      }
  }

  // --- ส่วนที่ 3: ระบบบันทึกข้อมูลการผลิต (Production) ---
  if (action === 'SAVE_PRODUCTION' || action === 'SAVE_BATCH_PRODUCTION') {
      const lock = LockService.getScriptLock();
      try {
        lock.waitLock(10000);

        let sheet = ss.getSheetByName("Production_Data") || ss.insertSheet("Production_Data");
        syncHeaders(sheet);
        
        const now = new Date();
        const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
        const getColIndex = (name) => headers.findIndex(h => h.toString().trim().toLowerCase() === name.toLowerCase());
        
        const items = data.items || [data];
        const common = data.common || data;

        items.forEach(item => {
             const newRow = new Array(headers.length).fill("");
             const mapData = (colName, value) => { const idx = getColIndex(colName); if (idx !== -1) newRow[idx] = value; };
             
             const machine = item.machine || common.machine || "-";
             const product = item.productCode || common.productCode || "-";
             const fg = parseInt(item.fgAmount || common.fgAmount) || 0;
             const ngDetails = item.ngDetails || common.ngDetails || [];
             
             mapData("Timestamp", common.timestamp || now.toLocaleString('th-TH'));
             mapData("Date", common.productionDate || Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd"));
             mapData("Machine", machine);
             mapData("Shift", common.shift || "A");
             mapData("Recorder", common.recorder || "-");
             mapData("Product", product);
             mapData("Hour", common.hourSlot || "-");
             mapData("FG", fg);
             
             const totalNgKg = ngDetails.reduce((sum, d) => sum + (parseFloat(d.qty) || 0), 0);
             mapData("NG_Total", totalNgKg);
             mapData("NG_Details_JSON", JSON.stringify(ngDetails));
             mapData("Shift_Type", common.shiftType || "Day");
             mapData("Batch_ID", common.batchId || "-");
             mapData("Job_Order", item.jobOrder || common.jobOrder || "");

             sheet.appendRow(newRow);
        });

        SpreadsheetApp.flush();
        return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Saved"})).setMimeType(ContentService.MimeType.JSON);
      } catch (err) {
        return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
      } finally {
        lock.releaseLock();
      }
  }

  else if (action === 'UNDO_BATCH_PRODUCTION') {
      const lock = LockService.getScriptLock();
      try {
        lock.waitLock(10000);
        let sheet = ss.getSheetByName("Production_Data");
        if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Sheet not found"})).setMimeType(ContentService.MimeType.JSON);

        const rows = sheet.getDataRange().getValues();
        if (rows.length <= 1) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "No data to delete"})).setMimeType(ContentService.MimeType.JSON);

        const headers = rows[0].map(h => h.toString().trim());
        const batchIdCol = headers.indexOf('Batch_ID');

        if (batchIdCol !== -1) {
            let deletedCount = 0;
            for (let i = rows.length - 1; i > 0; i--) {
                if (rows[i][batchIdCol] === data.batchId) {
                    sheet.deleteRow(i + 1); 
                    deletedCount++;
                }
            }
            if (deletedCount > 0) {
                SpreadsheetApp.flush();
                return ContentService.createTextOutput(JSON.stringify({status: "success", message: `Deleted ${deletedCount} rows`})).setMimeType(ContentService.MimeType.JSON);
            } else {
                return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Batch ID not found"})).setMimeType(ContentService.MimeType.JSON);
            }
        } else {
            return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Batch_ID column missing"})).setMimeType(ContentService.MimeType.JSON);
        }
      } catch(err) {
        return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
      } finally {
        lock.releaseLock();
      }
  }

  else if (action === 'SAVE_PLAN') {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = getPlanSheet_(true);
      const cm = planColMap_(sheet);

      const product = String(data.product || "").trim();
      const qty = parseInt(data.qty) || 0;
      if (!data.planDate || !product || qty <= 0) {
        return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณาระบุวันที่ / รุ่นสินค้า / จำนวนให้ครบ"})).setMimeType(ContentService.MimeType.JSON);
      }

      let jobOrder = String(data.jobOrder || "").trim();
      if (jobOrder) {
        if (findPlanRowByJobOrder_(sheet, jobOrder) !== -1) {
          return ContentService.createTextOutput(JSON.stringify({status: "error", message: "เลข Job Order ซ้ำ: " + jobOrder})).setMimeType(ContentService.MimeType.JSON);
        }
      } else {
        jobOrder = generateJobOrderNo_(sheet, data.planDate);
      }

      const now = new Date().toLocaleString('th-TH');
      const newRow = new Array(sheet.getLastColumn()).fill("");
      const put = (name, value) => { const i = cm.idx(name); if (i !== -1) newRow[i] = value; };

      put("Date", data.planDate);
      put("Product", product);
      put("Target_Qty", qty);
      put("Shift", data.shift || "All");
      put("Timestamp", now);
      put("Job_Order", jobOrder);
      put("Status", PLAN_STATUS_OPEN);
      put("Recorder", data.recorder || "");
      put("Updated_At", now);

      sheet.appendRow(newRow);
      SpreadsheetApp.flush();
      return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Plan Saved", jobOrder: jobOrder})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  // แก้ไขแผน / เปลี่ยนสถานะ Job Order (ปิดงาน, ยกเลิก, เปิดใหม่)
  else if (action === 'UPDATE_PLAN') {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = getPlanSheet_(false);
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชีต Plan_Data"})).setMimeType(ContentService.MimeType.JSON);

      const rowIndex = findPlanRowByJobOrder_(sheet, data.jobOrder);
      if (rowIndex === -1) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบ Job Order: " + data.jobOrder})).setMimeType(ContentService.MimeType.JSON);

      const cm = planColMap_(sheet);
      const setCell = (name, value) => {
        const i = cm.idx(name);
        if (i !== -1 && value !== undefined && value !== null) sheet.getRange(rowIndex, i + 1).setValue(value);
      };

      if (data.planDate !== undefined) setCell("Date", data.planDate);
      if (data.product !== undefined) setCell("Product", data.product);
      if (data.qty !== undefined) setCell("Target_Qty", parseInt(data.qty) || 0);
      if (data.shift !== undefined) setCell("Shift", data.shift);
      if (data.status !== undefined) setCell("Status", data.status);
      setCell("Updated_At", new Date().toLocaleString('th-TH'));

      SpreadsheetApp.flush();
      return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Plan Updated"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  // ลบแผนที่ยังไม่มีการผลิตจริง (ถ้ามียอดผลิตแล้วให้ใช้สถานะ Cancelled แทน)
  else if (action === 'DELETE_PLAN') {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const sheet = getPlanSheet_(false);
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชีต Plan_Data"})).setMimeType(ContentService.MimeType.JSON);

      const rowIndex = findPlanRowByJobOrder_(sheet, data.jobOrder);
      if (rowIndex === -1) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบ Job Order: " + data.jobOrder})).setMimeType(ContentService.MimeType.JSON);

      const produced = getProducedByJobOrder_()[String(data.jobOrder).trim()];
      if (produced && produced.fg > 0) {
        return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Job Order นี้มีการบันทึกผลิตแล้ว ไม่สามารถลบได้ (ให้เปลี่ยนสถานะเป็น Cancelled แทน)"})).setMimeType(ContentService.MimeType.JSON);
      }

      sheet.deleteRow(rowIndex);
      SpreadsheetApp.flush();
      return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Plan Deleted"})).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: err.toString()})).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  else if (action === 'SAVE_ASSIGNMENT') {
      let logSheet = ss.getSheetByName("Machine_Assignment_Log");
      if (!logSheet) {
          logSheet = ss.insertSheet("Machine_Assignment_Log");
          logSheet.appendRow(["Timestamp", "Recorder", "Machine", "Product"]);
      }
      
      let configSheet = ss.getSheetByName("Config");
      if (!configSheet) {
          configSheet = ss.insertSheet("Config");
          configSheet.appendRow(["Key", "Value"]);
      }
      
      const configData = configSheet.getDataRange().getValues();
      
      if (data.logs && Array.isArray(data.logs)) {
          data.logs.forEach(log => {
              logSheet.appendRow([data.timestamp, data.recorder, log.machine, log.product]);
              const keyName = "Machine_" + log.machine;
              let found = false;
              for(let i = 1; i < configData.length; i++) {
                 if(configData[i][0] === keyName) {
                    configSheet.getRange(i + 1, 2).setValue(log.product === "Unassigned" ? "" : log.product);
                    found = true; 
                    break;
                 }
              }
              if(!found && log.product !== "Unassigned") {
                 configSheet.appendRow([keyName, log.product]);
                 configData.push([keyName, log.product]); 
              }
          });
          SpreadsheetApp.flush();
      }
      
      return ContentService.createTextOutput(JSON.stringify({status: "success", message: "Assignment Saved"})).setMimeType(ContentService.MimeType.JSON);
  }

  else if (action === 'SAVE_NG_SYMPTOMS' || action === 'SAVE_RECORDERS' || action === 'SAVE_HIDDEN_WIDGETS') {
     let configSheet = ss.getSheetByName("Config");
     if (!configSheet) {
       configSheet = ss.insertSheet("Config");
       configSheet.appendRow(["Key", "Value"]);
     }

     let keyName = "";
     if (action === 'SAVE_NG_SYMPTOMS') keyName = 'MASTER_NG_SYMPTOMS';
     else if (action === 'SAVE_RECORDERS') keyName = 'MASTER_RECORDERS';
     else if (action === 'SAVE_HIDDEN_WIDGETS') keyName = 'MASTER_HIDDEN_WIDGETS';

     const valueStr = JSON.stringify(data.data);

     const configData = configSheet.getDataRange().getValues();
     let found = false;
     for (let i = 1; i < configData.length; i++) {
       if (configData[i][0] === keyName) {
         configSheet.getRange(i + 1, 2).setValue(valueStr);
         found = true;
         break;
       }
     }
     if (!found) {
       configSheet.appendRow([keyName, valueStr]);
     }
     SpreadsheetApp.flush();

     return ContentService.createTextOutput(JSON.stringify({ status: "success", message: "Cloud settings updated" })).setMimeType(ContentService.MimeType.JSON);
  }

  // 🌟 บันทึกผลนับ Stock 🌟
  if (action === "SAVE_STOCK_COUNT") {
    const items = data.items || [];
    if (items.length === 0) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "No items"})).setMimeType(ContentService.MimeType.JSON);

    let scSheet = ss.getSheetByName("Stock_Count");
    if (!scSheet) {
      scSheet = ss.insertSheet("Stock_Count");
      scSheet.appendRow(["Count_ID", "Timestamp", "Source", "Ref_ID", "Product", "Symptom", "Expected_Qty", "Actual_Qty", "Diff", "Status", "Pallet", "Counter", "Remark"]);
    }

    const now = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
    const countId = data.countId || ("SC-" + Utilities.formatDate(new Date(), "GMT+7", "yyMMdd") + "-" + Math.random().toString(36).substring(2, 6).toUpperCase());

    const newRows = items.map(item => [
      countId,
      now,
      item.source || "",
      item.refId || "",
      item.product || "",
      item.symptom || "",
      item.expectedQty || "",
      item.actualQty || "",
      item.diff || "",
      item.status || "",
      item.pallet || "",
      item.counter || "",
      item.remark || ""
    ]);

    if (newRows.length > 0) {
      scSheet.getRange(scSheet.getLastRow() + 1, 1, newRows.length, 13).setValues(newRows);
      SpreadsheetApp.flush();
    }

    return ContentService.createTextOutput(JSON.stringify({status: "success", countId: countId, saved: newRows.length})).setMimeType(ContentService.MimeType.JSON);
  }

  // === 📬 Inbox: รวบรวมงานค้างจากหลาย sheet ส่งให้ frontend แสดงแบบ Email ===
  if (action === "GET_INBOX") {
    const role = data.role || "";
    const todayISO = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
    const result = { maintenance: [], partsCheck: [], partsNearEnd: [], sortingWaitQC: [], pmTasks: [] };
    const pmSetAhead = [];
    const pmUpcoming = [];

    // 1) งานซ่อมค้าง (Maintenance_Data: End_Time ว่าง)
    try {
      const mSheet = ss.getSheetByName("Maintenance_Data");
      if (mSheet && mSheet.getLastRow() > 1) {
        const mRows = mSheet.getDataRange().getValues();
        const mH = mRows[0].map(h => String(h).trim());
        const mi = (n) => mH.indexOf(n);
        for (let i = 1; i < mRows.length; i++) {
          const endTime = String(mRows[i][mi("End_Time")] || "").trim();
          if (endTime && endTime !== "-") continue;
          const dateRaw = mRows[i][mi("Date")];
          let dateStr = "";
          if (dateRaw instanceof Date) dateStr = Utilities.formatDate(dateRaw, "GMT+7", "yyyy-MM-dd");
          else dateStr = String(dateRaw || "").trim().substring(0, 10);
          const daysAgo = dateStr ? daysBetween(dateStr, todayISO) : 0;
          result.maintenance.push({
            jobId: String(mRows[i][mi("Job_ID")] || ""),
            machine: String(mRows[i][mi("Machine")] || ""),
            issueType: String(mRows[i][mi("Issue_Type")] || ""),
            remark: String(mRows[i][mi("Remark")] || ""),
            recorder: String(mRows[i][mi("Recorder")] || ""),
            date: dateStr,
            startTime: (mRows[i][mi("Start_Time")] instanceof Date) ? Utilities.formatDate(mRows[i][mi("Start_Time")], "GMT+7", "HH:mm") : String(mRows[i][mi("Start_Time")] || ""),
            daysAgo: daysAgo
          });
        }
      }
    } catch (e) { console.error("Inbox maint err: " + e); }

    // 2) อะไหล่ถึงรอบเช็ค + ใกล้หมดอายุ (Parts_Installation: Active only)
    try {
      const pSheet = ss.getSheetByName("Parts_Installation");
      if (pSheet && pSheet.getLastRow() > 1) {
        const pRows = pSheet.getDataRange().getValues();
        const pH = pRows[0].map(h => String(h).trim());
        const pi = (n) => pH.indexOf(n);
        const activeRows = [];
        for (let i = 1; i < pRows.length; i++) {
          if (String(pRows[i][pi("Status")] || "").trim() !== "Active") continue;
          activeRows.push(pRows[i]);
        }
        const activeInstallationRows = activeRows.map(function(r) {
          const row = {};
          pH.forEach(function(header, idx) { row[header] = r[idx]; });
          return row;
        });
        const todayISO = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
        const shotStates = calcInstallationShotStates(ss, activeInstallationRows, todayISO);
        activeInstallationRows.forEach(r => {
          const installId = String(r.Install_ID || "").trim();
          const state = shotStates[installId] || {};
          const mac = String(r.Machine || "").trim();
          const installShot = parseInt(r.Install_Shot) || 0;
          const carried = parseInt(r.Carried_Shots) || 0;
          const lifeShots = parseInt(r.Life_Shots) || 0;
          const actualShots = state.totalUsedShots !== undefined
            ? state.totalUsedShots
            : carried + Math.max(0, (state.totalMachineShots || 0) - installShot);
          const nextCheck = parseInt(r.Next_Check_Shot) || 0;
          const checkCount = parseInt(r.Check_Count) || 0;
          const effectiveLife = lifeShots > 0 ? lifeShots * (checkCount + 1) : 0;
          const pct = effectiveLife > 0 ? (actualShots / effectiveLife) * 100 : 0;
          // เข้าคิว "รอตรวจเช็ค" เมื่อ Shot หลังตรวจล่าสุดถึงรอบที่ตั้งไว้ — มาก่อนเสมอ แม้เกินอายุแล้ว
          // (ตรวจผ่าน = ต่ออายุอีก 1 รอบ จึงต้องให้ช่างได้เห็นในคิวตรวจ ไม่ใช่ซ่อนไว้ในคิวใกล้หมดอายุ)
          // อะไหล่ที่เกินอายุแต่ยังไม่ถึงรอบตรวจ → คิวใกล้หมดอายุ (ควรเปลี่ยน)
          const dueByCheckShot = !!state.needsCheck;
          const dueByLifeOverage = lifeShots > 0 && pct >= 100;
          const item = {
            installId: installId,
            machine: mac,
            partId: String(r.Part_ID || ""),
            partName: String(r.Part_Name || ""),
            actualShots: actualShots,
            shotsSinceLastCheck: state.shotsSinceLastCheck !== undefined ? state.shotsSinceLastCheck : actualShots,
            lifeShots: lifeShots,
            effectiveLife: effectiveLife,
            pct: Math.round(pct * 10) / 10,
            nextCheckShot: nextCheck,
            checkThresholdShots: state.checkThresholdShots !== undefined ? state.checkThresholdShots : nextCheck,
            checkIntervalShots: state.checkIntervalShots || 0,
            lastCheckDate: state.lastCheckDate || "",
            checkCount: checkCount,
            checkReason: dueByCheckShot ? "due_shot" : (dueByLifeOverage ? "overdue_life" : ""),
            overLife: dueByLifeOverage
          };
          if (dueByCheckShot) {
            result.partsCheck.push(item);
          } else if (dueByLifeOverage) {
            result.partsNearEnd.push(item);
          } else if (lifeShots > 0 && pct >= 90) {
            result.partsNearEnd.push(item);
          }
        });
      }
    } catch (e) { console.error("Inbox parts err: " + e); }

    // 3) งาน Sort รอ QC (Sorting_Data: status = "Wait QC")
    if (role === "QC" || role === "Admin") {
      try {
        const sSheet = ss.getSheetByName("Sorting_Data");
        if (sSheet && sSheet.getLastRow() > 1) {
          const sRows = sSheet.getDataRange().getValues();
          const sH = sRows[0].map(h => String(h).trim());
          const si = (n) => sH.indexOf(n);
          for (let i = 1; i < sRows.length; i++) {
            if (String(sRows[i][si("Status")] || "").trim() !== "Wait QC") continue;
            let product = String(sRows[i][si("Product")] || "").trim();
            if (product.includes(" : ")) product = product.split(" : ").slice(1).join(" : ").trim();
            result.sortingWaitQC.push({
              jobId: String(sRows[i][si("Job_ID")] || ""),
              product: product,
              symptom: String(sRows[i][si("Symptom")] || ""),
              qty: String(sRows[i][si("Qty")] || ""),
              sorter: String(sRows[i][si("Sorter")] || ""),
              fgQty: String(sRows[i][si("FG_Qty")] || ""),
              ngQty: String(sRows[i][si("NG_Qty")] || "")
            });
          }
        }
      } catch (e) { console.error("Inbox sort err: " + e); }
    }

    // 4) แผน PM ที่ถึงกำหนด (Maintenance_Plan: Active + Next_Due_Date <= today, ให้ทุก role เห็นยกเว้น Viewer)
    if (role !== "Viewer") try {
      const pmSheet = ss.getSheetByName("Maintenance_Plan");
      if (pmSheet && pmSheet.getLastRow() > 1) {
        const pmRows = ensurePmPlanShifts(pmSheet);
        const pmH = pmRows[0].map(h => String(h).trim());
        const pi = (n) => pmH.indexOf(n);
        for (let i = 1; i < pmRows.length; i++) {
          const status = String(pmRows[i][pi("Status")] || "").trim();
          if (status !== "Active") continue;
          const assignedTo = String(pmRows[i][pi("Assigned_To")] || "").trim();
          const dueDateRaw = pmRows[i][pi("Next_Due_Date")];
          let dueDate = "";
          if (dueDateRaw instanceof Date) dueDate = Utilities.formatDate(dueDateRaw, "GMT+7", "yyyy-MM-dd");
          else dueDate = String(dueDateRaw || "").trim().substring(0, 10);
          if (dueDate && dueDate > todayISO) {
            // แผนที่ยังไม่ถึงกำหนด → ส่งไปแสดงเป็น "แผนล่วงหน้า" (จาง ๆ ยังกดทำไม่ได้) + ป้าย "ทำแล้ว" ในการ์ดชุดงาน
            const gName = pi("Group_Name") > -1 ? String(pmRows[i][pi("Group_Name")] || "").trim() : "";
            const up = {
              planId: String(pmRows[i][pi("Plan_ID")] || ""),
              machine: String(pmRows[i][pi("Machine")] || ""),
              planType: String(pmRows[i][pi("Plan_Type")] || ""),
              taskName: String(pmRows[i][pi("Task_Name")] || ""),
              frequency: String(pmRows[i][pi("Frequency")] || ""),
              intervalValue: parseInt(pmRows[i][pi("Interval_Value")]) || 0,
              groupName: gName,
              dueDate: dueDate,
              daysUntil: daysBetween(todayISO, dueDate),
              assignedShift: normalizePmShift(pmRows[i][pi("Assigned_Shift")]),
              lastDoneDate: pi("Last_Done_Date") > -1 ? pmDateStr(pmRows[i][pi("Last_Done_Date")]) : ""
            };
            pmUpcoming.push(up);
            if (gName) pmSetAhead.push(up);
            continue;
          }
          if (!dueDate) continue;
          const daysOverdue = dueDate ? daysBetween(dueDate, todayISO) : 0;
          const refPhotoRaw = pi("Reference_Photo_URL") > -1 ? String(pmRows[i][pi("Reference_Photo_URL")] || "") : "";
          const refPhotos = splitPhotoUrls(refPhotoRaw);
          result.pmTasks.push({
            planId: String(pmRows[i][pi("Plan_ID")] || ""),
            machine: String(pmRows[i][pi("Machine")] || ""),
            planType: String(pmRows[i][pi("Plan_Type")] || ""),
            taskName: String(pmRows[i][pi("Task_Name")] || ""),
            frequency: String(pmRows[i][pi("Frequency")] || ""),
            intervalValue: parseInt(pmRows[i][pi("Interval_Value")]) || 0,
            assignedTo: assignedTo,
            assignedShift: normalizePmShift(pmRows[i][pi("Assigned_Shift")]),
            groupName: pi("Group_Name") > -1 ? String(pmRows[i][pi("Group_Name")] || "").trim() : "",
            dueDate: dueDate,
            daysOverdue: daysOverdue,
            note: String(pmRows[i][pi("Note")] || ""),
            instruction: pi("Instruction") > -1 ? String(pmRows[i][pi("Instruction")] || "") : "",
            photoUrl: refPhotos[0] || "",
            photoUrls: refPhotos
          });
        }
      }
    } catch (e) { console.error("Inbox PM err: " + e); }

    const counts = {
      maintenance: result.maintenance.length,
      partsCheck: result.partsCheck.length,
      partsNearEnd: result.partsNearEnd.length,
      sortingWaitQC: result.sortingWaitQC.length,
      pmTasks: result.pmTasks.length,
      total: result.maintenance.length + result.partsCheck.length + result.partsNearEnd.length + result.sortingWaitQC.length + result.pmTasks.length
    };
    return ContentService.createTextOutput(JSON.stringify({ status: "success", categories: result, counts: counts, pmSetAhead: pmSetAhead, pmUpcoming: pmUpcoming })).setMimeType(ContentService.MimeType.JSON);
  }

  // === COMPLETE_PM_TASK — ช่างกดทำเสร็จ + แนบรูป ===
  if (action === "COMPLETE_PM_TASK") {
    // planIds = หลายหัวข้อของเครื่องเดียวกันในชุดงาน (กดทำเสร็จครั้งเดียว แนบรูปชุดเดียว) · planId = แบบเดิม 1 หัวข้อ
    const planIds = (Array.isArray(data.planIds) && data.planIds.length ? data.planIds : [data.planId]).map(x => String(x || "").trim()).filter(Boolean);
    const note = data.note || "";
    const now = new Date();
    const doneDate = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
    const doneBy = data.username || "Unknown";
    if (!planIds.length) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่ระบุแผน"})).setMimeType(ContentService.MimeType.JSON);

    const pmSheet = ss.getSheetByName("Maintenance_Plan");
    if (!pmSheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชีท Maintenance_Plan"})).setMimeType(ContentService.MimeType.JSON);
    const pmRows = ensurePmPlanShifts(pmSheet);
    const pmH = pmRows[0].map(h => String(h).trim());
    const pi = (n) => pmH.indexOf(n);
    const rowOf = {};
    for (let i = 1; i < pmRows.length; i++) rowOf[String(pmRows[i][pi("Plan_ID")] || "").trim()] = i + 1;
    const missing = planIds.filter(id => !rowOf[id]);
    if (missing.length) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบแผน " + missing.join(", ")})).setMimeType(ContentService.MimeType.JSON);

    let photoUrl = "";
    if (data.imageBase64) {
      photoUrl = saveImageToDrive(data.imageBase64, "PM_" + planIds[0] + "_" + Utilities.formatDate(now, "GMT+7", "yyyyMMdd_HHmmss") + ".jpg");
    }

    let logSheet = ss.getSheetByName("Maintenance_Log");
    if (!logSheet) {
      logSheet = ss.insertSheet("Maintenance_Log");
      logSheet.appendRow(["Log_ID", "Plan_ID", "Machine", "Task_Name", "Due_Date", "Done_Date", "Done_By", "Status", "Approved_By", "Approved_Date", "Photo_URLs", "Note", "Days_Diff", "Done_Shift", "Assigned_Shift"]);
    }
    ensureColumns(logSheet, ["Done_Shift", "Assigned_Shift"]);
    const logH = logSheet.getRange(1, 1, 1, logSheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const lastDoneCol = pi("Last_Done_Date") + 1;
    const nextDueCol = pi("Next_Due_Date") + 1;
    const shiftCol = pi("Assigned_Shift") + 1;

    const done = [];
    planIds.forEach((planId, k) => {
      const planRow = rowOf[planId];
      const r = pmRows[planRow - 1];
      const machine = String(r[pi("Machine")] || "");
      const taskName = String(r[pi("Task_Name")] || "");
      const assignedShift = normalizePmShift(r[pi("Assigned_Shift")]);
      const dueDate = pmDateStr(r[pi("Next_Due_Date")]);
      // กะที่ทำจริง (หน้าเว็บเวอร์ชันเก่าไม่ส่งมา → ถือว่ากะเจ้าของรอบเป็นคนทำ)
      const doneShift = normalizePmShift(data.shift) || assignedShift;
      const logId = "PML-" + Utilities.formatDate(now, "GMT+7", "yyMMddHHmmss") + "-" + k + Math.random().toString(36).substring(2, 6).toUpperCase();
      const logRow = new Array(logH.length).fill("");
      const setLog = (name, val) => { const c = logH.indexOf(name); if (c > -1) logRow[c] = val; };
      setLog("Log_ID", logId);
      setLog("Plan_ID", planId);
      setLog("Machine", machine);
      setLog("Task_Name", taskName);
      setLog("Due_Date", dueDate);
      setLog("Done_Date", doneDate);
      setLog("Done_By", doneBy);
      setLog("Status", "Approved");
      setLog("Approved_By", doneBy);
      setLog("Approved_Date", doneDate);
      setLog("Photo_URLs", photoUrl);
      setLog("Note", note);
      setLog("Days_Diff", dueDate ? daysBetween(dueDate, doneDate) : 0);
      setLog("Done_Shift", doneShift);
      setLog("Assigned_Shift", assignedShift);
      logSheet.appendRow(logRow);

      // รอบถัดไปของเครื่องนี้ — ตารางรอบคงที่ (วันครบกำหนดรอบนี้ + ความถี่) และเป็นของอีกกะทันที
      // (ไม่ต้องรอเครื่องอื่น — เครื่องที่ไม่ทำจะถูกบันทึก "ขาดรอบ" เมื่อถึงรอบถัดไป)
      const nextDueStr = pmNextDueAfter(dueDate || doneDate, String(r[pi("Frequency")] || ""), r[pi("Interval_Value")], doneDate);
      const owner = assignedShift || doneShift;
      const nextShift = owner ? nextPmShift(owner) : "";
      if (lastDoneCol > 0) pmSheet.getRange(planRow, lastDoneCol).setValue(doneDate);
      if (nextDueCol > 0) pmSheet.getRange(planRow, nextDueCol).setValue(nextDueStr);
      if (shiftCol > 0 && nextShift) pmSheet.getRange(planRow, shiftCol).setValue(nextShift);
      done.push({ planId: planId, logId: logId, machine: machine, taskName: taskName, dueDate: dueDate, key: pmPlanKey(r, pi), nextDue: nextDueStr, nextShift: nextShift, doneShift: doneShift });
    });

    // เครื่องอื่นในหัวข้อ/ชุดเดียวกันที่ยังค้างรอบนี้ (ไว้แจ้งให้ทราบ)
    const doneIds = {};
    planIds.forEach(id => { doneIds[id] = true; });
    const pendingMachines = {};
    for (let i = 1; i < pmRows.length; i++) {
      if (doneIds[String(pmRows[i][pi("Plan_ID")] || "").trim()] || String(pmRows[i][pi("Status")] || "").trim() !== "Active") continue;
      const key = pmPlanKey(pmRows[i], pi);
      const due = pmDateStr(pmRows[i][pi("Next_Due_Date")]);
      if (done.some(d => d.key === key && d.dueDate === due)) pendingMachines[String(pmRows[i][pi("Machine")] || "")] = true;
    }
    const remaining = Object.keys(pendingMachines).length;
    SpreadsheetApp.flush();

    const first = done[0];
    logUserAction(doneBy, data.role || "Production", "COMPLETE_PM_TASK", "แผน " + planIds.join(", ") + " เครื่อง " + first.machine);
    const msg = "บันทึกเสร็จเรียบร้อย" + (done.length > 1 ? " (" + done.length + " หัวข้อ)" : "")
      + "\nรอบถัดไปของเครื่องนี้ " + first.nextDue + (first.nextShift ? " เป็นของ กะ " + first.nextShift : "")
      + (remaining ? "\nรอบนี้ยังค้างอีก " + remaining + " เครื่อง (ถ้าไม่ทำก่อนถึงรอบถัดไป จะบันทึกขาดรอบ)" : "\nรอบนี้ทำครบทุกเครื่องแล้ว 🎉");
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: msg, logId: first.logId, logIds: done.map(d => d.logId), doneShift: first.doneShift, nextShift: first.nextShift, cycleComplete: remaining === 0, remaining: remaining})).setMimeType(ContentService.MimeType.JSON);
  }

  // === APPROVE_PM_TASK — หัวหน้าอนุมัติ ===
  if (action === "APPROVE_PM_TASK") {
    const logId = data.logId;
    const approved = data.approved !== false;
    const approver = data.username || "Unknown";
    const now = new Date();
    const approveDate = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");

    const logSheet = ss.getSheetByName("Maintenance_Log");
    if (!logSheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชีท Maintenance_Log"})).setMimeType(ContentService.MimeType.JSON);
    const logRows = logSheet.getDataRange().getValues();
    const lH = logRows[0].map(h => String(h).trim());
    const li = (n) => lH.indexOf(n);
    let logRow = -1, planId = "";
    for (let i = 1; i < logRows.length; i++) {
      if (String(logRows[i][li("Log_ID")] || "").trim() === logId) {
        logRow = i + 1;
        planId = String(logRows[i][li("Plan_ID")] || "");
        break;
      }
    }
    if (logRow === -1) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบ Log " + logId})).setMimeType(ContentService.MimeType.JSON);

    const statusCol = li("Status") + 1;
    const approverCol = li("Approved_By") + 1;
    const appDateCol = li("Approved_Date") + 1;
    logSheet.getRange(logRow, statusCol).setValue(approved ? "Approved" : "Rejected");
    if (approverCol > 0) logSheet.getRange(logRow, approverCol).setValue(approver);
    if (appDateCol > 0) logSheet.getRange(logRow, appDateCol).setValue(approveDate);

    // อัพเดต Next_Due_Date ใน Maintenance_Plan (เฉพาะ Approved)
    if (approved && planId) {
      const pmSheet = ss.getSheetByName("Maintenance_Plan");
      if (pmSheet) {
        const pmRows = pmSheet.getDataRange().getValues();
        const pmH = pmRows[0].map(h => String(h).trim());
        const pi = (n) => pmH.indexOf(n);
        for (let i = 1; i < pmRows.length; i++) {
          if (String(pmRows[i][pi("Plan_ID")] || "").trim() === planId) {
            const freq = String(pmRows[i][pi("Frequency")] || "").trim().toLowerCase();
            const interval = parseInt(pmRows[i][pi("Interval_Value")]) || 30;
            const lastDoneCol = pi("Last_Done_Date") + 1;
            const nextDueCol = pi("Next_Due_Date") + 1;
            if (lastDoneCol > 0) pmSheet.getRange(i + 1, lastDoneCol).setValue(approveDate);
            if (nextDueCol > 0) {
              let nextDate = new Date(approveDate + "T00:00:00+07:00");
              if (freq === "daily") nextDate.setDate(nextDate.getDate() + 1);
              else if (freq === "weekly") nextDate.setDate(nextDate.getDate() + 7);
              else if (freq === "monthly") nextDate.setMonth(nextDate.getMonth() + 1);
              else if (freq === "quarterly") nextDate.setMonth(nextDate.getMonth() + 3);
              else if (freq === "yearly") nextDate.setFullYear(nextDate.getFullYear() + 1);
              else nextDate.setDate(nextDate.getDate() + interval);
              pmSheet.getRange(i + 1, nextDueCol).setValue(Utilities.formatDate(nextDate, "GMT+7", "yyyy-MM-dd"));
            }
            break;
          }
        }
      }
    }

    SpreadsheetApp.flush();
    logUserAction(approver, data.role || "Admin", "APPROVE_PM_TASK", (approved ? "อนุมัติ" : "ปฏิเสธ") + " Log " + logId);
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: approved ? "อนุมัติแล้ว" : "ปฏิเสธแล้ว"})).setMimeType(ContentService.MimeType.JSON);
  }

  // === SET_PM_GROUP — รวมหลายหัวข้อ PM เป็น "ชุดงาน" เดียว (ถึงกำหนดวันเดียวกัน + กะเดียวกัน) หรือยกเลิกชุด ===
  //  data: topics = ["<ชื่องาน>|<ความถี่>" หรือ "set:<ชื่อชุด>"], groupName ("" = ยกเลิกชุด), mainTopic, frequency, intervalValue
  //  หัวข้ออื่นเข้ารอบปัจจุบันของหัวข้อหลัก: เครื่องที่ค้างรอบเดิม (ถึงกำหนดแล้ว) → บันทึก "ขาดรอบ" ในชื่อกะเดิม
  if (action === "SET_PM_GROUP") {
    const pmSheet = ss.getSheetByName("Maintenance_Plan");
    if (!pmSheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชีท Maintenance_Plan"})).setMimeType(ContentService.MimeType.JSON);
    const topics = (Array.isArray(data.topics) ? data.topics : []).map(t => String(t || "").trim().toLowerCase()).filter(Boolean);
    const groupName = String(data.groupName || "").trim();
    const mainTopic = String(data.mainTopic || "").trim().toLowerCase();
    const frequency = String(data.frequency || "").trim();
    const intervalValue = parseInt(data.intervalValue) || 0;
    if (!topics.length) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณาเลือกหัวข้อ PM"})).setMimeType(ContentService.MimeType.JSON);
    // 1 หัวข้อได้ถ้าเป็นชุดเดิม (จัดรอบของชุดใหม่ / เปลี่ยนชื่อ / เปลี่ยนความถี่)
    const minTopics = topics.length === 1 && topics[0].indexOf("set:") === 0 ? 1 : 2;
    if (groupName && (topics.length < minTopics || !mainTopic || topics.indexOf(mainTopic) === -1 || !frequency)) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณาเลือกอย่างน้อย 2 หัวข้อ (หรือชุดเดิม 1 ชุด) เลือกหัวข้อหลัก และความถี่"})).setMimeType(ContentService.MimeType.JSON);
    }
    const rows = ensurePmPlanShifts(pmSheet);
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const h = rows[0].map(x => String(x).trim());
      const ix = (n) => h.indexOf(n);
      const topicOf = (r) => pmPlanKey(r, ix);
      const idxs = [];
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][ix("Status")] || "").trim() !== "Active") continue;
        if (topics.indexOf(topicOf(rows[i])) > -1) idxs.push(i);
      }
      if (!idxs.length) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบแผนของหัวข้อที่เลือก"})).setMimeType(ContentService.MimeType.JSON);
      const setCell = (i, name, v) => { const c = ix(name); if (c > -1) pmSheet.getRange(i + 1, c + 1).setValue(v); };

      if (!groupName) {
        idxs.forEach(i => setCell(i, "Group_Name", ""));
        SpreadsheetApp.flush();
        logUserAction(data.username || "Unknown", data.role || "", "SET_PM_GROUP", "ยกเลิกชุดงาน: " + topics.join(", "));
        return ContentService.createTextOutput(JSON.stringify({status: "success", message: "ยกเลิกชุดงานแล้ว " + idxs.length + " แผน"})).setMimeType(ContentService.MimeType.JSON);
      }

      // รอบปัจจุบันของหัวข้อหลัก = วันครบกำหนดที่เก่าสุด + กะของรอบนั้น
      const todayStr = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
      let anchorDue = "", votes = [];
      idxs.filter(i => topicOf(rows[i]) === mainTopic).forEach(i => {
        const d = pmDateStr(rows[i][ix("Next_Due_Date")]);
        if (!d) return;
        if (!anchorDue || d < anchorDue) { anchorDue = d; votes = []; }
        if (d === anchorDue) votes.push(normalizePmShift(rows[i][ix("Assigned_Shift")]));
      });
      if (!anchorDue) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "หัวข้อหลักยังไม่มีวันครบกำหนด"})).setMimeType(ContentService.MimeType.JSON);
      const anchorShift = pmMajorityShift(votes.filter(Boolean)) || "A";
      const nextRound = pmAddFrequency(anchorDue, frequency, intervalValue);

      // เครื่องที่ "ทำรอบปัจจุบันของชุดไปแล้ว" = ทำตั้งแต่วันเริ่มรอบของชุด (Last_Done_Date >= anchorDue) → ไปรอบถัดไป
      // ทำก่อนหน้านั้น (ตามตารางเดิมของหัวข้อ) ไม่นับเป็นรอบของชุด → เข้ารอบปัจจุบันของชุดพร้อมกันทั้งหมด (กะสลับต่อเนื่อง ไม่ต่อกัน 2 รอบ)
      const lastDoneIx = ix("Last_Done_Date");
      const missed = [];
      idxs.forEach(i => {
        const d = pmDateStr(rows[i][ix("Next_Due_Date")]);
        const sh = normalizePmShift(rows[i][ix("Assigned_Shift")]);
        const lastDone = lastDoneIx > -1 ? pmDateStr(rows[i][lastDoneIx]) : "";
        let due = anchorDue, shift = anchorShift;
        if (lastDone && lastDone >= anchorDue) { due = nextRound; shift = nextPmShift(anchorShift); } // ทำรอบปัจจุบันของชุดไปแล้ว → รอบถัดไป
        else if (d && d <= todayStr && sh && sh !== anchorShift) missed.push({ i: i, due: d, shift: sh }); // ค้างรอบของอีกกะ → กะเดิมขาดรอบ แล้วเข้ารอบของชุด
        setCell(i, "Group_Name", groupName);
        setCell(i, "Frequency", frequency);
        setCell(i, "Interval_Value", intervalValue || "");
        setCell(i, "Next_Due_Date", due);
        setCell(i, "Assigned_Shift", shift);
      });

      if (missed.length) {
        let logSheet = ss.getSheetByName("Maintenance_Log");
        if (!logSheet) {
          logSheet = ss.insertSheet("Maintenance_Log");
          logSheet.appendRow(["Log_ID", "Plan_ID", "Machine", "Task_Name", "Due_Date", "Done_Date", "Done_By", "Status", "Approved_By", "Approved_Date", "Photo_URLs", "Note", "Days_Diff", "Done_Shift", "Assigned_Shift"]);
        }
        ensureColumns(logSheet, ["Done_Shift", "Assigned_Shift", "Closed_Date"]);
        const lH = logSheet.getRange(1, 1, 1, logSheet.getLastColumn()).getValues()[0].map(x => String(x).trim());
        const stamp = Utilities.formatDate(new Date(), "GMT+7", "yyMMddHHmmss");
        const out = missed.map((m, k) => {
          const row = new Array(lH.length).fill("");
          const set = (n, v) => { const c = lH.indexOf(n); if (c > -1) row[c] = v; };
          set("Log_ID", "PMX-" + stamp + "-G" + k + "-" + Math.random().toString(36).substring(2, 5).toUpperCase());
          set("Plan_ID", String(rows[m.i][ix("Plan_ID")] || ""));
          set("Machine", String(rows[m.i][ix("Machine")] || ""));
          set("Task_Name", String(rows[m.i][ix("Task_Name")] || ""));
          set("Due_Date", m.due);
          set("Status", "Missed");
          set("Note", "ขาดรอบ — รวมเข้าชุดงาน \"" + groupName + "\" รอบ " + anchorDue + " (กะ " + anchorShift + ")");
          set("Days_Diff", daysBetween(m.due, anchorDue));
          set("Assigned_Shift", m.shift);
          set("Closed_Date", anchorDue);
          return row;
        });
        logSheet.getRange(logSheet.getLastRow() + 1, 1, out.length, lH.length).setValues(out);
      }
      SpreadsheetApp.flush();
      logUserAction(data.username || "Unknown", data.role || "", "SET_PM_GROUP", "ชุดงาน \"" + groupName + "\": " + topics.join(", ") + " · รอบ " + anchorDue + " กะ " + anchorShift);
      return ContentService.createTextOutput(JSON.stringify({status: "success",
        message: "รวมเป็นชุดงาน \"" + groupName + "\" แล้ว " + idxs.length + " แผน\nรอบปัจจุบัน " + anchorDue + " · กะ " + anchorShift + (missed.length ? "\nบันทึกขาดรอบ " + missed.length + " เครื่อง (ค้างจากรอบเดิม)" : "")
      })).setMimeType(ContentService.MimeType.JSON);
    } finally {
      lock.releaseLock();
    }
  }

  // === ADD_PM_PLAN — เพิ่มแผนซ่อมบำรุงใหม่จากหน้า Gantt Chart (เลือกได้หลายเครื่อง) ===
  if (action === "ADD_PM_PLAN") {
    let machines = Array.isArray(data.machines) ? data.machines : (data.machine ? [data.machine] : []);
    machines = machines.map(m => String(m || "").trim()).filter(Boolean);
    const taskName = String(data.taskName || "").trim();
    const nextDueDate = String(data.nextDueDate || "").trim();
    if (machines.length === 0 || !taskName || !nextDueDate) {
      return ContentService.createTextOutput(JSON.stringify({status: "error", message: "กรุณาเลือกเครื่องจักรอย่างน้อย 1 เครื่อง และกรอกชื่องานกับวันที่ครบกำหนดให้ครบ"})).setMimeType(ContentService.MimeType.JSON);
    }

    let pmSheet = ss.getSheetByName("Maintenance_Plan");
    if (!pmSheet) {
      pmSheet = ss.insertSheet("Maintenance_Plan");
      pmSheet.appendRow(["Plan_ID", "Machine", "Plan_Type", "Task_Name", "Frequency", "Interval_Value", "Assigned_To", "Note", "Instruction", "Reference_Photo_URL", "Status", "Next_Due_Date", "Last_Done_Date"]);
    }

    // เพิ่มคอลัมน์ที่ยังไม่มีในชีทเดิมโดยอัตโนมัติ (สำหรับชีทที่สร้างไว้ก่อนหน้านี้)
    let pmH = pmSheet.getRange(1, 1, 1, pmSheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    ["Instruction", "Reference_Photo_URL", "Assigned_Shift", "Group_Name"].forEach(col => {
      if (pmH.indexOf(col) === -1) {
        pmSheet.getRange(1, pmH.length + 1).setValue(col);
        pmH.push(col);
      }
    });

    // รับได้ทั้งหลายรูป (imagesBase64) และรูปเดียวแบบเดิม (imageBase64)
    let images = Array.isArray(data.imagesBase64) ? data.imagesBase64 : (data.imageBase64 ? [data.imageBase64] : []);
    images = images.filter(function(img) { return !!img; }).slice(0, 5);
    const stamp = Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd_HHmmss");
    const photoUrls = [];
    images.forEach(function(img, i) {
      const url = saveImageToDrive(img, "PMPLAN_" + stamp + "_" + (i + 1) + ".jpg");
      if (url) photoUrls.push(url);
    });
    const photoUrl = photoUrls.join(",");

    const planType = String(data.planType || "PM").trim();
    let frequency = String(data.frequency || "Monthly").trim();
    let intervalValue = parseInt(data.intervalValue) || 0;
    const groupName = String(data.groupName || "").trim();
    let nextDue = nextDueDate;
    let setShift = "";
    // เข้าชุดงานที่มีอยู่แล้ว → ใช้ความถี่ + รอบปัจจุบัน + กะ ของชุดนั้น (จะได้ถึงกำหนดพร้อมกัน)
    if (groupName && pmSheet.getLastRow() > 1) {
      const ex = ensurePmPlanShifts(pmSheet);
      const eh = ex[0].map(x => String(x).trim());
      const ei = (n) => eh.indexOf(n);
      const want = "set:" + groupName.toLowerCase();
      let curDue = "";
      for (let i = 1; i < ex.length; i++) {
        if (String(ex[i][ei("Status")] || "").trim() !== "Active" || pmPlanKey(ex[i], ei) !== want) continue;
        const d = pmDateStr(ex[i][ei("Next_Due_Date")]);
        if (d && (!curDue || d < curDue)) {
          curDue = d;
          setShift = normalizePmShift(ex[i][ei("Assigned_Shift")]);
          frequency = String(ex[i][ei("Frequency")] || frequency);
          intervalValue = parseInt(ex[i][ei("Interval_Value")]) || intervalValue;
        }
      }
      if (curDue) nextDue = curDue;
    }
    const assignedTo = String(data.assignedTo || "").trim();
    const note = String(data.note || "").trim();
    const instruction = String(data.instruction || "").trim();
    // งานชื่อเดียวกัน (ทุกเครื่อง) อยู่กะเดียวกัน: ถ้ามีกลุ่มเดิมอยู่แล้วใช้กะของกลุ่มนั้น
    // ถ้าเป็นงานใหม่ใช้กะที่เลือก — ไม่เลือกให้ระบบกระจายระหว่างงานต่าง ๆ ให้สมดุลภายหลัง
    let startShift = setShift || normalizePmShift(data.startShift);
    if (!setShift && pmSheet.getLastRow() > 1) {
      const existing = ensurePmPlanShifts(pmSheet);
      const eh = existing[0].map(x => String(x).trim());
      const gk = groupName ? "set:" + groupName.toLowerCase() : pmGroupKey(taskName, frequency);
      for (let i = 1; i < existing.length; i++) {
        if (String(existing[i][eh.indexOf("Status")] || "").trim() !== "Active") continue;
        if (pmPlanKey(existing[i], (n) => eh.indexOf(n)) === gk) {
          startShift = normalizePmShift(existing[i][eh.indexOf("Assigned_Shift")]) || startShift;
          break;
        }
      }
    }

    const planIds = machines.map((machine, idx) => {
      const now = new Date();
      const planId = "PMPLAN-" + Utilities.formatDate(now, "GMT+7", "yyMMddHHmmss") + "-" + Math.random().toString(36).substring(2, 6).toUpperCase() + "-" + idx;
      const row = new Array(pmH.length).fill("");
      const setCol = (name, val) => { const colIdx = pmH.indexOf(name); if (colIdx > -1) row[colIdx] = val; };
      setCol("Plan_ID", planId);
      setCol("Machine", machine);
      setCol("Plan_Type", planType);
      setCol("Task_Name", taskName);
      setCol("Frequency", frequency);
      setCol("Interval_Value", intervalValue);
      setCol("Assigned_To", assignedTo);
      setCol("Note", note);
      setCol("Instruction", instruction);
      setCol("Reference_Photo_URL", photoUrl);
      setCol("Status", "Active");
      setCol("Next_Due_Date", nextDue);
      setCol("Assigned_Shift", startShift);
      setCol("Group_Name", groupName);
      pmSheet.appendRow(row);
      return planId;
    });
    SpreadsheetApp.flush();
    if (!startShift) ensurePmPlanShifts(pmSheet);

    logUserAction(data.username || "Unknown", data.role || "", "ADD_PM_PLAN", "เพิ่มแผน PM: " + taskName + " (" + machines.join(", ") + ")");
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: "เพิ่มแผน PM สำเร็จ " + planIds.length + " เครื่อง", planIds: planIds, photoUrls: photoUrls})).setMimeType(ContentService.MimeType.JSON);
  }

  // === DELETE_PM_PLAN — ลบแผนซ่อมบำรุงจากหน้า Gantt Chart ===
  if (action === "DELETE_PM_PLAN") {
    const planId = String(data.planId || "").trim();
    if (!planId) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบรหัสแผนที่ต้องการลบ"})).setMimeType(ContentService.MimeType.JSON);

    const pmSheet = ss.getSheetByName("Maintenance_Plan");
    if (!pmSheet) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบชีท Maintenance_Plan"})).setMimeType(ContentService.MimeType.JSON);

    const pmRows = pmSheet.getDataRange().getValues();
    const pmH = pmRows[0].map(h => String(h).trim());
    const pi = (n) => pmH.indexOf(n);
    let rowToDelete = -1, machine = "", taskName = "";
    for (let i = 1; i < pmRows.length; i++) {
      if (String(pmRows[i][pi("Plan_ID")] || "").trim() === planId) {
        rowToDelete = i + 1;
        machine = String(pmRows[i][pi("Machine")] || "");
        taskName = String(pmRows[i][pi("Task_Name")] || "");
        break;
      }
    }
    if (rowToDelete === -1) return ContentService.createTextOutput(JSON.stringify({status: "error", message: "ไม่พบแผน " + planId})).setMimeType(ContentService.MimeType.JSON);

    pmSheet.deleteRow(rowToDelete);
    SpreadsheetApp.flush();

    logUserAction(data.username || "Unknown", data.role || "", "DELETE_PM_PLAN", "ลบแผน PM: " + taskName + " (" + machine + ")");
    return ContentService.createTextOutput(JSON.stringify({status: "success", message: "ลบแผน PM สำเร็จ"})).setMimeType(ContentService.MimeType.JSON);
  }

  // === GET_PM_SUMMARY — ข้อมูลสำหรับ Gantt Chart ===
  if (action === "GET_PM_SUMMARY") {
    const plans = [];
    const logs = [];
    try {
      const pmSheet = ss.getSheetByName("Maintenance_Plan");
      if (pmSheet && pmSheet.getLastRow() > 1) {
        const pmRows = ensurePmPlanShifts(pmSheet);
        const pmH = pmRows[0].map(h => String(h).trim());
        const pi = (n) => pmH.indexOf(n);
        for (let i = 1; i < pmRows.length; i++) {
          if (String(pmRows[i][pi("Status")] || "").trim() !== "Active") continue;
          const dd = pmRows[i][pi("Next_Due_Date")];
          const ld = pmRows[i][pi("Last_Done_Date")];
          plans.push({
            planId: String(pmRows[i][pi("Plan_ID")] || ""),
            machine: String(pmRows[i][pi("Machine")] || ""),
            planType: String(pmRows[i][pi("Plan_Type")] || ""),
            taskName: String(pmRows[i][pi("Task_Name")] || ""),
            frequency: String(pmRows[i][pi("Frequency")] || ""),
            intervalValue: parseInt(pmRows[i][pi("Interval_Value")]) || 0,
            assignedTo: String(pmRows[i][pi("Assigned_To")] || ""),
            assignedShift: normalizePmShift(pmRows[i][pi("Assigned_Shift")]),
            groupName: pi("Group_Name") > -1 ? String(pmRows[i][pi("Group_Name")] || "").trim() : "",
            nextDueDate: (dd instanceof Date) ? Utilities.formatDate(dd, "GMT+7", "yyyy-MM-dd") : String(dd || "").substring(0, 10),
            lastDoneDate: (ld instanceof Date) ? Utilities.formatDate(ld, "GMT+7", "yyyy-MM-dd") : String(ld || "").substring(0, 10)
          });
        }
      }
    } catch (e) { console.error("PM summary plans err: " + e); }
    try {
      const logSheet = ss.getSheetByName("Maintenance_Log");
      if (logSheet && logSheet.getLastRow() > 1) {
        const logRows = logSheet.getDataRange().getValues();
        const lH = logRows[0].map(h => String(h).trim());
        const li = (n) => lH.indexOf(n);
        for (let i = 1; i < logRows.length; i++) {
          const dd = logRows[i][li("Due_Date")];
          const done = logRows[i][li("Done_Date")];
          logs.push({
            logId: String(logRows[i][li("Log_ID")] || ""),
            planId: String(logRows[i][li("Plan_ID")] || ""),
            machine: String(logRows[i][li("Machine")] || ""),
            taskName: String(logRows[i][li("Task_Name")] || ""),
            dueDate: (dd instanceof Date) ? Utilities.formatDate(dd, "GMT+7", "yyyy-MM-dd") : String(dd || "").substring(0, 10),
            doneDate: (done instanceof Date) ? Utilities.formatDate(done, "GMT+7", "yyyy-MM-dd") : String(done || "").substring(0, 10),
            doneBy: String(logRows[i][li("Done_By")] || ""),
            doneShift: li("Done_Shift") > -1 ? normalizePmShift(logRows[i][li("Done_Shift")]) : "",
            assignedShift: li("Assigned_Shift") > -1 ? normalizePmShift(logRows[i][li("Assigned_Shift")]) : "",
            status: String(logRows[i][li("Status")] || ""),
            note: li("Note") > -1 ? String(logRows[i][li("Note")] || "") : "",
            photoUrls: li("Photo_URLs") > -1 ? splitPhotoUrls(logRows[i][li("Photo_URLs")]) : [],
            daysDiff: parseInt(logRows[i][li("Days_Diff")]) || 0,
            closedDate: li("Closed_Date") > -1 ? pmDateStr(logRows[i][li("Closed_Date")]) : ""
          });
        }
      }
    } catch (e) { console.error("PM summary logs err: " + e); }

    // คำนวณสถิติ
    const approved = logs.filter(l => l.status === "Approved");
    const onTime = approved.filter(l => l.daysDiff <= 0).length;
    const late = approved.filter(l => l.daysDiff > 0).length;
    const overdue = plans.filter(p => p.nextDueDate && p.nextDueDate <= Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd")).length;
    const avgLateDays = late > 0 ? Math.round(approved.filter(l => l.daysDiff > 0).reduce((s, l) => s + l.daysDiff, 0) / late * 10) / 10 : 0;

    // สรุปแยกตามกะ (เดือนนี้) — ใช้ยืนยันว่า PM กระจายเท่ากันทั้ง 2 กะ
    const todayStr = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
    const monthPrefix = todayStr.substring(0, 7);
    const shiftStats = {};
    PM_SHIFTS.forEach(s => {
      const done = approved.filter(l => l.doneShift === s && l.doneDate.substring(0, 7) === monthPrefix);
      const mine = plans.filter(p => p.assignedShift === s);
      shiftStats[s] = {
        doneMonth: done.length,
        onTimeMonth: done.filter(l => l.daysDiff <= 0).length,
        coverMonth: done.filter(l => l.assignedShift && l.assignedShift !== s).length,
        missedMonth: logs.filter(l => l.status === "Missed" && l.assignedShift === s && String(l.closedDate || "").substring(0, 7) === monthPrefix).length,
        missedTotal: logs.filter(l => l.status === "Missed" && l.assignedShift === s).length,
        planned: mine.length,
        overdue: mine.filter(p => p.nextDueDate && p.nextDueDate <= todayStr).length
      };
    });

    return ContentService.createTextOutput(JSON.stringify({
      status: "success", plans: plans, logs: logs, shiftStats: shiftStats, month: monthPrefix,
      stats: { total: approved.length, onTime: onTime, late: late, overdue: overdue, missed: logs.filter(l => l.status === "Missed").length, avgLateDays: avgLateDays, adherencePct: approved.length > 0 ? Math.round(onTime / approved.length * 1000) / 10 : 100 }
    })).setMimeType(ContentService.MimeType.JSON);
  }

  // === GET_PM_HISTORY — ประวัติแผน PM ที่ทำ/ปิดงานไปแล้ว (ย้อนดูได้พร้อมรูปและหมายเหตุ) ===
  if (action === "GET_PM_HISTORY") {
    const h = collectPmHistory(ss, data);
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      logs: h.logs.slice(0, h.limit),
      totalFound: h.logs.length,
      machines: h.machines,
      stats: h.stats
    })).setMimeType(ContentService.MimeType.JSON);
  }

  // === EXPORT_PM_HISTORY_PDF — สร้างไฟล์ PDF ของรายงานประวัติ PM ให้ดาวน์โหลดทันที ===
  if (action === "EXPORT_PM_HISTORY_PDF") {
    try {
      const h = collectPmHistory(ss, data);
      if (h.logs.length === 0) {
        return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "ไม่มีข้อมูลในช่วงที่เลือก" })).setMimeType(ContentService.MimeType.JSON);
      }
      const html = buildPmHistoryReportHtml(h.logs, h.stats, {
        fromDate: String(data.fromDate || ""),
        toDate: String(data.toDate || ""),
        machine: String(data.machine || ""),
        shift: normalizePmShift(data.shift),
        keyword: String(data.keyword || ""),
        printedBy: String(data.username || "")
      });
      const stamp = Utilities.formatDate(new Date(), "GMT+7", "yyyyMMdd_HHmmss");
      const filename = "PM_History_" + stamp + ".pdf";
      // htmlOnly: ส่ง HTML กลับไปให้หน้าเว็บแปลภาษาก่อน แล้วค่อยเรียก HTML_TO_PDF
      if (data.htmlOnly) {
        return ContentService.createTextOutput(JSON.stringify({ status: "success", filename: filename, rows: h.logs.length, html: html })).setMimeType(ContentService.MimeType.JSON);
      }
      const pdf = Utilities.newBlob(html, "text/html", "report.html").getAs("application/pdf").setName(filename);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        filename: filename,
        rows: h.logs.length,
        base64: Utilities.base64Encode(pdf.getBytes())
      })).setMimeType(ContentService.MimeType.JSON);
    } catch (e) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "สร้าง PDF ไม่สำเร็จ: " + e })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // === HTML_TO_PDF — แปลง HTML (ที่หน้าเว็บแปลภาษาแล้ว) เป็นไฟล์ PDF ===
  if (action === "HTML_TO_PDF") {
    try {
      const html = String(data.html || "");
      if (!html) throw new Error("ไม่มี HTML");
      const filename = String(data.filename || "report.pdf").replace(/[\\/:*?"<>|]/g, "_");
      const pdf = Utilities.newBlob(html, "text/html", "report.html").getAs("application/pdf").setName(filename);
      return ContentService.createTextOutput(JSON.stringify({ status: "success", filename: filename, base64: Utilities.base64Encode(pdf.getBytes()) })).setMimeType(ContentService.MimeType.JSON);
    } catch (e) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "สร้าง PDF ไม่สำเร็จ: " + e })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ===================== Force Refresh =====================

  if (action === "SET_FORCE_REFRESH") {
    try {
      let sheet = ss.getSheetByName("Config");
      if (!sheet) { sheet = ss.insertSheet("Config"); sheet.appendRow(["Key", "Value"]); }
      const rows = sheet.getDataRange().getValues();
      let found = false;
      const ver = String(Date.now());
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).trim() === "force_refresh") {
          sheet.getRange(i + 1, 2).setValue(ver);
          found = true; break;
        }
      }
      if (!found) sheet.appendRow(["force_refresh", ver]);
      logUserAction(data.adminUsername || "Admin", "Admin", "FORCE_REFRESH", "บังคับ refresh ทุก user");
      return ContentService.createTextOutput(JSON.stringify({ success: true, version: ver })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "CHECK_REFRESH") {
    try {
      const sheet = ss.getSheetByName("Config");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({ success: true, version: "0" })).setMimeType(ContentService.MimeType.JSON);
      const rows = sheet.getDataRange().getValues();
      let ver = "0";
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][0]).trim() === "force_refresh") { ver = String(rows[i][1] || "0"); break; }
      }
      return ContentService.createTextOutput(JSON.stringify({ success: true, version: ver })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: true, version: "0" })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ===================== Cost Management =====================

  if (action === "GET_COST_DATA") {
    try {
      const sheet = ss.getSheetByName("Cost_Data");
      if (!sheet || sheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({ status: "success", data: [] })).setMimeType(ContentService.MimeType.JSON);
      }
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h || "").trim());
      const result = [];
      for (let i = 1; i < rows.length; i++) {
        const obj = {};
        headers.forEach((h, j) => { obj[h] = rows[i][j]; });
        result.push(obj);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "success", data: result })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "SAVE_COST_DATA") {
    try {
      let sheet = ss.getSheetByName("Cost_Data");
      const costHeaders = ["Month","Sale","RM","Sub_Con","DL","OT","DL_Sup","OT_Sup","Utilities","Subcontract","Accessories","Repair","Other_OH","OH_FC","Transportation","Staff_Admin","Selling_Other","Admin_Other","Other_Income","Bonus_Admin","Bonus_OH","Mgt_Bonus","Extra","Interest","Tax","Depre","Updated_By","Updated_At"];
      if (!sheet) {
        sheet = ss.insertSheet("Cost_Data");
        sheet.appendRow(costHeaders);
      }
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const getCol = (name) => headers.findIndex(h => h === name);
      const monthCol = getCol("Month");
      if (monthCol === -1) {
        return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Column 'Month' not found" })).setMimeType(ContentService.MimeType.JSON);
      }

      const monthVal = String(data.month || "").trim();
      if (!monthVal) {
        return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Month is required" })).setMimeType(ContentService.MimeType.JSON);
      }

      let targetRow = -1;
      if (sheet.getLastRow() > 1) {
        const monthData = sheet.getRange(2, monthCol + 1, sheet.getLastRow() - 1, 1).getValues();
        for (let i = 0; i < monthData.length; i++) {
          if (String(monthData[i][0]).trim() === monthVal) { targetRow = i + 2; break; }
        }
      }

      const now = new Date();
      const rowData = {};
      costHeaders.forEach(h => { rowData[h] = ""; });
      rowData["Month"] = monthVal;
      rowData["Updated_By"] = data.updatedBy || "";
      rowData["Updated_At"] = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd HH:mm:ss");

      const numFields = ["Sale","RM","Sub_Con","DL","OT","DL_Sup","OT_Sup","Utilities","Subcontract","Accessories","Repair","Other_OH","OH_FC","Transportation","Staff_Admin","Selling_Other","Admin_Other","Other_Income","Bonus_Admin","Bonus_OH","Mgt_Bonus","Extra","Interest","Tax","Depre"];
      numFields.forEach(f => { rowData[f] = parseFloat(data[f]) || 0; });

      if (targetRow > 0) {
        const newRow = headers.map(h => rowData[h] !== undefined ? rowData[h] : "");
        sheet.getRange(targetRow, 1, 1, newRow.length).setValues([newRow]);
      } else {
        const newRow = headers.map(h => rowData[h] !== undefined ? rowData[h] : "");
        sheet.appendRow(newRow);
      }

      logUserAction(data.updatedBy || "Admin", "Admin", "SAVE_COST_DATA", "บันทึกต้นทุนเดือน " + monthVal);
      return ContentService.createTextOutput(JSON.stringify({ status: "success", message: "Saved" })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "DELETE_COST_DATA") {
    try {
      const sheet = ss.getSheetByName("Cost_Data");
      if (!sheet) return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Sheet not found" })).setMimeType(ContentService.MimeType.JSON);
      const monthVal = String(data.month || "").trim();
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const monthCol = headers.indexOf("Month");
      if (monthCol === -1 || !monthVal) return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Invalid" })).setMimeType(ContentService.MimeType.JSON);
      const monthData = sheet.getRange(2, monthCol + 1, sheet.getLastRow() - 1, 1).getValues();
      for (let i = monthData.length - 1; i >= 0; i--) {
        if (String(monthData[i][0]).trim() === monthVal) { sheet.deleteRow(i + 2); break; }
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "success" })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ===================== ประเมินผลงานคัดรายกะ (Sort Shift Evaluation) =====================

  if (action === "GET_SORT_EVAL_DATA") {
    try {
      return ContentService.createTextOutput(JSON.stringify(getSortEvalData_(ss, String(data.start || ""), String(data.end || "")))).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "SAVE_SORT_TARGETS") {
    try {
      if (data.role !== "Admin") return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "เฉพาะ Admin เท่านั้นที่ตั้งเป้าได้" })).setMimeType(ContentService.MimeType.JSON);
      // เป้าแยกตาม รุ่น × อาการ NG (ช่องว่าง/ค่า * = ใช้กับทุกรุ่นหรือทุกอาการ)
      const headers = ["Model", "Symptom", "Pcs_Per_Hour", "Updated_By", "Updated_At"];
      let sheet = ss.getSheetByName("Sort_Target");
      if (!sheet) sheet = ss.insertSheet("Sort_Target");
      if (sheet.getLastRow() > 1) sheet.deleteRows(2, sheet.getLastRow() - 1);
      if (sheet.getLastColumn() > headers.length) sheet.getRange(1, headers.length + 1, 1, sheet.getLastColumn() - headers.length).clearContent();
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      const now = new Date();
      const items = (Array.isArray(data.items) ? data.items : [])
        .map(it => [String(it.model || "").trim(), String(it.symptom || "").trim(), parseFloat(it.pcsPerHour) || 0, data.updatedBy || "", now])
        .filter(row => row[0] && row[2] > 0);
      if (items.length > 0) sheet.getRange(2, 1, items.length, headers.length).setValues(items);
      logUserAction(data.updatedBy || "Admin", "Admin", "SAVE_SORT_TARGETS", "บันทึกเป้าคัดงาน " + items.length + " รายการ");
      return ContentService.createTextOutput(JSON.stringify({ status: "success" })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ===================== DL Staff Management =====================

  if (action === "GET_DL_STAFF") {
    try {
      const sheet = ss.getSheetByName("DL_Staff");
      if (!sheet || sheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({ status: "success", data: [] })).setMimeType(ContentService.MimeType.JSON);
      }
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h || "").trim());
      const result = [];
      for (let i = 1; i < rows.length; i++) {
        const obj = {};
        headers.forEach((h, j) => { obj[h] = rows[i][j]; });
        obj._row = i + 1;
        result.push(obj);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "success", data: result })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "SAVE_DL_STAFF") {
    try {
      const dlHeaders = ["Name","Position","Count","Salary","Category","Active"];
      let sheet = ss.getSheetByName("DL_Staff");
      if (!sheet) {
        sheet = ss.insertSheet("DL_Staff");
        sheet.appendRow(dlHeaders);
      }
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
      const getCol = (name) => headers.findIndex(h => h === name);

      const items = data.items || [];
      if (sheet.getLastRow() > 1) {
        sheet.deleteRows(2, sheet.getLastRow() - 1);
      }
      items.forEach(item => {
        const row = headers.map(h => {
          if (h === "Name") return String(item.name || "").trim();
          if (h === "Position") return String(item.position || "").trim();
          if (h === "Count") return parseInt(item.count) || 0;
          if (h === "Salary") return parseFloat(item.salary) || 0;
          if (h === "Category") return String(item.category || "DL").trim();
          if (h === "Active") return item.active !== false ? "Yes" : "No";
          return "";
        });
        sheet.appendRow(row);
      });

      logUserAction(data.updatedBy || "Admin", "Admin", "SAVE_DL_STAFF", "บันทึกข้อมูลพนักงาน DL " + items.length + " รายการ");
      return ContentService.createTextOutput(JSON.stringify({ status: "success" })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ===================== NG Duplicate Check =====================

  if (action === "CHECK_NG_DUPLICATE") {
    try {
      const sheet = ss.getSheetByName("Production_Data");
      if (!sheet || sheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({ success: true, duplicates: [] })).setMimeType(ContentService.MimeType.JSON);
      }
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h || "").trim());
      const getCol = (name) => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
      const dateCol = getCol("Date");
      const machineCol = getCol("Machine");
      const hourCol = getCol("Hour");
      const ngKgCol = getCol("NG_Total");
      const ngJsonCol = getCol("NG_Details_JSON");

      const checkDate = String(data.date || "").trim();
      const checkItems = data.items || [];
      if (!checkDate || checkItems.length === 0) {
        return ContentService.createTextOutput(JSON.stringify({ success: true, duplicates: [] })).setMimeType(ContentService.MimeType.JSON);
      }

      const existingRows = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rowDate = (dateCol !== -1 && row[dateCol] instanceof Date) ?
          Utilities.formatDate(row[dateCol], "GMT+7", "yyyy-MM-dd") :
          (dateCol !== -1 ? String(row[dateCol] || "").substring(0, 10) : "");
        if (rowDate !== checkDate) continue;
        const ngKg = parseFloat(row[ngKgCol]) || 0;
        if (ngKg <= 0) continue;

        let symptoms = [];
        if (ngJsonCol !== -1) {
          try { symptoms = JSON.parse(String(row[ngJsonCol] || "[]")); } catch(e) {}
        }

        existingRows.push({
          machine: machineCol !== -1 ? String(row[machineCol] || "").trim() : "",
          hour: hourCol !== -1 ? String(row[hourCol] || "").trim() : "",
          ngKg: ngKg,
          symptoms: symptoms
        });
      }

      const duplicates = [];
      const checkHour = String(data.hour || "").trim();

      checkItems.forEach(item => {
        const itemMachine = String(item.machine || "").trim();
        const itemNgDetails = item.ngDetails || [];
        if (itemNgDetails.length === 0) return;

        itemNgDetails.forEach(ng => {
          const ngType = String(ng.type || "").trim().toLowerCase();
          const ngQty = parseFloat(ng.qty) || 0;
          if (ngQty <= 0) return;

          existingRows.forEach(ex => {
            if (ex.machine !== itemMachine) return;
            if (checkHour && ex.hour !== checkHour) return;
            ex.symptoms.forEach(s => {
              const exType = String(s.type || s.symptom || "").trim().toLowerCase();
              const exQty = parseFloat(s.qty) || 0;
              if (exType === ngType && Math.abs(exQty - ngQty) < 0.001) {
                duplicates.push({
                  machine: itemMachine,
                  hour: ex.hour,
                  symptom: ng.type,
                  qty: ngQty
                });
              }
            });
          });
        });
      });

      return ContentService.createTextOutput(JSON.stringify({ success: true, duplicates: duplicates })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: true, duplicates: [] })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  // ===================== Sorting by Timestamp (สำหรับ reconcile สต๊อก) =====================

  if (action === "GET_PRODUCTION_BY_TIMESTAMP") {
    try {
      const sheet = ss.getSheetByName("Production_Data");
      if (!sheet || sheet.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({ success: true, data: [], totals: { fg: 0, ngPcs: 0, ngKg: 0, rows: 0 } })).setMimeType(ContentService.MimeType.JSON);
      }
      const rows = sheet.getDataRange().getValues();
      const headers = rows[0].map(h => String(h || "").trim());
      const getCol = (name) => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
      const timestampCol = getCol("Timestamp");
      const batchIdCol = getCol("Batch_ID");
      const productCol = getCol("Product");
      const fgCol = getCol("FG");
      const ngKgCol = getCol("NG_Total");
      const dateCol = getCol("Date");
      const shiftCol = getCol("Shift");
      const machineCol = getCol("Machine");
      const hourCol = getCol("Hour");
      const recorderCol = getCol("Recorder");
      const ngJsonCol = getCol("NG_Details_JSON");
      const jobOrderCol = getCol("Job_Order");

      if (timestampCol === -1) {
        return ContentService.createTextOutput(JSON.stringify({ success: true, data: [], totals: { fg: 0, ngPcs: 0, ngKg: 0, rows: 0 } })).setMimeType(ContentService.MimeType.JSON);
      }

      const start = String(data.start || "").trim();
      const end = String(data.end || "").trim();
      const filterType = String(data.filter || "all").trim();

      const toCalendarDate = (rawVal) => {
        if (!rawVal) return "";
        if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
          const formatted = Utilities.formatDate(rawVal, "GMT+7", "yyyy-MM-dd");
          const y = parseInt(formatted.substring(0, 4)) || 0;
          if (y > 2500) return (y - 543) + formatted.substring(4);
          return formatted;
        }
        const text = String(rawVal).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
          const y = parseInt(text.substring(0, 4)) || 0;
          if (y > 2500) return (y - 543) + text.substring(4, 10);
          return text.substring(0, 10);
        }
        const datePart = text.split(/[\s,]+/)[0] || "";
        if (datePart.includes("/")) {
          const dp = datePart.split("/");
          if (dp.length === 3) {
            let year = parseInt(dp[2]) || 0;
            if (year > 2500) year -= 543;
            return year + "-" + String(parseInt(dp[1]) || 1).padStart(2, "0") + "-" + String(parseInt(dp[0]) || 1).padStart(2, "0");
          }
        }
        return "";
      };

      const getWppStrict = (productName) => {
        const p = String(productName || "");
        if (p.includes("10A")) return 0.00228;
        if (p.includes("16A")) return 0.00279;
        if (p.includes("20A")) return 0.00357;
        if (p.includes("25/32A")) return 0.005335;
        return null;
      };

      const result = [];
      let totalFg = 0, totalNgPcs = 0, totalNgKg = 0, totalRows = 0;

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const batchId = (batchIdCol !== -1) ? String(row[batchIdCol] || "").trim() : "";
        const isSorting = batchId.indexOf("SORT-") === 0;

        if (filterType === "sorting" && !isSorting) continue;
        if (filterType === "production" && isSorting) continue;

        const tsDateISO = toCalendarDate(row[timestampCol]);
        if (!tsDateISO) continue;
        if (start && tsDateISO < start) continue;
        if (end && tsDateISO > end) continue;

        const model = String(row[productCol] || "").trim();
        const wpp = getWppStrict(model);
        const fg = parseFloat(row[fgCol]) || 0;
        const ngKg = parseFloat(row[ngKgCol]) || 0;

        if (filterType === "fg_only" && ngKg > 0) continue;
        if (filterType === "ng_only" && ngKg <= 0) continue;
        const ngPcs = (ngKg > 0 && wpp) ? Math.round(ngKg / wpp) : 0;
        const prodDate = (dateCol !== -1 && row[dateCol] instanceof Date) ?
          Utilities.formatDate(row[dateCol], "GMT+7", "yyyy-MM-dd") :
          (dateCol !== -1 ? String(row[dateCol] || "").substring(0, 10) : "");

        let tsTime = "";
        const tsRaw = row[timestampCol];
        if (tsRaw instanceof Date && !isNaN(tsRaw.getTime())) {
          tsTime = Utilities.formatDate(tsRaw, "GMT+7", "HH:mm:ss");
        } else {
          const m = String(tsRaw || "").match(/(\d{1,2}:\d{2}(:\d{2})?)/);
          if (m) tsTime = m[1];
        }

        result.push({
          type: isSorting ? "Sorting" : "FG",
          batchId: batchId,
          tsDate: tsDateISO,
          tsTime: tsTime,
          prodDate: prodDate,
          model: model,
          machine: machineCol !== -1 ? String(row[machineCol] || "") : "",
          shift: shiftCol !== -1 ? String(row[shiftCol] || "") : "",
          hour: hourCol !== -1 ? String(row[hourCol] || "") : "",
          recorder: recorderCol !== -1 ? String(row[recorderCol] || "") : "",
          jobOrder: jobOrderCol !== -1 ? String(row[jobOrderCol] || "") : "",
          fg: fg,
          ngKg: ngKg,
          ngPcs: ngPcs,
          ngSymptom: ""
        });
        if (ngKg > 0 && ngJsonCol !== -1) {
          try {
            const details = JSON.parse(String(row[ngJsonCol] || "[]"));
            result[result.length - 1].ngSymptom = details.map(d => d.type || d.symptom || "").filter(Boolean).join(", ");
          } catch(e) {}
        }
        totalFg += fg;
        totalRows++;
      }

      return ContentService.createTextOutput(JSON.stringify({
        success: true, data: result, totals: { fg: totalFg, ngPcs: totalNgPcs, ngKg: Math.round(totalNgKg * 10000) / 10000, rows: totalRows }
      })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ success: false, message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  if (action === "UNINSTALL_PART") {
    try {
      var instId = data.installId;
      if (!instId) throw new Error("Missing installId");
      var sheet = ss.getSheetByName("Parts_Installation");
      if (!sheet) throw new Error("Parts_Installation sheet not found");
      var rows = sheet.getDataRange().getValues();
      var headers = rows[0].map(function(h) { return String(h).trim(); });
      var colIdx = function(name) { return headers.indexOf(name); };
      var found = false;
      for (var i = 1; i < rows.length; i++) {
        if (String(rows[i][colIdx("Install_ID")]).trim() === instId) {
          if (String(rows[i][colIdx("Status")]).trim() !== "Active") {
            throw new Error("อะไหล่นี้ไม่ได้อยู่ในสถานะ Active");
          }
          var now = new Date();
          var todayStr = Utilities.formatDate(now, "GMT+7", "yyyy-MM-dd");
          var oldMachine = String(rows[i][colIdx("Machine")] || "").trim();
          var oldInstallShot = parseInt(rows[i][colIdx("Install_Shot")]) || 0;
          var oldCarried = parseInt(rows[i][colIdx("Carried_Shots")]) || 0;
          var oldCarriedDays = parseInt(rows[i][colIdx("Carried_Days")]) || 0;
          var oldInstDateRaw = rows[i][colIdx("Install_Date")];
          var oldInstallDateStr = "";
          if (oldInstDateRaw instanceof Date && !isNaN(oldInstDateRaw.getTime())) {
            oldInstallDateStr = Utilities.formatDate(oldInstDateRaw, "GMT+7", "yyyy-MM-dd");
          } else {
            oldInstallDateStr = String(oldInstDateRaw || "").trim().substring(0, 10);
          }
          var machineShots = oldMachine ? calcMachineShots(ss, oldMachine, "2020-01-01", todayStr) : 0;
          var shotsOnMachine = Math.max(0, machineShots - oldInstallShot);
          var finalCarried = oldCarried + shotsOnMachine;
          var daysOnMachine = (oldInstallDateStr && todayStr) ? Math.max(0, daysBetween(oldInstallDateStr, todayStr)) : 0;
          var finalCarriedDays = oldCarriedDays + daysOnMachine;
          sheet.getRange(i + 1, colIdx("Status") + 1).setValue("Removed");
          sheet.getRange(i + 1, colIdx("Replaced_Date") + 1).setValue(todayStr);
          sheet.getRange(i + 1, colIdx("Carried_Shots") + 1).setValue(finalCarried);
          sheet.getRange(i + 1, colIdx("Carried_Days") + 1).setValue(finalCarriedDays);
          SpreadsheetApp.flush();
          logUserAction(data.recorder || "System", "User", "UNINSTALL_PART", "ถอดอะไหล่ " + instId + " จากเครื่อง " + oldMachine + " (Shot สะสม: " + finalCarried + ")");
          found = true;
          break;
        }
      }
      if (!found) throw new Error("ไม่พบ Install_ID: " + instId);
      return ContentService.createTextOutput(JSON.stringify({ status: "success", message: "Uninstalled" })).setMimeType(ContentService.MimeType.JSON);
    } catch (err) {
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() })).setMimeType(ContentService.MimeType.JSON);
    }
  }

  return ContentService.createTextOutput(JSON.stringify({status: "error", message: "Unknown Action"})).setMimeType(ContentService.MimeType.JSON);
}

// ==================================================
// 🌟 ส่วนที่ 4: ฟังก์ชันช่วยเหลือ (Helper Functions)
// ==================================================

function logUserAction(username, role, actionType, details) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let logSheet = ss.getSheetByName("Logs");
    if (!logSheet) {
      logSheet = ss.insertSheet("Logs");
      logSheet.appendRow(["Timestamp", "Username", "Role", "Action", "Details"]);
    }
    const timestamp = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
    logSheet.appendRow([timestamp, username, role, actionType, details]);
  } catch(e) { 
    console.error("Log error: " + e); 
  }
}

function syncHeaders(sheet) {
  if (sheet.getLastRow() === 0) { sheet.appendRow(REQUIRED_COLUMNS); return; }
  const currentHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
  const missingHeaders = REQUIRED_COLUMNS.filter(h => !currentHeaders.includes(h));
  if (missingHeaders.length > 0) {
    sheet.getRange(1, sheet.getLastColumn() + 1, 1, missingHeaders.length).setValues([missingHeaders]);
  }
}

// ==================================================
// 📅 ระบบแผนการผลิต / Job Order (Plan_Data)
// ==================================================

// เปิดชีต Plan_Data พร้อมเติมคอลัมน์ที่ขาดให้ครบ (ไม่ยุ่งกับลำดับคอลัมน์เดิม)
function getPlanSheet_(createIfMissing) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("Plan_Data");
  if (!sheet) {
    if (!createIfMissing) return null;
    sheet = ss.insertSheet("Plan_Data");
    sheet.appendRow(PLAN_COLUMNS);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(PLAN_COLUMNS);
    return sheet;
  }
  const currentHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => h.toString().trim());
  const missing = PLAN_COLUMNS.filter(h => currentHeaders.indexOf(h) === -1);
  if (missing.length > 0) {
    sheet.getRange(1, sheet.getLastColumn() + 1, 1, missing.length).setValues([missing]);
  }
  return sheet;
}

function planColMap_(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const map = {};
  headers.forEach((h, i) => { map[String(h).trim().toLowerCase()] = i; });
  return { headers: headers, idx: (name) => { const i = map[name.toLowerCase()]; return (i === undefined) ? -1 : i; } };
}

// สร้างเลข Job Order อัตโนมัติในรูปแบบ JO-YYMM-001 (running ต่อเดือน)
function generateJobOrderNo_(sheet, planDateStr) {
  let base = new Date();
  if (planDateStr && /^\d{4}-\d{2}-\d{2}/.test(String(planDateStr))) {
    base = new Date(String(planDateStr).substring(0, 10) + "T00:00:00+07:00");
  }
  const prefix = "JO-" + Utilities.formatDate(base, "GMT+7", "yyMM") + "-";
  let maxRunning = 0;
  if (sheet.getLastRow() > 1) {
    const cm = planColMap_(sheet);
    const joCol = cm.idx("Job_Order");
    if (joCol !== -1) {
      const values = sheet.getRange(2, joCol + 1, sheet.getLastRow() - 1, 1).getValues();
      values.forEach(r => {
        const v = String(r[0] || "").trim();
        if (v.indexOf(prefix) === 0) {
          const n = parseInt(v.substring(prefix.length), 10);
          if (!isNaN(n) && n > maxRunning) maxRunning = n;
        }
      });
    }
  }
  return prefix + String(maxRunning + 1).padStart(3, "0");
}

// รวมยอดผลิตจริงจาก Production_Data แยกตามเลข Job Order
// แยกแถวปกติ (ยอดจากเครื่อง) ออกจากแถวที่ระบบสร้างหลัง Sort เสร็จ (Batch_ID = "SORT-...")
// เพื่อไม่ให้ยอด NG ถูกนับซ้ำ (NG หลัง Sort เป็นส่วนหนึ่งของ NG ที่บันทึกไว้ตอนผลิตอยู่แล้ว)
function getProducedByJobOrder_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Production_Data");
  const out = {};
  if (!sheet || sheet.getLastRow() <= 1) return out;

  const data = readSheetValues_(sheet);
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const jobCol = headers.indexOf("job_order");
  if (jobCol === -1) return out;
  const fgCol = headers.indexOf("fg");
  const ngCol = headers.indexOf("ng_total");
  const prodCol = headers.indexOf("product");
  const dateCol = headers.indexOf("date");
  const macCol = headers.indexOf("machine");
  const batchCol = headers.indexOf("batch_id");

  for (let i = 1; i < data.length; i++) {
    const jo = String(data[i][jobCol] || "").trim();
    if (!jo) continue;
    if (!out[jo]) out[jo] = {
      fg: 0, ngKg: 0, ngPcs: 0,
      fgProd: 0, ngKgProd: 0, ngPcsProd: 0,   // ยอดจากเครื่อง (ก่อน Sort)
      fgSort: 0, ngKgSort: 0, ngPcsSort: 0,   // ยอดที่เกิดจากผล Sort (แถว SORT-)
      machines: {}, firstDate: "", lastDate: ""
    };
    const product = prodCol !== -1 ? String(data[i][prodCol] || "").trim() : "";
    const fg = parseInt(data[i][fgCol]) || 0;
    const ngKg = ngCol !== -1 ? (parseFloat(data[i][ngCol]) || 0) : 0;
    const batchId = batchCol !== -1 ? String(data[i][batchCol] || "").trim() : "";
    const isSortRow = batchId.indexOf("SORT-") === 0;
    const ngPcs = getPcsFromKg(product, ngKg);

    out[jo].fg += fg;
    out[jo].ngKg += ngKg;
    out[jo].ngPcs += ngPcs;
    if (isSortRow) {
      out[jo].fgSort += fg;
      out[jo].ngKgSort += ngKg;
      out[jo].ngPcsSort += ngPcs;
    } else {
      out[jo].fgProd += fg;
      out[jo].ngKgProd += ngKg;
      out[jo].ngPcsProd += ngPcs;
    }
    if (macCol !== -1) {
      const mac = String(data[i][macCol] || "").trim();
      if (mac) out[jo].machines[mac] = (out[jo].machines[mac] || 0) + fg;
    }
    if (dateCol !== -1) {
      const iso = getSheetDateISO(data[i][dateCol]);
      if (iso) {
        if (!out[jo].firstDate || iso < out[jo].firstDate) out[jo].firstDate = iso;
        if (!out[jo].lastDate || iso > out[jo].lastDate) out[jo].lastDate = iso;
      }
    }
  }
  return out;
}

// รวมยอดงาน Sorting แยกตามเลข Job Order
// - Pending / Rejected = งานรอคัด (ยังไม่ตัดสินว่าเป็น FG หรือ NG)
// - Wait QC            = คัดแล้ว รอ QC อนุมัติ (ยังไม่ถูกโพสต์เข้า Production_Data)
// - Completed          = QC อนุมัติแล้ว → ระบบสร้างแถว SORT- ใน Production_Data ไปแล้ว
//                        จึงเก็บไว้ดูอย่างเดียว ห้ามเอาไปบวกกับยอดผลิต (กันนับซ้ำ)
// กันข้อมูลซ้ำ: 1 Job_ID นับได้ครั้งเดียว (ชีตอาจมีแถวซ้ำจากการแก้ไข/ตีกลับ)
function getSortingByJobOrder_(opts) {
  opts = opts || {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Sorting_Data");
  const out = {};
  if (!sheet || sheet.getLastRow() <= 1) return out;

  const data = readSheetValues_(sheet);
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const idx = (name) => headers.indexOf(name);
  const joCol = idx("job_order");
  if (joCol === -1) return out;
  const jobIdCol = idx("job_id");
  const statusCol = idx("status");
  const qtyCol = idx("qty");
  const prodCol = idx("product");
  const sympCol = idx("symptom");
  const fgCol = idx("fg_qty");
  const ngCol = idx("ng_qty");
  const dateCol = idx("date");
  const remarkCol = idx("remark");
  const foundAtCol = idx("found_at");   // คอลัมน์ทางเลือก ถ้าระบบ Sorting เพิ่มให้ในอนาคต

  const seenJobIds = {};   // กันแถวซ้ำของงานคัดเดียวกัน

  const toPcs = (raw, productName) => {
    const txt = String(raw || "").trim();
    const val = parseFloat(txt) || 0;
    if (val <= 0) return 0;
    return txt.toLowerCase().indexOf("kg") !== -1 ? getPcsFromKg(productName, val) : Math.round(val);
  };

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    // งานที่ยังไม่ผูกเลข Job Order เก็บรวมไว้ในกลุ่ม __NO_JO__ เพื่อให้เห็นว่ามียอดค้างอยู่เท่าไร
    const jo = String(row[joCol] || "").trim() || "__NO_JO__";

    const status = statusCol !== -1 ? String(row[statusCol] || "").trim() : "";
    if (!status || status === "Deleted") continue;

    if (dateCol !== -1 && opts.start && opts.end) {
      const iso = getSheetDateISO(row[dateCol]);
      if (iso && (iso < opts.start || iso > opts.end)) continue;
    }

    const jobId = jobIdCol !== -1 ? String(row[jobIdCol] || "").trim() : "";
    if (jobId) {
      if (seenJobIds[jobId]) continue;
      seenJobIds[jobId] = true;
    }

    const productStr = prodCol !== -1 ? String(row[prodCol] || "").trim() : "";
    const pParts = productStr.split(" : ");
    const prodName = pParts[1] ? pParts[1].trim() : productStr;

    // ขั้นตอนที่พบของเสีย — ตัวตัดสินว่ายอดนี้เคยถูกบันทึกไว้ที่ไหนแล้วหรือยัง
    //   พบที่ FG/RTV = เคยนับเป็น FG ไปแล้ว → ต้องหักออกจาก FG ของ Job Order นั้น
    //   พบระหว่างผลิต = ยังไม่เคยถูกบันทึกทั้ง FG และ NG → ไม่ต้องหักจากที่ไหน
    const foundAtVal = foundAtCol !== -1 ? String(row[foundAtCol] || "").trim() : "";
    const remarkVal = remarkCol !== -1 ? String(row[remarkCol] || "") : "";
    // ค่าที่ผู้ใช้เลือกอาจเป็น "FG", "RTV", "คลัง FG" ฯลฯ — ถือว่ามาจากฝั่ง FG ทั้งหมด
    // ส่วน "ระหว่างกระบวนการผลิต" ไม่มีคำว่า FG/RTV จึงถูกจัดเป็นของที่พบระหว่างผลิต
    const fromFgSide = foundAtVal
      ? /(FG|RTV)/i.test(foundAtVal)
      : /พบที่:\s*[^\]]*?(FG|RTV)/i.test(remarkVal);

    if (!out[jo]) out[jo] = {
      pendingPcs: 0, pendingFromFg: 0, pendingFromLine: 0, pendingBySymptom: {}, pendingJobs: 0,
      waitQcPcs: 0, waitQcFromFg: 0, waitQcFromLine: 0, waitQcFgPcs: 0, waitQcNgPcs: 0, waitQcJobs: 0,
      completedFgPcs: 0, completedNgPcs: 0, completedJobs: 0
    };
    const agg = out[jo];

    if (status === "Pending" || status === "Rejected") {
      const pcs = toPcs(qtyCol !== -1 ? row[qtyCol] : 0, prodName);
      if (pcs > 0) {
        agg.pendingPcs += pcs;
        if (fromFgSide) agg.pendingFromFg += pcs; else agg.pendingFromLine += pcs;
        agg.pendingJobs++;
        const symptom = sympCol !== -1 ? String(row[sympCol] || "").trim() : "";
        if (symptom) agg.pendingBySymptom[symptom] = (agg.pendingBySymptom[symptom] || 0) + pcs;
      }
    } else if (status === "Wait QC") {
      const fgPcs = toPcs(fgCol !== -1 ? row[fgCol] : 0, prodName);
      const ngPcs = toPcs(ngCol !== -1 ? row[ngCol] : 0, prodName);
      const totPcs = fgPcs + ngPcs;
      agg.waitQcFgPcs += fgPcs;
      agg.waitQcNgPcs += ngPcs;
      agg.waitQcPcs += totPcs;
      if (fromFgSide) agg.waitQcFromFg += totPcs; else agg.waitQcFromLine += totPcs;
      agg.waitQcJobs++;
    } else if (status === "Completed") {
      // นับไว้เพื่ออ้างอิงเท่านั้น — ยอดนี้อยู่ใน Production_Data (แถว SORT-) แล้ว
      agg.completedFgPcs += toPcs(fgCol !== -1 ? row[fgCol] : 0, prodName);
      agg.completedNgPcs += toPcs(ngCol !== -1 ? row[ngCol] : 0, prodName);
      agg.completedJobs++;
    }
  }
  return out;
}

// สรุปยอดของ Job Order แบบไม่นับซ้ำ (ใช้ร่วมกันทั้ง getJobOrders_ และ Dashboard)
// ยึด "ขั้นตอนที่พบของเสีย" เป็นตัวตัดสินว่ายอดนั้นเคยถูกบันทึกไว้แล้วหรือยัง:
//   • พบระหว่างผลิต → ยังไม่เคยบันทึกเป็น FG หรือ NG เลย → ยอดรอคัดเป็น "ก้อนใหม่" ไม่ต้องหักจากที่ไหน
//   • พบที่ FG/RTV  → เคยนับเป็น FG ไปแล้ว → ต้องหักออกจาก FG ของ Job Order นั้น แล้วย้ายมาอยู่ก้อนรอคัด
//   • คัดเสร็จ (QC อนุมัติ) → ระบบลงแถว SORT- ใน Production_Data ให้เอง = FG ที่คัดได้ + NG จริง
//     งานนั้นจึงออกจากก้อนรอคัดโดยอัตโนมัติ (สถานะเป็น Completed)
// สูตร:
//   FG        = FG เครื่อง + FG จากแถว SORT-  − งานรอคัดที่พบที่ FG/RTV
//   NG        = NG เครื่อง + NG จากแถว SORT-   (คนละก้อนกัน ไม่ทับกัน)
//   รอ Sorting = Pending/Rejected + Wait QC
//   รวมนับได้  = FG + NG + รอ Sorting  → ทั้งสามก้อนไม่ซ้ำกัน
function summarizeJobOrderQty_(act, sort) {
  act = act || {};
  sort = sort || {};
  const fgProd = act.fgProd || 0;
  const fgSort = act.fgSort || 0;
  const ngPcsProd = act.ngPcsProd || 0;
  const ngPcsSort = act.ngPcsSort || 0;

  const pendingSortPcs = sort.pendingPcs || 0;
  const waitQcPcs = sort.waitQcPcs || 0;
  const sortingOpenPcs = pendingSortPcs + waitQcPcs;

  // ส่วนที่พบที่ FG/RTV และยังคัดไม่เสร็จ → หักออกจาก FG (ของยังอยู่ในยอด FG เดิม)
  const openFromFg = (sort.pendingFromFg || 0) + (sort.waitQcFromFg || 0);
  const openFromLine = Math.max(0, sortingOpenPcs - openFromFg);

  const fgBooked = fgProd + fgSort;
  const fgTotal = Math.max(0, fgBooked - openFromFg);
  const ngNetPcs = ngPcsProd + ngPcsSort;

  return {
    producedFg: fgTotal,
    producedFgBooked: fgBooked,              // ยอด FG ตามที่บันทึกไว้ (ก่อนหักของที่ส่งคัด)
    producedFgFromMachine: fgProd,
    producedFgFromSort: fgSort,
    producedNgPcsRaw: ngPcsProd + ngPcsSort,
    ngPcsFromMachine: ngPcsProd,
    ngPcsFromSort: ngPcsSort,
    ngNetPcs: ngNetPcs,
    pendingSortPcs: pendingSortPcs,
    waitQcPcs: waitQcPcs,
    sortingOpenPcs: sortingOpenPcs,
    sortingOpenFromFg: openFromFg,           // ส่วนที่หักออกจาก FG
    sortingOpenFromLine: openFromLine,       // ส่วนที่พบระหว่างผลิต (ยอดใหม่)
    accountedPcs: fgTotal + ngNetPcs + sortingOpenPcs
  };
}

// อ่านรายการ Job Order ทั้งหมด พร้อมยอดผลิตจริงและสถานะที่คำนวณแล้ว
function getJobOrders_(opts) {
  opts = opts || {};
  const sheet = getPlanSheet_(false);
  if (!sheet || sheet.getLastRow() <= 1) return [];

  const cm = planColMap_(sheet);
  const rows = _sheetValuesMemo_ ? readSheetValues_(sheet).slice(1)
             : sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const produced = getProducedByJobOrder_();
  const sorting = getSortingByJobOrder_();   // ยอดงานรอ Sort / รอ QC แยกตาม Job Order
  const get = (row, name) => { const i = cm.idx(name); return i === -1 ? "" : row[i]; };

  const list = [];
  rows.forEach((row, i) => {
    const planDate = getSheetDateISO(get(row, "Date"));
    const product = String(get(row, "Product") || "").trim();
    const target = parseInt(get(row, "Target_Qty")) || 0;
    let jobOrder = String(get(row, "Job_Order") || "").trim();
    if (!jobOrder && !product && !target) return; // แถวว่าง

    const manualStatus = String(get(row, "Status") || "").trim() || PLAN_STATUS_OPEN;
    const act = produced[jobOrder] || {
      fg: 0, ngKg: 0, ngPcs: 0,
      fgProd: 0, ngKgProd: 0, ngPcsProd: 0,
      fgSort: 0, ngKgSort: 0, ngPcsSort: 0,
      machines: {}, firstDate: "", lastDate: ""
    };
    const srt = sorting[jobOrder] || null;
    const qty = summarizeJobOrderQty_(act, srt);
    const remaining = Math.max(0, target - qty.producedFg);
    const progress = target > 0 ? Math.min(999, (qty.producedFg / target) * 100) : 0;
    // ยอดครบหรือไม่: เทียบ "รวมนับได้ (FG + NG สุทธิ)" กับเป้า
    const accountedRemaining = Math.max(0, target - qty.accountedPcs);
    const accountedPct = target > 0 ? Math.min(999, (qty.accountedPcs / target) * 100) : 0;

    let status = manualStatus;
    if (manualStatus !== PLAN_STATUS_CANCELLED && manualStatus !== PLAN_STATUS_CLOSED) {
      if (target > 0 && qty.producedFg >= target) status = "Completed";
      else if (qty.producedFg > 0 || qty.sortingOpenPcs > 0) status = "In Progress";
      else status = PLAN_STATUS_OPEN;
    }

    list.push({
      rowIndex: i + 2,
      jobOrder: jobOrder,
      planDate: planDate,
      product: product,
      targetQty: target,
      shift: String(get(row, "Shift") || "All").trim(),
      recorder: String(get(row, "Recorder") || "").trim(),
      manualStatus: manualStatus,
      status: status,
      producedFg: qty.producedFg,               // FG หลังหักงานที่พบที่ FG/RTV แล้วยังคัดไม่เสร็จ
      producedFgFromMachine: qty.producedFgFromMachine,
      producedFgFromSort: qty.producedFgFromSort,
      producedNgPcs: qty.ngNetPcs,              // NG เครื่อง + NG หลังคัด (คนละก้อน ไม่ทับกัน)
      producedNgPcsRaw: qty.producedNgPcsRaw,
      ngPcsFromMachine: qty.ngPcsFromMachine,
      ngPcsFromSort: qty.ngPcsFromSort,
      producedNgKg: Math.round(act.ngKg * 1000) / 1000,
      pendingSortPcs: qty.pendingSortPcs,       // งานรอคัด (Pending/Rejected)
      waitQcPcs: qty.waitQcPcs,                 // คัดแล้วรอ QC
      sortingOpenPcs: qty.sortingOpenPcs,       // รวมงาน Sorting ที่ยังไม่ปิด
      sortingOpenFromFg: qty.sortingOpenFromFg,
      sortingOpenFromLine: qty.sortingOpenFromLine,
      producedFgBooked: qty.producedFgBooked,
      pendingBySymptom: srt ? srt.pendingBySymptom : {},
      sortedFgPcs: srt ? srt.completedFgPcs : 0,
      sortedNgPcs: srt ? srt.completedNgPcs : 0,
      accountedPcs: qty.accountedPcs,           // FG + NG + รอ Sorting = ยอดที่ออกจากเครื่องจริง
      accountedRemainingQty: accountedRemaining,
      accountedPct: Math.round(accountedPct * 10) / 10,
      qtyComplete: target > 0 && qty.accountedPcs >= target,
      remainingQty: remaining,
      progressPct: Math.round(progress * 10) / 10,
      firstProdDate: act.firstDate,
      lastProdDate: act.lastDate,
      machinesUsed: Object.keys(act.machines)
    });
  });

  if (opts.start && opts.end) {
    return list.filter(j => {
      const ref = j.planDate || "";
      const inPlanRange = ref && ref >= opts.start && ref <= opts.end;
      const inProdRange = j.lastProdDate && j.firstProdDate &&
                          !(j.lastProdDate < opts.start || j.firstProdDate > opts.end);
      const stillOpen = (j.status === PLAN_STATUS_OPEN || j.status === "In Progress");
      return inPlanRange || inProdRange || (opts.includeOpen && stillOpen);
    });
  }
  return list;
}

function findPlanRowByJobOrder_(sheet, jobOrder) {
  if (!jobOrder || sheet.getLastRow() <= 1) return -1;
  const cm = planColMap_(sheet);
  const joCol = cm.idx("Job_Order");
  if (joCol === -1) return -1;
  const values = sheet.getRange(2, joCol + 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === String(jobOrder).trim()) return i + 2;
  }
  return -1;
}

function getWeightPerPc(productName) {
    if (!productName) return 0.003;
    if (productName.includes("10A")) return 0.00228;
    if (productName.includes("16A")) return 0.00279;
    if (productName.includes("20A")) return 0.00357;
    if (productName.includes("25/32A")) return 0.005335;
    return 0.003;
}

function getPcsFromKg(productName, kg) {
    if (!kg || kg <= 0) return 0;
    return Math.round(kg / getWeightPerPc(productName));
}

// คำนวณจำนวนวันระหว่างวันที่ 2 ตัว (inclusive, format "yyyy-MM-dd")
function daysBetween(startStr, endStr) {
  if (!startStr || !endStr) return 0;
  try {
    var s = new Date(startStr + "T00:00:00+07:00");
    var e = new Date(endStr + "T00:00:00+07:00");
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return 0;
    var diffMs = e.getTime() - s.getTime();
    return Math.max(0, Math.round(diffMs / 86400000));
  } catch (err) {
    return 0;
  }
}

// แปลงวันที่จาก Google Sheet/ข้อความเป็น yyyy-MM-dd ตาม timezone เดียวกับ Production_Data
// ⚡ แปลง Date → "yyyy-MM-dd" ตามเวลาไทย (GMT+7) แบบเร็ว
// ให้ผลเหมือน Utilities.formatDate(d, "GMT+7", "yyyy-MM-dd") ทุกกรณี แต่เร็วกว่ามาก
// (Utilities.formatDate ช้าเมื่อเรียกเป็นหมื่นครั้งต่อการโหลด Dashboard)
function isoDateGMT7_(d) {
  const t = new Date(d.getTime() + 25200000); // +7 ชม.
  const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, day = t.getUTCDate();
  return y + "-" + (m < 10 ? "0" : "") + m + "-" + (day < 10 ? "0" : "") + day;
}
function hourGMT7_(d) {
  return new Date(d.getTime() + 25200000).getUTCHours();
}

// ⚡ อ่านค่าทั้งชีตครั้งเดียวต่อ 1 request (ใช้ระหว่างสร้าง Dashboard เท่านั้น)
// ก่อนหน้านี้ GET_DASHBOARD อ่าน Production_Data 2 รอบ, Sorting_Data 3 รอบ, Plan_Data 2 รอบ
var _sheetValuesMemo_ = null;
function readSheetValues_(sheet) {
  if (!_sheetValuesMemo_) return sheet.getDataRange().getValues();
  const key = sheet.getName();
  if (!_sheetValuesMemo_[key]) _sheetValuesMemo_[key] = sheet.getDataRange().getValues();
  return _sheetValuesMemo_[key];
}

function getSheetDateISO(raw) {
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return isoDateGMT7_(raw);
  }
  return String(raw || "").trim().substring(0, 10);
}

// คืนวันที่ถัดจากวันที่ตรวจล่าสุด เพื่อไม่รวม production ของวันเดียวกับการตรวจซ้ำ
function addOneISODate(dateStr) {
  const match = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  const next = new Date(Date.UTC(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]), 12, 0, 0));
  next.setUTCDate(next.getUTCDate() + 1);
  return Utilities.formatDate(next, "GMT+7", "yyyy-MM-dd");
}

// อ่านรอบตรวจล่าสุดจากประวัติ สำหรับ installation เก่าที่ไม่ได้เก็บ Check_Interval_Shots ไว้
// ใช้ Next_Check_Shot - Actual_Part_Shot ซึ่งเป็นรอบแบบ relative ของการตรวจครั้งนั้น
function getLatestPartCheckIntervals(ss, installations) {
  const installIds = {};
  (installations || []).forEach(function(row) {
    const installId = String(row.Install_ID || "").trim();
    if (installId) installIds[installId] = true;
  });
  const sheet = ss.getSheetByName("Parts_Checks");
  if (!sheet || sheet.getLastRow() <= 1 || Object.keys(installIds).length === 0) return {};

  const rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return {};
  const headers = rows[0].map(function(h) { return String(h).trim(); });
  const idIdx = headers.indexOf("Install_ID");
  const dateIdx = headers.indexOf("Check_Date");
  const actualIdx = headers.indexOf("Actual_Part_Shot");
  const nextIdx = headers.indexOf("Next_Check_Shot");
  if (idIdx === -1 || actualIdx === -1 || nextIdx === -1) return {};

  const latest = {};
  for (let i = 1; i < rows.length; i++) {
    const installId = String(rows[i][idIdx] || "").trim();
    if (!installIds[installId]) continue;
    const actualShot = parseInt(rows[i][actualIdx]) || 0;
    const nextCheckShot = parseInt(rows[i][nextIdx]) || 0;
    const interval = nextCheckShot - actualShot;
    if (interval <= 0) continue;

    let dateSort = null;
    if (dateIdx !== -1) {
      const rawDate = rows[i][dateIdx];
      if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
        dateSort = rawDate.getTime();
      } else {
        const parsedDate = Date.parse(String(rawDate || ""));
        if (!isNaN(parsedDate)) dateSort = parsedDate;
      }
    }
    const previous = latest[installId];
    const isLater = !previous
      || (dateSort !== null && previous.dateSort === null)
      || (dateSort !== null && previous.dateSort !== null && dateSort >= previous.dateSort)
      || (dateSort === null && previous.dateSort === null && i >= previous.rowIndex);
    if (isLater) latest[installId] = {interval: interval, dateSort: dateSort, rowIndex: i};
  }

  const result = {};
  Object.keys(latest).forEach(function(installId) {
    result[installId] = latest[installId].interval;
  });
  return result;
}

// สร้างสถานะ Shot ของ installation แต่ละรายการ โดยแยกยอดสะสมสำหรับอายุอะไหล่
// ออกจากยอด Shot หลังการตรวจล่าสุดสำหรับตัดสินรอบตรวจ
function calcInstallationShotStates(ss, installations, upToDate) {
  const activeRows = (installations || []).filter(function(row) {
    return String(row.Status || "").trim() === "Active" && String(row.Install_ID || "").trim();
  });
  const machines = [];
  activeRows.forEach(function(row) {
    const machine = String(row.Machine || "").trim();
    if (machine && machines.indexOf(machine) === -1) machines.push(machine);
  });

  const currentDate = upToDate || Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
  const cumulativeByMachine = calcMultiMachineShots(ss, machines, "2020-01-01", currentDate);
  const postCheckRequests = [];
  activeRows.forEach(function(row) {
    const lastCheckDate = getSheetDateISO(row.Last_Check_Date);
    if (lastCheckDate && row.Machine) {
      postCheckRequests.push({
        key: String(row.Install_ID),
        machine: String(row.Machine).trim(),
        sinceDate: addOneISODate(lastCheckDate),
        upToDate: currentDate
      });
    }
  });
  const postCheckByInstall = postCheckRequests.length > 0
    ? calcMultiMachineShots(ss, postCheckRequests)
    : {};
  const historyIntervals = getLatestPartCheckIntervals(ss, activeRows);

  const states = {};
  activeRows.forEach(function(row) {
    const installId = String(row.Install_ID).trim();
    const machine = String(row.Machine || "").trim();
    const installShot = parseInt(row.Install_Shot) || 0;
    const carried = parseInt(row.Carried_Shots) || 0;
    const machineShots = cumulativeByMachine[machine] || 0;
    const totalUsedShots = carried + Math.max(0, machineShots - installShot);
    const lastCheckDate = getSheetDateISO(row.Last_Check_Date);
    const hasLastCheck = !!lastCheckDate;
    const shotsSinceLastCheck = hasLastCheck
      ? (postCheckByInstall[installId] || 0)
      : totalUsedShots;
    const nextCheckShot = parseInt(row.Next_Check_Shot) || 0;
    const storedCheckInterval = parseInt(row.Check_Interval_Shots) || 0;
    const historyCheckInterval = historyIntervals[installId] || 0;
    const checkInterval = storedCheckInterval > 0 ? storedCheckInterval : historyCheckInterval;
    const lifeShots = parseInt(row.Life_Shots) || 0;
    // ก่อนตรวจครั้งแรก Next_Check_Shot เป็นยอดสะสมตามเดิม;
    // หลังตรวจให้เริ่มนับรอบใหม่จาก Check_Interval_Shots หรือรอบล่าสุดใน Parts_Checks
    // และ fallback เป็น Next_Check_Shot สำหรับข้อมูลเก่าที่ไม่มีทั้งสองค่า
    const checkThresholdShots = hasLastCheck
      ? (checkInterval > 0 ? checkInterval : nextCheckShot)
      : nextCheckShot;

    states[installId] = {
      machine: machine,
      totalMachineShots: machineShots,
      totalUsedShots: totalUsedShots,
      shotsSinceLastCheck: shotsSinceLastCheck,
      lastCheckDate: lastCheckDate,
      nextCheckShot: nextCheckShot,
      checkIntervalShots: checkInterval,
      checkThresholdShots: checkThresholdShots,
      needsCheck: checkThresholdShots > 0 && shotsSinceLastCheck >= checkThresholdShots,
      lifeShots: lifeShots,
      carriedShots: carried,
      installShot: installShot
    };
  });
  return states;
}

// คำนวณ Shot สะสมของเครื่อง (FG + NG pcs) ตั้งแต่วันที่ระบุ
// sinceDate / upToDate: "yyyy-MM-dd" (inclusive ทั้งคู่)
function calcMachineShots(ss, machine, sinceDate, upToDate) {
  sinceDate = sinceDate || "2020-01-01";
  upToDate = upToDate || "";
  let totalShots = 0;
  const prodSheet = ss.getSheetByName("Production_Data");
  if (!prodSheet || prodSheet.getLastRow() <= 1) return 0;
  const pRows = prodSheet.getDataRange().getValues();
  const pH = pRows[0].map(function(h) { return String(h).trim().toLowerCase(); });
  const pDateIdx = pH.indexOf("date");
  const pMachIdx = pH.indexOf("machine");
  const pFgIdx = pH.indexOf("fg");
  const pNgIdx = pH.indexOf("ng_total");
  const pProdIdx = pH.indexOf("product");
  if (pDateIdx === -1 || pMachIdx === -1 || pFgIdx === -1) return 0;
  for (var i = 1; i < pRows.length; i++) {
    var pMach = String(pRows[i][pMachIdx] || "").trim();
    if (pMach !== machine) continue;
    var pDateStr = getSheetDateISO(pRows[i][pDateIdx]);
    if (pDateStr < sinceDate) continue;
    if (upToDate && pDateStr > upToDate) continue;
    var fg = parseInt(pRows[i][pFgIdx]) || 0;
    var ngKg = parseFloat(pRows[i][pNgIdx]) || 0;
    var prod = String(pRows[i][pProdIdx] || "");
    var ngPcs = getPcsFromKg(prod, ngKg);
    totalShots += (fg + ngPcs);
  }
  return totalShots;
}

// คำนวณ Shot ของหลายเครื่อง/หลาย installation พร้อมกัน (อ่าน Production_Data ครั้งเดียว)
// รายการปกติใช้ชื่อเครื่อง เช่น ["M1", "M2"] และรองรับ request แบบ
// {key, machine, sinceDate, upToDate} เพื่อให้แต่ละ installation มีวันเริ่มนับของตัวเอง
function calcMultiMachineShots(ss, machineList, sinceDate, upToDate) {
  var requests = (machineList || []).map(function(item, index) {
    if (item && typeof item === "object") {
      return {
        key: String(item.key || item.installId || item.machine || index),
        machine: String(item.machine || "").trim(),
        sinceDate: String(item.sinceDate || sinceDate || "").trim(),
        upToDate: String(item.upToDate || upToDate || "").trim()
      };
    }
    return {
      key: String(item || "").trim(),
      machine: String(item || "").trim(),
      sinceDate: String(sinceDate || "").trim(),
      upToDate: String(upToDate || "").trim()
    };
  });
  var result = {};
  requests.forEach(function(req) { result[req.key] = 0; });
  var prodSheet = ss.getSheetByName("Production_Data");
  if (!prodSheet || prodSheet.getLastRow() <= 1) return result;
  var pRows = prodSheet.getDataRange().getValues();
  var pH = pRows[0].map(function(h) { return String(h).trim().toLowerCase(); });
  var pDateIdx = pH.indexOf("date");
  var pMachIdx = pH.indexOf("machine");
  var pFgIdx = pH.indexOf("fg");
  var pNgIdx = pH.indexOf("ng_total");
  var pProdIdx = pH.indexOf("product");
  if (pMachIdx === -1 || pFgIdx === -1) return result;
  var rowsByMachine = {};
  for (var i = 1; i < pRows.length; i++) {
    var mac = String(pRows[i][pMachIdx] || "").trim();
    if (!mac) continue;
    if (!rowsByMachine[mac]) rowsByMachine[mac] = [];
    rowsByMachine[mac].push(pRows[i]);
  }
  requests.forEach(function(req) {
    var machineRows = rowsByMachine[req.machine] || [];
    machineRows.forEach(function(row) {
      if ((req.sinceDate || req.upToDate) && pDateIdx === -1) return;
      var pDateStr = pDateIdx > -1 ? getSheetDateISO(row[pDateIdx]) : "";
      if (req.sinceDate && pDateStr < req.sinceDate) return;
      if (req.upToDate && pDateStr > req.upToDate) return;
      var fg = parseInt(row[pFgIdx]) || 0;
      var ngKg = parseFloat(row[pNgIdx]) || 0;
      var prod = String(row[pProdIdx] || "");
      var ngPcs = getPcsFromKg(prod, ngKg);
      result[req.key] += (fg + ngPcs);
    });
  });
  return result;
}

function getUniqueOptionsFromHistory() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Production_Data");
  const configSheet = ss.getSheetByName("Config");
  
  const recorders = new Set();
  const ngTypes = new Set();
  const machineMapping = {};
  let hiddenWidgets = [];
  
  if (configSheet) {
    const configData = configSheet.getDataRange().getValues();
    for (let i = 1; i < configData.length; i++) {
      const key = String(configData[i][0]).trim();
      const val = String(configData[i][1]).trim();
      
      if (key.startsWith("Machine_")) {
          const machineName = key.replace("Machine_", "");
          if (val !== "" && val !== "Unassigned") {
              machineMapping[machineName] = val;
          }
      } 
      else if (key === "MASTER_NG_SYMPTOMS" && val !== "") {
         try {
           JSON.parse(val).forEach(item => {
             const symptom = normalizeNgSymptomName(item);
             if (symptom) ngTypes.add(symptom);
           });
         } catch(e) {}
      } 
      else if (key === "MASTER_RECORDERS" && val !== "") {
         try { JSON.parse(val).forEach(item => recorders.add(item)); } catch(e) {}
      }
      else if (key === "MASTER_HIDDEN_WIDGETS" && val !== "") {
         try { hiddenWidgets = JSON.parse(val); } catch(e) {}
      }
    }
  }

  if (sheet) {
      const data = sheet.getDataRange().getValues();
      if (data.length > 1) {
          const headers = data[0].map(h => h.toString().toLowerCase().trim());
          const idxRec = headers.indexOf("recorder");
          const idxJson = headers.indexOf("ng_details_json");
          
          const start = Math.max(1, data.length - 500);
          for (let i = start; i < data.length; i++) {
             if(idxRec !== -1 && data[i][idxRec]) recorders.add(String(data[i][idxRec]).trim());
             if(idxJson !== -1 && data[i][idxJson]) {
                try {
                  JSON.parse(data[i][idxJson]).forEach(d => {
                    const symptom = normalizeNgSymptomName(d.type);
                    if (symptom) ngTypes.add(symptom);
                  });
                } catch(e){}
             }
          }
      }
  }
  ngTypes.add("Setup");
  
  return { 
      recorders: Array.from(recorders).sort(), 
      ngTypes: Array.from(ngTypes).sort(), 
      machineMapping: machineMapping,
      hiddenWidgets: hiddenWidgets 
  };
}

function getProductionTarget(startDate, endDate) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let planSheet = ss.getSheetByName("Plan_Data");
  if (!planSheet) return { total: 0, byProduct: {} };
  
  const data = readSheetValues_(planSheet);
  if (data.length <= 1) return { total: 0, byProduct: {} };
  
  let totalTarget = 0;
  let byProduct = {};

  // หาคอลัมน์ Status เพื่อไม่ให้แผนที่ถูกยกเลิกถูกนับเป็นเป้า
  const planHeaders = data[0].map(h => String(h).trim().toLowerCase());
  const statusCol = planHeaders.indexOf("status");

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    let rowDate = row[0];
    let rowDateStr = (rowDate instanceof Date) ? isoDateGMT7_(rowDate) : String(rowDate).trim().substring(0, 10);

    if (statusCol !== -1 && String(row[statusCol]).trim() === PLAN_STATUS_CANCELLED) continue;

    if (rowDateStr >= startDate && rowDateStr <= endDate) {
       let target = parseInt(row[1]); 
       let product = "All";
       
       if (isNaN(target)) { 
           product = String(row[1]).trim();
           target = parseInt(row[2]) || 0;
       } else {
           target = target || 0;
       }

       totalTarget += target;
       if (!byProduct[product]) byProduct[product] = 0;
       byProduct[product] += target;
    }
  }
  return { total: totalTarget, byProduct: byProduct };
}

// 🌟 สร้าง Dashboard 🌟
function getAdvancedDashboardData(reqStart, reqEnd, reqShift, reqType) {
  _sheetValuesMemo_ = {};
  try {
    return buildAdvancedDashboardData_(reqStart, reqEnd, reqShift, reqType);
  } finally {
    _sheetValuesMemo_ = null;
  }
}

function buildAdvancedDashboardData_(reqStart, reqEnd, reqShift, reqType) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Production_Data");
  
  const today = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
  const startDate = reqStart || today;
  const endDate = reqEnd || today;
  
  const filterShift = (reqShift || "All").trim();
  const filterType = (reqType || "All").trim();

  const DAY_HOURS = ["08:00-09:00", "09:00-10:00", "10:00-11:00", "11:00-12:00", "12:00-13:00", "13:00-14:00", "14:00-15:00", "15:00-16:00", "16:00-17:00", "OT 17:30-18:00", "OT 18:00-19:00", "OT 19:00-20:00"];
  const NIGHT_HOURS = ["20:00-21:00", "21:00-22:00", "22:00-23:00", "23:00-00:00", "00:00-01:00", "01:00-02:00", "02:00-03:00", "03:00-04:00", "04:00-05:00", "OT 05:00-06:30", "OT 06:00-07:30", "OT 07:00-08:00"];
  
  let displayLabels = (filterType === "Day") ? DAY_HOURS : (filterType === "Night" ? NIGHT_HOURS : [...DAY_HOURS, ...NIGHT_HOURS]);

  const planData = getProductionTarget(startDate, endDate);

  const result = {
    productionTarget: planData.total,
    productionPlanByModel: planData.byProduct,
    totalFg: 0,
    totalFgKg: 0,
    totalNgPcs: 0, 
    totalNgKg: 0,
    hourlyLabels: displayLabels,
    hourlyData: Array(displayLabels.length).fill(0),
    hourlyNgPcsData: Array(displayLabels.length).fill(0),
    hourlyByModel: {}, 
    ngLabels: [], ngValuesPcs: [], ngValuesKg: [],
    machineData: {}, productData: {}, dailyTrend: [], sortingTrend: [],
    maintenanceLogs: [], 
    rtvLogs: [],
    jobOrderData: {},     // ยอดผลิตจริงแยกตามเลข Job Order ในช่วงที่เลือก
    jobOrderSortData: {}, // ยอดงานรอ Sort / รอ QC ของแต่ละ Job Order ในช่วงที่เลือก
    jobOrders: []         // รายละเอียดแผน/Job Order (เป้า, ผลิตแล้ว, คงเหลือ, สถานะ)
  };

  // --- อ่านข้อมูลแจ้งซ่อม (Maintenance) ---
  const maintSheet = ss.getSheetByName("Maintenance_Data");
  if (maintSheet) {
    const maintData = maintSheet.getDataRange().getValues();
    if (maintData.length > 1) {
      const mHeaders = maintData[0];
      const mCol = {};
      mHeaders.forEach((name, idx) => mCol[name.toString().trim().toLowerCase()] = idx);

      for (let i = 1; i < maintData.length; i++) {
        const mRow = maintData[i];
        const rawDate = mRow[mCol["date"]];
        if (!rawDate) continue;
        let mDateStr = (rawDate instanceof Date) ? isoDateGMT7_(rawDate) : String(rawDate).trim().substring(0, 10);

        if (mDateStr >= startDate && mDateStr <= endDate) {
          const mac = String(mRow[mCol["machine"]] || "").trim();
          
          // ดึงข้อมูลสร้าง Log Object
          const logObj = {
            jobId: mRow[mCol["job_id"]],
            date: mDateStr,
            machine: mac,
            issueType: mRow[mCol["issue_type"]],
            startTime: mRow[mCol["start_time"]],
            endTime: mRow[mCol["end_time"]],
            remark: mRow[mCol["remark"]],
            imageUrl: mRow[mCol["image_url"]],
            recorder: mRow[mCol["recorder"]]
          };

          result.maintenanceLogs.push(logObj);

          if (!result.machineData[mac]) {
              result.machineData[mac] = {
                  fg: 0, ngTotalPcs: 0, ngTotalKg: 0,
                  ngBreakdownPcs: {}, ngBreakdownKg: {}, remarks: [],
                  hourlyFg: Array(displayLabels.length).fill(0),
                  hourlyNgPcs: Array(displayLabels.length).fill(0),
                  hourlyNgBreakdown: Array(displayLabels.length).fill(null).map(() => ({})), 
                  daily: {}, maintenanceLogs: []
              };
          }
          if (!result.machineData[mac].maintenanceLogs) result.machineData[mac].maintenanceLogs = [];
          result.machineData[mac].maintenanceLogs.push(logObj);
        }
      }
    }
  }

  // --- ประวัติติดตั้ง/ถอดอะไหล่ (Parts_Installation) → แสดงในแท็บซ่อมบำรุงของแต่ละเครื่อง ---
  // ใส่เฉพาะ machineData[mac].maintenanceLogs (ไม่ใส่ result.maintenanceLogs เพื่อไม่ให้กระทบ auto report)
  const partInstSheet = ss.getSheetByName("Parts_Installation");
  if (partInstSheet) {
    const piData = partInstSheet.getDataRange().getValues();
    if (piData.length > 1) {
      const piHdr = piData[0].map(h => String(h).trim());
      const piCol = (name) => piHdr.indexOf(name);
      const splitDateTime = (raw) => {
        if (!raw) return { date: "", time: "" };
        if (raw instanceof Date && !isNaN(raw.getTime())) {
          const t = Utilities.formatDate(raw, "GMT+7", "HH:mm");
          return { date: isoDateGMT7_(raw), time: t === "00:00" ? "" : t };
        }
        const s = String(raw).trim();
        const tm = s.match(/(\d{1,2}):(\d{2})/);
        return { date: s.substring(0, 10), time: tm ? tm[1].padStart(2, "0") + ":" + tm[2] : "" };
      };
      const pushPartLog = (mac, logObj) => {
        if (!result.machineData[mac]) {
          result.machineData[mac] = {
              fg: 0, ngTotalPcs: 0, ngTotalKg: 0,
              ngBreakdownPcs: {}, ngBreakdownKg: {}, remarks: [],
              hourlyFg: Array(displayLabels.length).fill(0),
              hourlyNgPcs: Array(displayLabels.length).fill(0),
              hourlyNgBreakdown: Array(displayLabels.length).fill(null).map(() => ({})),
              daily: {}, maintenanceLogs: []
          };
        }
        if (!result.machineData[mac].maintenanceLogs) result.machineData[mac].maintenanceLogs = [];
        result.machineData[mac].maintenanceLogs.push(logObj);
      };

      for (let i = 1; i < piData.length; i++) {
        const r = piData[i];
        const mac = String(r[piCol("Machine")] || "").trim();
        if (!mac) continue;
        const partId = String(r[piCol("Part_ID")] || "").trim();
        const partName = String(r[piCol("Part_Name")] || "").trim();
        const partLabel = (partName ? partName + " " : "") + "(" + partId + ")";
        const status = String(r[piCol("Status")] || "").trim();
        const recorder = piCol("Recorder") !== -1 ? r[piCol("Recorder")] : "";
        const maintJobId = piCol("Maint_Job_ID") !== -1 ? r[piCol("Maint_Job_ID")] : "";

        const inst = splitDateTime(r[piCol("Install_Date")]);
        if (inst.date && inst.date >= startDate && inst.date <= endDate) {
          pushPartLog(mac, {
            jobId: maintJobId, date: inst.date, machine: mac,
            issueType: "🔧 ติดตั้งอะไหล่",
            startTime: inst.time, endTime: inst.time,
            remark: "ติดตั้ง " + partLabel + " ที่เครื่อง " + mac,
            imageUrl: "", recorder: recorder, source: "parts"
          });
        }

        if (status === "Removed" || status === "Replaced") {
          const rem = splitDateTime(r[piCol("Replaced_Date")]);
          if (rem.date && rem.date >= startDate && rem.date <= endDate) {
            pushPartLog(mac, {
              jobId: "", date: rem.date, machine: mac,
              issueType: status === "Replaced" ? "⏏️ ถอดอะไหล่ (เปลี่ยน/ย้าย)" : "⏏️ ถอดอะไหล่",
              startTime: rem.time, endTime: rem.time,
              remark: "ถอด " + partLabel + " ออกจากเครื่อง " + mac,
              imageUrl: "", recorder: "", source: "parts"
            });
          }
        }
      }
    }
  }

  // --- อ่านข้อมูลเคลม RTV ---
  const rtvSheet = ss.getSheetByName("RTV_Data");
  if (rtvSheet) {
    const rtvData = rtvSheet.getDataRange().getValues();
    if (rtvData.length > 1) {
      const rHeaders = rtvData[0];
      const rCol = {};
      rHeaders.forEach((name, idx) => rCol[name.toString().trim().toLowerCase()] = idx);

      for (let i = 1; i < rtvData.length; i++) {
        const rRow = rtvData[i];
        const rawDate = rRow[rCol["date"]];
        if (!rawDate) continue;
        let rDateStr = (rawDate instanceof Date) ? isoDateGMT7_(rawDate) : String(rawDate).trim().substring(0, 10);

        if (rDateStr >= startDate && rDateStr <= endDate) {
           result.rtvLogs.push({
             date: rDateStr,
             product: rRow[rCol["product"]],
             qty: rRow[rCol["qty"]],
             remark: rRow[rCol["remark"]],
             recorder: rRow[rCol["recorder"]],
             customerRef: rCol["customer_ref"] !== undefined ? (rRow[rCol["customer_ref"]] || "") : ""
           });
        }
      }
    }
  }

  if (!sheet) return result;
  const dataRange = readSheetValues_(sheet);
  if (dataRange.length <= 1) return result; 
  
  const headers = dataRange[0];
  const rows = dataRange.slice(1);
  const col = {};
  headers.forEach((name, index) => { col[name.toString().trim().toLowerCase()] = index; });
  const getVal = (row, colName) => { const idx = col[colName.toLowerCase()]; return (idx !== undefined) ? row[idx] : undefined; };

  const ngTempMapPcs = {};
  const ngTempMapKg = {};
  const dailyStats = {};
  const workHourSeenByDate = {};      // date → set ของ "machine|hour" (ทุกรุ่นรวม)
  const workHoursByDate = {};         // date → ชั่วโมง-เครื่องรวม (ทุกรุ่น)
  const workHourSeenByDateModel = {}; // date → product → set ของ "machine|hour"
  const workHoursByDateModel = {};    // date → product → ชั่วโมง-เครื่อง
  // ความยาวช่วงเวลาจาก label เช่น "08:00-09:00"=1, "OT 17:30-18:00"=0.5
  const getSlotHours = (label) => {
    const mt = String(label).replace(/OT/i, '').trim().match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
    if (!mt) return 1;
    let start = (+mt[1]) + (+mt[2]) / 60;
    let end = (+mt[3]) + (+mt[4]) / 60;
    if (end <= start) end += 24;
    const h = end - start;
    return (h > 0 && h <= 24) ? h : 1;
  };

  rows.forEach(row => {
    try {
      const rowDateRaw = getVal(row, "Date");
      if (!rowDateRaw) return;
      
      let rowDateStr = (rowDateRaw instanceof Date) ? isoDateGMT7_(rowDateRaw) : String(rowDateRaw).trim().substring(0, 10);
      
      if (rowDateStr >= startDate && rowDateStr <= endDate) {
        const shiftName = String(getVal(row, "Shift") || "A").trim();
        let shiftType = String(getVal(row, "Shift_Type") || "Day").trim();
        if (shiftType === "Morning") shiftType = "Day"; 

        if (filterShift !== "All" && shiftName !== filterShift) return;
        if (filterType !== "All" && shiftType !== filterType) return;

        const machine = String(getVal(row, "Machine") || "Unknown").trim();
        const product = String(getVal(row, "Product") || "Unknown").trim();
        const hour = String(getVal(row, "Hour") || "-").trim();
        
        const fg = parseInt(getVal(row, "FG")) || 0;
        const ngKg = parseFloat(getVal(row, "NG_Total")) || 0;
        const ngPcs = getPcsFromKg(product, ngKg);
        const batchId = String(getVal(row, "Batch_ID") || "").trim();
        const isSortPostedRow = batchId.indexOf("SORT-") === 0;
        const jobOrder = String(getVal(row, "Job_Order") || "").trim();

        if (jobOrder) {
          if (!result.jobOrderData[jobOrder]) {
            result.jobOrderData[jobOrder] = {
              fg: 0, ngPcs: 0, ngKg: 0,
              fgProd: 0, ngPcsProd: 0,   // ยอดจากเครื่อง
              fgSort: 0, ngPcsSort: 0,   // ยอดที่มาจากผล Sort (แถว SORT-)
              ngNetPcs: 0, accountedPcs: 0,
              products: {}, machines: {}, dates: {}
            };
          }
          const jd = result.jobOrderData[jobOrder];
          jd.fg += fg;
          jd.ngKg += ngKg;
          jd.ngPcs += ngPcs;
          if (isSortPostedRow) { jd.fgSort += fg; jd.ngPcsSort += ngPcs; }
          else { jd.fgProd += fg; jd.ngPcsProd += ngPcs; }
          jd.products[product] = (jd.products[product] || 0) + fg;
          jd.machines[machine] = (jd.machines[machine] || 0) + fg;
          jd.dates[rowDateStr] = (jd.dates[rowDateStr] || 0) + fg;
        }
        
        let details = []; try { const j = getVal(row, "NG_Details_JSON"); if(j) details = JSON.parse(j); } catch (e) {}

        result.totalFg += fg;
        result.totalFgKg += fg * getWeightPerPc(product);
        result.totalNgKg += ngKg;
        result.totalNgPcs += ngPcs;

        if (!dailyStats[rowDateStr]) dailyStats[rowDateStr] = { fg: 0, ng: 0, sortPostedFg: 0, sortPostedNg: 0, ngBreakdown: {}, byModel: {} };
        dailyStats[rowDateStr].fg += fg;
        dailyStats[rowDateStr].ng += ngPcs;
        if (isSortPostedRow) {
          dailyStats[rowDateStr].sortPostedFg += fg;
          dailyStats[rowDateStr].sortPostedNg += ngPcs;
        }
        if (!dailyStats[rowDateStr].byModel[product]) dailyStats[rowDateStr].byModel[product] = { fg: 0, ng: 0, sortPostedFg: 0, sortPostedNg: 0 };
        dailyStats[rowDateStr].byModel[product].fg += fg;
        dailyStats[rowDateStr].byModel[product].ng += ngPcs;
        if (isSortPostedRow) {
          dailyStats[rowDateStr].byModel[product].sortPostedFg += fg;
          dailyStats[rowDateStr].byModel[product].sortPostedNg += ngPcs;
        }

        const hIdx = displayLabels.indexOf(hour);
        if (hIdx !== -1) {
           result.hourlyData[hIdx] += fg;
           result.hourlyNgPcsData[hIdx] += ngPcs;
           
           if (!result.hourlyByModel[product]) {
               result.hourlyByModel[product] = { fg: Array(displayLabels.length).fill(0), ng: Array(displayLabels.length).fill(0) };
           }
           result.hourlyByModel[product].fg[hIdx] += fg;
           result.hourlyByModel[product].ng[hIdx] += ngPcs;

           // ชั่วโมง-เครื่อง: นับ (เครื่อง|ช่วงเวลา) ครั้งเดียวต่อวัน แล้วบวกความยาวช่วง
           const mhKey = machine + "|" + hour;
           const slotH = getSlotHours(hour);
           if (!workHourSeenByDate[rowDateStr]) { workHourSeenByDate[rowDateStr] = {}; workHoursByDate[rowDateStr] = 0; }
           if (!workHourSeenByDate[rowDateStr][mhKey]) { workHourSeenByDate[rowDateStr][mhKey] = true; workHoursByDate[rowDateStr] += slotH; }
           if (!workHourSeenByDateModel[rowDateStr]) { workHourSeenByDateModel[rowDateStr] = {}; workHoursByDateModel[rowDateStr] = {}; }
           if (!workHourSeenByDateModel[rowDateStr][product]) { workHourSeenByDateModel[rowDateStr][product] = {}; workHoursByDateModel[rowDateStr][product] = 0; }
           if (!workHourSeenByDateModel[rowDateStr][product][mhKey]) { workHourSeenByDateModel[rowDateStr][product][mhKey] = true; workHoursByDateModel[rowDateStr][product] += slotH; }
        }

        if (!result.machineData[machine]) {
          result.machineData[machine] = { 
            fg: 0, ngTotalPcs: 0, ngTotalKg: 0, 
            ngBreakdownPcs: {}, ngBreakdownKg: {}, remarks: [],
            hourlyFg: Array(displayLabels.length).fill(0), 
            hourlyNgPcs: Array(displayLabels.length).fill(0),
            hourlyNgBreakdown: Array(displayLabels.length).fill(null).map(() => ({})), 
            daily: {}, maintenanceLogs: [] 
          };
        }
        
        result.machineData[machine].fg += fg;
        result.machineData[machine].ngTotalKg += ngKg;
        result.machineData[machine].ngTotalPcs += ngPcs;
        if (!result.machineData[machine].byModel) result.machineData[machine].byModel = {};
        if (!result.machineData[machine].byModel[product]) {
          result.machineData[machine].byModel[product] = { fg: 0, ngPcs: 0, ngKg: 0 };
        }
        result.machineData[machine].byModel[product].fg += fg;
        result.machineData[machine].byModel[product].ngPcs += ngPcs;
        result.machineData[machine].byModel[product].ngKg += ngKg;
        
        if (hIdx !== -1) {
            result.machineData[machine].hourlyFg[hIdx] += fg;
            result.machineData[machine].hourlyNgPcs[hIdx] += ngPcs;
        }

        if (!result.machineData[machine].daily[rowDateStr]) {
            result.machineData[machine].daily[rowDateStr] = { fg: 0, ngPcs: 0, ngBreakdown: {} };
        }
        result.machineData[machine].daily[rowDateStr].fg += fg;
        result.machineData[machine].daily[rowDateStr].ngPcs += ngPcs;

        if (!result.productData[product]) result.productData[product] = { fg: 0, ngTotalPcs: 0, ngTotalKg: 0, ngBreakdownPcs: {} };
        result.productData[product].fg += fg;
        result.productData[product].ngTotalPcs += ngPcs;
        result.productData[product].ngTotalKg += ngKg;

        details.forEach(item => {
          if (item.type) {
            const itemKg = parseFloat(item.qty) || 0;
            const itemPcs = getPcsFromKg(product, itemKg);
            const typeTrimmed = capitalizeFirst(item.type);
            
            ngTempMapKg[typeTrimmed] = (ngTempMapKg[typeTrimmed] || 0) + itemKg;
            ngTempMapPcs[typeTrimmed] = (ngTempMapPcs[typeTrimmed] || 0) + itemPcs;
            
            result.machineData[machine].ngBreakdownKg[typeTrimmed] = (result.machineData[machine].ngBreakdownKg[typeTrimmed] || 0) + itemKg;
            result.machineData[machine].ngBreakdownPcs[typeTrimmed] = (result.machineData[machine].ngBreakdownPcs[typeTrimmed] || 0) + itemPcs;
            
            if (hIdx !== -1) {
                result.machineData[machine].hourlyNgBreakdown[hIdx][typeTrimmed] = 
                    (result.machineData[machine].hourlyNgBreakdown[hIdx][typeTrimmed] || 0) + itemPcs;
            }

            result.machineData[machine].daily[rowDateStr].ngBreakdown[typeTrimmed] = (result.machineData[machine].daily[rowDateStr].ngBreakdown[typeTrimmed] || 0) + itemPcs;
            result.productData[product].ngBreakdownPcs[typeTrimmed] = (result.productData[product].ngBreakdownPcs[typeTrimmed] || 0) + itemPcs;
            dailyStats[rowDateStr].ngBreakdown[typeTrimmed] = (dailyStats[rowDateStr].ngBreakdown[typeTrimmed] || 0) + itemPcs;
            
            if (item.remark) result.machineData[machine].remarks.push(`[${typeTrimmed}] ${item.remark}`);
          }
        });
      }
    } catch (e) { console.log("Row error: " + e); }
  });

  // สรุปยอด Job Order ในช่วงที่เลือกแบบไม่นับซ้ำ (NG หลัง Sort อยู่ใน NG ตอนผลิตแล้ว)
  Object.keys(result.jobOrderData).forEach(jo => {
    const jd = result.jobOrderData[jo];
    // NG จากเครื่องและ NG หลังคัด เป็นคนละก้อน (ของที่ส่งคัดยังไม่เคยถูกบันทึกเป็น NG)
    jd.ngNetPcs = jd.ngPcsProd + jd.ngPcsSort;
    jd.accountedPcs = jd.fg + jd.ngNetPcs;
  });

  // ยอดงาน Sorting ของแต่ละ Job Order เฉพาะช่วงวันที่ที่เลือก
  try {
    result.jobOrderSortData = getSortingByJobOrder_({ start: startDate, end: endDate });
  } catch (e) { result.jobOrderSortData = {}; }

  // แนบรายการ Job Order (แผน + ยอดจริง) ไปกับ Dashboard เพื่อใช้ในรายงาน
  try {
    result.jobOrders = getJobOrders_({ start: startDate, end: endDate, includeOpen: true });
  } catch (e) { result.jobOrders = []; }

  result.ngLabels = Object.keys(ngTempMapPcs);
  result.ngValuesPcs = Object.values(ngTempMapPcs);
  result.ngValuesKg = result.ngLabels.map(label => ngTempMapKg[label]);

  // === อ่านยอดงานรอ Sorting (Pending/Rejected) + ผลการ Sort จริง (Completed/Wait QC) แยกตามวันที่ ===
// === อ่านยอดงานรอ Sorting และผล Sort จริง พร้อมคำนวณค่าน้ำหนักอาการ (Dynamic Weights) ===
 // === อ่านยอดงานรอ Sorting และผล Sort จริง พร้อมคำนวณค่าน้ำหนักอาการ (Dynamic Weights) ===
  const pendingSortByDate = {};
  const sortResultByDate = {};   // เก็บผล sort จริง: { fgPcs, ngPcs }
  const sortByModelDate = {};    // ผล sort แยกตามรุ่น+วัน: date → { product → { fg, ng } }
  const sortResultByMachine = {}; // แยกตามเครื่อง+วัน
  const sortYieldBySymptom = {};  // อัตรา sort แยกตามอาการ: symptom → { fgPcs, ngPcs }
  const pendingByDateSymptom = {}; // pending แยกตามวัน+อาการ: date → [ { symptom, pcs } ]
  const pendingByDateModel = {};   // pending แยกตามวัน+รุ่น: date → { product → { qty, fromFg, fromNg } }
  let globalSortFg = 0, globalSortNg = 0;

  const symptomRawStats = {}; // เก็บค่าดิบของงานคัดแยกตามอาการ
  const dynamicSymptomWeights = {}; // เก็บ % การได้ FG ของแต่ละอาการ

  try {
    const sortSheet = ss.getSheetByName("Sorting_Data");
    if (sortSheet && sortSheet.getLastRow() > 1) {
      const sortData = readSheetValues_(sortSheet);
      const sHeaders = sortData[0];
      const sCol = {};
      sHeaders.forEach((name, idx) => sCol[name.toString().trim().toLowerCase()] = idx);

      for (let i = 1; i < sortData.length; i++) {
        const sRow = sortData[i];
        const sStatus = String(sRow[sCol["status"]] || "").trim();
        if (!sStatus || sStatus === "Deleted") continue;

        const sDateRaw = sRow[sCol["date"]];
        if (!sDateRaw) continue;
        let sDateStr = "";
        if (sDateRaw instanceof Date && !isNaN(sDateRaw.getTime())) {
          // Sorting_Data วันที่ถูก lock ไว้ถูกต้องแล้วจาก frontend — ไม่ต้องตัดวัน 08:00 ซ้ำ
          const sIso = isoDateGMT7_(sDateRaw);
          let yyyy = parseInt(sIso.substring(0, 4));
          if (yyyy > 2500) yyyy -= 543;
          sDateStr = yyyy + sIso.substring(4);
        } else {
          const sDateParts = String(sDateRaw).trim().split(" ");
          sDateStr = sDateParts[0].substring(0, 10);
          // แปลง พ.ศ. ถ้ามี
          const sYear = parseInt(sDateStr.substring(0, 4)) || 0;
          if (sYear > 2500) sDateStr = (sYear - 543) + sDateStr.substring(4);
        }

        if (sDateStr < startDate || sDateStr > endDate) continue;

        const sQtyRaw = String(sRow[sCol["qty"]] || "").trim();
        const sProduct = String(sRow[sCol["product"]] || "").trim();
        const sSymptom = String(sRow[sCol["symptom"]] || "").trim();
        const pParts = sProduct.split(" : ");
        const machineName = pParts[0] ? pParts[0].trim() : "";
        const prodName = pParts[1] ? pParts[1].trim() : sProduct;

        // 🌟 งาน Pending/Rejected → ยอดรอ sort
        if (sStatus === "Pending" || sStatus === "Rejected") {
          const numVal = parseFloat(sQtyRaw) || 0;
          let pcs = 0;
          if (numVal > 0) {
            if (sQtyRaw.toLowerCase().includes("kg")) {
              pcs = getPcsFromKg(prodName, numVal);
            } else {
              pcs = Math.round(numVal);
            }
          }
          if (pcs > 0) {
            // แหล่งที่มาของงานรอคัด: "พบที่: FG/RTV" = ของที่เคยนับเป็น FG ไปแล้ว
            // (ใช้กติกาเดียวกับตอน QC อนุมัติที่หัก FG ออก) ที่เหลือ = ของที่นับเป็น NG ตั้งแต่หน้าเครื่อง
            const sRemark = (sCol["remark"] !== undefined) ? String(sRow[sCol["remark"]] || "") : "";
            const fromFgSide = /พบที่:\s*(FG|RTV)/i.test(sRemark);

            if (!pendingSortByDate[sDateStr]) pendingSortByDate[sDateStr] = { qty: 0, fromFg: 0, fromNg: 0 };
            pendingSortByDate[sDateStr].qty += pcs;
            if (fromFgSide) pendingSortByDate[sDateStr].fromFg += pcs;
            else pendingSortByDate[sDateStr].fromNg += pcs;

            // pending แยกตามรุ่น (ใช้กับกราฟ Daily Output ที่กรองรุ่นได้)
            if (!pendingByDateModel[sDateStr]) pendingByDateModel[sDateStr] = {};
            if (!pendingByDateModel[sDateStr][prodName]) pendingByDateModel[sDateStr][prodName] = { qty: 0, fromFg: 0, fromNg: 0 };
            pendingByDateModel[sDateStr][prodName].qty += pcs;
            if (fromFgSide) pendingByDateModel[sDateStr][prodName].fromFg += pcs;
            else pendingByDateModel[sDateStr][prodName].fromNg += pcs;
            // pending per symptom per date
            if (!pendingByDateSymptom[sDateStr]) pendingByDateSymptom[sDateStr] = [];
            pendingByDateSymptom[sDateStr].push({ symptom: sSymptom, pcs: pcs });
            // pending per machine
            if (machineName) {
              const pmKey = machineName + "|" + sDateStr;
              if (!sortResultByMachine[pmKey]) sortResultByMachine[pmKey] = { fgPcs: 0, ngPcs: 0 };
              if (!sortResultByMachine[pmKey].pendingPcs) sortResultByMachine[pmKey].pendingPcs = 0;
              sortResultByMachine[pmKey].pendingPcs += pcs;
              // เก็บ pending แยกตามอาการจริง
              if (sSymptom) {
                if (!sortResultByMachine[pmKey].pendingBySymptom) sortResultByMachine[pmKey].pendingBySymptom = {};
                sortResultByMachine[pmKey].pendingBySymptom[sSymptom] = (sortResultByMachine[pmKey].pendingBySymptom[sSymptom] || 0) + pcs;
              }
            }
          }
        }

        // 🌟 งาน Completed/Wait QC → ผลการ Sort จริง (มี FG/NG)
        if (sStatus === "Completed" || sStatus === "Wait QC") {
          const fgRaw = String(sRow[sCol["fg_qty"]] || "").trim();
          const ngRaw = String(sRow[sCol["ng_qty"]] || "").trim();

          const fgVal = parseFloat(fgRaw) || 0;
          const ngVal = parseFloat(ngRaw) || 0;
          let fgPcs = 0, ngPcs = 0;
          if (fgVal > 0) { fgPcs = fgRaw.toLowerCase().includes("kg") ? getPcsFromKg(prodName, fgVal) : Math.round(fgVal); }
          if (ngVal > 0) { ngPcs = ngRaw.toLowerCase().includes("kg") ? getPcsFromKg(prodName, ngVal) : Math.round(ngVal); }

          if (fgPcs > 0 || ngPcs > 0) {
            if (!sortResultByDate[sDateStr]) sortResultByDate[sDateStr] = { fgPcs: 0, ngPcs: 0 };
            sortResultByDate[sDateStr].fgPcs += fgPcs;
            sortResultByDate[sDateStr].ngPcs += ngPcs;
            // ผล sort แยกตามรุ่น (ใช้สำหรับ filter รุ่นในกราฟ Daily Output)
            if (!sortByModelDate[sDateStr]) sortByModelDate[sDateStr] = {};
            if (!sortByModelDate[sDateStr][prodName]) sortByModelDate[sDateStr][prodName] = { fg: 0, ng: 0 };
            sortByModelDate[sDateStr][prodName].fg += fgPcs;
            sortByModelDate[sDateStr][prodName].ng += ngPcs;
            globalSortFg += fgPcs;
            globalSortNg += ngPcs;

            // อัตรา sort แยกตามอาการ
            if (sSymptom) {
              if (!sortYieldBySymptom[sSymptom]) sortYieldBySymptom[sSymptom] = { fgPcs: 0, ngPcs: 0 };
              sortYieldBySymptom[sSymptom].fgPcs += fgPcs;
              sortYieldBySymptom[sSymptom].ngPcs += ngPcs;
            }

            // แยกตามเครื่อง
            if (machineName) {
              const mKey = machineName + "|" + sDateStr;
              if (!sortResultByMachine[mKey]) sortResultByMachine[mKey] = { fgPcs: 0, ngPcs: 0 };
              sortResultByMachine[mKey].fgPcs += fgPcs;
              sortResultByMachine[mKey].ngPcs += ngPcs;
            }

            // เก็บสถิติแยกตามอาการ
            if (sSymptom) {
                if (!symptomRawStats[sSymptom]) symptomRawStats[sSymptom] = { fg: 0, total: 0 };
                symptomRawStats[sSymptom].fg += fgPcs;
                symptomRawStats[sSymptom].total += (fgPcs + ngPcs);
            }
          }
        }
      }
    }
  } catch (sortErr) {
    console.error("Error reading sorting data for trend: " + sortErr.toString());
  }

  // คำนวณค่าน้ำหนักอาการส่งไปให้หน้าเว็บ
  Object.keys(symptomRawStats).forEach(symp => {
      if (symptomRawStats[symp].total > 0) {
          dynamicSymptomWeights[symp] = parseFloat((symptomRawStats[symp].fg / symptomRawStats[symp].total).toFixed(4));
      }
  });
  result.dynamicSymptomWeights = dynamicSymptomWeights;

  // 🌟 ดึงข้อมูลเปลี่ยนม้วน (Coil Changes) จาก RawMaterial — นับจำนวนครั้งต่อวัน+แยกเครื่อง 🌟
  const coilChangesByDate = {};       // date → total count
  const coilChangesByDateMachine = {}; // date → { machine: count }
  try {
    const rmSheet = ss.getSheetByName("RawMaterial");
    if (rmSheet && rmSheet.getLastRow() > 1) {
      const rmData = rmSheet.getDataRange().getValues();
      // Column A = Date Time, F = Machine
      for (let i = 1; i < rmData.length; i++) {
        const rmDateRaw = rmData[i][0]; // Column A: Date Time
        const rmMachine = String(rmData[i][5] || "").trim(); // Column F: Machine
        if (!rmDateRaw) continue;
        let rmDateStr = "";
        if (rmDateRaw instanceof Date && !isNaN(rmDateRaw.getTime())) {
          // ตัดวัน 08:00 — ก่อน 08:00 นับเป็นวันก่อนหน้า
          let rmShiftDate = new Date(rmDateRaw.getTime());
          let rmHour = hourGMT7_(rmShiftDate);
          if (rmHour < 8) rmShiftDate.setDate(rmShiftDate.getDate() - 1);
          rmDateStr = isoDateGMT7_(rmShiftDate);
        } else {
          const rmStr = String(rmDateRaw).trim();
          const rmParts = rmStr.split(" ");
          rmDateStr = rmParts[0].substring(0, 10);
          if (rmParts[1]) {
            const rmH = parseInt(rmParts[1].split(":")[0]) || 0;
            if (rmH < 8) {
              const tmpD = new Date(rmDateStr + "T00:00:00");
              tmpD.setDate(tmpD.getDate() - 1);
              rmDateStr = tmpD.getFullYear() + "-" + String(tmpD.getMonth() + 1).padStart(2, '0') + "-" + String(tmpD.getDate()).padStart(2, '0');
            }
          }
        }
        if (rmDateStr < startDate || rmDateStr > endDate) continue;
        // รวมยอดทั้งวัน
        if (!coilChangesByDate[rmDateStr]) coilChangesByDate[rmDateStr] = 0;
        coilChangesByDate[rmDateStr]++;
        // แยกตามเครื่อง
        if (rmMachine) {
          if (!coilChangesByDateMachine[rmDateStr]) coilChangesByDateMachine[rmDateStr] = {};
          coilChangesByDateMachine[rmDateStr][rmMachine] = (coilChangesByDateMachine[rmDateStr][rmMachine] || 0) + 1;
        }
      }
    }
  } catch (rmErr) {
    console.error("Error reading RawMaterial: " + rmErr.toString());
  }

  const globalSortTotal = globalSortFg + globalSortNg;
  const globalSortNgRatio = globalSortTotal > 0 ? (globalSortNg / globalSortTotal) : 0.5;

  const sortedDates = Object.keys(dailyStats).sort();
  Object.keys(pendingSortByDate).forEach(d => { if (!dailyStats[d]) sortedDates.push(d); });
  sortedDates.sort();
  const uniqueDates = [...new Set(sortedDates)];

  result.dailyTrend = uniqueDates.map(date => {
    const d = dailyStats[date] || { fg: 0, ng: 0, sortPostedFg: 0, sortPostedNg: 0, ngBreakdown: {}, byModel: {} };
    const total = d.fg + d.ng;
    const rate = total > 0 ? ((d.ng / total) * 100).toFixed(2) : 0;
    const pending = pendingSortByDate[date] || null;
    const sortResult = sortResultByDate[date] || null;
    let worstNgRate = null;  
    let bestNgRate = null;   
    let forecastNgRate = null; 
    
    if (pending && pending.qty > 0 && total > 0) {
      const projTotal = total + pending.qty;
      worstNgRate = parseFloat(((( d.ng + pending.qty) / projTotal) * 100).toFixed(2));
      bestNgRate = parseFloat(((d.ng / projTotal) * 100).toFixed(2));
      
      if (d.ngBreakdown && Object.keys(d.ngBreakdown).length > 0 && d.ng > 0) {
          let totalWeightedNgRatio = 0;
          for (const [symp, pcs] of Object.entries(d.ngBreakdown)) {
              const fgRate = dynamicSymptomWeights[symp] !== undefined ? dynamicSymptomWeights[symp] : (1 - globalSortNgRatio);
              const ngRateForSymp = 1 - fgRate;
              const proportion = pcs / d.ng; 
              totalWeightedNgRatio += (proportion * ngRateForSymp);
          }
          const projNg = d.ng + Math.round(pending.qty * totalWeightedNgRatio);
          forecastNgRate = parseFloat(((projNg / projTotal) * 100).toFixed(2));
      } else {
          let ngRatio = globalSortNgRatio;
          if (sortResult && (sortResult.fgPcs + sortResult.ngPcs) > 0) {
            ngRatio = sortResult.ngPcs / (sortResult.fgPcs + sortResult.ngPcs);
          }
          const projNg = d.ng + Math.round(pending.qty * ngRatio);
          forecastNgRate = parseFloat(((projNg / projTotal) * 100).toFixed(2));
      }
    }
    
    const outputByModel = {};
    Object.keys(d.byModel || {}).forEach(modelName => {
      const bm = d.byModel[modelName] || {};
      outputByModel[modelName] = {
        fg: Math.max(0, (bm.fg || 0) - (bm.sortPostedFg || 0)),
        ng: Math.max(0, (bm.ng || 0) - (bm.sortPostedNg || 0))
      };
    });

    return {
      date: date, fg: d.fg, ng: d.ng, ngRate: parseFloat(rate), ngBreakdown: d.ngBreakdown,
      byModel: d.byModel || {},
      dailyOutputProduction: {
        fg: Math.max(0, (d.fg || 0) - (d.sortPostedFg || 0)),
        ng: Math.max(0, (d.ng || 0) - (d.sortPostedNg || 0)),
        excludedSortPostedFg: d.sortPostedFg || 0,
        excludedSortPostedNg: d.sortPostedNg || 0,
        byModel: outputByModel
      },
      pendingSortQty: pending ? pending.qty : 0,
      // แยกที่มาของงานรอคัด เพื่อให้กราฟหักยอดออกจากก้อนที่ถูกต้อง (FG หรือ NG)
      pendingSortFromFg: pending ? (pending.fromFg || 0) : 0,
      pendingSortFromNg: pending ? (pending.fromNg || 0) : 0,
      pendingSortByModel: pendingByDateModel[date] || {},
      worstNgRate: worstNgRate,
      bestNgRate: bestNgRate,
      forecastNgRate: forecastNgRate,
      sortYield: sortResult ? { fg: sortResult.fgPcs, ng: sortResult.ngPcs } : null,
      sortByModel: sortByModelDate[date] || {},
      workHours: Math.round((workHoursByDate[date] || 0) * 10) / 10,
      workHoursByModel: workHoursByDateModel[date] || {},
      coilChanges: coilChangesByDate[date] || 0,
      coilChangesByMachine: coilChangesByDateMachine[date] || {}
    };
  });

  // แยกข้อมูล Sorting โดยตรงตามวันที่บันทึก เพื่อให้รายงานรวมวันที่มีผลคัด
  // แม้วันนั้นไม่มีแถวใน Production_Data หรือมีเพียงสถานะ Wait QC
  const sortingDates = [...new Set([
    ...Object.keys(sortResultByDate),
    ...Object.keys(pendingSortByDate)
  ])].sort();
  result.sortingTrend = sortingDates.map(date => {
    const sorted = sortResultByDate[date] || {};
    const pending = pendingSortByDate[date] || {};
    const modelNames = [...new Set([
      ...Object.keys(sortByModelDate[date] || {}),
      ...Object.keys(pendingByDateModel[date] || {})
    ])];
    const byModel = {};
    modelNames.forEach(model => {
      const modelSorted = (sortByModelDate[date] || {})[model] || {};
      const modelPending = (pendingByDateModel[date] || {})[model] || {};
      byModel[model] = {
        fgPcs: modelSorted.fg || 0,
        ngPcs: modelSorted.ng || 0,
        pendingPcs: modelPending.qty || 0
      };
    });
    return {
      date: date,
      fgPcs: sorted.fgPcs || 0,
      ngPcs: sorted.ngPcs || 0,
      pendingPcs: pending.qty || 0,
      byModel: byModel
    };
  });

  result.globalSortNgRatio = parseFloat((globalSortNgRatio * 100).toFixed(2));
  for (const machine in result.machineData) {
    const mData = result.machineData[machine];
    mData.sortData = {};
    for (const mKey in sortResultByMachine) {
      const parts = mKey.split("|");
      if (parts[0] === machine) {
        mData.sortData[parts[1]] = sortResultByMachine[mKey];
      }
    }
  }

  return result;
}

function debugSheetData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("Production_Data");
  const today = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
  
  if (!sheet) return { error: "Production_Data not found" };
  
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const col = {};
  headers.forEach((h, i) => col[h.toString().trim().toLowerCase()] = i);
  
  const stats = { 
    serverToday: today,
    datesFound: {}, shiftsFound: {}, typesFound: {}, totalRows: values.length - 1
  };
  
  const detailedAnalysis = [];
  for (let i = Math.max(1, values.length - 10); i < values.length; i++) {
      const row = values[i];
      const rawDate = row[col["date"]];
      const dateStr = (rawDate instanceof Date) ? Utilities.formatDate(rawDate, "GMT+7", "yyyy-MM-dd") : String(rawDate).trim().substring(0, 10);
      const shift = String(row[col["shift"]] || "").trim();
      const type = String(row[col["shift_type"]] || "").trim();
      
      stats.datesFound[dateStr] = (stats.datesFound[dateStr] || 0) + 1;
      stats.shiftsFound[shift] = (stats.shiftsFound[shift] || 0) + 1;
      stats.typesFound[type] = (stats.typesFound[type] || 0) + 1;
      
      detailedAnalysis.push({
          row: i + 1, date: dateStr, shift: shift, type: type, fg: row[col["fg"]], ng: row[col["ng_total"]], isMatchToday: dateStr === today
      });
  }

  return { status: "DEBUG_V3.55_Auth", summary: stats, last10Rows: detailedAnalysis };
}


// ==================================================
// 🎯 ประเมินผลงานคัดรายกะ (Sort Shift Evaluation)
// ==================================================
// Sort_Log เก็บทุกครั้งที่ผู้คัดส่งยอดให้ QC (1 แถวต่อ 1 ครั้ง) — เก็บเฉพาะยอดที่คัดในรอบนั้น
// (งานตีกลับที่คัดซ้ำจะนับเฉพาะยอดที่คัดเพิ่ม ไม่นับยอดเดิมซ้ำ)
function appendSortLog_(ss, data, sortRow, getCol, now) {
  const headers = ["Sorted_At", "Job_ID", "Sorter", "Product", "Job_Qty", "FG_Sorted", "NG_Sorted", "Is_Resubmit"];
  let sheet = ss.getSheetByName("Sort_Log");
  if (!sheet) { sheet = ss.insertSheet("Sort_Log"); sheet.appendRow(headers); }
  const prodIdx = getCol("Product");
  const qtyIdx = getCol("Qty");
  // ยอดที่คัดในรอบนี้ ส่งมาจากหน้าเว็บ (sortedFgQty/sortedNgQty) — ถ้าไม่มี (หน้าเว็บเวอร์ชันเก่า) ใช้ยอดที่ส่ง QC
  const fgSorted = data.sortedFgQty !== undefined ? data.sortedFgQty : (data.fgQty || "");
  const ngSorted = data.sortedNgQty !== undefined ? data.sortedNgQty : (data.ngQty || "");
  sheet.appendRow([
    now,
    data.jobId,
    data.closedBy || "",
    prodIdx > -1 ? String(sortRow[prodIdx] || "") : "",
    qtyIdx > -1 ? String(sortRow[qtyIdx] || "") : "",
    String(fgSorted),
    String(ngSorted),
    data.isResubmit ? "TRUE" : "FALSE"
  ]);
}

// แปลงค่าวันเวลาจากชีต (Date object, "d/m/yyyy H:mm[:ss]" พ.ศ./ค.ศ., หรือ "yyyy-MM-dd HH:mm") → "yyyy-MM-dd HH:mm" (GMT+7)
function toSortIsoDateTime_(val) {
  if (!val) return "";
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return "";
    let iso = Utilities.formatDate(val, "GMT+7", "yyyy-MM-dd HH:mm");
    const y = parseInt(iso.substring(0, 4), 10);
    if (y > 2500) iso = String(y - 543) + iso.substring(4);
    return iso;
  }
  const str = String(val).trim().replace(",", "");
  const parts = str.split(/\s+/);
  const d = parts[0] || "";
  let t = parts[1] || "00:00";
  const tp = t.split(":");
  t = String(parseInt(tp[0], 10) || 0).padStart(2, "0") + ":" + String(parseInt(tp[1], 10) || 0).padStart(2, "0");
  let yyyy, mm, dd;
  if (d.indexOf("/") > -1) {
    const p = d.split("/");
    if (p.length !== 3) return "";
    dd = p[0]; mm = p[1]; yyyy = p[2];
    if (yyyy.length === 2) yyyy = "20" + yyyy;
  } else if (d.indexOf("-") > -1) {
    const p = d.split("-");
    if (p.length < 3) return "";
    yyyy = p[0]; mm = p[1]; dd = p[2];
  } else {
    return "";
  }
  let y = parseInt(yyyy, 10);
  if (y > 2500) y -= 543;
  return y + "-" + String(parseInt(mm, 10)).padStart(2, "0") + "-" + String(parseInt(dd, 10)).padStart(2, "0") + " " + t;
}

// ข้อมูลดิบสำหรับรายงานประเมินรายกะ — การคำนวณเป้า/ผลงานทำที่หน้าเว็บ (shift-report.html)
// start/end = "yyyy-MM-dd" (วันของกะ) — กะ Night ล้นไปเช้าวันถัดไป จึงดึงเผื่ออีก 1 วัน
function getSortEvalData_(ss, start, end) {
  const addDays = function(iso, n) {
    const dt = new Date(iso + "T00:00:00+07:00");
    dt.setDate(dt.getDate() + n);
    return Utilities.formatDate(dt, "GMT+7", "yyyy-MM-dd");
  };
  if (!start || !end) {
    const today = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd");
    start = start || today; end = end || today;
  }
  const fromIso = addDays(start, -1);
  const toIso = addDays(end, 2); // < toIso

  // 1) ประวัติการส่งยอดคัด
  const logs = [];
  let firstLogAt = "";
  const logSheet = ss.getSheetByName("Sort_Log");
  if (logSheet && logSheet.getLastRow() > 1) {
    const rows = logSheet.getDataRange().getValues();
    const h = rows[0].map(x => String(x).trim());
    const c = name => h.indexOf(name);
    for (let i = 1; i < rows.length; i++) {
      const at = toSortIsoDateTime_(rows[i][c("Sorted_At")]);
      if (!at) continue;
      if (!firstLogAt || at < firstLogAt) firstLogAt = at;
      if (at < fromIso || at >= toIso) continue;
      logs.push({
        sortedAt: at,
        jobId: String(rows[i][c("Job_ID")] || ""),
        sorter: String(rows[i][c("Sorter")] || ""),
        product: String(rows[i][c("Product")] || ""),
        fgSorted: String(rows[i][c("FG_Sorted")] || ""),
        ngSorted: String(rows[i][c("NG_Sorted")] || ""),
        isResubmit: String(rows[i][c("Is_Resubmit")] || "").toUpperCase() === "TRUE"
      });
    }
  }

  // 2) งานรอ Sort ที่เกี่ยวข้อง (ไว้หางานค้างตอนเริ่มกะ + งานที่เข้ามาระหว่างกะ)
  const jobs = [];
  const symptomByJob = {};
  const modelSet = {}, symptomSet = {}; // รายการรุ่น/อาการที่มีในระบบ ไว้ทำ dropdown ตั้งเป้า
  const sortSheet = ss.getSheetByName("Sorting_Data");
  if (sortSheet && sortSheet.getLastRow() > 1) {
    const rows = sortSheet.getDataRange().getValues();
    const h = rows[0].map(x => String(x).trim().toLowerCase());
    const c = name => h.indexOf(name.toLowerCase());
    const jobCol = c("Job_ID"), dateCol = c("Date"), prodCol = c("Product"), qtyCol = c("Qty");
    const statCol = c("Status"), closedCol = c("Closed_Date"), sympCol = c("Symptom");
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const symptom = sympCol > -1 ? String(r[sympCol] || "").trim() : "";
      if (r[jobCol]) symptomByJob[String(r[jobCol])] = symptom;
      if (symptom) symptomSet[symptom] = true;
      const prodStr = String(r[prodCol] || "");
      const model = (prodStr.indexOf(" : ") > -1 ? prodStr.split(" : ")[1] : prodStr).trim();
      if (model) modelSet[model] = true;
      const status = String(r[statCol] || "").trim();
      if (!status || status === "Deleted") continue;
      const regAt = toSortIsoDateTime_(r[dateCol]);
      if (!regAt || regAt >= toIso) continue;
      const closedAt = closedCol > -1 ? toSortIsoDateTime_(r[closedCol]) : "";
      // งานที่ปิดไปนานแล้วก่อนช่วงรายงาน ไม่ต้องส่งกลับ
      if (status !== "Pending" && status !== "Rejected" && closedAt && closedAt < fromIso) continue;
      jobs.push({
        jobId: String(r[jobCol] || ""),
        regAt: regAt,
        product: String(r[prodCol] || ""),
        symptom: symptom,
        qty: String(r[qtyCol] || ""),
        status: status,
        closedAt: closedAt
      });
    }
  }

  // ใส่อาการ NG ให้แต่ละ log จากชีต Sorting_Data (เป้าแยกตาม รุ่น × อาการ)
  logs.forEach(function(l) { l.symptom = symptomByJob[l.jobId] || ""; });

  // 3) เป้าชิ้น/ชม. ของแต่ละรุ่น × อาการ NG
  const targets = [];
  const tSheet = ss.getSheetByName("Sort_Target");
  if (tSheet && tSheet.getLastRow() > 1) {
    const rows = tSheet.getDataRange().getValues();
    const h = rows[0].map(x => String(x).trim());
    const mCol = h.indexOf("Model");
    const sCol = h.indexOf("Symptom");
    const rCol = h.indexOf("Pcs_Per_Hour");
    for (let i = 1; i < rows.length; i++) {
      const model = String(rows[i][mCol > -1 ? mCol : 0] || "").trim();
      const symptom = sCol > -1 ? String(rows[i][sCol] || "").trim() : "";
      const pcsPerHour = parseFloat(rows[i][rCol > -1 ? rCol : 1]) || 0;
      if (model && pcsPerHour > 0) targets.push({ model: model, symptom: symptom, pcsPerHour: pcsPerHour });
    }
  }

  // อาการ NG จาก master list เดียวกับหน้าลงงานรอ Sort (GET_OPTIONS)
  try { (getUniqueOptionsFromHistory().ngTypes || []).forEach(function(sy) { if (sy) symptomSet[String(sy).trim()] = true; }); } catch (optErr) {}

  return {
    status: "success", logs: logs, jobs: jobs, targets: targets, firstLogAt: firstLogAt,
    models: Object.keys(modelSet).sort(),
    symptoms: Object.keys(symptomSet).sort()
  };
}

// ==================================================
// 👥 Manpower Report — รายชื่อพนักงานเข้างาน / เข้า OT (จากแท็บ Attendance_JR ที่ IMPORTRANGE มา)
// ==================================================
// token     = username ของผู้ที่ login อยู่ (ระบบนี้ไม่มี session token — ต้องมีค่าเท่านั้นจึงจะอ่านได้)
// dateRange = { start: 'yyyy-mm-dd', end: 'yyyy-mm-dd' } | 'all' | { all: true }
// คืนค่า: { status, subDepartment, sheet, missing, message?, people[], byDate[], workCount, otCount, range }
function getManpowerReport(token, dateRange) {
  const cfg = (APP_CONFIG && APP_CONFIG.ATTENDANCE) || {};
  const sheetName = String(cfg.SHEET || "Attendance_JR");
  const subDept = String(cfg.SUB_DEPARTMENT || "");
  const base = {
    status: "success", subDepartment: subDept, sheet: sheetName, missing: false,
    people: [], byDate: [], workCount: 0, otCount: 0
  };

  if (!String(token == null ? "" : token).trim()) {
    return { status: "error", message: "กรุณาเข้าสู่ระบบก่อน", subDepartment: subDept, sheet: sheetName, missing: false,
      people: [], byDate: [], workCount: 0, otCount: 0 };
  }

  const range = parseReportDateRange_(dateRange);
  base.range = range;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    base.missing = true;
    base.message = "ไม่พบแท็บ \"" + sheetName + "\" — สร้างแท็บแล้วใส่ IMPORTRANGE ที่ A1";
    return base;
  }

  const rows = sheet.getDataRange().getValues();
  if (!rows || rows.length === 0) {
    base.missing = true;
    base.message = "แท็บ \"" + sheetName + "\" ยังไม่มีข้อมูล (ตรวจสอบสูตร IMPORTRANGE / การอนุญาตเข้าถึง)";
    return base;
  }

  const norm = function(v) { return String(v == null ? "" : v).replace(/\s+/g, "").toLowerCase(); };
  const headers = rows[0].map(norm);
  const col = function(name) { return headers.indexOf(norm(name)); };
  const c = {
    date: col("WorkDate"), user: col("Username"), name: col("Name"),
    type: col("Type"), sub: col("SubDepartment"), pos: col("Position")
  };
  const need = ["date", "user", "type", "sub"].filter(function(k) { return c[k] === -1; });
  if (need.length) {
    base.missing = true;
    base.message = "แท็บ \"" + sheetName + "\" ไม่มีคอลัมน์ที่ต้องใช้: " +
      need.map(function(k) { return ({ date: "WorkDate", user: "Username", type: "Type", sub: "SubDepartment" })[k]; }).join(", ");
    return base;
  }

  const wantSub = norm(subDept);
  const seen = {};          // date|id|type → นับครั้งเดียว
  const peopleMap = {};     // id → { employeeId, name, position, workDays, otDays }
  const dateMap = {};       // date → { work: {id:1}, ot: {id:1} }
  const workIds = {}, otIds = {};

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (norm(r[c.sub]) !== wantSub) continue;
    const type = norm(r[c.type]);
    if (type !== "work" && type !== "ot") continue;
    const id = String(r[c.user] == null ? "" : r[c.user]).trim();
    if (!id) continue;
    const d = normalizeAttendanceDate_(r[c.date]);
    if (!d) continue;
    if (!range.all && (d < range.start || d > range.end)) continue;

    const key = d + "|" + id.toLowerCase() + "|" + type;
    if (seen[key]) continue;
    seen[key] = true;

    const pKey = id.toLowerCase();
    if (!peopleMap[pKey]) {
      peopleMap[pKey] = { employeeId: id, name: "", position: "", workDays: 0, otDays: 0 };
    }
    const p = peopleMap[pKey];
    const nm = c.name > -1 ? String(r[c.name] == null ? "" : r[c.name]).trim() : "";
    const ps = c.pos > -1 ? String(r[c.pos] == null ? "" : r[c.pos]).trim() : "";
    if (nm) p.name = nm;
    if (ps) p.position = ps;
    if (type === "work") { p.workDays++; workIds[pKey] = true; }
    else { p.otDays++; otIds[pKey] = true; }

    if (!dateMap[d]) dateMap[d] = { work: 0, ot: 0 };
    dateMap[d][type]++;
  }

  const isLeader = function(p) { return /leader/i.test(p.position || "") ? 0 : 1; };
  base.people = Object.keys(peopleMap).map(function(k) { return peopleMap[k]; }).sort(function(a, b) {
    const la = isLeader(a), lb = isLeader(b);
    if (la !== lb) return la - lb;
    const na = (a.name || a.employeeId).toLowerCase(), nb = (b.name || b.employeeId).toLowerCase();
    return na < nb ? -1 : (na > nb ? 1 : 0);
  });
  base.byDate = Object.keys(dateMap).sort().map(function(d) { return { date: d, work: dateMap[d].work, ot: dateMap[d].ot }; });
  base.workCount = Object.keys(workIds).length;
  base.otCount = Object.keys(otIds).length;
  return base;
}

// ตัวแปลงช่วงวันที่ของรายงาน (ใช้กติกาเดียวกับ GET_DASHBOARD: ไม่ระบุ = วันนี้, 'all' = ไม่กรองวัน)
function parseReportDateRange_(dateRange) {
  if (dateRange === "all" || (dateRange && (dateRange.all === true || dateRange.range === "all"))) {
    return { all: true, start: "", end: "" };
  }
  const today = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd");
  let start = normalizeAttendanceDate_(dateRange && dateRange.start) || today;
  let end = normalizeAttendanceDate_(dateRange && dateRange.end) || start;
  if (start > end) { const t = start; start = end; end = t; }
  return { all: false, start: start, end: end };
}

// WorkDate → 'yyyy-mm-dd' (Date ใช้เวลา Asia/Bangkok, ข้อความรองรับ yyyy-mm-dd และ d/m/yyyy, ปี พ.ศ. → ค.ศ.)
function normalizeAttendanceDate_(v) {
  if (v == null || v === "") return "";
  const pad = function(n) { return String(n).padStart(2, "0"); };
  const fixYear = function(y) { y = parseInt(y, 10) || 0; if (y > 0 && y < 100) y += 2000; if (y > 2500) y -= 543; return y; };
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return "";
    const s = Utilities.formatDate(v, "Asia/Bangkok", "yyyy-MM-dd");
    return fixYear(s.substring(0, 4)) + s.substring(4);
  }
  const text = String(v).trim();
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return fixYear(m[1]) + "-" + pad(m[2]) + "-" + pad(m[3]);
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return fixYear(m[3]) + "-" + pad(m[2]) + "-" + pad(m[1]);
  return "";
}

// ==================================================
// ⏱️ Machine_Check: Check_Time รูปแบบเดียวทั้งคอลัมน์ = ข้อความ "HH:mm:ss"
// ==================================================
// รับ "8:24" / "08:24" / "08:24:07" / "08.24" / "8:24:07 PM" → "08:24:00" / "08:24:07" / "20:24:07" · ค่าไม่ถูกต้อง → ""
function normalizeCheckTime_(v) {
  const m = String(v == null ? "" : v).trim().replace(/^'/, "").match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s*([AaPp])\.?[Mm]\.?)?$/);
  if (!m) return "";
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10), ss = m[3] ? parseInt(m[3], 10) : 0;
  if (m[4]) { const pm = /p/i.test(m[4]); if (hh === 12) hh = pm ? 12 : 0; else if (pm) hh += 12; }
  if (hh > 23 || mm > 59 || ss > 59) return "";
  const p2 = function(n) { return String(n).padStart(2, "0"); };
  return p2(hh) + ":" + p2(mm) + ":" + p2(ss);
}

// แปลงทั้งคอลัมน์ Check_Time ให้เป็นข้อความ HH:mm:ss (อ่านจากค่าที่แสดงในชีต) — เขียนเฉพาะเมื่อมีแถวที่ต้องแก้
// คืนจำนวนแถวที่แก้ · ค่าเดิมที่มีแค่ HH:mm (ไม่รู้วินาทีจริง) จะเติม ":00"
function fixMachineCheckTimeColumn_(sheet) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
  const col = headers.indexOf("Check_Time");
  if (col === -1) return 0;
  const range = sheet.getRange(2, col + 1, sheet.getLastRow() - 1, 1);
  const shown = range.getDisplayValues();
  const raw = range.getValues();
  let changed = 0;
  const out = shown.map(function(r, i) {
    const t = normalizeCheckTime_(r[0]);
    if (!t) return [raw[i][0]];                       // ค่าว่าง/แปลก — คงไว้ตามเดิม
    if (raw[i][0] !== t) changed++;
    return [t];
  });
  if (!changed) return 0;
  range.setNumberFormat("@");                          // เก็บเป็นข้อความ ชิดซ้ายเหมือนกันทั้งคอลัมน์
  range.setValues(out);
  SpreadsheetApp.flush();
  return changed;
}

// รันเองครั้งเดียวจาก Apps Script editor ได้ (ปกติระบบแก้ให้อัตโนมัติตอนมีการบันทึก/นำเข้า Machine Check)
function fixMachineCheckTimes() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Machine_Check");
  const n = fixMachineCheckTimeColumn_(sheet);
  Logger.log("Machine_Check: แก้ Check_Time เป็น HH:mm:ss แล้ว " + n + " แถว");
  return n;
}


// Inspector ของ Machine_Check = "SESA ชื่อ" (เช่น "65003 พีรพล") — แทนคอลัมน์ SESA ที่เลิกใช้
function machineCheckInspector_(sesa, name) {
  sesa = String(sesa || "").trim();
  name = String(name || "").trim();
  if (!sesa) return name;
  if (name.indexOf(sesa) === 0) return name;           // มีเลข SESA นำหน้าอยู่แล้ว
  name = name.replace(/^\d{3,}\s*/, "");             // ชื่อมีเลขคนอื่นนำหน้า → ใช้ SESA ที่ตรวจจริง
  return name ? sesa + " " + name : sesa;
}

// รันเองครั้งเดียวจาก Apps Script editor: ลบคอลัมน์ SESA และ Recorded_By ออกจากแท็บ Machine_Check
// ก่อนลบ จะย้ายเลข SESA ไปไว้หน้าชื่อในช่อง Inspector (ถ้ายังไม่มี) เพื่อไม่ให้ข้อมูลผู้ตรวจหาย
function removeMachineCheckSesaColumns() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Machine_Check");
  if (!sheet) { Logger.log("ไม่พบแท็บ Machine_Check"); return 0; }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const iSesa = headers.indexOf("SESA"), iInsp = headers.indexOf("Inspector");
    let moved = 0;
    if (iSesa > -1 && iInsp > -1 && sheet.getLastRow() > 1) {
      const n = sheet.getLastRow() - 1;
      const sesaVals = sheet.getRange(2, iSesa + 1, n, 1).getDisplayValues();
      const inspRange = sheet.getRange(2, iInsp + 1, n, 1);
      const insp = inspRange.getValues();
      const out = insp.map(function(r, i) {
        const v = machineCheckInspector_(String(sesaVals[i][0]).replace(/^'/, "").trim(), r[0]);
        if (v !== String(r[0] == null ? "" : r[0]).trim()) moved++;
        return [v];
      });
      if (moved) inspRange.setValues(out);
    }
    // ลบจากคอลัมน์ขวาไปซ้าย ตำแหน่งจะได้ไม่เลื่อน
    const del = ["SESA", "Recorded_By"].map(h => headers.indexOf(h)).filter(i => i > -1).sort((a, b) => b - a);
    del.forEach(function(i) { sheet.deleteColumn(i + 1); });
    SpreadsheetApp.flush();
    Logger.log("ย้าย SESA เข้า Inspector " + moved + " แถว · ลบคอลัมน์ " + del.length + " คอลัมน์");
    return del.length;
  } finally {
    lock.releaseLock();
  }
}

// =====================================================================
// ซ่อมวันที่ของแถว SORT- ใน Production_Data ที่ถูกตัดวัน 08:00 ซ้ำ
// ---------------------------------------------------------------------
// ก่อนแก้ (พ.ย. 2026) งาน Sorting ที่บันทึกช่วง 00:00-07:59 ลง Production_Data ผิดไป 1 วัน
// เพราะหน้า Sorting ล็อกวันผลิตให้แล้ว แต่ตอน QC อนุมัติ backend ตัดวันอีกรอบ
// ฟังก์ชันนี้ "ไม่ทำงานเอง" ต้องกด Run ในหน้า Apps Script:
//   1) repairSortProductionDatesDryRun  — ดูรายการที่จะเปลี่ยน (ไม่แก้ข้อมูล) ผลอยู่ในชีต Sort_Date_Repair_Log
//   2) repairSortProductionDatesApply   — แก้จริง (เก็บค่าเดิมไว้ในชีต Sort_Date_Repair_Log เพื่อย้อนกลับ)
// แก้เฉพาะแถวที่วันผลิตจริง (จากใบงาน Sorting) ตั้งแต่ SORT_DATE_REPAIR_FROM เป็นต้นไป
// และมีรูปแบบ "ผิดเพราะตัดซ้ำ" เท่านั้น: เวลา < 08:00 และวันที่ใน Production_Data = วันผลิต - 1
// แถวที่ถูกแก้ด้วยมือแล้ว (วันตรงกับใบงานแล้ว) จะไม่ถูกแตะ แถวที่ผิดแบบอื่นแสดงเป็น REVIEW และไม่ถูกแก้
// รันซ้ำได้ ผลเหมือนเดิม
// =====================================================================
const SORT_DATE_REPAIR_FROM = "2026-10-01";
const SORT_DATE_REPAIR_LOG = "Sort_Date_Repair_Log";

function repairSortProductionDatesDryRun() { return repairSortProductionDates_(true); }
function repairSortProductionDatesApply() { return repairSortProductionDates_(false); }

// คืน { date: "yyyy-MM-dd", hour: เลขชั่วโมง | null } จากค่า Date หรือข้อความ "yyyy-MM-dd HH:mm"
function sortDateParts_(raw) {
  let date = "";
  let hour = null;
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    date = Utilities.formatDate(raw, "GMT+7", "yyyy-MM-dd");
    hour = parseInt(Utilities.formatDate(raw, "GMT+7", "HH"), 10);
  } else if (raw) {
    const parts = String(raw).trim().split(" ");
    date = parts[0].substring(0, 10);
    if (parts[1]) hour = parseInt(parts[1].split(":")[0], 10);
  }
  const year = parseInt(date.substring(0, 4), 10) || 0;
  if (year > 2500) date = (year - 543) + date.substring(4);
  return { date: date, hour: (hour === null || isNaN(hour)) ? null : hour };
}

function addDaysISO_(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// กะ A/B ของแถว SORT- — ตรรกะเดียวกับตอนบันทึก (หาแถวผลิตเครื่องเดียวกัน วันเดียวกัน ช่วงชั่วโมงตรงกัน)
function findSortShift_(prodValues, cols, byDate, skipIdx, dateStr, baseMachine, hourNum, shiftType) {
  let matched = "-";
  let fallback = "-";
  const idxs = byDate.get(dateStr) || [];
  for (let k = idxs.length - 1; k >= 0; k--) {
    const i = idxs[k];
    if (i === skipIdx) continue;
    const r = prodValues[i];
    const pMach = String(r[cols.machine] || "").trim();
    const pShift = String(r[cols.shift] || "").trim();
    if (pMach !== baseMachine || (pShift !== "A" && pShift !== "B")) continue;
    if (fallback === "-") fallback = pShift;
    const hParts = cols.hour === -1 ? [] : String(r[cols.hour] || "").trim().split("-");
    if (hParts.length === 2) {
      const rangeStart = parseInt(hParts[0].split(":")[0]) || 0;
      const rangeEnd = parseInt(hParts[1].split(":")[0]) || 0;
      if (hourNum >= rangeStart && hourNum < rangeEnd) { matched = pShift; break; }
    } else {
      matched = pShift;
      break;
    }
  }
  if (matched === "-") matched = fallback;
  if (matched === "-") matched = shiftType === "Day" ? "A" : "B";
  return matched;
}

// วางแผนอย่างเดียว ไม่เขียนชีต — prodValues/sortValues คือ getDataRange().getValues() ของแต่ละชีต
function planSortDateRepair_(prodValues, sortValues, fromDate) {
  const norm = row => row.map(h => String(h).trim().toLowerCase());
  const pHead = norm(prodValues[0] || []);
  const sHead = norm(sortValues[0] || []);
  const cols = { date: pHead.indexOf("date"), batch: pHead.indexOf("batch_id"), machine: pHead.indexOf("machine"), shift: pHead.indexOf("shift"), hour: pHead.indexOf("hour"), product: pHead.indexOf("product") };
  const sJob = sHead.indexOf("job_id");
  const sDate = sHead.indexOf("date");
  if (cols.date < 0 || cols.batch < 0 || cols.machine < 0 || cols.shift < 0) throw new Error("Production_Data ขาดคอลัมน์ Date / Batch_ID / Machine / Shift");
  if (sJob < 0 || sDate < 0) throw new Error("Sorting_Data ขาดคอลัมน์ Job_ID / Date");

  const source = new Map();
  for (let i = 1; i < sortValues.length; i++) {
    const id = String(sortValues[i][sJob] || "").trim();
    if (id) source.set(id, sortDateParts_(sortValues[i][sDate]));
  }
  const dates = prodValues.map((r, i) => i === 0 ? "" : sortDateParts_(r[cols.date]).date);
  const byDate = new Map();
  dates.forEach((d, i) => { if (i > 0 && d) { if (!byDate.has(d)) byDate.set(d, []); byDate.get(d).push(i); } });

  const plan = { fixes: [], review: [], counts: { sortRows: 0, alreadyCorrect: 0, beforeFrom: 0, noSource: 0 } };
  for (let i = 1; i < prodValues.length; i++) {
    const batch = String(prodValues[i][cols.batch] || "").trim();
    if (batch.indexOf("SORT-") !== 0) continue;
    plan.counts.sortRows++;
    const src = source.get(batch.substring(5));
    if (!src || !src.date) { plan.counts.noSource++; continue; }
    if (src.date < fromDate) { plan.counts.beforeFrom++; continue; }
    const current = dates[i];
    if (current === src.date) { plan.counts.alreadyCorrect++; continue; }

    const machine = String(prodValues[i][cols.machine] || "").trim();
    const info = {
      row: i + 1, jobId: batch.substring(5), machine: machine,
      product: cols.product >= 0 ? String(prodValues[i][cols.product] || "") : "",
      oldDate: current, sourceDate: src.date, oldShift: String(prodValues[i][cols.shift] || "").trim()
    };
    const doubleCut = src.hour !== null && src.hour < 8 && current === addDaysISO_(src.date, -1);
    if (!doubleCut) { plan.review.push(info); continue; }

    const shiftType = (src.hour >= 8 && src.hour < 20) ? "Day" : "Night";
    const baseMachine = machine.replace(/\([AB]\)$/, "").trim();
    info.newDate = src.date;
    info.newShift = findSortShift_(prodValues, cols, byDate, i, src.date, baseMachine, src.hour, shiftType);
    plan.fixes.push(info);
  }
  return plan;
}

function repairSortProductionDates_(dryRun) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const prodSheet = ss.getSheetByName("Production_Data");
    const sortSheet = ss.getSheetByName("Sorting_Data");
    if (!prodSheet || !sortSheet) throw new Error("ไม่พบชีต Production_Data หรือ Sorting_Data");

    const plan = planSortDateRepair_(prodSheet.getDataRange().getValues(), sortSheet.getDataRange().getValues(), SORT_DATE_REPAIR_FROM);
    const headers = prodSheet.getRange(1, 1, 1, prodSheet.getLastColumn()).getValues()[0].map(h => String(h).trim().toLowerCase());
    const dateCol = headers.indexOf("date") + 1;
    const shiftCol = headers.indexOf("shift") + 1;

    let log = ss.getSheetByName(SORT_DATE_REPAIR_LOG);
    if (!log) {
      log = ss.insertSheet(SORT_DATE_REPAIR_LOG);
      log.appendRow(["RunAt", "Mode", "Prod_Row", "Job_ID", "Machine", "Product", "Old_Date", "New_Date", "Old_Shift", "New_Shift"]);
    }
    const runAt = Utilities.formatDate(new Date(), "GMT+7", "yyyy-MM-dd HH:mm:ss");
    const mode = dryRun ? "DRY_RUN" : "APPLIED";
    const rows = plan.fixes.map(f => [runAt, mode, f.row, f.jobId, f.machine, f.product, f.oldDate, f.newDate, f.oldShift, f.newShift])
      .concat(plan.review.map(f => [runAt, "REVIEW (ไม่แก้)", f.row, f.jobId, f.machine, f.product, f.oldDate, f.sourceDate, f.oldShift, ""]));
    if (rows.length) {
      const start = log.getLastRow() + 1;
      log.getRange(start, 1, rows.length, rows[0].length).setNumberFormat("@").setValues(rows);
    }

    if (!dryRun) {
      plan.fixes.forEach(f => {
        prodSheet.getRange(f.row, dateCol).setValue(f.newDate);
        if (shiftCol > 0 && f.newShift !== f.oldShift) prodSheet.getRange(f.row, shiftCol).setValue(f.newShift);
      });
      SpreadsheetApp.flush();
    }

    const c = plan.counts;
    const summary = (dryRun ? "[DRY RUN ไม่แก้ข้อมูล] " : "[แก้แล้ว] ") +
      "แถว SORT- ทั้งหมด " + c.sortRows + " | จะแก้/แก้แล้ว " + plan.fixes.length +
      " | ถูกต้องอยู่แล้ว (รวมที่แก้มือ) " + c.alreadyCorrect + " | ต้องตรวจเอง " + plan.review.length +
      " | ก่อน " + SORT_DATE_REPAIR_FROM + " " + c.beforeFrom + " | หาใบงานไม่เจอ " + c.noSource;
    Logger.log(summary);
    return summary;
  } finally {
    lock.releaseLock();
  }
}

// ==================================================
// 👥 เปรียบเทียบกะ A/B + ประเมินพนักงาน (Crew Evaluation) — frontend: js/report/crew-eval.js
// ==================================================
// POST GET_CREW_EVAL  { username, start, end } → ข้อมูลดิบแบบย่อของทุกแหล่งในช่วงวันที่ (ให้หน้าเว็บคำนวณคะแนนเอง)
// POST SAVE_CREW_EVAL { username, year, personKey, name, crew, scores:[1-5 x5], note }
// สิทธิ์: ดู/บันทึก ตาม APP_CONFIG.CREW_EVAL (ตรวจ Role จากชีต Users ฝั่ง server — ไม่เชื่อ role ที่ส่งมา)
// ไม่ส่งรหัสผ่านออกไปเด็ดขาด
const CREW_EVAL_CONFIG = { VIEW_ROLES: ['Admin'], EDIT_ROLES: ['Admin'], SHEET: 'Crew_Eval' };

function crewEvalRoleOf_(username) {
  const u = String(username == null ? "" : username).trim().toLowerCase();
  if (!u) return "";
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Users");
  if (!sh) return "";
  const rows = sh.getDataRange().getValues();
  const h = rows[0].map(function(x) { return String(x).trim().toLowerCase(); });
  const iu = h.indexOf("username"), ir = h.indexOf("role");
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][iu]).trim().toLowerCase() === u) return String(rows[i][ir] || "").trim();
  }
  return "";
}

function crewEvalTsMs_(v) {
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return 0;
    const d = new Date(v.getTime());
    if (d.getFullYear() > 2400) d.setFullYear(d.getFullYear() - 543);
    return d.getTime();
  }
  const m = String(v == null ? "" : v).trim().match(/^(\d{1,4})[\/-](\d{1,2})[\/-](\d{1,4})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return 0;
  let y, mo, d;
  if (m[1].length === 4) { y = +m[1]; mo = +m[2]; d = +m[3]; } else { d = +m[1]; mo = +m[2]; y = +m[3]; }
  if (y > 2400) y -= 543;
  return new Date(y, mo - 1, d, +m[4], +m[5], +(m[6] || 0)).getTime();
}

function crewEvalCols_(headerRow) {
  const h = headerRow.map(function(x) { return String(x).replace(/\s+/g, "").toLowerCase(); });
  return function(name) { return h.indexOf(String(name).replace(/\s+/g, "").toLowerCase()); };
}

function crewEvalSheetRows_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return null;
  return sh.getDataRange().getValues();
}

// "16:00-17:00" / "OT 17:30-18:00" + วันผลิต → เวลาสิ้นสุดช่วง (ms) — วันผลิตตัดรอบ 08:00
function crewEvalSlotEndMs_(ymd, label) {
  const m = String(label || "").match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!m || !ymd) return 0;
  const p = ymd.split("-").map(Number);
  const sh = +m[1];
  let eh = +m[3];
  const em = +m[4];
  const base = new Date(p[0], p[1] - 1, p[2]);
  if (sh < 8) base.setDate(base.getDate() + 1);           // ช่วงหลังเที่ยงคืนของกะดึก
  else if (eh === 0 && em === 0) { base.setDate(base.getDate() + 1); eh = 0; } // 23:00-00:00
  base.setHours(eh, em, 0, 0);
  return base.getTime();
}

function getCrewEvalData_(data) {
  const role = crewEvalRoleOf_(data.username);
  // teamOnly = จอ TV หน้าไลน์: ผู้ใช้ที่มีในชีต Users ทุก Role ดูได้ แต่ตัดชื่อคน/ข้อมูลรายบุคคลออกทั้งหมด
  const teamOnly = data.teamOnly === true;
  if (teamOnly && !role) return { status: "error", message: "กรุณาเข้าสู่ระบบก่อน" };
  if (!teamOnly && CREW_EVAL_CONFIG.VIEW_ROLES.indexOf(role) === -1) {
    return { status: "error", message: "เฉพาะผู้มีสิทธิ์ (" + CREW_EVAL_CONFIG.VIEW_ROLES.join(", ") + ") เท่านั้นที่ดูการประเมินพนักงานได้" };
  }
  const range = parseReportDateRange_({ start: data.start, end: data.end });
  const inRange = function(d) { return d && d >= range.start && d <= range.end; };
  const out = { status: "success", range: range, canEdit: CREW_EVAL_CONFIG.EDIT_ROLES.indexOf(role) !== -1,
    users: [], ms: [], ngSym: [], rec: [], mc: [], dc: [], fives: [], pm: [], dt: [], sort: [], att: [], evals: [], slots: [] };

  // ---- Users (ไม่มีรหัสผ่าน) ----
  let rows = crewEvalSheetRows_("Users");
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r[c("Username")]) continue;
      out.users.push([String(r[c("Username")]).trim(), String(r[c("Name")] || "").trim(), String(r[c("Role")] || "").trim(), c("Shift") > -1 ? String(r[c("Shift")] || "").trim() : ""]);
    }
  }

  // ---- Production_Data → ยอดต่อ เครื่อง-กะ + อาการ NG + ความตรงเวลาการลงยอดรายคน ----
  rows = crewEvalSheetRows_("Production_Data");
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    const iTs = c("Timestamp"), iD = c("Date"), iM = c("Machine"), iS = c("Shift"), iR = c("Recorder"), iP = c("Product"),
      iH = c("Hour"), iFG = c("FG"), iNG = c("NG_Total"), iJ = c("NG_Details_JSON"), iT = c("Shift_Type"), iB = c("Batch_ID");
    const ms = {}, sym = {}, rec = {}, slot = {};
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (iB > -1 && /^SORT-/i.test(String(r[iB] || ""))) continue;
      const d = normalizeAttendanceDate_(r[iD]);
      if (!inRange(d)) continue;
      const crew = String(r[iS] || "").replace(/shift|กะ/ig, "").trim().toUpperCase();
      if (crew !== "A" && crew !== "B") continue;
      const st = /night/i.test(String(r[iT] || "")) ? "N" : "D";
      const mc = String(r[iM] || "").trim();
      const prod = String(r[iP] || "").trim();
      const hour = String(r[iH] || "").trim();
      const fg = Number(r[iFG]) || 0;
      const ngKg = Number(r[iNG]) || 0;
      let setupKg = 0, rollKg = 0;
      if (iJ > -1 && r[iJ]) {
        try {
          const arr = JSON.parse(r[iJ]);
          (arr || []).forEach(function(x) {
            const q = Number(x && x.qty) || 0;
            const t = String(x && x.type || "").trim();
            if (!q || !t) return;
            if (/^setup/i.test(t)) setupKg += q;
            if (/เปลี่ยนม้วน|roll change/i.test(t)) rollKg += q;
            const sk = d.substring(0, 7) + "|" + crew + "|" + t;
            sym[sk] = (sym[sk] || 0) + q;
          });
        } catch (e) {}
      }
      const k = d + "|" + st + "|" + mc + "|" + prod;
      const o = ms[k] || (ms[k] = { d: d, st: st, mc: mc, p: prod, fg: 0, ng: 0, su: 0, rl: 0, A: 0, B: 0, ot: 0, n: 0 });
      o.fg += fg; o.ng += ngKg; o.su += setupKg; o.rl += rollKg; o[crew]++; o.n++;
      if (/^OT/i.test(hour) && fg > 0) o.ot = 1;
      const sk2 = d + "|" + st;
      if (/^OT/i.test(hour) && fg > 0) slot[sk2] = 1;
      // ความตรงเวลาการลงยอด (คนลงยอด)
      const who = String(r[iR] || "").trim();
      if (who) {
        const end = crewEvalSlotEndMs_(d, hour), ts = crewEvalTsMs_(r[iTs]);
        const rk = who + "|" + crew + "|" + d.substring(0, 7);
        const ro = rec[rk] || (rec[rk] = [who, crew, d.substring(0, 7), 0, 0, 0, 0]);
        ro[3]++;
        if (end && ts) {
          const lagH = (ts - end) / 3600000;
          if (lagH <= 1) ro[4]++;
          if (lagH <= 4) ro[5]++;
          if (lagH > 24) ro[6]++;
        }
      }
    }
    Object.keys(ms).forEach(function(k) {
      const o = ms[k];
      out.ms.push([o.d, o.st, o.mc, o.p, o.A >= o.B ? "A" : "B", Math.round(o.fg), +o.ng.toFixed(4), +o.su.toFixed(4), +o.rl.toFixed(4), o.ot, o.n]);
    });
    Object.keys(sym).forEach(function(k) { const p = k.split("|"); out.ngSym.push([p[0], p[1], p.slice(2).join("|"), +sym[k].toFixed(4)]); });
    Object.keys(rec).forEach(function(k) { out.rec.push(rec[k]); });
    out.slots = Object.keys(slot);
  }

  // ---- Machine_Check (AM) / Daily_Check (OK 1st part) ----
  [["Machine_Check", "mc"], ["Daily_Check", "dc"]].forEach(function(pair) {
    const rr = crewEvalSheetRows_(pair[0]);
    if (!rr) return;
    const c = crewEvalCols_(rr[0]);
    for (let i = 1; i < rr.length; i++) {
      const r = rr[i];
      const d = normalizeAttendanceDate_(r[c("Shift_Date")]);
      if (!inRange(d)) continue;
      const st = /night/i.test(String(r[c("Shift")] || "")) ? "N" : "D";
      out[pair[1]].push([d, st, String(r[c("Machine")] || "").trim(), String(r[c("Inspector")] || "").trim(),
        String(r[c("Result")] || "").trim(), c("Entry_Type") > -1 ? String(r[c("Entry_Type")] || "") : (c("Check_Type") > -1 ? String(r[c("Check_Type")] || "") : "")]);
    }
  });

  // ---- 5ส. หลังเลิกงาน ----
  rows = crewEvalSheetRows_("FiveSEndLog");
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const d = normalizeAttendanceDate_(r[c("Date")]);
      if (!inRange(d)) continue;
      out.fives.push([d, String(r[c("Shift")] || "").trim().toUpperCase(), String(r[c("DoneByName")] || r[c("DoneBy")] || "").trim(),
        String(r[c("Status")] || "").trim(), r[c("Score")] === "" || r[c("Score")] == null ? null : Number(r[c("Score")])]);
    }
  }

  // ---- PM (Maintenance_Log) ----
  rows = crewEvalSheetRows_("Maintenance_Log");
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const due = normalizeAttendanceDate_(r[c("Due_Date")]);
      const done = normalizeAttendanceDate_(r[c("Done_Date")]) || normalizeAttendanceDate_(r[c("Closed_Date")]);
      const ref = done || due;
      if (!inRange(ref)) continue;
      out.pm.push([String(r[c("Assigned_Shift")] || "").trim().toUpperCase(), String(r[c("Done_Shift")] || "").trim().toUpperCase(),
        String(r[c("Status")] || "").trim(), String(r[c("Done_By")] || "").trim(), due, done, Number(r[c("Days_Diff")]) || 0, String(r[c("Machine")] || "").trim()]);
    }
  }

  // ---- Downtime (Maintenance_Data) ----
  rows = crewEvalSheetRows_("Maintenance_Data");
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    const tm = function(v) {
      if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
      const m = String(v || "").match(/(\d{1,2}):(\d{2})/);
      return m ? (+m[1]) * 60 + (+m[2]) : -1;
    };
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const d0 = normalizeAttendanceDate_(r[c("Date")]);
      const s = tm(r[c("Start_Time")]), e = tm(r[c("End_Time")]);
      if (!d0 || s < 0) continue;
      const d1 = normalizeAttendanceDate_(r[c("End_Date")]) || d0;
      const sMs = new Date(d0 + "T00:00:00").getTime() + s * 60000;
      let eMs = e >= 0 ? new Date(d1 + "T00:00:00").getTime() + e * 60000 : 0;
      if (eMs && eMs < sMs) eMs += 86400000;
      // วันผลิต/กะ ของเวลาเริ่ม
      let pd = d0, st = (s >= 480 && s < 1200) ? "D" : "N";
      if (s < 480) { const t = new Date(sMs - 86400000); pd = Utilities.formatDate(t, "Asia/Bangkok", "yyyy-MM-dd"); }
      if (!inRange(pd)) continue;
      const mins = eMs ? Math.min(Math.round((eMs - sMs) / 60000), 24 * 60) : null;
      out.dt.push([pd, st, String(r[c("Machine")] || "").trim(), String(r[c("Issue_Type")] || "").trim(), mins, String(r[c("Recorder")] || "").trim()]);
    }
  }

  // ---- Sort_Log (คัดงาน) ----
  rows = crewEvalSheetRows_("Sort_Log");
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const ms0 = crewEvalTsMs_(r[c("Sorted_At")]);
      if (!ms0) continue;
      let t = new Date(ms0);
      const d = Utilities.formatDate(new Date(ms0 - (t.getHours() < 8 ? 86400000 : 0)), "Asia/Bangkok", "yyyy-MM-dd");
      if (!inRange(d)) continue;
      out.sort.push([d, (t.getHours() >= 8 && t.getHours() < 20) ? "D" : "N", String(r[c("Sorter")] || "").trim(), String(r[c("Product")] || "").trim(),
        String(r[c("Job_Qty")] || ""), String(r[c("FG_Sorted")] || ""), String(r[c("NG_Sorted")] || ""), r[c("Is_Resubmit")] === true]);
    }
  }

  // ---- เข้างาน / OT (Attendance_JR, เฉพาะแผนกตาม APP_CONFIG.ATTENDANCE) ----
  try {
    const cfg = (APP_CONFIG && APP_CONFIG.ATTENDANCE) || {};
    rows = crewEvalSheetRows_(String(cfg.SHEET || "Attendance_JR"));
    if (rows) {
      const c = crewEvalCols_(rows[0]);
      const want = String(cfg.SUB_DEPARTMENT || "").replace(/\s+/g, "").toLowerCase();
      const seen = {};
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (String(r[c("SubDepartment")] || "").replace(/\s+/g, "").toLowerCase() !== want) continue;
        const d = normalizeAttendanceDate_(r[c("WorkDate")]);
        if (!inRange(d)) continue;
        const id = String(r[c("Username")] || "").trim();
        const type = String(r[c("Type")] || "").trim().toLowerCase();
        const key = d + "|" + id + "|" + type;
        if (!id || seen[key]) continue;
        seen[key] = 1;
        out.att.push([d, id, String(r[c("Name")] || "").trim(), type, String(r[c("Position")] || "").trim()]);
      }
    }
  } catch (e) {}

  // ---- คะแนนหัวหน้าที่บันทึกไว้ ----
  rows = crewEvalSheetRows_(CREW_EVAL_CONFIG.SHEET);
  if (rows) {
    const c = crewEvalCols_(rows[0]);
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      out.evals.push({ year: String(r[c("Year")]), key: String(r[c("Person_Key")]), name: String(r[c("Name")] || ""), crew: String(r[c("Crew")] || ""),
        scores: [1, 2, 3, 4, 5].map(function(n) { const v = r[c("C" + n)]; return v === "" || v == null ? null : Number(v); }),
        note: String(r[c("Note")] || ""), by: String(r[c("Updated_By")] || ""), at: r[c("Updated_At")] instanceof Date ? r[c("Updated_At")].toISOString() : String(r[c("Updated_At")] || "") });
    }
  }
  if (teamOnly) {
    out.teamOnly = true; out.canEdit = false;
    out.users = []; out.sort = []; out.att = []; out.evals = [];
    const byCrew = {};
    out.rec.forEach(function(r) { const k = r[1] + "|" + r[2]; const o = byCrew[k] || (byCrew[k] = ["", r[1], r[2], 0, 0, 0, 0]); for (let i = 3; i < 7; i++) o[i] += r[i]; });
    out.rec = Object.keys(byCrew).map(function(k) { return byCrew[k]; });
    out.mc.forEach(function(r) { r[3] = ""; });
    out.dc.forEach(function(r) { r[3] = ""; });
    out.fives.forEach(function(r) { r[2] = ""; });
    out.pm.forEach(function(r) { r[3] = ""; });
    out.dt.forEach(function(r) { r[5] = ""; });
  }
  return out;
}

function saveCrewEval_(data) {
  const role = crewEvalRoleOf_(data.username);
  if (CREW_EVAL_CONFIG.EDIT_ROLES.indexOf(role) === -1) return { status: "error", message: "ไม่มีสิทธิ์บันทึกคะแนนประเมิน" };
  const year = String(data.year || "").trim(), key = String(data.personKey || "").trim();
  if (!/^\d{4}$/.test(year) || !key) return { status: "error", message: "ข้อมูลไม่ครบ (ปี / พนักงาน)" };
  const scores = (data.scores || []).slice(0, 5).map(function(v) { const n = Number(v); return (v === "" || v == null || !(n >= 1 && n <= 5)) ? "" : Math.round(n); });
  while (scores.length < 5) scores.push("");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName(CREW_EVAL_CONFIG.SHEET);
    const headers = ["Year", "Person_Key", "Name", "Crew", "C1", "C2", "C3", "C4", "C5", "Note", "Updated_By", "Updated_At"];
    if (!sh) { sh = ss.insertSheet(CREW_EVAL_CONFIG.SHEET); sh.appendRow(headers); sh.setFrozenRows(1); }
    const rows = sh.getDataRange().getValues();
    const row = [year, key, String(data.name || ""), String(data.crew || ""), scores[0], scores[1], scores[2], scores[3], scores[4],
      String(data.note || "").substring(0, 1000), String(data.username), new Date()];
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === year && String(rows[i][1]) === key) {
        sh.getRange(i + 1, 1, 1, row.length).setValues([row]);
        return { status: "success", updated: true };
      }
    }
    sh.appendRow(row);
    return { status: "success", created: true };
  } finally {
    lock.releaseLock();
  }
}
