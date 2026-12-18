// =====================================================================
// 👥 เปรียบเทียบกะ A/B & ประเมินพนักงาน (Crew Evaluation) — ใช้ตัดเกรดประจำปี
// - เปิดจากปุ่ม "👥 เปรียบเทียบกะ A/B" บน Dashboard (เฉพาะ Admin) → overlay เต็มจอ
// - ข้อมูล: POST GET_CREW_EVAL (scr/backend.gs → getCrewEvalData_) ส่งข้อมูลดิบแบบย่อของ
//   Production_Data / Machine_Check / Daily_Check / FiveSEndLog / Maintenance_Log / Maintenance_Data /
//   Sort_Log / Attendance_JR / Users / Crew_Eval มาให้ แล้วหน้านี้คำนวณทั้งหมดเอง (CrewEval.compute)
// - ความยุติธรรม: ผลผลิตเทียบ "ค่ากลางของเครื่อง-กะที่รุ่นเดียวกัน กะเช้า/ดึกเดียวกัน มี/ไม่มี OT เหมือนกัน"
//   (Productivity Index) จึงไม่เสียเปรียบเพราะได้รุ่นช้า/กะดึก/ไม่มี OT · ไม่เทียบรายชั่วโมงเพราะ
//   บางกะลงยอดรวม 2 ชม.ในช่องเดียว · NG % ตามน้ำหนัก (getKgFromPcs) แยก NG เปลี่ยนม้วนออก
// - คะแนนหัวหน้า 5 หัวข้อ (1–5) บันทึกลงชีต Crew_Eval (SAVE_CREW_EVAL) · น้ำหนัก/เกณฑ์เกรด ปรับได้ (localStorage)
// =====================================================================
(function () {
    const CE = window.CrewEval = window.CrewEval || {};
    const LS_KEY = 'cwm_crew_eval_settings';
    const LS_INC = 'cwm_crew_eval_include';
    const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const DOW_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
    const CREW_COLOR = { A: '#4f46e5', B: '#ea580c' };
    const CREW_BG = { A: 'rgba(79,70,229,.15)', B: 'rgba(234,88,12,.15)' };

    // น้ำหนักคะแนน (รวม 100) — T = คะแนนทีม (ทุกคนในกะได้เท่ากัน), I = คะแนนรายคน
    const CRITERIA = [
        { id: 'T1', group: 'T', w: 15, label: 'ผลผลิตทีม (Productivity Index)', hint: 'ยอดต่อเครื่อง-กะ เทียบค่าเฉลี่ยของรุ่น/กะ/OT เดียวกัน · PI 1.00 = 75 คะแนน, ทุก ±0.04 = ±10' },
        { id: 'T2', group: 'T', w: 10, label: 'คุณภาพทีม (NG % ไม่รวมเปลี่ยนม้วน)', hint: 'เทียบค่าเฉลี่ยทั้งไลน์: เท่าค่าเฉลี่ย = 75 · NG ต่ำกว่าเฉลี่ย 10% ≈ +17 คะแนน' },
        { id: 'T3', group: 'T', w: 5, label: 'วินัยตรวจเครื่องของทีม (AM Check ครบ)', hint: '% เครื่อง-กะที่เดินเครื่องแล้วมีผลตรวจ AM' },
        { id: 'T4', group: 'T', w: 5, label: 'PM ตรงรอบของทีม', hint: '% รอบ PM ที่กะรับผิดชอบไม่ขาดรอบ' },
        { id: 'I1', group: 'I', w: 15, label: 'การมาทำงาน / OT', hint: 'วันทำงานเทียบคนที่มามากที่สุด 85% + วัน OT 15% (มีข้อมูลตั้งแต่ 20 ต.ค. 69)' },
        { id: 'I2', group: 'I', w: 10, label: 'ลงยอดผลิตตรงเวลา', hint: 'ลงภายใน 1 ชม.หลังจบช่วง 50% + ภายใน 4 ชม. 50% (เฉพาะ Operator ที่ลงยอด ≥ 30 ครั้ง)' },
        { id: 'I3', group: 'I', w: 10, label: 'ความครบของการตรวจเครื่อง (กะที่ตนเป็นผู้ตรวจ)', hint: 'กะที่ตนตรวจ AM/1st part: % เครื่องที่เดินแล้วได้ตรวจ' },
        { id: 'I4', group: 'I', w: 5, label: '5ส. หลังเลิกงาน', hint: 'คะแนนเฉลี่ยที่หัวหน้าให้ (0–10) x 10 (ต้องทำ ≥ 3 ครั้ง)' },
        { id: 'I5', group: 'I', w: 25, label: 'ประเมินโดยหัวหน้างาน (5 หัวข้อ)', hint: 'ค่าเฉลี่ย 1–5 ของ 5 หัวข้อ → 0–100' }
    ];
    const SUP_ITEMS = ['ความรับผิดชอบ / ตรงต่อเวลา', 'ทักษะงาน & แก้ปัญหาเครื่อง', 'ความปลอดภัย & 5ส.', 'ทำงานเป็นทีม / สื่อสาร', 'การพัฒนา / Kaizen'];
    const DEFAULT_SETTINGS = { weights: {}, grades: { A: 85, B: 75, C: 65 } };
    CRITERIA.forEach(c => { DEFAULT_SETTINGS.weights[c.id] = c.w; });

    // ชื่อเดียวกันคนละภาษา (ระบบต่างๆ เก็บชื่อไม่เหมือนกัน) — token ตัวเล็กทั้งหมด
    const NAME_MERGE = [
        ['phadungsak', 'ผดุงศักดิ์'], ['watchara', 'วัชระ'], ['sonram', 'ศรราม'], ['thanarak', 'ธนารักษ์', 'ต้า'],
        ['suwaluk', 'สุวลักษณ์'], ['rungnapha', 'รุ่งนภา'], ['patchaya', 'พัชญา'], ['sasiwimon', 'ศศิวิมล'],
        ['worawit', 'วรวิทย์'], ['adisak', 'อดิศักดิ์'], ['sitthimongkol', 'สิทธิมงคล'], ['เจ๋ง', 'เจ๊ง']
    ];
    const IGNORE_NAMES = new Set(['ผู้ดูแลระบบ', 'admin', 'พนักงาน', 'jrtl', 'stl', 'viewer', 'viewer0']);

    // ---------------- helpers ----------------
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = (n, d = 0) => (n == null || !isFinite(n)) ? '–' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const pct = (n, d = 1) => (n == null || !isFinite(n)) ? '–' : (n * 100).toFixed(d) + '%';
    const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
    const sum = a => a.reduce((s, x) => s + x, 0);
    const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const ratePerHour = p => /25\/32A/.test(p) ? 800 : 1000;      // ชิ้น/ชม./เครื่อง (มาตรฐานที่ใช้บนไลน์)
    const planHours = (st, ot) => 8 + (ot ? (st === 'D' ? 2.5 : 3) : 0);
    const wpp = p => (typeof window.getWppStrict === 'function') ? window.getWppStrict(p) : null;
    const kgOf = (p, pcs) => { const w = wpp(p); return w == null ? 0 : (pcs > 0 ? pcs * w : 0); };
    const monthLabel = ym => { const [y, m] = ym.split('-').map(Number); return MONTHS_TH[m - 1] + ' ' + String((y + 543) % 100); };
    const shortProd = p => { const m = String(p).match(/\(([^)]+)\)/); return m ? m[1] : p; };

    // ---------------- ระบุตัวบุคคลจากชื่อหลายรูปแบบ ----------------
    function tokensOf(raw) {
        let s = String(raw == null ? '' : raw).replace(/[\u200b-\u200d\ufeff]/g, '').trim();
        if (!s) return [];
        const toks = [];
        s = s.replace(/\b(NCN|LH)\s*0*(\d+)/gi, (m, p, n) => { toks.push(p.toLowerCase() + n); return ' '; });
        const hasNcn = toks.length > 0;   // มีรหัส NCN แล้ว ไม่ใช้เลข 5 หลักที่ติดมา (บางแถวเลขนำหน้าผิดคน)
        s = s.replace(/(^|[^\dA-Za-z])(\d{5})(?!\d)/g, (m, a, n) => { if (!hasNcn) toks.push(n); return a + ' '; });
        s = s.replace(/^\s*\d+\s+/, ' ').trim();
        let prev;
        do { prev = s; s = s.replace(/^(mr|mrs|miss|ms)\.?\s*/i, '').replace(/^(นางสาว|นาย|นาง|ช่าง)/, '').trim(); } while (s !== prev);
        const word = s.split(/[\s.()]+/).find(w => w.length >= 2 && !/^\d+$/.test(w));
        if (word) {
            const w = word.toLowerCase();
            if (IGNORE_NAMES.has(w) && !toks.length) return [];
            if (!IGNORE_NAMES.has(w)) toks.push(w);
        }
        return toks;
    }

    function buildPeople(raw) {
        const parent = {};
        const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
        const add = x => { if (!(x in parent)) parent[x] = x; };
        const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
        const aliasTok = {}; // raw → tokens
        const usernames = {};
        (raw.users || []).forEach(u => { usernames[String(u[0]).toLowerCase()] = u; });
        const reg = (s) => {
            s = String(s == null ? '' : s).trim();
            if (!s) return null;
            if (aliasTok[s]) return aliasTok[s];
            let toks = tokensOf(s);
            const u = usernames[s.toLowerCase()];
            if (u) {
                if (String(u[2]).toLowerCase() === 'admin' && !tokensOf(u[1]).length) toks = [];
                else toks = toks.concat(['u:' + s.toLowerCase()], tokensOf(u[1]));
            }
            toks.forEach(add);
            for (let i = 1; i < toks.length; i++) union(toks[0], toks[i]);
            aliasTok[s] = toks;
            return toks;
        };
        (raw.users || []).forEach(u => reg(u[0]));
        NAME_MERGE.forEach(g => { g.forEach(add); for (let i = 1; i < g.length; i++) union(g[0], g[i]); });
        return {
            reg,
            keyOf(s) { const t = reg(s); return t && t.length ? find(t[0]) : null; },
            find
        };
    }

    // ---------------- คำนวณทั้งหมด ----------------
    CE.compute = function (raw, settings) {
        settings = Object.assign({}, DEFAULT_SETTINGS, settings || {});
        settings.weights = Object.assign({}, DEFAULT_SETTINGS.weights, settings.weights || {});
        settings.grades = Object.assign({}, DEFAULT_SETTINGS.grades, settings.grades || {});
        const slotOT = new Set(raw.slots || []);

        // เครื่อง-กะ
        const ms = (raw.ms || []).map(r => ({ d: r[0], st: r[1], mc: r[2], p: r[3], crew: r[4], fg: r[5], ng: r[6], su: r[7], rl: r[8], ot: slotOT.has(r[0] + '|' + r[1]) ? 1 : 0, n: r[10] }));
        const crewVotes = {};
        ms.forEach(m => { const k = m.d + '|' + m.st; const v = crewVotes[k] || (crewVotes[k] = { A: 0, B: 0 }); v[m.crew] += m.n; });
        const crewOf = {};
        Object.keys(crewVotes).forEach(k => { const v = crewVotes[k]; crewOf[k] = v.A >= v.B ? 'A' : 'B'; });

        // ค่ากลาง (baseline) ต่อ รุ่น|กะเช้าดึก|OT
        const bGroups = {};
        ms.forEach(m => { if (m.fg > 0) (bGroups[m.p + '|' + m.st + '|' + m.ot] = bGroups[m.p + '|' + m.st + '|' + m.ot] || []).push(m.fg); });
        const base = {};
        Object.keys(bGroups).forEach(k => { base[k] = sum(bGroups[k]) / bGroups[k].length; });
        ms.forEach(m => {
            m.base = base[m.p + '|' + m.st + '|' + m.ot] || 0;
            m.std = ratePerHour(m.p) * planHours(m.st, m.ot);
            m.fgKg = kgOf(m.p, m.fg);
            m.ym = m.d.substring(0, 7);
            m.dow = new Date(m.d + 'T00:00:00').getDay();
        });

        const blank = () => ({ msN: 0, fg: 0, fgKg: 0, ng: 0, su: 0, rl: 0, base: 0, std: 0, shifts: new Set(), days: new Set() });
        const addMs = (o, m) => {
            if (m.fg > 0) { o.msN++; o.base += m.base; o.std += m.std; }
            o.fg += m.fg; o.fgKg += m.fgKg; o.ng += m.ng; o.su += m.su; o.rl += m.rl; o.shifts.add(m.d + '|' + m.st); o.days.add(m.d);
        };
        const fin = o => {
            o.pi = o.base ? o.fg / o.base : null;
            o.eff = o.std ? o.fg / o.std : null;
            o.perMs = o.msN ? o.fg / o.msN : null;
            const tot = o.fgKg + o.ng;
            o.ngPct = tot ? o.ng / tot : null;
            o.ngPctX = tot ? (o.ng - o.rl) / (tot - o.rl) : null;
            o.suPct = tot ? o.su / tot : null;
            o.rlPct = tot ? o.rl / tot : null;
            o.nShifts = o.shifts.size;
            o.mcPerShift = o.nShifts ? o.msN / o.nShifts : null;
            return o;
        };
        const groupBy = (keyFn) => {
            const g = {};
            ms.forEach(m => { const k = keyFn(m); if (k == null) return; const o = g[k] || (g[k] = { A: blank(), B: blank() }); addMs(o[m.crew], m); });
            Object.values(g).forEach(o => { fin(o.A); fin(o.B); });
            return g;
        };
        const total = { A: blank(), B: blank() };
        ms.forEach(m => addMs(total[m.crew], m));
        fin(total.A); fin(total.B);
        const byMonth = groupBy(m => m.ym);
        const byProd = groupBy(m => m.p);
        const byMachine = groupBy(m => m.mc);
        const bySt = groupBy(m => m.st);
        const byDow = groupBy(m => m.dow);

        // เครื่องที่เดินต่อกะ (สำหรับตรวจความครบ)
        const runByShift = {};
        ms.forEach(m => { if (m.fg > 0) (runByShift[m.d + '|' + m.st] = runByShift[m.d + '|' + m.st] || new Set()).add(m.mc); });

        // ---- ตรวจเครื่อง AM / 1st part ----
        const coverage = (rows) => {
            const done = new Set(rows.map(r => r[0] + '|' + r[1] + '|' + r[2]));
            const first = rows.reduce((a, r) => (!a || r[0] < a) ? r[0] : a, '');
            const res = { A: { run: 0, ok: 0 }, B: { run: 0, ok: 0 }, first, byMonth: {} };
            if (!first) return res;
            ms.forEach(m => {
                if (!(m.fg > 0) || m.d < first) return;
                const hit = done.has(m.d + '|' + m.st + '|' + m.mc) ? 1 : 0;
                res[m.crew].run++; res[m.crew].ok += hit;
                const bm = res.byMonth[m.ym] || (res.byMonth[m.ym] = { A: { run: 0, ok: 0 }, B: { run: 0, ok: 0 } });
                bm[m.crew].run++; bm[m.crew].ok += hit;
            });
            return res;
        };
        const mcCov = coverage(raw.mc || []);
        const dcCov = coverage(raw.dc || []);
        const mcNg = { A: 0, B: 0 };
        (raw.mc || []).forEach(r => { const c = crewOf[r[0] + '|' + r[1]]; if (c && /fail|ng|nok/i.test(r[4])) mcNg[c]++; });

        // ---- 5ส. ----
        const fives = { A: { n: 0, scores: [], days: new Set(), rejected: 0 }, B: { n: 0, scores: [], days: new Set(), rejected: 0 }, first: '' };
        (raw.fives || []).forEach(r => {
            const c = r[1] === 'A' || r[1] === 'B' ? r[1] : null;
            if (!c) return;
            fives[c].n++; fives[c].days.add(r[0]);
            if (r[4] != null && isFinite(r[4])) fives[c].scores.push(+r[4]);
            if (/reject/i.test(r[3])) fives[c].rejected++;
            if (!fives.first || r[0] < fives.first) fives.first = r[0];
        });
        ['A', 'B'].forEach(c => {
            const exp = new Set();
            if (fives.first) Object.keys(crewOf).forEach(k => { const [d] = k.split('|'); if (d >= fives.first && crewOf[k] === c && new Date(d + 'T00:00:00').getDay() !== 0) exp.add(d); });
            fives[c].expected = exp.size;
            fives[c].completion = exp.size ? Math.min(1, fives[c].days.size / exp.size) : null;
            fives[c].avg = fives[c].scores.length ? sum(fives[c].scores) / fives[c].scores.length : null;
        });

        // ---- PM ----
        const pm = { A: { n: 0, missed: 0, done: 0, byOther: 0 }, B: { n: 0, missed: 0, done: 0, byOther: 0 } };
        (raw.pm || []).forEach(r => {
            const c = r[0] === 'A' || r[0] === 'B' ? r[0] : null;
            if (!c) return;
            pm[c].n++;
            if (/missed/i.test(r[2])) pm[c].missed++; else pm[c].done++;
            if (r[1] && r[1] !== r[0] && !/missed/i.test(r[2])) pm[c].byOther++;
        });
        ['A', 'B'].forEach(c => { pm[c].onTime = pm[c].n ? 1 - pm[c].missed / pm[c].n : null; });

        // ---- Downtime ----
        const dt = { A: { n: 0, setupN: 0, setupMin: 0, bdN: 0, bdMin: 0, other: 0, byType: {} }, B: { n: 0, setupN: 0, setupMin: 0, bdN: 0, bdMin: 0, other: 0, byType: {} } };
        (raw.dt || []).forEach(r => {
            const c = crewOf[r[0] + '|' + r[1]];
            if (!c) return;
            const o = dt[c], mins = r[4] == null ? null : Math.min(r[4], 720);
            o.n++;
            o.byType[r[3] || '-'] = (o.byType[r[3] || '-'] || 0) + 1;
            if (/setup|changeover|ตั้งค่า|เปลี่ยนรุ่น/i.test(r[3])) { o.setupN++; o.setupMin += mins || 0; if (mins != null) (o.setupList = o.setupList || []).push(mins); }
            else if (/breakdown|เสีย/i.test(r[3])) { o.bdN++; o.bdMin += mins || 0; }
            else o.other++;
        });
        ['A', 'B'].forEach(c => {
            const o = dt[c];
            o.per100 = total[c].msN ? o.n / total[c].msN * 100 : null;
            o.setupAvg = (o.setupList && o.setupList.length) ? median(o.setupList) : null;
        });

        // ---- NG อาการ ----
        const sym = { A: {}, B: {} };
        (raw.ngSym || []).forEach(r => {
            const c = r[1]; if (!sym[c]) return;
            const name = String(r[2]).replace(/^setup\s*-\s*/i, '').trim() || 'Setup';
            sym[c][name] = (sym[c][name] || 0) + r[3];
        });

        // ---- ลงยอดตรงเวลา (ทีม) ----
        const recCrew = { A: { n: 0, on1: 0, on4: 0, late24: 0 }, B: { n: 0, on1: 0, on4: 0, late24: 0 } };
        (raw.rec || []).forEach(r => { const o = recCrew[r[1]]; if (!o) return; o.n += r[3]; o.on1 += r[4]; o.on4 += r[5]; o.late24 += r[6]; });

        // ---- คะแนนทีม ----
        const lineNg = (() => { const t = total.A.ng - total.A.rl + total.B.ng - total.B.rl, k = total.A.fgKg + total.A.ng - total.A.rl + total.B.fgKg + total.B.ng - total.B.rl; return k ? t / k : null; })();
        const teamScore = {};
        ['A', 'B'].forEach(c => {
            const t = total[c];
            const cov = mcCov[c].run ? mcCov[c].ok / mcCov[c].run : null;
            teamScore[c] = {
                T1: t.pi == null ? null : clamp(75 + (t.pi - 1) * 250),
                T2: (t.ngPctX == null || !lineNg) ? null : clamp(75 + (lineNg / Math.max(t.ngPctX, 1e-6) - 1) * 150),
                T3: cov == null ? null : cov * 100,
                T4: pm[c].onTime == null ? null : pm[c].onTime * 100
            };
        });

        // ---------------- รายบุคคล ----------------
        const P = buildPeople(raw);
        // ลงทะเบียนชื่อทุกแหล่งก่อน (รวมกลุ่มให้เสร็จ) แล้วค่อยสร้างรายบุคคล — กันคนเดียวแตกเป็นหลายคน
        (raw.rec || []).forEach(r => P.reg(r[0]));
        (raw.mc || []).concat(raw.dc || []).forEach(r => P.reg(r[3]));
        (raw.fives || []).forEach(r => P.reg(r[2]));
        (raw.pm || []).forEach(r => P.reg(r[3]));
        (raw.dt || []).forEach(r => P.reg(r[5]));
        (raw.sort || []).forEach(r => P.reg(r[2]));
        (raw.att || []).forEach(r => P.reg(r[1] + ' ' + r[2]));
        const people = {};
        const person = (s) => {
            const k = P.keyOf(s);
            if (!k) return null;
            const o = people[k] || (people[k] = {
                key: k, aliases: {}, crewVotes: { A: 0, B: 0 }, prod: { n: 0, on1: 0, on4: 0, late24: 0 }, mcN: 0, dcN: 0,
                chkShifts: {}, fivesN: 0, fivesScores: [], pmDone: 0, pmByOther: 0, dtN: 0, sortN: 0, sortKg: 0, sortResub: 0,
                work: 0, ot: 0, position: '', userRole: '', userShift: '', months: new Set()
            });
            o.aliases[s] = (o.aliases[s] || 0) + 1;
            return o;
        };
        (raw.users || []).forEach(u => { const o = person(u[0]); if (o) { o.userRole = o.userRole || u[2]; o.userShift = o.userShift || u[3]; o.aliases[u[1]] = (o.aliases[u[1]] || 0) + 1; } });
        (raw.rec || []).forEach(r => {
            const o = person(r[0]); if (!o) return;
            o.prod.n += r[3]; o.prod.on1 += r[4]; o.prod.on4 += r[5]; o.prod.late24 += r[6];
            o.crewVotes[r[1]] = (o.crewVotes[r[1]] || 0) + r[3]; o.months.add(r[2]);
            const cm = o.crewMonth || (o.crewMonth = {}); const x = cm[r[2]] || (cm[r[2]] = { A: 0, B: 0 }); x[r[1]] += r[3];
            o.aliases[r[0]] += r[3] - 1;
        });
        const chk = (rows, field) => rows.forEach(r => {
            const o = person(r[3]); if (!o) return;
            o[field]++;
            const k = r[0] + '|' + r[1];
            const c = crewOf[k]; if (c) o.crewVotes[c] += 1;
            o.chkShifts[k] = 1; o.months.add(r[0].substring(0, 7));
        });
        chk(raw.mc || [], 'mcN');
        chk(raw.dc || [], 'dcN');
        const doneAny = new Set((raw.mc || []).concat(raw.dc || []).map(r => r[0] + '|' + r[1] + '|' + r[2]));
        (raw.fives || []).forEach(r => {
            const o = person(r[2]); if (!o) return;
            o.fivesN++; if (r[4] != null && isFinite(r[4])) o.fivesScores.push(+r[4]);
            if (r[1] === 'A' || r[1] === 'B') o.crewVotes[r[1]] += 3;
        });
        (raw.pm || []).forEach(r => {
            if (/missed/i.test(r[2])) return;
            const o = person(r[3]); if (!o) return;
            o.pmDone++;
            if (r[1] === 'A' || r[1] === 'B') o.crewVotes[r[1]] += 1;
        });
        (raw.dt || []).forEach(r => { const o = person(r[5]); if (!o) return; o.dtN++; const c = crewOf[r[0] + '|' + r[1]]; if (c) o.crewVotes[c] += 1; });
        (raw.sort || []).forEach(r => {
            const o = person(r[2]); if (!o) return;
            o.sortN++; if (r[7]) o.sortResub++;
            const prod = String(r[3]).split(':').pop().trim();
            const toKg = s => { const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*(kg|ชิ้น|pcs)?/i); if (!m) return 0; const v = parseFloat(m[1]) || 0; return /kg/i.test(m[2] || 'kg') ? v : kgOf(prod, v); };
            o.sortKg += toKg(r[5]) + toKg(r[6]);
            const c = crewOf[r[0] + '|' + r[1]]; if (c) o.crewVotes[c] += 2;
        });
        let attFirst = '', attLast = '';
        (raw.att || []).forEach(r => {
            const o = person(r[1] + ' ' + r[2]); if (!o) return;
            if (r[3] === 'work') o.work++; else if (r[3] === 'ot') o.ot++;
            o.position = o.position || r[4];
            if (!attFirst || r[0] < attFirst) attFirst = r[0];
            if (!attLast || r[0] > attLast) attLast = r[0];
        });

        const list = Object.values(people).map(o => {
            // ชื่อที่แสดง: ชื่อไทย/อังกฤษที่พบบ่อยสุด + รหัส
            const al = Object.entries(o.aliases).sort((a, b) => b[1] - a[1]).map(x => x[0]);
            const codes = new Set(), names = [];
            al.forEach(a => tokensOf(a).forEach(t => { if (/^\d{5}$|^(ncn|lh)\d+$/.test(t)) codes.add(t.toUpperCase()); }));
            al.forEach(a => {
                let s = a.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\b(NCN|LH)\s*\d+/gi, '').replace(/\b\d{1,5}\b/g, '').trim();
                if (s && !/^[a-z0-9ก-๙]{1,6}$/i.test(s) || /[ก-๙]{3,}/.test(s)) names.push(s);
            });
            // ชื่อเล่น = username ใน Users (เช่น ปอ, พลอย) — ไม่ใช้เป็นชื่อหลักถ้ามีชื่อจริง
            const unames = new Set((raw.users || []).map(u => String(u[0])));
            const nick = al.find(a => unames.has(a) && /[ก-๙]/.test(a));
            const real = names.filter(n => !unames.has(n));
            const thai = real.find(n => /[ก-๙]/.test(n) && n.length >= 3);
            const nm = (thai || real[0] || names[0] || al[0] || o.key).replace(/\s+/g, ' ');
            o.name = nick && nick !== nm && !nm.includes(nick) ? `${nm} (${nick})` : nm;
            o.codes = [...codes];
            // คีย์ถาวร (ใช้ผูกคะแนนหัวหน้า): NCN > รหัส 5 หลัก > username > ชื่อ (NCN อยู่ในบันทึกผลิตทั้งปี) · เวลาหาให้เทียบกับทุก token ของคนนี้
            const toks = new Set();
            al.forEach(a => (P.reg(a) || []).forEach(t => toks.add(t)));
            o.tokens = toks;
            const tl = [...toks];
            o.key = tl.filter(t => /^(ncn|lh)\d+$/.test(t)).sort()[0] || tl.filter(t => /^\d{5}$/.test(t)).sort()[0] || tl.filter(t => /^u:/.test(t)).sort()[0] || tl.sort()[0] || o.key;
            o.aliasList = al;
            const cv = o.crewVotes;
            o.crew = (cv.A || cv.B) ? (cv.A >= cv.B ? 'A' : 'B') : (/^[AB]$/i.test(o.userShift) ? o.userShift.toUpperCase() : '-');
            o.crewShare = (cv.A + cv.B) ? Math.max(cv.A, cv.B) / (cv.A + cv.B) : null;
            const lastM = o.crewMonth ? Object.keys(o.crewMonth).sort().pop() : null;
            o.crewNow = lastM ? (o.crewMonth[lastM].A >= o.crewMonth[lastM].B ? 'A' : 'B') : o.crew;
            const ur = String(o.userRole).toLowerCase(), pos = String(o.position).toLowerCase();
            if (ur === 'qc') o.role = 'QC';
            else if (ur === 'admin' || ur === 'viewer') o.role = 'Admin';
            else if (/sort|pack/.test(pos) || (o.sortN >= 10 && o.prod.n < o.sortN * 5 && o.mcN < 10)) o.role = 'คัดงาน/แพ็ค';
            else if (/lug/.test(pos)) o.role = 'Lug & Screw';
            else if (o.pmDone >= 5 && o.prod.n < 50 && o.mcN < 10) o.role = 'ช่างซ่อมบำรุง';
            else if (o.prod.n || o.mcN || o.dcN || /coil/.test(pos)) o.role = 'Operator';
            else o.role = 'อื่นๆ';
            // ความครบการตรวจในกะที่ตนตรวจ
            let run = 0, ok = 0;
            Object.keys(o.chkShifts).forEach(k => { const set = runByShift[k]; if (!set) return; set.forEach(mc => { run++; if (doneAny.has(k + '|' + mc)) ok++; }); });
            o.chkCov = run ? ok / run : null;
            o.fivesAvg = o.fivesScores.length ? sum(o.fivesScores) / o.fivesScores.length : null;
            o.activity = o.prod.n + o.mcN * 3 + o.dcN * 3 + o.fivesN * 5 + o.pmDone * 5 + o.sortN * 5 + o.work * 5 + o.dtN;
            return o;
        }).filter(o => o.activity > 0 && o.role !== 'Admin');

        const maxWork = Math.max(0, ...list.map(o => o.work)), maxOt = Math.max(0, ...list.map(o => o.ot));
        list.forEach(o => {
            const t = teamScore[o.crew] || {};
            const s = {
                T1: t.T1 ?? null, T2: t.T2 ?? null, T3: t.T3 ?? null, T4: t.T4 ?? null,
                I1: (o.work > 0 && maxWork) ? clamp(o.work / maxWork * 85 + (maxOt ? o.ot / maxOt * 15 : 15)) : null,
                I2: (o.role === 'Operator' && o.prod.n >= 30) ? clamp((o.prod.on1 / o.prod.n * 0.5 + o.prod.on4 / o.prod.n * 0.5) * 100) : null,
                I3: (o.mcN + o.dcN >= 10 && o.chkCov != null) ? o.chkCov * 100 : null,
                I4: o.fivesScores.length >= 3 ? clamp(o.fivesAvg * 10) : null,
                I5: null
            };
            o.scores = s;
        });
        list.sort((a, b) => (a.crew || '').localeCompare(b.crew || '') || b.activity - a.activity);

        return {
            settings, ms, crewOf, total, byMonth, byProd, byMachine, bySt, byDow, mcCov, dcCov, mcNg, fives, pm, dt, sym, recCrew,
            teamScore, lineNg, people: list, attRange: [attFirst, attLast], range: raw.range || {}, evals: raw.evals || [], canEdit: !!raw.canEdit
        };
    };

    // คะแนนรวม + เกรด (แยกออกมาเพื่อคำนวณใหม่ทันทีเมื่อแก้น้ำหนัก/คะแนนหัวหน้า)
    CE.finalize = function (res, evalMap, year) {
        const W = res.settings.weights, G = res.settings.grades;
        res.people.forEach(o => {
            let ev = evalMap[year + '|' + o.key];
            if (!ev && o.tokens) for (const t of o.tokens) { if (evalMap[year + '|' + t]) { ev = evalMap[year + '|' + t]; break; } }
            const sc = ev ? ev.scores.filter(v => v != null && isFinite(v)) : [];
            o.eval = ev || null;
            o.scores.I5 = sc.length ? clamp(sum(sc) / sc.length / 5 * 100) : null;
            let ws = 0, tot = 0, wAll = 0;
            CRITERIA.forEach(c => { const w = Number(W[c.id]) || 0; wAll += w; const v = o.scores[c.id]; if (v != null && isFinite(v)) { ws += w; tot += w * v; } });
            o.total = ws ? tot / ws : null;
            o.coverageW = wAll ? ws / wAll : 0;
            o.grade = o.total == null ? '–' : o.total >= G.A ? 'A' : o.total >= G.B ? 'B' : o.total >= G.C ? 'C' : 'D';
        });
        return res;
    };
    CE.CRITERIA = CRITERIA;
    CE.tokensOf = tokensOf;

    // =====================================================================
    // 📺 สไลด์ TV (ใช้ใน js/report/tv-production.js สลับกับหน้าลงยอด)
    // - ข้อมูลระดับทีมเท่านั้น (GET_CREW_EVAL teamOnly: ไม่มีชื่อคน/เกรดรายคน) ช่วง 1 ม.ค. ปีนี้ → วันนี้
    // - ดึงใหม่ทุก 30 นาที (ข้อมูลทั้งปีเปลี่ยนช้า) · ไม่มีแอนิเมชัน (ทีวีสเปกต่ำ)
    // =====================================================================
    const TV_COLOR = { A: '#818cf8', B: '#fb923c' };
    let tvCache = null, tvCharts = [], tvLoading = null;
    async function tvLoad() {
        if (tvCache && Date.now() - tvCache.at < 30 * 60 * 1000) return tvCache.res;
        if (tvLoading) return tvLoading;
        tvLoading = (async () => {
            const now = new Date(), p2 = n => String(n).padStart(2, '0');
            const r = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'GET_CREW_EVAL', teamOnly: true, username: window.currentUser && window.currentUser.username, start: now.getFullYear() + '-01-01', end: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}` }) });
            const j = await r.json();
            if (j.status !== 'success') throw new Error(j.message || 'load failed');
            const res = CE.compute(j, loadSettings());
            tvCache = { at: Date.now(), res };
            return res;
        })();
        try { return await tvLoading; } finally { tvLoading = null; }
    }
    function tvTeam(res, c) {
        const t = res.teamScore[c], W = res.settings.weights;
        let ws = 0, s = 0;
        ['T1', 'T2', 'T3', 'T4'].forEach(k => { if (t[k] != null) { ws += +W[k] || 0; s += (+W[k] || 0) * t[k]; } });
        return ws ? s / ws : null;
    }
    // คืน true ถ้าแสดงได้ (ให้ tv-production สลับมาหน้านี้) · false = ข้ามรอบนี้
    CE.tvShow = async function (host) {
        if (!host) return false;
        let res;
        try { res = await tvLoad(); } catch (e) { console.warn('crew TV', e); return false; }
        if (!res || !res.ms.length) return false;
        tvCharts.forEach(c => { try { c.destroy(); } catch (e) {} }); tvCharts = [];
        const A = res.total.A, B = res.total.B;
        const sA = tvTeam(res, 'A'), sB = tvTeam(res, 'B');
        const win = (sA != null && sB != null) ? (sA >= sB ? 'A' : 'B') : null;
        const cov = (o, c) => o[c].run ? o[c].ok / o[c].run : null;
        const recP = (c, k) => res.recCrew[c].n ? res.recCrew[c][k] / res.recCrew[c].n : null;
        const months = Object.keys(res.byMonth).sort();
        const curM = months[months.length - 1];
        const cm = curM ? res.byMonth[curM] : null;
        let winsA = 0, winsB = 0;
        months.forEach(m => { const o = res.byMonth[m]; if (o.A.pi != null && o.B.pi != null) (o.A.pi >= o.B.pi ? winsA++ : winsB++); });
        const rows = [
            ['ผลผลิต (PI)', 'เทียบรุ่น/กะ/OT เดียวกัน', A.pi, B.pi, v => v.toFixed(3), 'high'],
            ['ยอดเฉลี่ยต่อเครื่อง-กะ', 'ชิ้น', A.perMs, B.perMs, v => fmt(v), 'high'],
            ['NG %', 'ไม่รวมเปลี่ยนม้วน', A.ngPctX, B.ngPctX, v => pct(v, 2), 'low'],
            ['ตรวจเครื่อง AM ครบ', '', cov(res.mcCov, 'A'), cov(res.mcCov, 'B'), v => pct(v, 1), 'high'],
            ['ตรวจ OK 1st Part ครบ', '', cov(res.dcCov, 'A'), cov(res.dcCov, 'B'), v => pct(v, 1), 'high'],
            ['5ส. ทำครบตามวัน', '', res.fives.A.completion, res.fives.B.completion, v => pct(v, 0), 'high'],
            ['PM ตรงรอบ', `ขาด A ${res.pm.A.missed} · B ${res.pm.B.missed}`, res.pm.A.onTime, res.pm.B.onTime, v => pct(v, 0), 'high'],
            ['ลงยอดภายใน 1 ชม.', '', recP('A', 'on1'), recP('B', 'on1'), v => pct(v, 0), 'high']
        ];
        const score = { A: 0, B: 0 };
        const rowHtml = rows.map(([l, sub, a, b, f, better]) => {
            let wa = false, wb = false;
            if (a != null && b != null && isFinite(a) && isFinite(b) && f(a) !== f(b)) { wa = better === 'high' ? a > b : a < b; wb = !wa; }
            if (wa) score.A++; if (wb) score.B++;
            const cell = (v, w, c) => `<div class="tvc-v ${w ? 'win' : ''}" style="${w ? `--wc:${TV_COLOR[c]}` : ''}">${w ? '<i>🏆</i>' : ''}${v == null || !isFinite(v) ? '–' : f(v)}</div>`;
            return `<div class="tvc-row"><div class="tvc-l">${l}${sub ? `<small>${sub}</small>` : ''}</div>${cell(a, wa, 'A')}${cell(b, wb, 'B')}</div>`;
        }).join('');
        const team = c => {
            const t = res.teamScore[c], v = c === 'A' ? sA : sB;
            const bar = (k, l) => `<div class="tvc-sb"><span>${l}</span><div><i style="width:${Math.max(0, Math.min(100, t[k] || 0))}%;background:${TV_COLOR[c]}"></i></div><b>${t[k] == null ? '–' : t[k].toFixed(0)}</b></div>`;
            return `<div class="tvc-team ${win === c ? 'lead' : ''}" style="--tc:${TV_COLOR[c]}">
                <div class="tvc-team-h"><span>กะ ${c}</span>${win === c ? '<em>👑 นำอยู่</em>' : ''}</div>
                <div class="tvc-score">${v == null ? '–' : v.toFixed(1)}<small>/100</small></div>
                <div class="tvc-sub">ชนะ ${score[c]} จาก ${rows.length} ตัวชี้วัด · ชนะ PI ${c === 'A' ? winsA : winsB} เดือน</div>
                ${bar('T1', 'ผลผลิต')}${bar('T2', 'คุณภาพ')}${bar('T3', 'ตรวจเครื่อง')}${bar('T4', 'PM')}
            </div>`;
        };
        const mon = cm ? `<div class="tvc-month"><div class="tvc-mh">เดือนนี้ · ${monthLabel(curM)}</div>
            <div class="tvc-mg"><div></div><div style="color:${TV_COLOR.A}">A</div><div style="color:${TV_COLOR.B}">B</div>
            <div class="l">PI</div><div class="${cm.A.pi >= cm.B.pi ? 'w' : ''}">${cm.A.pi == null ? '–' : cm.A.pi.toFixed(3)}</div><div class="${cm.B.pi > cm.A.pi ? 'w' : ''}">${cm.B.pi == null ? '–' : cm.B.pi.toFixed(3)}</div>
            <div class="l">NG %</div><div class="${cm.A.ngPctX <= cm.B.ngPctX ? 'w' : ''}">${pct(cm.A.ngPctX, 2)}</div><div class="${cm.B.ngPctX < cm.A.ngPctX ? 'w' : ''}">${pct(cm.B.ngPctX, 2)}</div>
            <div class="l">FG</div><div>${fmt(cm.A.fg / 1000)}k</div><div>${fmt(cm.B.fg / 1000)}k</div></div></div>` : '';
        const r = res.range || {};
        host.innerHTML = `<div class="tvc">
            <div class="tvc-head">
                <div><div class="tvp-kicker">CWM · SHIFT BATTLE ${String(r.start || '').slice(0, 4)}</div><div class="tvp-title">กะ A <span>VS</span> กะ B</div>
                    <div class="tvc-range">สะสมตั้งแต่ ${esc(r.start)} ถึง ${esc(r.end)} · เทียบแบบปรับรุ่น / กะเช้า-ดึก / OT ให้เท่ากันแล้ว</div></div>
                <div class="tvc-head-r"><div class="tvc-next" data-tvc-next>กลับหน้าลงยอดใน –:––</div><div class="tvp-clock"><div data-tvc-clock>--:--</div></div></div>
            </div>
            <div class="tvc-body">
                <div class="tvc-teams">${team('A')}${team('B')}</div>
                <div class="tvc-card tvc-table">
                    <div class="tvc-row tvc-th"><div class="tvc-l">ตัวชี้วัด (สะสมทั้งปี)</div><div class="tvc-v" style="color:${TV_COLOR.A}">กะ A</div><div class="tvc-v" style="color:${TV_COLOR.B}">กะ B</div></div>
                    ${rowHtml}
                </div>
                <div class="tvc-side">
                    <div class="tvc-card tvc-chart"><div class="tvc-ct">ผลผลิต (PI) รายเดือน</div><div class="tvc-cw"><canvas data-tvc="pi"></canvas></div></div>
                    <div class="tvc-card">${mon}</div>
                </div>
            </div>
        </div>`;
        if (typeof Chart !== 'undefined') {
            const el = host.querySelector('[data-tvc="pi"]');
            tvCharts.push(new Chart(el.getContext('2d'), {
                type: 'line',
                data: { labels: months.map(monthLabel), datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: months.map(m => res.byMonth[m][c].pi), borderColor: TV_COLOR[c], backgroundColor: TV_COLOR[c], borderWidth: 4, pointRadius: 4, tension: .3, spanGaps: true })) },
                options: {
                    responsive: true, maintainAspectRatio: false, animation: false,
                    plugins: { legend: { labels: { color: '#cbd5e1', font: { size: 18 } } }, datalabels: { display: false } },
                    scales: { x: { ticks: { color: '#94a3b8', font: { size: 16 } }, grid: { color: 'rgba(148,163,184,.1)' } }, y: { ticks: { color: '#94a3b8', font: { size: 16 } }, grid: { color: 'rgba(148,163,184,.1)' } } }
                }
            }));
        }
        return true;
    };

    // =====================================================================
    // UI
    // =====================================================================
    let root = null, raw = null, res = null, charts = [], tab = 'overview', loading = false;
    let evalMap = {}, includeMap = {}, settings = loadSettings(), selPerson = null;

    function loadSettings() {
        try { const s = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (s) return Object.assign({}, DEFAULT_SETTINGS, s, { weights: Object.assign({}, DEFAULT_SETTINGS.weights, s.weights || {}), grades: Object.assign({}, DEFAULT_SETTINGS.grades, s.grades || {}) }); } catch (e) {}
        return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
    function saveSettings() { try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch (e) {} }
    try { includeMap = JSON.parse(localStorage.getItem(LS_INC) || '{}') || {}; } catch (e) { includeMap = {}; }
    const isIncluded = o => (o.key in includeMap) ? includeMap[o.key] : (['Operator', 'คัดงาน/แพ็ค', 'ช่างซ่อมบำรุง'].includes(o.role) && o.activity >= 40);
    const evalYear = () => String((res && res.range && res.range.end || new Date().toISOString()).substring(0, 4));

    const $ = s => root && root.querySelector(s);
    function destroyCharts() { charts.forEach(c => { try { c.destroy(); } catch (e) {} }); charts = []; }
    function mkChart(id, cfg) {
        const el = $('#' + id); if (!el || typeof Chart === 'undefined') return;
        cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: false }, cfg.options || {});
        cfg.options.plugins = Object.assign({ datalabels: { display: false } }, cfg.options.plugins || {});
        charts.push(new Chart(el.getContext('2d'), cfg));
    }

    window.openCrewEval = function () {
        const role = window.currentUser && String(window.currentUser.role || '').toLowerCase();
        if (role !== 'admin') { alert('เฉพาะ Admin เท่านั้นที่ดูการประเมินพนักงานได้'); return; }
        if (!root) build();
        root.style.display = 'flex';
        document.body.style.overflow = 'hidden';
        if (!raw) load();
    };
    function close() { if (root) root.style.display = 'none'; document.body.style.overflow = ''; }

    function build() {
        root = document.createElement('div');
        root.id = 'crew-eval-root';
        root.className = 'fixed inset-0 bg-slate-100 flex-col';
        root.style.cssText = 'z-index:9000;display:none;';
        const y = new Date().getFullYear();
        root.innerHTML = `
        <div class="bg-gradient-to-r from-indigo-800 via-indigo-700 to-orange-600 text-white px-4 py-3 shadow-lg flex flex-wrap items-center gap-3 print-hide">
            <div class="text-lg font-bold mr-auto">👥 เปรียบเทียบกะ A/B & ประเมินพนักงาน <span class="text-xs font-normal opacity-80">Coil Winding</span></div>
            <div class="flex items-center gap-1 text-sm">
                <input type="date" id="ce-start" class="text-gray-800 rounded px-2 py-1" value="${y}-01-01">
                <span>–</span>
                <input type="date" id="ce-end" class="text-gray-800 rounded px-2 py-1" value="${new Date().toISOString().slice(0, 10)}">
            </div>
            <div class="flex gap-1 text-xs">
                <button data-preset="year" class="ce-preset bg-white/20 hover:bg-white/30 rounded px-2 py-1">ปีนี้</button>
                <button data-preset="h2" class="ce-preset bg-white/20 hover:bg-white/30 rounded px-2 py-1">6 เดือน</button>
                <button data-preset="q" class="ce-preset bg-white/20 hover:bg-white/30 rounded px-2 py-1">3 เดือน</button>
                <button data-preset="m" class="ce-preset bg-white/20 hover:bg-white/30 rounded px-2 py-1">เดือนนี้</button>
            </div>
            <button id="ce-load" class="bg-white text-indigo-700 font-bold rounded px-3 py-1 text-sm hover:bg-indigo-50">🔍 ดึงข้อมูล</button>
            <button id="ce-close" class="bg-white/20 hover:bg-white/30 rounded px-3 py-1 text-sm font-bold">✕ ปิด</button>
        </div>
        <div class="bg-white border-b px-2 flex gap-1 overflow-x-auto text-sm print-hide" id="ce-tabs">
            ${[['overview', '🏆 ภาพรวม'], ['trend', '📈 แนวโน้มรายเดือน'], ['product', '🧵 รายรุ่น / รายเครื่อง'], ['shift', '🌗 กะเช้า-ดึก / วัน'],
            ['quality', '🔬 คุณภาพ NG'], ['discipline', '✅ วินัย & ระบบงาน'], ['people', '🎓 รายบุคคล & ตัดเกรด'], ['method', 'ℹ️ วิธีคิดคะแนน']]
            .map(([k, l]) => `<button data-tab="${k}" class="ce-tab px-3 py-2 border-b-2 whitespace-nowrap font-semibold">${l}</button>`).join('')}
        </div>
        <div id="ce-body" class="flex-1 overflow-auto p-4"></div>`;
        document.body.appendChild(root);
        $('#ce-close').onclick = close;
        $('#ce-load').onclick = load;
        root.querySelectorAll('.ce-preset').forEach(b => b.onclick = () => {
            const now = new Date(), end = now.toISOString().slice(0, 10);
            let s = new Date(now);
            if (b.dataset.preset === 'year') s = new Date(now.getFullYear(), 0, 1);
            if (b.dataset.preset === 'h2') s.setMonth(s.getMonth() - 6);
            if (b.dataset.preset === 'q') s.setMonth(s.getMonth() - 3);
            if (b.dataset.preset === 'm') s = new Date(now.getFullYear(), now.getMonth(), 1);
            const p = n => String(n).padStart(2, '0');
            $('#ce-start').value = `${s.getFullYear()}-${p(s.getMonth() + 1)}-${p(s.getDate())}`;
            $('#ce-end').value = end;
            load();
        });
        root.querySelectorAll('.ce-tab').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.style.display !== 'none' && !$('#ce-modal')) close(); });
    }

    async function load() {
        if (loading) return;
        loading = true;
        destroyCharts();
        $('#ce-body').innerHTML = `<div class="text-center text-gray-500 py-20"><div class="text-4xl animate-spin inline-block">⚙️</div><div class="mt-3">กำลังดึงข้อมูลทั้งหมดของช่วงที่เลือก...</div></div>`;
        try {
            const r = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'GET_CREW_EVAL', username: window.currentUser && window.currentUser.username, start: $('#ce-start').value, end: $('#ce-end').value }) });
            const j = await r.json();
            if (j.status !== 'success') throw new Error(j.message || 'โหลดข้อมูลไม่สำเร็จ');
            raw = j;
            evalMap = {};
            (j.evals || []).forEach(e => { evalMap[e.year + '|' + e.key] = e; });
            recompute();
        } catch (e) {
            $('#ce-body').innerHTML = `<div class="max-w-xl mx-auto mt-16 bg-red-50 border border-red-200 text-red-700 rounded-xl p-5"><b>โหลดข้อมูลไม่สำเร็จ</b><div class="text-sm mt-1">${esc(e.message || e)}</div></div>`;
        } finally { loading = false; }
    }

    function recompute() {
        res = CE.compute(raw, settings);
        CE.finalize(res, evalMap, evalYear());
        render();
    }

    function render() {
        if (!root) return;
        root.querySelectorAll('.ce-tab').forEach(b => {
            const on = b.dataset.tab === tab;
            b.className = 'ce-tab px-3 py-2 border-b-2 whitespace-nowrap font-semibold ' + (on ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500 hover:text-gray-800');
        });
        if (!res) return;
        destroyCharts();
        const body = $('#ce-body');
        const fn = { overview: renderOverview, trend: renderTrend, product: renderProduct, shift: renderShift, quality: renderQuality, discipline: renderDiscipline, people: renderPeople, method: renderMethod }[tab];
        body.innerHTML = rangeNote() + fn();
        (afterRender[tab] || (() => {}))();
    }
    const afterRender = {};

    function rangeNote() {
        const r = res.range || {};
        const days = new Set(res.ms.map(m => m.d)).size;
        return `<div class="text-xs text-gray-500 mb-3">ช่วงข้อมูล <b>${esc(r.start)} ถึง ${esc(r.end)}</b> · วันผลิต ${fmt(days)} วัน · เครื่อง-กะ ${fmt(res.ms.length)} รายการ · ตัดรอบวัน 08:00</div>`;
    }

    const card = (inner, cls = '') => `<div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 ${cls}">${inner}</div>`;
    const h3 = (t, sub = '') => `<div class="font-bold text-gray-800 mb-2">${t}${sub ? ` <span class="text-xs font-normal text-gray-400">${sub}</span>` : ''}</div>`;

    // แถวเทียบ A/B: better = 'high' | 'low' | null
    function cmpRow(label, a, b, fmtFn, better, sub = '') {
        let wa = false, wb = false;
        if (better && a != null && b != null && isFinite(a) && isFinite(b) && a !== b) {
            if (better === 'high') { wa = a > b; wb = b > a; } else { wa = a < b; wb = b < a; }
        }
        const cell = (v, w, c) => `<td class="px-3 py-2 text-right font-mono ${w ? 'bg-emerald-50 text-emerald-700 font-bold' : 'text-gray-700'}">${w ? '🏆 ' : ''}${fmtFn(v)}</td>`;
        return `<tr class="border-t"><td class="px-3 py-2 text-gray-700">${label}${sub ? `<div class="text-[11px] text-gray-400">${sub}</div>` : ''}</td>${cell(a, wa)}${cell(b, wb)}</tr>`;
    }
    const crewHead = (first = 'ตัวชี้วัด') => `<thead><tr class="bg-slate-50 text-xs text-gray-500"><th class="px-3 py-2 text-left">${first}</th><th class="px-3 py-2 text-right" style="color:${CREW_COLOR.A}">กะ A</th><th class="px-3 py-2 text-right" style="color:${CREW_COLOR.B}">กะ B</th></tr></thead>`;

    function teamOverall(c) {
        const t = res.teamScore[c], W = res.settings.weights;
        let ws = 0, s = 0;
        ['T1', 'T2', 'T3', 'T4'].forEach(k => { if (t[k] != null) { ws += +W[k] || 0; s += (+W[k] || 0) * t[k]; } });
        return ws ? s / ws : null;
    }

    // ---------------- ภาพรวม ----------------
    function renderOverview() {
        const A = res.total.A, B = res.total.B;
        const toA = teamOverall('A'), toB = teamOverall('B');
        const win = (toA != null && toB != null) ? (toA >= toB ? 'A' : 'B') : null;
        // ประเด็นสำคัญ
        const pts = [];
        const diff = (a, b) => (a != null && b != null) ? a - b : null;
        const dPi = diff(A.pi, B.pi);
        if (dPi != null) pts.push(`ผลผลิต: กะ ${dPi >= 0 ? 'A' : 'B'} สูงกว่า ${Math.abs(dPi * 100).toFixed(1)} จุด (PI ${A.pi.toFixed(3)} เทียบ ${B.pi.toFixed(3)}) หลังปรับรุ่น/กะ/OT แล้ว`);
        const dNg = diff(A.ngPctX, B.ngPctX);
        if (dNg != null) pts.push(`คุณภาพ: กะ ${dNg <= 0 ? 'A' : 'B'} NG ต่ำกว่า (${pct(A.ngPctX, 2)} เทียบ ${pct(B.ngPctX, 2)} ไม่รวมเปลี่ยนม้วน)`);
        const cA = res.mcCov.A.run ? res.mcCov.A.ok / res.mcCov.A.run : null, cB = res.mcCov.B.run ? res.mcCov.B.ok / res.mcCov.B.run : null;
        if (cA != null && cB != null) pts.push(`ตรวจเครื่อง AM ครบ: A ${pct(cA)} · B ${pct(cB)} (นับตั้งแต่ ${esc(res.mcCov.first)})`);
        if (res.pm.A.n || res.pm.B.n) pts.push(`PM ขาดรอบ: A ${res.pm.A.missed}/${res.pm.A.n} · B ${res.pm.B.missed}/${res.pm.B.n}`);
        const ra = res.recCrew.A, rb = res.recCrew.B;
        if (ra.n && rb.n) pts.push(`ลงยอดภายใน 1 ชม.: A ${pct(ra.on1 / ra.n)} · B ${pct(rb.on1 / rb.n)} (กะที่ลงช้า ข้อมูลหน้าจอ/การตัดสินใจจะช้าตาม)`);

        const scoreCard = c => {
            const t = res.teamScore[c], v = c === 'A' ? toA : toB;
            return `<div class="flex-1 min-w-[220px] rounded-2xl p-4 text-white shadow" style="background:linear-gradient(135deg,${CREW_COLOR[c]},${c === 'A' ? '#818cf8' : '#fb923c'})">
                <div class="text-sm opacity-90">คะแนนทีม กะ ${c} ${win === c ? '🏆' : ''}</div>
                <div class="text-5xl font-extrabold my-1">${v == null ? '–' : v.toFixed(1)}</div>
                <div class="text-xs opacity-90 space-y-0.5">${['T1', 'T2', 'T3', 'T4'].map(k => `<div class="flex justify-between"><span>${CRITERIA.find(x => x.id === k).label}</span><b>${t[k] == null ? '–' : t[k].toFixed(0)}</b></div>`).join('')}</div>
            </div>`;
        };

        return `
        <div class="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div class="xl:col-span-2 space-y-4">
                <div class="flex flex-wrap gap-4">${scoreCard('A')}${scoreCard('B')}
                    <div class="flex-1 min-w-[260px] bg-white rounded-2xl border p-4 shadow-sm">
                        ${h3('สรุปประเด็น')}
                        <ul class="text-sm text-gray-700 space-y-1 list-disc pl-4">${pts.map(p => `<li>${p}</li>`).join('') || '<li>ไม่มีข้อมูล</li>'}</ul>
                    </div>
                </div>
                ${card(`${h3('ตารางเทียบ กะ A / กะ B', '🏆 = ดีกว่า')}
                <div class="overflow-x-auto"><table class="w-full text-sm">${crewHead()}<tbody>
                    <tr class="bg-indigo-50/50"><td colspan="3" class="px-3 py-1 text-xs font-bold text-indigo-700">ผลผลิต</td></tr>
                    ${cmpRow('Productivity Index (PI)', A.pi, B.pi, v => v == null ? '–' : v.toFixed(3), 'high', '1.000 = ค่าเฉลี่ยทั้งไลน์ ของรุ่น/กะ/OT เดียวกัน')}
                    ${cmpRow('Eff % เทียบมาตรฐาน', A.eff, B.eff, v => pct(v), 'high', '10A/16A/20A 1,000 · 25/32A 800 ชิ้น/ชม./เครื่อง')}
                    ${cmpRow('ยอดเฉลี่ยต่อเครื่อง-กะ (ชิ้น)', A.perMs, B.perMs, v => fmt(v), 'high')}
                    ${cmpRow('เครื่องที่เดินเฉลี่ยต่อกะ', A.mcPerShift, B.mcPerShift, v => fmt(v, 1), null)}
                    ${cmpRow('ยอดผลิตรวม FG (ชิ้น)', A.fg, B.fg, v => fmt(v), null)}
                    ${cmpRow('จำนวนกะที่ทำงาน', A.nShifts, B.nShifts, v => fmt(v), null)}
                    <tr class="bg-indigo-50/50"><td colspan="3" class="px-3 py-1 text-xs font-bold text-indigo-700">คุณภาพ</td></tr>
                    ${cmpRow('NG % (ไม่รวมเปลี่ยนม้วน)', A.ngPctX, B.ngPctX, v => pct(v, 2), 'low', 'ตามน้ำหนัก kg')}
                    ${cmpRow('NG % ทั้งหมด', A.ngPct, B.ngPct, v => pct(v, 2), 'low')}
                    ${cmpRow('NG Setup %', A.suPct, B.suPct, v => pct(v, 2), 'low')}
                    ${cmpRow('NG เปลี่ยนม้วน %', A.rlPct, B.rlPct, v => pct(v, 2), 'low')}
                    <tr class="bg-indigo-50/50"><td colspan="3" class="px-3 py-1 text-xs font-bold text-indigo-700">เครื่องหยุด / เปลี่ยนรุ่น</td></tr>
                    ${cmpRow('แจ้งซ่อม/หยุด ต่อ 100 เครื่อง-กะ', res.dt.A.per100, res.dt.B.per100, v => fmt(v, 1), null, 'แจ้งมาก ≠ แย่ (อาจแปลว่าบันทึกครบกว่า)')}
                    ${cmpRow('ตั้งเครื่อง/เปลี่ยนรุ่น (มัธยฐาน นาที/ครั้ง)', res.dt.A.setupAvg, res.dt.B.setupAvg, v => fmt(v, 0), 'low')}
                    <tr class="bg-indigo-50/50"><td colspan="3" class="px-3 py-1 text-xs font-bold text-indigo-700">วินัย & ระบบงาน</td></tr>
                    ${cmpRow('ตรวจเครื่อง AM ครบ %', cA, cB, v => pct(v), 'high')}
                    ${cmpRow('ตรวจ OK 1st Part ครบ %', res.dcCov.A.run ? res.dcCov.A.ok / res.dcCov.A.run : null, res.dcCov.B.run ? res.dcCov.B.ok / res.dcCov.B.run : null, v => pct(v), 'high')}
                    ${cmpRow('5ส. ทำครบตามวัน %', res.fives.A.completion, res.fives.B.completion, v => pct(v, 0), 'high')}
                    ${cmpRow('5ส. คะแนนเฉลี่ย (0–10)', res.fives.A.avg, res.fives.B.avg, v => fmt(v, 2), 'high')}
                    ${cmpRow('PM ตรงรอบ %', res.pm.A.onTime, res.pm.B.onTime, v => pct(v, 0), 'high')}
                    ${cmpRow('ลงยอดภายใน 1 ชม. %', ra.n ? ra.on1 / ra.n : null, rb.n ? rb.on1 / rb.n : null, v => pct(v, 0), 'high')}
                    ${cmpRow('ลงยอดช้าเกิน 24 ชม. (ครั้ง)', ra.late24, rb.late24, v => fmt(v), 'low')}
                </tbody></table></div>`)}
            </div>
            <div class="space-y-4">
                ${card(`${h3('โปรไฟล์ทีม (0–100)')}<div style="height:300px"><canvas id="ce-radar"></canvas></div>`)}
                ${card(`${h3('PI รายเดือน')}<div style="height:220px"><canvas id="ce-mini-pi"></canvas></div>`)}
            </div>
        </div>`;
    }
    afterRender.overview = function () {
        const A = res.total.A, B = res.total.B;
        const cov = c => res.mcCov[c].run ? res.mcCov[c].ok / res.mcCov[c].run * 100 : 0;
        const r = c => [res.teamScore[c].T1 || 0, res.teamScore[c].T2 || 0, cov(c), (res.fives[c].avg || 0) * 10, (res.pm[c].onTime || 0) * 100,
            res.recCrew[c].n ? res.recCrew[c].on1 / res.recCrew[c].n * 100 : 0, (res.dcCov[c].run ? res.dcCov[c].ok / res.dcCov[c].run * 100 : 0)];
        mkChart('ce-radar', {
            type: 'radar',
            data: { labels: ['ผลผลิต', 'คุณภาพ', 'ตรวจ AM', '5ส.', 'PM', 'ลงยอดตรงเวลา', '1st Part'], datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: r(c), borderColor: CREW_COLOR[c], backgroundColor: CREW_BG[c], pointRadius: 3 })) },
            options: { scales: { r: { min: 0, max: 100, ticks: { stepSize: 25, display: false } } } }
        });
        const months = Object.keys(res.byMonth).sort();
        mkChart('ce-mini-pi', {
            type: 'line',
            data: { labels: months.map(monthLabel), datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: months.map(m => res.byMonth[m][c].pi), borderColor: CREW_COLOR[c], backgroundColor: CREW_COLOR[c], tension: .3, spanGaps: true })) },
            options: { plugins: { legend: { position: 'bottom' } } }
        });
    };

    // ---------------- แนวโน้มรายเดือน ----------------
    function renderTrend() {
        const months = Object.keys(res.byMonth).sort();
        const row = m => {
            const o = res.byMonth[m];
            const cv = c => { const x = res.mcCov.byMonth[m]; return x && x[c].run ? x[c].ok / x[c].run : null; };
            const best = (a, b, hi) => (a == null || b == null) ? ['', ''] : (hi ? (a > b ? ['font-bold text-emerald-700', ''] : ['', 'font-bold text-emerald-700']) : (a < b ? ['font-bold text-emerald-700', ''] : ['', 'font-bold text-emerald-700']));
            const pi = best(o.A.pi, o.B.pi, true), ng = best(o.A.ngPctX, o.B.ngPctX, false);
            return `<tr class="border-t text-right font-mono">
                <td class="px-2 py-1 text-left font-sans">${monthLabel(m)}</td>
                <td class="px-2 py-1 ${pi[0]}">${o.A.pi == null ? '–' : o.A.pi.toFixed(3)}</td><td class="px-2 py-1 ${pi[1]}">${o.B.pi == null ? '–' : o.B.pi.toFixed(3)}</td>
                <td class="px-2 py-1">${pct(o.A.eff, 0)}</td><td class="px-2 py-1">${pct(o.B.eff, 0)}</td>
                <td class="px-2 py-1 ${ng[0]}">${pct(o.A.ngPctX, 2)}</td><td class="px-2 py-1 ${ng[1]}">${pct(o.B.ngPctX, 2)}</td>
                <td class="px-2 py-1">${fmt(o.A.fg)}</td><td class="px-2 py-1">${fmt(o.B.fg)}</td>
                <td class="px-2 py-1">${fmt(o.A.nShifts)}</td><td class="px-2 py-1">${fmt(o.B.nShifts)}</td>
                <td class="px-2 py-1">${pct(cv('A'), 0)}</td><td class="px-2 py-1">${pct(cv('B'), 0)}</td></tr>`;
        };
        const wins = { A: 0, B: 0 };
        months.forEach(m => { const o = res.byMonth[m]; if (o.A.pi != null && o.B.pi != null) wins[o.A.pi >= o.B.pi ? 'A' : 'B']++; });
        return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            ${card(`${h3('Productivity Index รายเดือน', `กะ A ชนะ ${wins.A} เดือน · กะ B ชนะ ${wins.B} เดือน`)}<div style="height:260px"><canvas id="ce-t-pi"></canvas></div>`)}
            ${card(`${h3('NG % รายเดือน', 'ไม่รวมเปลี่ยนม้วน · เส้นประ = เฉลี่ยทั้งไลน์')}<div style="height:260px"><canvas id="ce-t-ng"></canvas></div>`)}
            ${card(`${h3('ยอดผลิต FG รายเดือน (ชิ้น)')}<div style="height:260px"><canvas id="ce-t-fg"></canvas></div>`)}
            ${card(`${h3('ตรวจเครื่อง AM ครบ % รายเดือน')}<div style="height:260px"><canvas id="ce-t-cov"></canvas></div>`)}
        </div>
        ${card(`${h3('ตารางรายเดือน')}<div class="overflow-x-auto"><table class="w-full text-xs">
            <thead><tr class="bg-slate-50 text-gray-500"><th rowspan="2" class="px-2 py-1 text-left">เดือน</th><th colspan="2">PI</th><th colspan="2">Eff %</th><th colspan="2">NG %</th><th colspan="2">FG</th><th colspan="2">กะทำงาน</th><th colspan="2">AM ครบ</th></tr>
            <tr class="bg-slate-50">${'<th style="color:#4f46e5">A</th><th style="color:#ea580c">B</th>'.repeat(6)}</tr></thead>
            <tbody>${months.map(row).join('')}</tbody></table></div>`)}`;
    }
    afterRender.trend = function () {
        const months = Object.keys(res.byMonth).sort(), L = months.map(monthLabel);
        const ds = (fn, extra = {}) => ['A', 'B'].map(c => Object.assign({ label: 'กะ ' + c, data: months.map(m => fn(res.byMonth[m][c], m, c)), borderColor: CREW_COLOR[c], backgroundColor: CREW_COLOR[c], tension: .3, spanGaps: true }, extra));
        mkChart('ce-t-pi', { type: 'line', data: { labels: L, datasets: ds(o => o.pi) }, options: { plugins: { legend: { position: 'bottom' } } } });
        const ng = ds(o => o.ngPctX == null ? null : o.ngPctX * 100);
        ng.push({ label: 'เฉลี่ยทั้งไลน์', data: months.map(() => res.lineNg == null ? null : res.lineNg * 100), borderColor: '#ef4444', borderDash: [6, 4], pointRadius: 0, fill: false });
        mkChart('ce-t-ng', { type: 'line', data: { labels: L, datasets: ng }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { ticks: { callback: v => v + '%' } } } } });
        mkChart('ce-t-fg', { type: 'bar', data: { labels: L, datasets: ds(o => o.fg).map(d => Object.assign(d, { backgroundColor: d.borderColor })) }, options: { plugins: { legend: { position: 'bottom' } } } });
        mkChart('ce-t-cov', { type: 'line', data: { labels: L, datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: months.map(m => { const x = res.mcCov.byMonth[m]; return x && x[c].run ? x[c].ok / x[c].run * 100 : null; }), borderColor: CREW_COLOR[c], backgroundColor: CREW_COLOR[c], tension: .3, spanGaps: true })) }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { min: 0, max: 100 } } } });
    };

    // ---------------- รายรุ่น / รายเครื่อง ----------------
    function renderProduct() {
        const prods = Object.keys(res.byProd).sort();
        const machines = Object.keys(res.byMachine).sort();
        const heat = v => v == null ? '#f1f5f9' : v >= 0 ? `rgba(79,70,229,${Math.min(.85, .15 + v * 4)})` : `rgba(234,88,12,${Math.min(.85, .15 - v * 4)})`;
        return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            ${card(`${h3('รายรุ่น', 'เทียบในรุ่นเดียวกัน')}<div class="overflow-x-auto"><table class="w-full text-sm">
                <thead><tr class="bg-slate-50 text-xs text-gray-500"><th class="px-2 py-1 text-left">รุ่น</th><th>PI A</th><th>PI B</th><th>Eff A</th><th>Eff B</th><th>NG A</th><th>NG B</th><th>เครื่อง-กะ A/B</th></tr></thead>
                <tbody>${prods.map(p => { const o = res.byProd[p]; return `<tr class="border-t text-right font-mono text-xs"><td class="px-2 py-1 text-left font-sans text-sm">${esc(p)}</td>
                    <td class="px-2 ${o.A.pi > o.B.pi ? 'text-emerald-700 font-bold' : ''}">${o.A.pi == null ? '–' : o.A.pi.toFixed(3)}</td><td class="px-2 ${o.B.pi > o.A.pi ? 'text-emerald-700 font-bold' : ''}">${o.B.pi == null ? '–' : o.B.pi.toFixed(3)}</td>
                    <td class="px-2">${pct(o.A.eff, 0)}</td><td class="px-2">${pct(o.B.eff, 0)}</td>
                    <td class="px-2 ${o.A.ngPctX < o.B.ngPctX ? 'text-emerald-700 font-bold' : ''}">${pct(o.A.ngPctX, 2)}</td><td class="px-2 ${o.B.ngPctX < o.A.ngPctX ? 'text-emerald-700 font-bold' : ''}">${pct(o.B.ngPctX, 2)}</td>
                    <td class="px-2">${o.A.msN}/${o.B.msN}</td></tr>`; }).join('')}</tbody></table></div>
                <div style="height:220px" class="mt-3"><canvas id="ce-p-prod"></canvas></div>`)}
            ${card(`${h3('รายเครื่อง', 'สี = ใครทำได้ดีกว่าบนเครื่องเดียวกัน (ม่วง A / ส้ม B)')}
                <div class="grid grid-cols-4 sm:grid-cols-8 gap-2">${machines.map(mc => { const o = res.byMachine[mc]; const d = (o.A.pi != null && o.B.pi != null) ? o.A.pi - o.B.pi : null;
                    return `<div class="rounded-lg p-2 text-center text-xs" style="background:${heat(d)};color:${d != null && Math.abs(d) > .08 ? '#fff' : '#334155'}" title="A ${o.A.pi == null ? '–' : o.A.pi.toFixed(3)} / B ${o.B.pi == null ? '–' : o.B.pi.toFixed(3)}">
                        <div class="font-bold">${esc(mc.replace('CWM-', 'M'))}</div><div>${d == null ? '–' : (d >= 0 ? 'A +' : 'B +') + Math.abs(d * 100).toFixed(1)}</div></div>`; }).join('')}</div>
                <div style="height:300px" class="mt-3"><canvas id="ce-p-mc"></canvas></div>`)}
        </div>`;
    }
    afterRender.product = function () {
        const prods = Object.keys(res.byProd).sort(), machines = Object.keys(res.byMachine).sort();
        mkChart('ce-p-prod', { type: 'bar', data: { labels: prods.map(shortProd), datasets: ['A', 'B'].map(c => ({ label: 'PI กะ ' + c, data: prods.map(p => res.byProd[p][c].pi), backgroundColor: CREW_COLOR[c] })) }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { suggestedMin: .7 } } } });
        mkChart('ce-p-mc', { type: 'bar', data: { labels: machines, datasets: ['A', 'B'].map(c => ({ label: 'NG % กะ ' + c, data: machines.map(m => res.byMachine[m][c].ngPctX == null ? null : res.byMachine[m][c].ngPctX * 100), backgroundColor: CREW_COLOR[c] })) }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { ticks: { callback: v => v + '%' } } } } });
    };

    // ---------------- กะเช้า-ดึก / วันในสัปดาห์ ----------------
    function renderShift() {
        const cell = (o, k, f) => `<td class="px-3 py-2 text-right font-mono">${f(o[k])}</td>`;
        const rows = ['D', 'N'].map(st => ['A', 'B'].map(c => { const o = (res.bySt[st] || { A: {}, B: {} })[c] || {}; return `<tr class="border-t"><td class="px-3 py-2">${st === 'D' ? '☀️ กะเช้า' : '🌙 กะดึก'} · <b style="color:${CREW_COLOR[c]}">กะ ${c}</b></td>${cell(o, 'pi', v => v == null ? '–' : v.toFixed(3))}${cell(o, 'eff', v => pct(v, 0))}${cell(o, 'perMs', v => fmt(v))}${cell(o, 'ngPctX', v => pct(v, 2))}${cell(o, 'nShifts', v => fmt(v))}</tr>`; }).join('')).join('');
        return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            ${card(`${h3('กะเช้า vs กะดึก', 'ทีมสลับเช้า/ดึก จึงต้องแยกดูว่าใครเก่งกะไหน')}<table class="w-full text-sm"><thead><tr class="bg-slate-50 text-xs text-gray-500"><th class="px-3 py-2 text-left"></th><th class="text-right px-3">PI</th><th class="text-right px-3">Eff</th><th class="text-right px-3">ชิ้น/เครื่อง-กะ</th><th class="text-right px-3">NG %</th><th class="text-right px-3">กะ</th></tr></thead><tbody>${rows}</tbody></table>
            <div style="height:220px" class="mt-3"><canvas id="ce-s-st"></canvas></div>`)}
            ${card(`${h3('ตามวันในสัปดาห์ (PI)')}<div style="height:300px"><canvas id="ce-s-dow"></canvas></div>`)}
        </div>`;
    }
    afterRender.shift = function () {
        mkChart('ce-s-st', { type: 'bar', data: { labels: ['กะเช้า', 'กะดึก'], datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: ['D', 'N'].map(st => res.bySt[st] ? res.bySt[st][c].pi : null), backgroundColor: CREW_COLOR[c] })) }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { suggestedMin: .7 } } } });
        const d = [1, 2, 3, 4, 5, 6, 0];
        mkChart('ce-s-dow', { type: 'bar', data: { labels: d.map(x => DOW_TH[x]), datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: d.map(x => res.byDow[x] ? res.byDow[x][c].pi : null), backgroundColor: CREW_COLOR[c] })) }, options: { plugins: { legend: { position: 'bottom' } }, scales: { y: { suggestedMin: .7 } } } });
    };

    // ---------------- คุณภาพ ----------------
    function topSym(n) {
        const all = {};
        ['A', 'B'].forEach(c => Object.entries(res.sym[c]).forEach(([k, v]) => { all[k] = (all[k] || 0) + v; }));
        return Object.keys(all).sort((a, b) => all[b] - all[a]).slice(0, n);
    }
    function renderQuality() {
        const syms = topSym(12);
        const kgA = res.total.A.fgKg + res.total.A.ng, kgB = res.total.B.fgKg + res.total.B.ng;
        return `
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
            ${card(`${h3('อาการ NG สูงสุด (% ของน้ำหนักผลิตรวมของกะ)', 'ปรับตามปริมาณผลิตของแต่ละกะแล้ว')}<div style="height:420px"><canvas id="ce-q-sym"></canvas></div>`, 'lg:col-span-2')}
            ${card(`${h3('รายละเอียด (kg)')}<div class="overflow-y-auto" style="max-height:420px"><table class="w-full text-xs"><thead><tr class="bg-slate-50 text-gray-500"><th class="text-left px-2 py-1">อาการ</th><th class="text-right px-2" style="color:#4f46e5">A</th><th class="text-right px-2" style="color:#ea580c">B</th></tr></thead><tbody>
                ${syms.map(s => `<tr class="border-t"><td class="px-2 py-1">${esc(s)}</td><td class="px-2 text-right font-mono">${fmt(res.sym.A[s] || 0, 2)}<div class="text-gray-400">${kgA ? pct((res.sym.A[s] || 0) / kgA, 3) : ''}</div></td><td class="px-2 text-right font-mono">${fmt(res.sym.B[s] || 0, 2)}<div class="text-gray-400">${kgB ? pct((res.sym.B[s] || 0) / kgB, 3) : ''}</div></td></tr>`).join('')}
            </tbody></table></div>`)}
        </div>`;
    }
    afterRender.quality = function () {
        const syms = topSym(12);
        const kg = { A: res.total.A.fgKg + res.total.A.ng, B: res.total.B.fgKg + res.total.B.ng };
        mkChart('ce-q-sym', { type: 'bar', data: { labels: syms.map(s => s.length > 34 ? s.slice(0, 34) + '…' : s), datasets: ['A', 'B'].map(c => ({ label: 'กะ ' + c, data: syms.map(s => kg[c] ? (res.sym[c][s] || 0) / kg[c] * 100 : 0), backgroundColor: CREW_COLOR[c] })) }, options: { indexAxis: 'y', plugins: { legend: { position: 'bottom' } }, scales: { x: { ticks: { callback: v => v + '%' } } } } });
    };

    // ---------------- วินัย & ระบบงาน ----------------
    function renderDiscipline() {
        const f = res.fives, p = res.pm, d = res.dt;
        const dtTypes = [...new Set(Object.keys(d.A.byType).concat(Object.keys(d.B.byType)))].sort((a, b) => ((d.B.byType[b] || 0) + (d.A.byType[b] || 0)) - ((d.B.byType[a] || 0) + (d.A.byType[a] || 0)));
        return `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            ${card(`${h3('ตรวจเครื่อง & 5ส. & PM')}<table class="w-full text-sm">${crewHead()}<tbody>
                ${cmpRow('ตรวจ AM: เครื่อง-กะที่ตรวจ / ที่เดิน', res.mcCov.A.run ? res.mcCov.A.ok / res.mcCov.A.run : null, res.mcCov.B.run ? res.mcCov.B.ok / res.mcCov.B.run : null, v => pct(v), 'high', `${res.mcCov.A.ok}/${res.mcCov.A.run} · ${res.mcCov.B.ok}/${res.mcCov.B.run} (ตั้งแต่ ${esc(res.mcCov.first || '-')})`)}
                ${cmpRow('ตรวจ AM พบผิดปกติ (ครั้ง)', res.mcNg.A, res.mcNg.B, v => fmt(v), null, 'ตรวจเจอ = ดี ไม่ได้นับเป็นข้อเสีย')}
                ${cmpRow('OK 1st Part: ครบ %', res.dcCov.A.run ? res.dcCov.A.ok / res.dcCov.A.run : null, res.dcCov.B.run ? res.dcCov.B.ok / res.dcCov.B.run : null, v => pct(v), 'high', `ตั้งแต่ ${esc(res.dcCov.first || '-')}`)}
                ${cmpRow('5ส.: ทำแล้ว / วันที่ต้องทำ', f.A.completion, f.B.completion, v => pct(v, 0), 'high', `${f.A.days.size}/${f.A.expected} · ${f.B.days.size}/${f.B.expected}`)}
                ${cmpRow('5ส.: คะแนนเฉลี่ย', f.A.avg, f.B.avg, v => fmt(v, 2), 'high')}
                ${cmpRow('5ส.: ถูกตีกลับ (ครั้ง)', f.A.rejected, f.B.rejected, v => fmt(v), 'low')}
                ${cmpRow('PM: รอบทั้งหมด', p.A.n, p.B.n, v => fmt(v), null)}
                ${cmpRow('PM: ขาดรอบ (โอนให้อีกกะ)', p.A.missed, p.B.missed, v => fmt(v), 'low')}
                ${cmpRow('PM: ทำแทนอีกกะ', p.A.byOther, p.B.byOther, v => fmt(v), null)}
                ${cmpRow('ลงยอดภายใน 1 ชม.', res.recCrew.A.n ? res.recCrew.A.on1 / res.recCrew.A.n : null, res.recCrew.B.n ? res.recCrew.B.on1 / res.recCrew.B.n : null, v => pct(v, 0), 'high')}
                ${cmpRow('ลงยอดภายใน 4 ชม.', res.recCrew.A.n ? res.recCrew.A.on4 / res.recCrew.A.n : null, res.recCrew.B.n ? res.recCrew.B.on4 / res.recCrew.B.n : null, v => pct(v, 0), 'high')}
            </tbody></table>`)}
            ${card(`${h3('แจ้งซ่อม / เครื่องหยุด', 'นับตามกะที่เกิดเหตุ')}<table class="w-full text-sm">${crewHead('ประเภท')}<tbody>
                ${dtTypes.map(t => cmpRow(esc(t), d.A.byType[t] || 0, d.B.byType[t] || 0, v => fmt(v), null)).join('')}
                ${cmpRow('<b>รวม</b>', d.A.n, d.B.n, v => fmt(v), null)}
                ${cmpRow('ต่อ 100 เครื่อง-กะ', d.A.per100, d.B.per100, v => fmt(v, 1), null)}
                ${cmpRow('ตั้งเครื่อง/เปลี่ยนรุ่น (มัธยฐาน นาที)', d.A.setupAvg, d.B.setupAvg, v => fmt(v), 'low')}
                ${cmpRow('เครื่องเสีย รวม (ชม.)', d.A.bdMin / 60, d.B.bdMin / 60, v => fmt(v, 1), null, 'เครื่องเสียส่วนใหญ่ไม่ใช่ความผิดของกะ — แสดงเพื่อดูภาระงาน')}
            </tbody></table>`)}
        </div>`;
    }

    // ---------------- รายบุคคล ----------------
    function renderPeople() {
        const ppl = res.people;
        const W = res.settings.weights, G = res.settings.grades;
        const gradeCls = g => ({ A: 'bg-emerald-600', B: 'bg-sky-600', C: 'bg-amber-500', D: 'bg-rose-600' }[g] || 'bg-gray-400');
        const sc = v => v == null ? '<span class="text-gray-300">N/A</span>' : `<span class="${v >= 85 ? 'text-emerald-700' : v >= 70 ? 'text-gray-800' : 'text-rose-600'}">${v.toFixed(0)}</span>`;
        const inc = ppl.filter(isIncluded), exc = ppl.filter(o => !isIncluded(o));
        const dist = { A: 0, B: 0, C: 0, D: 0 };
        inc.forEach(o => { if (dist[o.grade] != null) dist[o.grade]++; });
        const tbl = (list, title) => `
            <div class="font-semibold text-sm text-gray-600 mt-2 mb-1">${title} (${list.length})</div>
            <div class="overflow-x-auto"><table class="w-full text-xs">
                <thead><tr class="bg-slate-50 text-gray-500">
                    <th class="px-2 py-2">ตัดเกรด</th><th class="px-2 py-2 text-left">พนักงาน</th><th class="px-2">กะ</th><th class="px-2">ตำแหน่ง</th>
                    ${CRITERIA.map(c => `<th class="px-1" title="${esc(c.label + ' — ' + c.hint)}">${c.id}<div class="font-normal text-[10px]">${W[c.id]}%</div></th>`).join('')}
                    <th class="px-2">รวม</th><th class="px-2">เกรด</th><th class="px-2">ข้อมูลครบ</th><th></th></tr></thead>
                <tbody>${list.map(o => `<tr class="border-t hover:bg-indigo-50/40">
                    <td class="text-center"><input type="checkbox" data-inc="${esc(o.key)}" ${isIncluded(o) ? 'checked' : ''}></td>
                    <td class="px-2 py-1.5"><div class="font-semibold text-gray-800">${esc(o.name)}</div><div class="text-[10px] text-gray-400">${esc(o.codes.join(', '))}</div></td>
                    <td class="text-center font-bold" style="color:${CREW_COLOR[o.crew] || '#64748b'}">${o.crew}${o.crewNow && o.crewNow !== o.crew ? `<span class="text-[10px] text-gray-500" title="เดือนล่าสุดอยู่กะ ${o.crewNow}">→${o.crewNow}</span>` : ''}${o.crewShare != null && o.crewShare < .8 ? '<span title="ทำงานหลายกะ" class="text-gray-400">*</span>' : ''}</td>
                    <td class="text-center text-gray-600">${esc(o.role)}</td>
                    ${CRITERIA.map(c => `<td class="text-center font-mono">${sc(o.scores[c.id])}</td>`).join('')}
                    <td class="text-center font-mono font-bold text-sm">${o.total == null ? '–' : o.total.toFixed(1)}</td>
                    <td class="text-center"><span class="inline-block w-7 py-0.5 rounded text-white font-bold ${gradeCls(o.grade)}">${o.grade}</span></td>
                    <td class="text-center ${o.coverageW < .6 ? 'text-rose-600' : 'text-gray-500'}">${pct(o.coverageW, 0)}</td>
                    <td class="px-2"><button data-person="${esc(o.key)}" class="bg-indigo-600 hover:bg-indigo-700 text-white rounded px-2 py-1 whitespace-nowrap">${o.eval ? '✏️ ดู/แก้' : '📝 ประเมิน'}</button></td>
                </tr>`).join('')}</tbody></table></div>`;
        return `
        <div class="grid grid-cols-1 xl:grid-cols-4 gap-4 mb-4">
            ${card(`${h3('การกระจายเกรด', `ปี ${evalYear()} · เฉพาะที่ติ๊กตัดเกรด`)}<div style="height:180px"><canvas id="ce-g-dist"></canvas></div>
                <div class="flex justify-around text-sm mt-2">${['A', 'B', 'C', 'D'].map(g => `<div class="text-center"><span class="inline-block w-7 rounded text-white font-bold ${gradeCls(g)}">${g}</span><div class="font-bold">${dist[g]}</div></div>`).join('')}</div>`)}
            ${card(`${h3('คะแนนรวมรายคน')}<div style="height:240px"><canvas id="ce-g-bar"></canvas></div>`, 'xl:col-span-2')}
            ${card(`${h3('ตั้งค่า น้ำหนัก & เกณฑ์เกรด')}
                <div class="grid grid-cols-3 gap-1 text-xs">${CRITERIA.map(c => `<label class="flex items-center gap-1" title="${esc(c.label)}">${c.id}<input data-w="${c.id}" type="number" min="0" max="100" value="${W[c.id]}" class="w-12 border rounded px-1"></label>`).join('')}</div>
                <div class="text-xs mt-1 ${sum(CRITERIA.map(c => +W[c.id] || 0)) === 100 ? 'text-emerald-600' : 'text-rose-600'}">รวม ${sum(CRITERIA.map(c => +W[c.id] || 0))}% (ควรเท่ากับ 100)</div>
                <div class="flex gap-2 text-xs mt-2 items-center">เกรด A ≥<input data-g="A" type="number" value="${G.A}" class="w-12 border rounded px-1">B ≥<input data-g="B" type="number" value="${G.B}" class="w-12 border rounded px-1">C ≥<input data-g="C" type="number" value="${G.C}" class="w-12 border rounded px-1"></div>
                <div class="flex gap-2 mt-3"><button id="ce-apply" class="bg-indigo-600 text-white text-xs rounded px-3 py-1">ใช้ค่านี้</button><button id="ce-reset" class="bg-gray-200 text-xs rounded px-3 py-1">ค่าเริ่มต้น</button></div>`)}
        </div>
        ${card(`<div class="flex flex-wrap items-center gap-2 mb-1">${h3('ตารางคะแนนรายบุคคล', 'N/A = ไม่มีข้อมูลหัวข้อนั้น → ระบบเกลี่ยน้ำหนักให้หัวข้อที่มีข้อมูล · * = ทำงานหลายกะ')}
            <div class="ml-auto flex gap-2"><button id="ce-csv" class="bg-green-600 text-white text-xs rounded px-3 py-1">📗 ดาวน์โหลด CSV</button><button id="ce-print" class="bg-slate-700 text-white text-xs rounded px-3 py-1">🖨️ พิมพ์ใบสรุปเกรด</button></div></div>
            ${tbl(inc, 'อยู่ในการตัดเกรด')}
            <details class="mt-3"><summary class="cursor-pointer text-sm text-gray-500">ไม่ได้ตัดเกรด (QC / ข้อมูลน้อย / ไม่ใช่ทีม) — ติ๊กเพื่อรวม</summary>${tbl(exc, 'ไม่ได้ตัดเกรด')}</details>`)}
        <div id="ce-modal-host"></div>`;
    }
    afterRender.people = function () {
        const inc = res.people.filter(isIncluded);
        const dist = ['A', 'B', 'C', 'D'].map(g => inc.filter(o => o.grade === g).length);
        mkChart('ce-g-dist', { type: 'doughnut', data: { labels: ['A', 'B', 'C', 'D'], datasets: [{ data: dist, backgroundColor: ['#059669', '#0284c7', '#f59e0b', '#e11d48'] }] }, options: { plugins: { legend: { display: false } } } });
        const s = inc.filter(o => o.total != null).sort((a, b) => b.total - a.total);
        mkChart('ce-g-bar', {
            type: 'bar',
            data: { labels: s.map(o => o.name.split(' ')[0]), datasets: [{ label: 'คะแนนรวม', data: s.map(o => +o.total.toFixed(1)), backgroundColor: s.map(o => CREW_COLOR[o.crew] || '#94a3b8') }] },
            options: { plugins: { legend: { display: false } }, scales: { y: { min: 0, max: 100 } } }
        });
        root.querySelectorAll('[data-inc]').forEach(cb => cb.onchange = () => { includeMap[cb.dataset.inc] = cb.checked; try { localStorage.setItem(LS_INC, JSON.stringify(includeMap)); } catch (e) {} render(); });
        root.querySelectorAll('[data-person]').forEach(b => b.onclick = () => openPerson(b.dataset.person));
        $('#ce-apply').onclick = () => {
            root.querySelectorAll('[data-w]').forEach(i => { settings.weights[i.dataset.w] = Math.max(0, +i.value || 0); });
            root.querySelectorAll('[data-g]').forEach(i => { settings.grades[i.dataset.g] = +i.value || 0; });
            saveSettings(); recompute();
        };
        $('#ce-reset').onclick = () => { settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)); saveSettings(); recompute(); };
        $('#ce-csv').onclick = exportCsv;
        $('#ce-print').onclick = printGrades;
    };

    function openPerson(key) {
        const o = res.people.find(p => p.key === key);
        if (!o) return;
        const ev = o.eval || { scores: [null, null, null, null, null], note: '' };
        const row = (l, v) => `<div class="flex justify-between border-b py-1"><span class="text-gray-500">${l}</span><b>${v}</b></div>`;
        const host = $('#ce-modal-host');
        host.innerHTML = `<div id="ce-modal" class="fixed inset-0 bg-black/50 flex items-center justify-center p-4" style="z-index:9100">
            <div class="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-auto">
                <div class="px-5 py-3 text-white rounded-t-2xl flex items-center" style="background:${CREW_COLOR[o.crew] || '#475569'}">
                    <div><div class="text-lg font-bold">${esc(o.name)}</div><div class="text-xs opacity-90">กะ ${o.crew} · ${esc(o.role)} · ${esc(o.codes.join(', '))}</div></div>
                    <div class="ml-auto text-right"><div class="text-3xl font-extrabold">${o.total == null ? '–' : o.total.toFixed(1)}</div><div class="text-xs">เกรด ${o.grade}</div></div>
                </div>
                <div class="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
                    <div>
                        <div class="font-bold mb-1">ข้อมูลจากระบบ</div>
                        ${row('ลงยอดผลิต (ครั้ง)', fmt(o.prod.n))}
                        ${row('ลงภายใน 1 ชม. / 4 ชม.', o.prod.n ? pct(o.prod.on1 / o.prod.n, 0) + ' / ' + pct(o.prod.on4 / o.prod.n, 0) : '–')}
                        ${row('ลงช้าเกิน 24 ชม.', fmt(o.prod.late24))}
                        ${row('ตรวจเครื่อง AM (ครั้ง)', fmt(o.mcN))}
                        ${row('ตรวจ OK 1st Part (ครั้ง)', fmt(o.dcN))}
                        ${row('ตรวจครบในกะที่ตนตรวจ', pct(o.chkCov, 0))}
                        ${row('5ส. (ครั้ง / คะแนนเฉลี่ย)', fmt(o.fivesN) + ' / ' + (o.fivesAvg == null ? '–' : o.fivesAvg.toFixed(2)))}
                        ${row('PM ที่ทำ (ครั้ง)', fmt(o.pmDone))}
                        ${row('แจ้งซ่อม/หยุดเครื่อง (ครั้ง)', fmt(o.dtN))}
                        ${row('คัดงาน (งาน / kg)', fmt(o.sortN) + ' / ' + fmt(o.sortKg, 1))}
                        ${row('มาทำงาน / OT (วัน)', fmt(o.work) + ' / ' + fmt(o.ot) + (res.attRange[0] ? ` <span class="text-[10px] text-gray-400">(${esc(res.attRange[0])}→)</span>` : ''))}
                        ${row('สัดส่วนงานในกะหลัก', pct(o.crewShare, 0))}
                        <div class="text-[10px] text-gray-400 mt-1">ชื่อที่พบในระบบ: ${esc(o.aliasList.slice(0, 8).join(' · '))}</div>
                        <div class="font-bold mt-4 mb-1">คะแนนแต่ละหัวข้อ</div>
                        ${CRITERIA.map(c => row(`${c.id} ${c.label} <span class="text-[10px] text-gray-400">(${res.settings.weights[c.id]}%)</span>`, o.scores[c.id] == null ? 'N/A' : o.scores[c.id].toFixed(0))).join('')}
                    </div>
                    <div>
                        <div class="font-bold mb-1">ประเมินโดยหัวหน้างาน (1 = ต้องปรับปรุงมาก … 5 = ดีเยี่ยม)</div>
                        ${SUP_ITEMS.map((t, i) => `<div class="py-1.5 border-b"><div class="text-gray-700 mb-1">${i + 1}. ${t}</div><div class="flex gap-1">${[1, 2, 3, 4, 5].map(n => `<label class="flex-1"><input type="radio" name="ce-s${i}" value="${n}" class="peer hidden" ${ev.scores[i] === n ? 'checked' : ''} ${res.canEdit ? '' : 'disabled'}><span class="block text-center rounded border py-1 cursor-pointer peer-checked:bg-indigo-600 peer-checked:text-white">${n}</span></label>`).join('')}</div></div>`).join('')}
                        <textarea id="ce-note" rows="4" class="w-full border rounded mt-3 p-2" placeholder="จุดเด่น / สิ่งที่ต้องพัฒนา" ${res.canEdit ? '' : 'disabled'}>${esc(ev.note || '')}</textarea>
                        ${o.eval ? `<div class="text-[10px] text-gray-400 mt-1">บันทึกล่าสุดโดย ${esc(o.eval.by)} ${esc(String(o.eval.at).slice(0, 16).replace('T', ' '))}</div>` : ''}
                        <div id="ce-save-msg" class="text-xs mt-2"></div>
                    </div>
                </div>
                <div class="px-5 pb-5 flex justify-end gap-2">
                    <button id="ce-m-close" class="bg-gray-200 rounded px-4 py-2 text-sm">ปิด</button>
                    ${res.canEdit ? `<button id="ce-m-save" class="bg-indigo-600 hover:bg-indigo-700 text-white rounded px-4 py-2 text-sm font-bold">💾 บันทึกคะแนน ปี ${evalYear()}</button>` : ''}
                </div>
            </div></div>`;
        const closeM = () => { host.innerHTML = ''; };
        $('#ce-m-close').onclick = closeM;
        $('#ce-modal').onclick = e => { if (e.target.id === 'ce-modal') closeM(); };
        const sv = $('#ce-m-save');
        if (sv) sv.onclick = async () => {
            const scores = SUP_ITEMS.map((_, i) => { const r = root.querySelector(`input[name="ce-s${i}"]:checked`); return r ? +r.value : null; });
            const note = $('#ce-note').value;
            sv.disabled = true; sv.textContent = 'กำลังบันทึก...';
            try {
                const r = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'SAVE_CREW_EVAL', username: window.currentUser && window.currentUser.username, year: evalYear(), personKey: o.key, name: o.name, crew: o.crew, scores, note }) });
                const j = await r.json();
                if (j.status !== 'success') throw new Error(j.message || 'บันทึกไม่สำเร็จ');
                evalMap[evalYear() + '|' + o.key] = { year: evalYear(), key: o.key, name: o.name, crew: o.crew, scores, note, by: window.currentUser && window.currentUser.username, at: new Date().toISOString() };
                closeM();
                CE.finalize(res, evalMap, evalYear());
                render();
            } catch (e) {
                $('#ce-save-msg').innerHTML = `<span class="text-rose-600">${esc(e.message || e)}</span>`;
                sv.disabled = false; sv.textContent = '💾 บันทึกคะแนน';
            }
        };
    }

    function exportCsv() {
        const head = ['รหัส', 'ชื่อ', 'กะ', 'ตำแหน่ง', 'ตัดเกรด'].concat(CRITERIA.map(c => c.id + ' ' + c.label)).concat(['คะแนนรวม', 'เกรด', 'ข้อมูลครบ %', 'ลงยอด', 'ตรวจ AM', 'ตรวจ 1st Part', '5ส.', 'PM', 'คัดงาน', 'มาทำงาน', 'OT', 'ความเห็นหัวหน้า']);
        const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const lines = [head.map(q).join(',')];
        res.people.forEach(o => lines.push([o.codes.join(' '), o.name, o.crew, o.role, isIncluded(o) ? 'Y' : 'N'].concat(CRITERIA.map(c => o.scores[c.id] == null ? '' : o.scores[c.id].toFixed(1)))
            .concat([o.total == null ? '' : o.total.toFixed(1), o.grade, (o.coverageW * 100).toFixed(0), o.prod.n, o.mcN, o.dcN, o.fivesN, o.pmDone, o.sortN, o.work, o.ot, o.eval ? o.eval.note : '']).map(q).join(',')));
        const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `crew-eval_${res.range.start}_${res.range.end}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    function printGrades() {
        const inc = res.people.filter(isIncluded).filter(o => o.total != null).sort((a, b) => (a.crew || '').localeCompare(b.crew || '') || b.total - a.total);
        const w = window.open('', '_blank');
        if (!w) return;
        const teamA = teamOverall('A'), teamB = teamOverall('B');
        w.document.write(`<html><head><meta charset="utf-8"><title>สรุปผลประเมินพนักงาน Coil Winding</title><style>
            body{font-family:Sarabun,Tahoma,sans-serif;font-size:12px;margin:24px}h1{font-size:18px;margin:0}table{border-collapse:collapse;width:100%;margin-top:10px}
            th,td{border:1px solid #999;padding:4px 6px;text-align:center}th{background:#eef}td.l{text-align:left}.sig{margin-top:40px;display:flex;justify-content:space-around}
        </style></head><body>
        <h1>สรุปผลประเมินพนักงาน Coil Winding ปี ${evalYear()}</h1>
        <div>ช่วงข้อมูล ${esc(res.range.start)} ถึง ${esc(res.range.end)} · คะแนนทีม กะ A ${teamA == null ? '–' : teamA.toFixed(1)} · กะ B ${teamB == null ? '–' : teamB.toFixed(1)} · เกณฑ์ A ≥ ${res.settings.grades.A}, B ≥ ${res.settings.grades.B}, C ≥ ${res.settings.grades.C}</div>
        <table><thead><tr><th>#</th><th>พนักงาน</th><th>กะ</th><th>ตำแหน่ง</th>${CRITERIA.map(c => `<th title="${esc(c.label)}">${c.id}<br>${res.settings.weights[c.id]}%</th>`).join('')}<th>รวม</th><th>เกรด</th><th>ความเห็นหัวหน้า</th></tr></thead><tbody>
        ${inc.map((o, i) => `<tr><td>${i + 1}</td><td class="l">${esc(o.name)}<br><small>${esc(o.codes.join(', '))}</small></td><td>${o.crew}</td><td>${esc(o.role)}</td>${CRITERIA.map(c => `<td>${o.scores[c.id] == null ? 'N/A' : o.scores[c.id].toFixed(0)}</td>`).join('')}<td><b>${o.total.toFixed(1)}</b></td><td><b>${o.grade}</b></td><td class="l">${esc(o.eval ? o.eval.note : '')}</td></tr>`).join('')}
        </tbody></table>
        <div style="margin-top:8px;font-size:10px">${CRITERIA.map(c => `${c.id} = ${esc(c.label)}`).join(' · ')}</div>
        <div class="sig"><div>ลงชื่อ ........................................ หัวหน้างาน</div><div>ลงชื่อ ........................................ ผู้จัดการ</div></div>
        <script>window.onload=function(){window.print()}<\/script></body></html>`);
        w.document.close();
    }

    // ---------------- วิธีคิด ----------------
    function renderMethod() {
        return card(`<div class="prose max-w-none text-sm text-gray-700 space-y-3">
            ${h3('หลักการ: เทียบให้ยุติธรรม')}
            <ul class="list-disc pl-5 space-y-1">
                <li><b>Productivity Index (PI)</b> = ยอด FG ของเครื่อง-กะ ÷ ค่าเฉลี่ยของเครื่อง-กะทั้งหมดที่ <b>รุ่นเดียวกัน</b>, <b>กะเช้า/ดึกเดียวกัน</b> และ <b>มี/ไม่มี OT เหมือนกัน</b> (ทั้งสองกะรวมกัน) — ใครได้รุ่นช้า (25/32A) หรือวันไม่มี OT จะไม่เสียเปรียบ · PI 1.05 = ทำได้มากกว่าค่ากลาง 5%</li>
                <li>ไม่เทียบรายชั่วโมง เพราะบางกะลงยอดรวม 2 ชั่วโมงในช่องเดียว → เทียบที่ระดับ "เครื่อง × กะ" แทน</li>
                <li><b>Eff %</b> (อ้างอิง) = FG ÷ (มาตรฐาน 1,000 ชิ้น/ชม. หรือ 800 สำหรับ 25/32A × 8 ชม. + OT 2.5 ชม. กะเช้า / 3 ชม. กะดึก)</li>
                <li><b>NG %</b> ตามน้ำหนัก = NG kg ÷ (FG kg + NG kg) — แยก NG "เปลี่ยนม้วน" ออก เพราะเกิดจากวัตถุดิบ ไม่ใช่ฝีมือ · คะแนนคุณภาพเทียบค่าเฉลี่ยทั้งไลน์ (${pct(res.lineNg, 2)})</li>
                <li>เครื่อง-กะ ถูกนับเป็นของกะที่ลงยอดส่วนใหญ่ (คอลัมน์ Shift A/B) · กะของบันทึกอื่น (ตรวจเครื่อง, แจ้งซ่อม) ใช้กะ A/B ที่ทำงานวันนั้น-ช่วงนั้น</li>
            </ul>
            ${h3('คะแนนรายคน (0–100)')}
            <table class="w-full text-xs"><thead><tr class="bg-slate-50"><th class="text-left px-2 py-1">หัวข้อ</th><th>น้ำหนัก</th><th class="text-left px-2">วิธีคิด</th></tr></thead><tbody>
                ${CRITERIA.map(c => `<tr class="border-t"><td class="px-2 py-1">${c.id} ${c.label}<div class="text-gray-400">${c.group === 'T' ? 'คะแนนทีม — ทุกคนในกะได้เท่ากัน' : 'คะแนนรายคน'}</div></td><td class="text-center">${res.settings.weights[c.id]}%</td><td class="px-2">${c.hint}</td></tr>`).join('')}
            </tbody></table>
            <ul class="list-disc pl-5 space-y-1">
                <li>หัวข้อไหนไม่มีข้อมูล (N/A) เช่น พนักงานคัดงานไม่ได้ตรวจเครื่อง → ไม่หักคะแนน แต่เกลี่ยน้ำหนักให้หัวข้อที่มีข้อมูล · คอลัมน์ "ข้อมูลครบ" บอกว่าคะแนนมาจากน้ำหนักกี่ % (ต่ำกว่า 60% ควรพิจารณาเพิ่มเติม)</li>
                <li>ชื่อคนเดียวกันที่บันทึกต่างกัน (รหัส 5 หลัก, NCN, ชื่อเล่น, ชื่อภาษาอังกฤษ) ระบบรวมให้อัตโนมัติจากรหัสพนักงาน/ชื่อ</li>
                <li>ข้อมูลการมาทำงานมีตั้งแต่ ${esc(res.attRange[0] || '-')} · 5ส. ตั้งแต่ ${esc(res.fives.first || '-')} · OK 1st Part ตั้งแต่ ${esc(res.dcCov.first || '-')} → หัวข้อเหล่านี้ใช้เฉพาะช่วงที่มีข้อมูล</li>
                <li>คะแนนหัวหน้า (I5) บันทึกลงชีต <code>Crew_Eval</code> แยกตามปี · ปรับน้ำหนัก/เกณฑ์เกรด/เป้า NG ได้ที่แท็บรายบุคคล (จำในเครื่องนี้)</li>
            </ul></div>`);
    }
})();
