// =====================================================================
// 📺 TV ยอดผลิต (Production Live) — โหมดจอทีวีหน้าไลน์ Coil Winding
// - เต็มจอ ตัวใหญ่ อ่านได้จากระยะไกล · รีเฟรชข้อมูลทุก 5 นาที (นับถอยหลังมุมขวาบน)
// - ดึง GET_DASHBOARD ของ "วันทำงานปัจจุบัน" (ตัดรอบ 08:00) เอง ไม่ยุ่งกับตัวกรองบน Dashboard
// - เปิดจากปุ่ม "📺 TV ยอดผลิต" หรือเปิดลิงก์ index.html?tv=1 (เปิดเองหลัง login — เหมาะตั้งเป็นหน้าแรกของทีวี)
// - กราฟหลัก: ยอดลงรายชั่วโมงแยกเครื่อง (stack) + เส้นยอดสะสม เทียบเส้นเป้าสะสมจาก Plan_Data
// - เป้าสะสม: เป้าทั้งวัน (productionTarget) กระจายตามความยาวช่วงเวลา (ช่วง OT 17:30-18:00 = ครึ่งชั่วโมง)
// =====================================================================
(function () {
    const REFRESH_MS = 5 * 60 * 1000;
    const MACHINES = Array.from({ length: 16 }, (_, i) => 'CWM-' + String(i + 1).padStart(2, '0'));
    // สีลวดเคลือบ (magnet wire enamel) — โทนทองแดง/ส้ม/แดง/ทอง/เขียว/ฟ้า แยก 16 เครื่อง
    const WIRE_COLORS = [
        '#f08a3c', '#2ec4b6', '#ffd166', '#ef476f', '#7bdff2', '#c77dff', '#90e05a', '#ff9f80',
        '#3a86ff', '#e9c46a', '#06d6a0', '#f4a261', '#b5838d', '#48cae4', '#ffadad', '#a3b18a'
    ];
    const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const DAYS_TH = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

    let root = null, chart = null, refreshTimer = null, tickTimer = null, idleTimer = null;
    let nextRefreshAt = 0, lastData = null, lastOkAt = null, loading = false, wakeLock = null;
    const shown = {}; // ค่าที่แสดงอยู่ (ใช้ทำ animation นับเลขขึ้น)
    // 🔁 สลับหน้า: ลงยอด ⇄ เปรียบเทียบกะ A/B (js/report/crew-eval.js → CrewEval.tvShow) ทุก 5 นาที
    // ?rotate=0 ปิดการสลับ · ?rotate=N สลับทุก N นาที
    let ROTATE_MS = 5 * 60 * 1000;
    try { const q = new URLSearchParams(location.search).get('rotate'); if (q !== null && q !== '' && isFinite(+q)) ROTATE_MS = Math.max(0, +q) * 60 * 1000; } catch (e) {}
    let view = 'prod', nextSwapAt = 0, swapping = false;
    // ปุ่ม ⏸ ปิดการสลับ / ▶ เปิดการสลับ — จำไว้ในเครื่อง (localStorage cwm_tv_rotate) · ?rotate=0 ก็ปิดเหมือนกัน
    let rotateOn = ROTATE_MS > 0;
    try { if (localStorage.getItem('cwm_tv_rotate') === '0') rotateOn = false; } catch (e) {}
    if (!ROTATE_MS) ROTATE_MS = 5 * 60 * 1000;
    // โหมดเบา (lite) สำหรับทีวี/กล่องที่สเปกต่ำ: ปิดแอนิเมชันทั้งหมด, แถบข่าวเปลี่ยนทีละข้อความแทนการวิ่ง
    // ?lite=1 บังคับเปิด · ?lite=0 บังคับปิด · ไม่ระบุ = วัด FPS ช่วงแรกแล้วเปิดเองถ้าต่ำกว่า 40
    let lite = false, liteForced = null, tickerItems = [], tickerIdx = 0, tickerFlipTimer = null;
    try { const q = new URLSearchParams(location.search).get('lite'); if (q === '1' || q === '0') liteForced = q === '1'; } catch (e) {}
    try { if (localStorage.getItem('cwm_tv_lite') === '1' && liteForced === null) lite = true; } catch (e) {}

    const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const $ = (sel) => root ? root.querySelector(sel) : null;

    function workDateStr() {
        return (typeof getShiftDateStr === 'function') ? getShiftDateStr() : new Date().toISOString().slice(0, 10);
    }

    // ?date=YYYY-MM-DD → แสดงวันทำงานย้อนหลังวันนั้นแทนวันปัจจุบัน (เช่น แคปหน้าจอไปนำเสนอ)
    // ไม่ระบุ = วันทำงานปัจจุบันตามเดิม · วันย้อนหลังแสดงยอดทั้งวัน (isToday = false)
    let fixedDay = null;
    try {
        const q = new URLSearchParams(location.search).get('date');
        if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) fixedDay = q;
    } catch (e) {}
    function viewDay() { return fixedDay || workDateStr(); }

    // ความยาว (ชั่วโมง) ของช่วงเวลา — ใช้กระจายเป้า
    function slotWeight(label) {
        return /17:30/.test(label) ? 0.5 : 1;
    }

    // index ของช่วงเวลาปัจจุบันในลำดับ hourlyLabels แบบ All (08:00 → 07:59)
    function currentSlotIndex(now) {
        const h = now.getHours();
        if (h >= 8 && h <= 16) return h - 8;      // 08:00-17:00
        if (h === 17) return 9;                    // OT 17:30-18:00
        if (h === 18) return 10;
        if (h === 19) return 11;
        if (h >= 20) return 12 + (h - 20);         // 20:00-24:00
        if (h <= 4) return 16 + h;                 // 00:00-05:00
        return 21 + (h - 5);                       // 05:00-08:00 (OT)
    }

    function shortLabel(label) {
        const m = String(label).match(/(\d{1,2}:\d{2})/);
        return m ? m[1] : label;
    }

    // ---------------- สร้างหน้าจอ ----------------
    function ensureFonts() {
        if (document.getElementById('tvp-font')) return;
        const l = document.createElement('link');
        l.id = 'tvp-font';
        l.rel = 'stylesheet';
        l.href = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=Kanit:wght@300;400;600;800&display=swap';
        document.head.appendChild(l);
    }

    function coilSvg() {
        // ภาพตัดขวางของคอยล์: ชั้นลวด 7 ชั้นพันจากในออกนอกตามเปอร์เซ็นต์ที่ทำได้ + แขนพันลวด (flyer) หมุนตามความเร็วการผลิต
        let layers = '';
        for (let i = 0; i < 7; i++) {
            const r = 38 + i * 7.2;
            layers += `<circle class="tvp-layer-track" cx="100" cy="100" r="${r}"/>`
                + `<circle class="tvp-layer" data-i="${i}" cx="100" cy="100" r="${r}" transform="rotate(-90 100 100)"/>`;
        }
        return `
        <svg viewBox="0 0 200 200" class="tvp-coil-svg" aria-hidden="true">
          <defs>
            <linearGradient id="tvpCopper" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#ffd3a1"/><stop offset=".45" stop-color="#f08a3c"/><stop offset="1" stop-color="#a4471b"/>
            </linearGradient>
            <radialGradient id="tvpCore" cx=".5" cy=".5" r=".5">
              <stop offset="0" stop-color="#1d2733"/><stop offset="1" stop-color="#0b1017"/>
            </radialGradient>
            <filter id="tvpGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
            </filter>
          </defs>
          <circle cx="100" cy="100" r="96" class="tvp-flange"/>
          <circle cx="100" cy="100" r="31" fill="url(#tvpCore)" stroke="#334155" stroke-width="1"/>
          ${layers}
          <circle class="tvp-pace-track" cx="100" cy="100" r="93"/>
          <g class="tvp-pace-mark"><path d="M100 2 L104.5 10 L95.5 10 Z" fill="#ffd166"/></g>
          <text x="100" y="98" class="tvp-coil-pct">0%</text>
          <text x="100" y="117" class="tvp-coil-sub">ของแผนวันนี้</text>
        </svg>
        <div class="tvp-flyer"><svg viewBox="0 0 200 200" aria-hidden="true">
          <line x1="100" y1="66" x2="100" y2="6" stroke="#f6a560" stroke-width="2.2" stroke-linecap="round" opacity=".9"/>
          <circle cx="100" cy="6" r="7" fill="rgba(255,178,107,.35)"/><circle cx="100" cy="6" r="4.2" fill="#ffe2c2"/></svg></div>`;
    }

    function buildDom() {
        ensureFonts();
        root = document.createElement('div');
        root.id = 'tv-production';
        root.className = 'tvp';
        root.innerHTML = `
        <svg class="tvp-bg-wires" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 160 C 300 60, 500 260, 800 160 S 1300 60, 1600 160"/>
          <path d="M0 420 C 260 520, 560 320, 800 420 S 1340 520, 1600 420"/>
          <path d="M0 700 C 320 600, 520 800, 800 700 S 1280 600, 1600 700"/>
          <path class="hot" d="M0 560 C 300 470, 540 650, 820 560 S 1320 470, 1600 560"/>
        </svg>
        <div class="tvp-grid">
          <header class="tvp-head">
            <div class="tvp-brand">
              <div class="tvp-logo">${miniCoil()}</div>
              <div>
                <div class="tvp-kicker">CWM · COIL WINDING LINE</div>
                <div class="tvp-title">PRODUCTION <span>LIVE</span> <i class="tvp-live-dot"></i></div>
                <div class="tvp-sub" id="tvp-workday">วันทำงาน —</div>
              </div>
            </div>
            <div class="tvp-shift" id="tvp-shift">—</div>
            <div class="tvp-head-right">
              <div class="tvp-refresh" title="รีเฟรชอัตโนมัติทุก 5 นาที">
                <svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" class="trk"/><circle cx="22" cy="22" r="19" class="bar" id="tvp-ref-ring" transform="rotate(-90 22 22)"/></svg>
                <span id="tvp-ref-left">5:00</span>
              </div>
              <div class="tvp-ref-text"><div>รีเฟรชอัตโนมัติทุก 5 นาที</div><div id="tvp-updated">กำลังโหลดข้อมูล...</div></div>
              <div class="tvp-clock"><div id="tvp-clock">--:--</div><div id="tvp-date">—</div></div>
            </div>
          </header>

          <section class="tvp-hero">
            <div class="tvp-card tvp-main">
              <div class="tvp-coil">${coilSvg()}</div>
              <div class="tvp-main-info">
                <div class="tvp-label">ยอดผลิตวันนี้ <small>FG OUTPUT</small></div>
                <div class="tvp-big"><span id="tvp-total">0</span><em>ชิ้น</em></div>
                <div class="tvp-plan-bar"><div class="fill" id="tvp-plan-fill"></div><div class="pace" id="tvp-plan-pace"></div></div>
                <div class="tvp-plan-row">
                  <span id="tvp-plan-text">แผนทั้งวัน —</span>
                  <span class="tvp-chip" id="tvp-pace-chip">—</span>
                </div>
              </div>
            </div>
            <div class="tvp-kpis">
              <div class="tvp-card tvp-kpi k-hour"><div class="tvp-label">ชั่วโมงล่าสุดที่ลงยอด</div><div class="v" id="tvp-k-hour">0</div><div class="s" id="tvp-k-hour-s">—</div></div>
              <div class="tvp-card tvp-kpi k-fc"><div class="tvp-label">คาดการณ์ปิดวัน</div><div class="v" id="tvp-k-fc">0</div><div class="s" id="tvp-k-fc-s">—</div></div>
              <div class="tvp-card tvp-kpi k-run"><div class="tvp-label">เครื่องที่ลงยอดวันนี้</div><div class="v"><span id="tvp-k-run">0</span><small>/16</small></div><div class="s" id="tvp-k-run-s">—</div></div>
              <div class="tvp-card tvp-kpi k-ng"><div class="tvp-label">% NG <small>(ตามน้ำหนัก)</small></div><div class="v"><span id="tvp-k-ng">0.00</span><small>%</small></div><div class="s" id="tvp-k-ng-s">—</div></div>
            </div>
          </section>

          <div class="tvp-mid">
          <section class="tvp-card tvp-chart-card">
            <div class="tvp-chart-head">
              <div class="tvp-chart-title"><b>ยอดลงรายชั่วโมง</b> <span>HOURLY OUTPUT · STACKED BY MACHINE</span></div>
              <div class="tvp-chart-stats" id="tvp-chart-stats"></div>
              <div class="tvp-legend"><i class="lg-cum"></i>ยอดสะสม <span id="tvp-lg-tgt"><i class="lg-tgt"></i>เป้าสะสม</span></div>
            </div>
            <div class="tvp-chart-wrap"><canvas id="tvp-chart"></canvas></div>
          </section>
          <section class="tvp-card tvp-models-card">
            <div class="tvp-chart-title"><b>สรุปแยกรุ่น</b> <span>BY MODEL</span></div>
            <div class="tvp-models" id="tvp-models"></div>
          </section>
          </div>

          <section class="tvp-machines" id="tvp-machines"></section>

          <footer class="tvp-ticker"><div class="tvp-ticker-tag">⚡ LIVE FEED</div><div class="tvp-ticker-track"><div class="tvp-ticker-inner" id="tvp-ticker">กำลังโหลดข้อมูล...</div></div></footer>
        </div>
        <div class="tvp-crew" id="tvp-crew" hidden></div>
        <div class="tvp-controls">
          <button type="button" data-act="rotate"></button>
          <button type="button" data-act="swap">🔁 สลับหน้า</button>
          <button type="button" data-act="fs">⛶ เต็มจอ</button>
          <button type="button" data-act="lite">🐢 โหมดเบา</button>
          <button type="button" data-act="refresh">⟳ รีเฟรชตอนนี้</button>
          <button type="button" data-act="exit" class="exit">✕ ออก</button>
        </div>
        <div class="tvp-loading" id="tvp-loading"><div class="tvp-spin">${miniCoil()}</div><div>กำลังโหลดยอดผลิต...</div></div>`;
        document.body.appendChild(root);

        root.querySelector('.tvp-controls').addEventListener('click', (e) => {
            const act = e.target && e.target.getAttribute('data-act');
            if (act === 'fs') enterFullscreen();
            else if (act === 'swap') swapView();
            else if (act === 'rotate') setRotate(!rotateOn, true);
            else if (act === 'refresh') refresh();
            else if (act === 'lite') setLite(!lite, true);
            else if (act === 'exit') window.stopTVProduction();
        });
        root.addEventListener('mousemove', wake);
        root.addEventListener('touchstart', wake, { passive: true });
    }

    function miniCoil() {
        return `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="none" stroke="#f08a3c" stroke-width="2.4" stroke-dasharray="85 30"/>
          <circle cx="20" cy="20" r="12.5" fill="none" stroke="#ffb26b" stroke-width="2.4" stroke-dasharray="50 28"/>
          <circle cx="20" cy="20" r="7" fill="none" stroke="#ffd3a1" stroke-width="2.4" stroke-dasharray="26 18"/></svg>`;
    }

    function wake() {
        if (!root) return;
        root.classList.add('tvp-awake');
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => root && root.classList.remove('tvp-awake'), 3500);
    }

    function enterFullscreen() {
        const el = document.documentElement;
        try {
            if (document.fullscreenElement) return;
            (el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen || function () {}).call(el);
        } catch (e) {}
    }

    async function keepAwake() {
        try {
            if ('wakeLock' in navigator && document.visibilityState === 'visible') {
                wakeLock = await navigator.wakeLock.request('screen');
            }
        } catch (e) {}
    }
    function onVisibility() {
        if (!root) return;
        if (document.visibilityState === 'visible') { keepAwake(); if (Date.now() >= nextRefreshAt) refresh(); }
    }
    function onKey(e) { if (!root) return; if (e.key === 'Escape' && !document.fullscreenElement) { window.stopTVProduction(); return; } wake(); }

    // ---------------- ดึงข้อมูล ----------------
    async function refresh() {
        if (loading || typeof SCRIPT_URL === 'undefined' || !SCRIPT_URL) return;
        loading = true;
        nextRefreshAt = Date.now() + REFRESH_MS;
        const day = viewDay();
        try {
            const url = `${SCRIPT_URL}?action=GET_DASHBOARD&start=${day}&end=${day}&shift=All&shiftType=All&_t=${Date.now()}`;
            const res = await fetch(url);
            const data = JSON.parse(await res.text());
            if (data.error) throw new Error(data.error);
            data.__day = day;
            lastData = data;
            lastOkAt = new Date();
            if (root) root.classList.remove('tvp-offline');
            render(data);
        } catch (e) {
            console.warn('[TV Production] refresh failed', e);
            if (root) root.classList.add('tvp-offline');
            const u = $('#tvp-updated');
            if (u) u.textContent = lastOkAt ? `⚠ เชื่อมต่อไม่ได้ · ข้อมูลล่าสุด ${hhmm(lastOkAt)}` : '⚠ เชื่อมต่อไม่ได้ · จะลองใหม่อัตโนมัติ';
            if (!lastData) nextRefreshAt = Date.now() + 30000; // ยังไม่เคยได้ข้อมูล → ลองใหม่เร็วขึ้น
        } finally {
            loading = false;
            const ld = $('#tvp-loading');
            if (ld && lastData) ld.classList.add('hide');
        }
    }

    function hhmm(d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

    // ---------------- คำนวณ ----------------
    function compute(data, now) {
        const labels = data.hourlyLabels || [];
        const n = labels.length;
        const isToday = data.__day === workDateStr();
        const cur = isToday ? Math.min(currentSlotIndex(now), n - 1) : n - 1;
        const weights = labels.map(slotWeight);
        const totalW = weights.reduce((a, b) => a + b, 0) || 1;
        const target = +data.productionTarget || 0;

        const md = data.machineData || {};
        const names = Array.from(new Set(MACHINES.concat(Object.keys(md).filter(m => /^CWM/i.test(m))))).sort();
        const hourly = labels.map((_, i) => names.reduce((s, m) => s + ((md[m] && md[m].hourlyFg && md[m].hourlyFg[i]) || 0), 0));
        const total = hourly.reduce((a, b) => a + b, 0) || (+data.totalFg || 0);

        // เป้าสะสม ณ สิ้นแต่ละช่วง และ ณ ตอนนี้ (นับนาทีในช่วงปัจจุบัน)
        let acc = 0;
        const cumTarget = weights.map(w => (acc += w, target * acc / totalW));
        const frac = isToday ? Math.min(1, now.getMinutes() / 60 / weights[cur]) : 1;
        const targetNow = target * ((cur > 0 ? weights.slice(0, cur).reduce((a, b) => a + b, 0) : 0) + weights[cur] * frac) / totalW;

        let run = 0;
        const cum = [];
        hourly.forEach((v, i) => { run += v; cum.push(i <= cur ? run : null); });

        // ช่วงล่าสุดที่มีการลงยอด (ยอดมักลงหลังจบชั่วโมง)
        let lastIdx = -1;
        for (let i = cur; i >= 0; i--) { if (hourly[i] > 0) { lastIdx = i; break; } }
        // อัตราผลิตคิดจากช่วงที่จบแล้ว (ช่วงปัจจุบันยังลงยอดไม่ครบ) → คาดการณ์ = ยอดจริง + อัตรา × เวลาที่เหลือ
        const lastClosed = (isToday && lastIdx === cur && cur > 0) ? cur - 1 : lastIdx;
        const doneW = weights.slice(0, Math.max(0, lastClosed + 1)).reduce((a, b) => a + b, 0);
        const ratePerW = doneW > 0 ? hourly.slice(0, lastClosed + 1).reduce((a, b) => a + b, 0) / doneW : 0;
        const remainW = isToday ? weights.slice(cur).reduce((a, b) => a + b, 0) - weights[cur] * frac : 0;
        const doneInCur = (isToday && lastIdx === cur) ? hourly[cur] : 0;
        const forecast = isToday ? Math.round(total - doneInCur + ratePerW * (remainW + weights[cur] * frac)) : total;
        const hourTarget = target / totalW;

        const openMaint = {};
        (data.maintenanceLogs || []).forEach(l => { if (l && l.machine && !l.endTime) openMaint[String(l.machine).trim()] = l; });

        const mapping = (typeof machineMapping === 'object' && machineMapping) || {};
        const machines = names.map((m, k) => {
            const d = md[m] || {};
            const h = d.hourlyFg || [];
            const fg = d.fg || 0;
            const recent = (h[cur] || 0) + (cur > 0 ? (h[cur - 1] || 0) : 0);
            let status = 'off';
            if (openMaint[m]) status = 'repair';
            else if (recent > 0) status = 'run';
            else if (fg > 0) status = 'idle';
            const products = Object.keys(d.byModel || {}).sort((a, b) => (d.byModel[b].fg || 0) - (d.byModel[a].fg || 0));
            return {
                name: m, color: WIRE_COLORS[k % WIRE_COLORS.length], fg, status,
                lastHour: lastIdx >= 0 ? (h[lastIdx] || 0) : 0,
                product: products[0] || mapping[m] || '',
                ngPcs: d.ngTotalPcs || 0, hourly: h, maint: openMaint[m]
            };
        });

        // สรุปแยกรุ่น: ยอด FG, เทียบแผนรุ่น (Plan_Data), NG % ตามน้ำหนัก, จำนวนเครื่อง, ยอดช่วงล่าสุด
        const pd = data.productData || {}, planBy = data.productionPlanByModel || {}, hbm = data.hourlyByModel || {};
        const models = Array.from(new Set(Object.keys(pd).concat(Object.keys(planBy))))
            .filter(p => p && ((pd[p] && (pd[p].fg || pd[p].ngTotalPcs)) || (+planBy[p] || 0) > 0))
            .map(p => {
                const d = pd[p] || {};
                const fg = +d.fg || 0, ngKgM = +d.ngTotalKg || 0;
                const fgKgM = typeof window.getKgFromPcs === 'function' ? (window.getKgFromPcs(p, fg) || 0) : 0;
                const m = String(p).match(/^(.*?)\s*\(([^)]+)\)\s*$/);
                const h = (hbm[p] && hbm[p].fg) || [];
                return {
                    product: p, code: m ? m[1] : p, size: m ? m[2] : '', fg,
                    plan: +planBy[p] || 0,
                    ngPct: (fgKgM + ngKgM) > 0 ? ngKgM / (fgKgM + ngKgM) * 100 : null,
                    ngPcs: +d.ngTotalPcs || 0,
                    machines: names.filter(n => md[n] && md[n].byModel && md[n].byModel[p] && (md[n].byModel[p].fg || 0) > 0).length,
                    lastHour: lastIdx >= 0 ? (h[lastIdx] || 0) : 0
                };
            })
            .sort((a, b) => (b.fg - a.fg) || (b.plan - a.plan));

        const fgKg = +data.totalFgKg || 0, ngKg = +data.totalNgKg || 0;
        const ngPct = (fgKg + ngKg) > 0 ? ngKg / (fgKg + ngKg) * 100 : 0;
        let best = -1;
        hourly.forEach((v, i) => { if (best < 0 || v > hourly[best]) best = i; });
        const worked = hourly.filter(v => v > 0);

        return {
            labels, n, cur, isToday, target, total, hourly, cum, cumTarget, targetNow, forecast, hourTarget,
            lastIdx, machines, models, ngPct, ngPcs: +data.totalNgPcs || 0, best: hourly[best] > 0 ? best : -1,
            avg: worked.length ? worked.reduce((a, b) => a + b, 0) / worked.length : 0, ratePerW
        };
    }

    // ---------------- แสดงผล ----------------
    function countTo(id, value, decimals) {
        const el = $('#' + id);
        if (!el) return;
        const from = shown[id] || 0;
        shown[id] = value;
        const t0 = performance.now(), dur = 1400;
        const put = (v) => { el.textContent = decimals ? v.toFixed(decimals) : fmt(v); };
        if (from === value || lite) { put(value); return; }
        const step = (t) => {
            const p = Math.min(1, (t - t0) / dur);
            const e = 1 - Math.pow(1 - p, 3);
            put(from + (value - from) * e);
            if (p < 1 && root) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }

    function render(data) {
        if (!root) return;
        const now = new Date();
        const c = compute(data, now);

        // หัว
        $('#tvp-workday').textContent = `${fixedDay ? '⏪ ย้อนหลัง · ' : ''}วันทำงาน ${data.__day} · 08:00 – 07:59 ของวันถัดไป · ทุกกะ / ทุกรุ่น`;
        $('#tvp-updated').textContent = `อัปเดตล่าสุด ${hhmm(lastOkAt || now)} น.`;

        // ยอดรวม + คอยล์
        countTo('tvp-total', c.total);
        const pct = c.target > 0 ? c.total / c.target * 100 : 0;
        const pacePct = c.target > 0 ? c.targetNow / c.target * 100 : 0;
        setCoil(c, pct, pacePct);
        $('#tvp-plan-fill').style.width = Math.min(100, pct) + '%';
        $('#tvp-plan-pace').style.left = Math.min(100, pacePct) + '%';
        $('#tvp-plan-pace').style.display = c.target > 0 ? '' : 'none';
        const chip = $('#tvp-pace-chip');
        if (c.target > 0) {
            const diff = Math.round(c.total - c.targetNow);
            $('#tvp-plan-text').innerHTML = `แผนทั้งวัน <b>${fmt(c.target)}</b> · สำเร็จ <b>${pct.toFixed(1)}%</b> · เป้า ณ ตอนนี้ <b class="gold">${fmt(c.targetNow)}</b>`;
            chip.className = 'tvp-chip ' + (diff >= 0 ? 'ahead' : 'behind');
            chip.textContent = diff >= 0 ? `▲ นำเป้า +${fmt(diff)}` : `▼ ตามหลังเป้า ${fmt(diff)}`;
        } else {
            $('#tvp-plan-text').innerHTML = `ยังไม่มีแผนการผลิตของวันนี้ใน Plan_Data`;
            chip.className = 'tvp-chip neutral';
            chip.textContent = 'ไม่มีเป้า';
        }

        // KPI
        countTo('tvp-k-hour', c.lastIdx >= 0 ? c.hourly[c.lastIdx] : 0);
        const inProgress = c.isToday && c.lastIdx === c.cur;
        $('#tvp-k-hour-s').innerHTML = c.lastIdx >= 0
            ? `ช่วง ${esc(c.labels[c.lastIdx])}${inProgress ? ' (กำลังลงยอด)' : ''}${c.target > 0 ? ` · เป้า/ชม. ${fmt(c.hourTarget * slotWeight(c.labels[c.lastIdx]))}` : ''}`
            : 'ยังไม่มีการลงยอด';
        const kHour = root.querySelector('.k-hour');
        const judged = c.target > 0 && c.lastIdx >= 0 && !inProgress;
        const hitHour = judged && c.hourly[c.lastIdx] >= c.hourTarget * slotWeight(c.labels[c.lastIdx]);
        kHour.classList.toggle('good', judged && hitHour);
        kHour.classList.toggle('bad', judged && !hitHour);

        countTo('tvp-k-fc', c.forecast);
        const kFc = root.querySelector('.k-fc');
        if (c.target > 0) {
            const fp = c.forecast / c.target * 100;
            $('#tvp-k-fc-s').textContent = `${fp.toFixed(0)}% ของแผน · ตามอัตราปัจจุบัน`;
            kFc.classList.toggle('good', fp >= 100);
            kFc.classList.toggle('bad', fp < 95);
        } else {
            $('#tvp-k-fc-s').textContent = 'ตามอัตราการผลิตปัจจุบัน';
            kFc.classList.remove('good', 'bad');
        }

        // นับเครื่องที่มียอดวันนี้ (ตรงกับการ์ดเครื่องด้านล่าง) · แยก RUN (ลงยอดใน 2 ชม.ล่าสุด) / IDLE / ซ่อม ไว้ในบรรทัดย่อย
        const withOutput = c.machines.filter(m => m.fg > 0).length;
        const cnt = (st) => c.machines.filter(m => m.status === st).length;
        countTo('tvp-k-run', withOutput);
        const repairN = cnt('repair');
        $('#tvp-k-run-s').textContent = `RUN ${cnt('run')} · IDLE ${cnt('idle')}${repairN ? ' · ซ่อม ' + repairN : ''}`;
        countTo('tvp-k-ng', c.ngPct, 2);
        $('#tvp-k-ng-s').textContent = `NG ${fmt(c.ngPcs)} ชิ้น`;
        const kNg = root.querySelector('.k-ng');
        kNg.classList.toggle('bad', c.ngPct >= 1);
        kNg.classList.toggle('good', c.ngPct < 0.5);

        // หัวกราฟ
        $('#tvp-chart-stats').innerHTML = c.best >= 0
            ? `ชม.สูงสุด <b>${fmt(c.hourly[c.best])}</b> <span>(${esc(shortLabel(c.labels[c.best]))})</span> · เฉลี่ย/ชม. <b>${fmt(c.avg)}</b>`
            : '';

        $('#tvp-lg-tgt').style.display = c.target > 0 ? '' : 'none';
        renderChart(c);
        renderMachines(c);
        renderModels(c);
        renderTicker(c, data);
        tickClock();
    }

    function setCoil(c, pct, pacePct) {
        // ชั้นลวด 7 ชั้น: พันจากชั้นในสุดออกไปตาม % (ไม่มีแผน → ใช้สัดส่วนเวลาที่ผ่านไปของวัน)
        const p = Math.max(0, Math.min(1, (c.target > 0 ? pct : (c.cur + 1) / c.n * 100) / 100));
        const layers = root.querySelectorAll('.tvp-layer');
        const N = layers.length;
        layers.forEach((el, i) => {
            const r = +el.getAttribute('r');
            const circ = 2 * Math.PI * r;
            const f = Math.max(0, Math.min(1, p * N - i));
            el.style.strokeDasharray = `${circ * f} ${circ}`;
            el.classList.toggle('full', f >= 1);
        });
        const pctText = root.querySelector('.tvp-coil-pct');
        const sub = root.querySelector('.tvp-coil-sub');
        if (c.target > 0) { pctText.textContent = pct.toFixed(pct >= 100 ? 0 : 1) + '%'; sub.textContent = 'ของแผนวันนี้'; }
        else { pctText.textContent = fmt(c.total); sub.textContent = 'ชิ้น · ไม่มีแผน'; }
        root.querySelector('.tvp-coil').classList.toggle('done', c.target > 0 && pct >= 100);
        // ขีดทองที่ขอบ = ตำแหน่งที่ควรถึงตามเป้า ณ ตอนนี้
        const mark = root.querySelector('.tvp-pace-mark');
        mark.style.display = c.target > 0 ? '' : 'none';
        mark.setAttribute('transform', `rotate(${Math.min(100, pacePct) * 3.6} 100 100)`);
        // แขนพันลวดหมุนเร็วตามอัตราการผลิตล่าสุดเทียบเป้า/ชม. (หยุดถ้าไม่มีการลงยอดใน 2 ชม.)
        const flyer = root.querySelector('.tvp-flyer');
        const lastV = c.lastIdx >= 0 ? c.hourly[c.lastIdx] : 0;
        const ref = c.hourTarget > 0 ? c.hourTarget : (c.avg || 1);
        const ratio = Math.max(0.15, Math.min(3, lastV / ref));
        const active = c.isToday && c.lastIdx >= 0 && c.cur - c.lastIdx <= 2;
        flyer.style.animationDuration = (2.4 / ratio).toFixed(2) + 's';
        flyer.style.animationPlayState = active ? 'running' : 'paused';
    }

    // ---------- กราฟรายชั่วโมง ----------
    const decorPlugin = {
        id: 'tvpDecor',
        beforeDatasetsDraw(ch) {
            const o = ch.options.plugins.tvpDecor || {};
            if (o.cur == null || o.cur < 0) return;
            const x = ch.scales.x, a = ch.chartArea;
            const w = x.getPixelForValue(1) - x.getPixelForValue(0);
            const cx = x.getPixelForValue(o.cur);
            const ctx = ch.ctx;
            ctx.save();
            const g = ctx.createLinearGradient(0, a.top, 0, a.bottom);
            g.addColorStop(0, 'rgba(240,138,60,0.28)');
            g.addColorStop(1, 'rgba(240,138,60,0.02)');
            ctx.fillStyle = g;
            ctx.fillRect(cx - w / 2, a.top, w, a.bottom - a.top);
            ctx.restore();
        },
        afterDatasetsDraw(ch) {
            const o = ch.options.plugins.tvpDecor || {};
            const ctx = ch.ctx, x = ch.scales.x, y = ch.scales.y, a = ch.chartArea;
            const fs = Math.max(11, Math.round(a.height * 0.06));
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            (o.totals || []).forEach((v, i) => {
                if (!v) return;
                const px = x.getPixelForValue(i);
                const py = y.getPixelForValue(v) - 6;
                ctx.font = `700 ${fs}px "Chakra Petch", Kanit, sans-serif`;
                ctx.fillStyle = i === o.cur ? '#ffd3a1' : (i === o.best ? '#5eead4' : '#e2e8f0');
                ctx.fillText(fmt(v), px, Math.max(a.top + fs, py));
            });
            if (o.cur != null && o.cur >= 0) {
                const px = x.getPixelForValue(o.cur);
                ctx.font = `700 ${Math.round(fs * 0.8)}px Kanit, sans-serif`;
                ctx.fillStyle = '#f08a3c';
                ctx.textBaseline = 'top';
                ctx.fillText('▼ ตอนนี้', px, a.top + 2);
            }
            ctx.restore();
        },
        beforeDatasetDraw(ch, args) {
            const ds = ch.data.datasets[args.index];
            if (ds.type === 'line') {
                ch.ctx.save();
                ch.ctx.shadowColor = ds.borderColor;
                ch.ctx.shadowBlur = lite ? 0 : (ds._glow || 0);
            }
        },
        afterDatasetDraw(ch, args) {
            if (ch.data.datasets[args.index].type === 'line') ch.ctx.restore();
        }
    };

    function barGradient(ctx, area, color) {
        if (!area) return color;
        const g = ctx.createLinearGradient(0, area.bottom, 0, area.top);
        g.addColorStop(0, color + 'cc');
        g.addColorStop(1, color);
        return g;
    }

    function renderChart(c) {
        const canvas = $('#tvp-chart');
        if (!canvas || typeof Chart === 'undefined') return;
        const h = canvas.parentElement.clientHeight || 400;
        const tickFs = Math.max(11, Math.round(h * 0.045));
        const bars = c.machines.filter(m => m.fg > 0).map(m => ({
            type: 'bar', label: m.name, stack: 'fg', yAxisID: 'y', order: 3,
            data: c.hourly.map((_, i) => (m.hourly[i] || 0) || null),
            backgroundColor: (ctx) => barGradient(ctx.chart.ctx, ctx.chart.chartArea, m.color),
            borderColor: 'rgba(7,10,15,0.85)', borderWidth: { top: 1.5 }, borderSkipped: false,
            borderRadius: 3, barPercentage: 0.74, categoryPercentage: 0.9
        }));
        const lines = [
            {
                type: 'line', label: 'ยอดสะสม', yAxisID: 'y2', order: 1, data: c.cum,
                borderColor: '#5eead4', backgroundColor: 'rgba(94,234,212,0.10)', fill: 'origin',
                borderWidth: Math.max(3, h * 0.011), tension: 0.35, _glow: 18,
                pointRadius: c.cum.map((v, i) => (i === c.cur ? Math.max(5, h * 0.016) : 0)),
                pointBackgroundColor: '#ffffff', pointBorderColor: '#5eead4', pointBorderWidth: 3, spanGaps: false
            }
        ];
        if (c.target > 0) {
            lines.push({
                type: 'line', label: 'เป้าสะสม', yAxisID: 'y2', order: 2, data: c.cumTarget,
                borderColor: '#ffd166', borderDash: [12, 9], borderWidth: Math.max(2.5, h * 0.008),
                pointRadius: 0, tension: 0, fill: false, _glow: 8
            });
        }
        const maxCum = Math.max(c.target, ...c.cum.filter(v => v != null), 1);
        const opts = {
            responsive: true, maintainAspectRatio: false, animation: lite ? false : { duration: 700 },
            interaction: { mode: 'index', intersect: false },
            layout: { padding: { top: tickFs * 1.6, right: 6 } },
            scales: {
                x: {
                    stacked: true, grid: { display: false },
                    ticks: {
                        color: (ctx) => (ctx.index === c.cur ? '#ffb26b' : (ctx.index > c.cur ? '#475569' : '#cbd5e1')),
                        font: { size: tickFs, family: '"Chakra Petch", Kanit, sans-serif', weight: '600' },
                        maxRotation: 0, autoSkip: false
                    }
                },
                y: {
                    stacked: true, beginAtZero: true, grace: '12%',
                    grid: { color: 'rgba(148,163,184,0.10)' }, border: { display: false },
                    ticks: { color: '#94a3b8', font: { size: Math.round(tickFs * 0.85), family: '"Chakra Petch", sans-serif' }, callback: (v) => fmt(v), maxTicksLimit: 6 },
                    title: { display: true, text: 'ชิ้น / ชม.', color: '#64748b', font: { size: Math.round(tickFs * 0.8) } }
                },
                y2: {
                    position: 'right', beginAtZero: true, suggestedMax: maxCum * 1.05, grid: { display: false }, border: { display: false },
                    ticks: { color: '#5eead4', font: { size: Math.round(tickFs * 0.85), family: '"Chakra Petch", sans-serif' }, maxTicksLimit: 6, callback: (v) => v >= 1000 ? (v / 1000).toFixed(0) + 'k' : v },
                    title: { display: true, text: 'สะสม', color: '#5eead4', font: { size: Math.round(tickFs * 0.8) } }
                }
            },
            plugins: {
                legend: { display: false }, tooltip: { enabled: false }, datalabels: { display: false }, zoom: false,
                tvpDecor: { totals: c.hourly, cur: c.isToday ? c.cur : -1, best: c.best }
            }
        };
        const labels = c.labels.map(shortLabel);
        if (chart) {
            chart.data.labels = labels;
            chart.data.datasets = bars.concat(lines);
            chart.options = opts;
            chart.update();
        } else {
            chart = new Chart(canvas.getContext('2d'), { data: { labels, datasets: bars.concat(lines) }, options: opts, plugins: [decorPlugin] });
        }
    }

    // ---------- การ์ดเครื่อง 16 เครื่อง ----------
    function renderMachines(c) {
        const box = $('#tvp-machines');
        const top = Math.max(1, ...c.machines.map(m => m.fg));
        const statusTxt = { run: 'RUN', idle: 'IDLE', off: 'OFF', repair: 'ซ่อม' };
        box.innerHTML = c.machines.map(m => {
            const spark = m.hourly.slice(0, c.cur + 1);
            const smax = Math.max(1, ...spark);
            const sparkHtml = c.labels.map((_, i) => {
                const v = i <= c.cur ? (m.hourly[i] || 0) : 0;
                return `<i style="height:${Math.max(4, v / smax * 100)}%;${v ? '' : 'opacity:.18'}"></i>`;
            }).join('');
            return `<div class="tvp-mc st-${m.status}" style="--mc:${m.color}">
                <div class="tvp-mc-top"><b>${esc(m.name.replace('CWM-', ''))}</b><span class="tvp-st">${statusTxt[m.status]}</span></div>
                <div class="tvp-mc-prod">${esc(m.product || '—')}</div>
                <div class="tvp-mc-val">${fmt(m.fg)}</div>
                <div class="tvp-mc-bar"><div style="width:${m.fg / top * 100}%"></div></div>
                <div class="tvp-mc-spark">${sparkHtml}</div>
            </div>`;
        }).join('');
    }

    // ---------- สรุปแยกรุ่น ----------
    const MODEL_COLORS = { '10A': '#f08a3c', '16A': '#2ec4b6', '20A': '#ffd166', '25/32A': '#c77dff' };
    const MODEL_MAX = 5;
    function renderModels(c) {
        const box = $('#tvp-models');
        if (!box) return;
        if (!c.models.length) { box.innerHTML = '<div class="tvp-md-empty">ยังไม่มีการลงยอด</div>'; return; }
        const shown = c.models.slice(0, MODEL_MAX);
        const more = c.models.length - shown.length;
        const top = Math.max(1, ...shown.map(m => Math.max(m.fg, m.plan)));
        box.innerHTML = shown.map((m, k) => {
            const color = MODEL_COLORS[m.size] || WIRE_COLORS[(k * 5) % WIRE_COLORS.length];
            const pct = m.plan > 0 ? m.fg / m.plan * 100 : 0;
            const barW = m.plan > 0 ? Math.min(100, pct) : m.fg / top * 100;
            const ngCls = m.ngPct == null ? '' : (m.ngPct >= 1 ? ' bad' : (m.ngPct < 0.5 ? ' good' : ''));
            const planHtml = m.plan > 0
                ? `<span class="tvp-md-pct${pct >= 100 ? ' done' : ''}">${pct.toFixed(0)}%</span> <span>ของแผน</span> <b>${fmt(m.plan)}</b>`
                : `<span>ไม่มีแผนรุ่นนี้</span>`;
            return `<div class="tvp-md" style="--md:${color}">
                <div class="tvp-md-top">
                  ${m.size ? `<span class="tvp-md-size">${esc(m.size)}</span>` : ''}
                  <span class="tvp-md-code" title="${esc(m.product)}">${esc(m.code)}</span>
                  <span class="tvp-md-val">${fmt(m.fg)}</span>
                </div>
                <div class="tvp-md-bar${m.plan > 0 ? '' : ' noplan'}"><div style="width:${barW}%"></div></div>
                <div class="tvp-md-meta">
                  <span class="tvp-md-plan">${planHtml}</span>
                  <span><b>${m.machines}</b> <span>เครื่อง</span></span>
                  <span class="tvp-md-ng${ngCls}">NG <b>${m.ngPct == null ? '—' : m.ngPct.toFixed(2) + '%'}</b></span>
                </div>
            </div>`;
        }).join('') + (more > 0 ? `<div class="tvp-md-more">+${more} <span>รุ่น</span></div>` : '');
    }

    // ---------- แถบข่าววิ่ง ----------
    function renderTicker(c, data) {
        const items = [];
        const ranked = c.machines.filter(m => m.fg > 0).sort((a, b) => b.fg - a.fg);
        if (ranked[0]) items.push(`🏆 ยอดสูงสุดวันนี้ <b>${esc(ranked[0].name)}</b> ${fmt(ranked[0].fg)} ชิ้น${ranked[0].product ? ' · ' + esc(ranked[0].product) : ''}`);
        if (c.best >= 0) items.push(`⚡ ชั่วโมงที่ดีที่สุด <b>${esc(c.labels[c.best])}</b> ${fmt(c.hourly[c.best])} ชิ้น`);
        if (c.lastIdx >= 0) {
            c.machines.filter(m => (m.hourly[c.lastIdx] || 0) > 0)
                .sort((a, b) => (b.hourly[c.lastIdx] || 0) - (a.hourly[c.lastIdx] || 0))
                .forEach(m => items.push(`<span class="dot" style="background:${m.color}"></span><b>${esc(m.name)}</b> ลงยอด ${fmt(m.hourly[c.lastIdx])} ชิ้น · ช่วง ${esc(c.labels[c.lastIdx])}`));
        }
        c.machines.filter(m => m.status === 'repair').forEach(m => {
            items.push(`🔧 <b class="warn">${esc(m.name)}</b> แจ้งซ่อม${m.maint.issueType ? ' · ' + esc(m.maint.issueType) : ''}${m.maint.startTime ? ' · ตั้งแต่ ' + esc(fmtTime(m.maint.startTime)) + ' น.' : ''}`);
        });
        if (c.ngPcs > 0) items.push(`🎯 NG วันนี้ ${fmt(c.ngPcs)} ชิ้น (${c.ngPct.toFixed(2)}% ตามน้ำหนัก)`);
        if (!items.length) items.push('รอการลงยอดผลิตของวันนี้ · หน้าจอจะอัปเดตเองทุก 5 นาที');
        const html = items.map(t => `<span class="tvp-tk">${t}</span>`).join('');
        const el = $('#tvp-ticker');
        tickerItems = items;
        if (lite) { showTickerItem(); return; }
        el.innerHTML = html + html; // ต่อซ้ำ 2 รอบให้วิ่งต่อเนื่อง
        el.style.animationDuration = Math.max(30, items.length * 9) + 's';
    }

    // โหมดเบา: แสดงข่าวทีละข้อความ เปลี่ยนทุก 6 วินาที (ไม่มีการเลื่อน → ไม่กระตุก)
    function showTickerItem() {
        const el = $('#tvp-ticker');
        if (!el || !tickerItems.length) return;
        tickerIdx = tickerIdx % tickerItems.length;
        el.innerHTML = `<span class="tvp-tk">${tickerItems[tickerIdx]}</span><span class="tvp-tk-n">${tickerIdx + 1}/${tickerItems.length}</span>`;
        clearTimeout(tickerFlipTimer);
        tickerFlipTimer = setTimeout(() => { tickerIdx++; showTickerItem(); }, 6000);
    }

    function setLite(on, remember) {
        lite = !!on;
        if (root) root.classList.toggle('tvp-lite', lite);
        if (remember) { try { localStorage.setItem('cwm_tv_lite', lite ? '1' : '0'); } catch (e) {} }
        const b = root && root.querySelector('[data-act="lite"]');
        if (b) b.textContent = lite ? '✨ โหมดเต็ม' : '🐢 โหมดเบา';
        clearTimeout(tickerFlipTimer);
        if (chart) { chart.destroy(); chart = null; }
        if (lastData) render(lastData);
    }

    // วัด FPS 4 วินาทีหลังข้อมูลขึ้นจอ ถ้าต่ำกว่า 40 → เปลี่ยนเป็นโหมดเบาให้เอง (จำไว้ในเครื่องนี้)
    function measureFps() {
        if (liteForced !== null || lite || !root) return;
        let frames = 0;
        const t0 = performance.now();
        const loop = (t) => {
            if (!root || lite) return;
            frames++;
            if (t - t0 < 4000) { requestAnimationFrame(loop); return; }
            const fps = frames * 1000 / (t - t0);
            console.log('[TV Production] fps', fps.toFixed(1));
            if (fps < 40) setLite(true, true);
        };
        requestAnimationFrame(loop);
    }

    function fmtTime(t) {
        if (!t) return '';
        if (typeof window.formatTimeStr === 'function') { try { return window.formatTimeStr(t); } catch (e) {} }
        const d = new Date(t);
        if (!isNaN(d)) return hhmm(d);
        const m = String(t).match(/(\d{1,2}:\d{2})/);
        return m ? m[1] : String(t);
    }

    // ---------- นาฬิกา/นับถอยหลัง ----------
    function tickClock() {
        if (!root) return;
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0'), mm = String(now.getMinutes()).padStart(2, '0'), ss = String(now.getSeconds()).padStart(2, '0');
        $('#tvp-clock').innerHTML = `${hh}:${mm}<small>:${ss}</small>`;
        $('#tvp-date').textContent = `${DAYS_TH[now.getDay()]} ${now.getDate()} ${MONTHS_TH[now.getMonth()]} ${now.getFullYear() + 543}`;
        const day = now.getHours() >= 8 && now.getHours() < 20;
        const sh = $('#tvp-shift');
        sh.className = 'tvp-shift ' + (day ? 'day' : 'night');
        sh.textContent = day ? '☀ กะกลางวัน 08:00 – 20:00' : '☾ กะกลางคืน 20:00 – 08:00';

        const left = Math.max(0, nextRefreshAt - Date.now());
        const sec = Math.ceil(left / 1000);
        $('#tvp-ref-left').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
        const ring = $('#tvp-ref-ring');
        const circ = 2 * Math.PI * 19;
        ring.style.strokeDasharray = `${circ * (left / REFRESH_MS)} ${circ}`;

        if (!loading && Date.now() >= nextRefreshAt) refresh();
        if (view === 'crew') {
            const cl = root.querySelector('[data-tvc-clock]');
            if (cl) cl.innerHTML = `${hh}:${mm}<small>:${ss}</small>`;
            const nx = root.querySelector('[data-tvc-next]');
            if (nx) { const s2 = Math.max(0, Math.ceil((nextSwapAt - Date.now()) / 1000)); nx.textContent = !rotateOn ? '⏸ หยุดสลับหน้าอัตโนมัติ' : `กลับหน้าลงยอดใน ${Math.floor(s2 / 60)}:${String(s2 % 60).padStart(2, '0')}`; }
        }
        if (rotateOn && !swapping && Date.now() >= nextSwapAt) swapView();
        // ข้ามรอบวันทำงาน (08:00) → ดึงข้อมูลวันใหม่ทันที
        if (lastData && lastData.__day !== viewDay() && !loading) refresh();
    }

    // ---------- สลับหน้า ลงยอด ⇄ กะ A/B ----------
    async function swapView() {
        if (!root || swapping) return;
        swapping = true;
        const layer = $('#tvp-crew');
        try {
            if (view === 'prod') {
                // ถ้าโหลดข้อมูลกะไม่ได้ (เน็ตหลุด/ไม่มีข้อมูล) → อยู่หน้าลงยอดต่อ แล้วลองใหม่รอบหน้า
                const ok = !!(window.CrewEval && typeof window.CrewEval.tvShow === 'function') && await window.CrewEval.tvShow(layer);
                if (ok && root) { layer.hidden = false; view = 'crew'; }
            } else {
                layer.hidden = true; view = 'prod';
            }
        } catch (e) { console.warn('TV swap', e); if (layer) layer.hidden = true; view = 'prod'; }
        nextSwapAt = Date.now() + ROTATE_MS;
        swapping = false;
    }

    function setRotate(on, remember) {
        rotateOn = !!on;
        if (remember) try { localStorage.setItem('cwm_tv_rotate', rotateOn ? '1' : '0'); } catch (e) {}
        nextSwapAt = Date.now() + ROTATE_MS;
        const b = root && root.querySelector('[data-act="rotate"]');
        if (b) { b.textContent = rotateOn ? '⏸ ปิดการสลับ' : '▶ เปิดการสลับ'; b.classList.toggle('on', !rotateOn); }
    }

    // ---------------- เปิด / ปิด ----------------
    window.startTVProduction = function (opts) {
        opts = opts || {};
        if (root) return;
        buildDom();
        document.documentElement.classList.add('tvp-open');
        if (!opts.noFullscreen) enterFullscreen();
        keepAwake();
        // ไม่โชว์ปุ่มตอนเริ่ม — ทีวีเปิดโชว์อย่างเดียว ปุ่มจะขึ้นเฉพาะตอนขยับเมาส์/แตะจอ/กดปุ่ม แล้วหายเองใน 3.5 วินาที
        nextRefreshAt = 0;
        view = 'prod'; swapping = false; setRotate(rotateOn);
        // แสดงข้อมูลชุดเดิมทันทีถ้ามี (เช่นเปิดซ้ำ) แล้วค่อยดึงใหม่
        if (lastData && lastData.__day === viewDay()) { render(lastData); $('#tvp-loading').classList.add('hide'); }
        if (liteForced !== null) lite = liteForced;
        setLite(lite, false);
        tickTimer = setInterval(tickClock, 1000);
        tickClock();
        setTimeout(measureFps, 6000);
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', onResize);
    };

    let resizeT = null;
    function onResize() {
        clearTimeout(resizeT);
        resizeT = setTimeout(() => { if (chart) { chart.destroy(); chart = null; } if (lastData) render(lastData); }, 250);
    }

    window.stopTVProduction = function () {
        clearInterval(tickTimer); clearInterval(refreshTimer); clearTimeout(idleTimer); clearTimeout(tickerFlipTimer);
        document.removeEventListener('visibilitychange', onVisibility);
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onResize);
        if (chart) { chart.destroy(); chart = null; }
        if (root) { root.remove(); root = null; }
        view = 'prod';
        Object.keys(shown).forEach(k => delete shown[k]);
        document.documentElement.classList.remove('tvp-open');
        try { if (wakeLock) wakeLock.release(); } catch (e) {}
        wakeLock = null;
        try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch (e) {}
        // ถ้าเปิดมาจากลิงก์ ?tv=1 ให้ลบพารามิเตอร์ออก กันเปิดซ้ำตอนรีโหลด
        try {
            const u = new URL(location.href);
            if (u.searchParams.has('tv')) { u.searchParams.delete('tv'); history.replaceState(null, '', u.toString()); }
        } catch (e) {}
    };

    // เปิดอัตโนมัติจากลิงก์ index.html?tv=1 (รอให้ login เสร็จก่อน) — เต็มจอต้องแตะจอ/กดปุ่ม 1 ครั้ง (ข้อจำกัดของ browser)
    function autoStart() {
        let tv = null;
        try { tv = new URLSearchParams(location.search).get('tv'); } catch (e) {}
        if (!tv || tv === '0') return;
        let tries = 0;
        const wait = setInterval(() => {
            tries++;
            if (window.currentUser && typeof SCRIPT_URL !== 'undefined') {
                clearInterval(wait);
                window.startTVProduction({ noFullscreen: true });
                const goFs = () => { enterFullscreen(); document.removeEventListener('click', goFs, true); document.removeEventListener('keydown', goFs, true); };
                document.addEventListener('click', goFs, true);
                document.addEventListener('keydown', goFs, true);
            } else if (tries > 600) clearInterval(wait);
        }, 500);
    }
    if (document.readyState === 'complete') autoStart();
    else window.addEventListener('load', autoStart);

    // ใช้ทดสอบหน้าจอด้วยข้อมูลจำลอง (เรียกจาก console เท่านั้น)
    window.__tvProductionRender = function (data) { nextRefreshAt = Date.now() + REFRESH_MS; lastData = data; lastOkAt = new Date(); render(data); const l = $('#tvp-loading'); if (l) l.classList.add('hide'); };
})();
