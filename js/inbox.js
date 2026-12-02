// === 📬 Inbox — Email-client style task center ===
let inboxData = null;
let inboxActiveCategory = 'all';

// === 🔄 PM หมุนเวียนกะ A/B — แต่ละหัวข้อสลับกะทุกรอบตามวันครบกำหนด รอบไหนไม่ทำ = ขาดรอบ (ฟ้องในชื่อกะเจ้าของรอบ) แล้วโอนให้อีกกะทันที ===
const PM_SHIFT_LIST = ['A', 'B'];
let inboxPmShiftFilter = '';
try { inboxPmShiftFilter = localStorage.getItem('pmInboxShiftFilter') || ''; } catch (e) { /* ใช้ค่าเริ่มต้น */ }

function pmShiftBadge(shift, prefix) {
    if (!shift) return '';
    const cls = shift === 'A' ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-800';
    return `<span class="${cls} text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap">${prefix || ''}กะ ${shift}</span>`;
}

function pmDoneByText(l) {
    return (l.doneBy || '-') + (l.doneShift ? ` (กะ ${l.doneShift})` : '');
}

function pmIsCover(l) {
    return !!(l.doneShift && l.assignedShift && l.doneShift !== l.assignedShift);
}

function pmShiftStorageKey() {
    const u = window.currentUser || {};
    return 'pmShift_' + (u.username || u.name || 'user');
}

function getSavedPmShift() {
    try { return localStorage.getItem(pmShiftStorageKey()) || ''; } catch (e) { return ''; }
}

function savePmShift(shift) {
    try { localStorage.setItem(pmShiftStorageKey(), shift); } catch (e) { /* ไม่บังคับ */ }
}

window.setInboxPmShiftFilter = function(shift) {
    inboxPmShiftFilter = shift;
    try { localStorage.setItem('pmInboxShiftFilter', shift); } catch (e) { /* ไม่บังคับ */ }
    renderInboxList(inboxActiveCategory);
};

// === 🔎 ตัวกรอง Inbox (ค้นหา / เครื่อง / สถานะ PM / จัดกลุ่ม) ===
let inboxSearch = '';
let inboxMachineFilter = '';
let inboxPmStatusFilter = '';   // '' | 'late' (≥3 วัน) | 'overdue' (≥1 วัน) | 'today'
let inboxPmGrouped = true;
try { inboxPmGrouped = localStorage.getItem('pmInboxGrouped') !== '0'; } catch (e) { /* ใช้ค่าเริ่มต้น */ }

const PM_STATUS_OPTS = [
    { key: '', label: 'ทั้งหมด', test: () => true },
    { key: 'late', label: '🔥 เกิน ≥3 วัน', test: t => (t.daysOverdue || 0) >= 3 },
    { key: 'overdue', label: '⏰ เกินกำหนด', test: t => (t.daysOverdue || 0) >= 1 },
    { key: 'today', label: '📅 ครบวันนี้', test: t => (t.daysOverdue || 0) <= 0 },
];

function inboxEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function inboxItemText(d) {
    return ['taskName', 'groupName', 'machine', 'jobId', 'partName', 'partId', 'planId', 'issueType', 'remark', 'product', 'symptom', 'recorder', 'planType']
        .map(k => d[k] || '').join(' ').toLowerCase();
}

window.setInboxSearch = function(v) {
    inboxSearch = v || '';
    renderInboxListBody(inboxActiveCategory);
};
window.setInboxMachineFilter = function(v) {
    inboxMachineFilter = v || '';
    renderInboxList(inboxActiveCategory);
};
window.setInboxPmStatusFilter = function(v) {
    inboxPmStatusFilter = v || '';
    renderInboxList(inboxActiveCategory);
};
window.toggleInboxPmGrouped = function() {
    inboxPmGrouped = !inboxPmGrouped;
    try { localStorage.setItem('pmInboxGrouped', inboxPmGrouped ? '1' : '0'); } catch (e) { /* ไม่บังคับ */ }
    renderInboxList(inboxActiveCategory);
};
window.clearInboxFilters = function() {
    inboxSearch = ''; inboxMachineFilter = ''; inboxPmStatusFilter = '';
    window.setInboxPmShiftFilter('');
};

function segBtn(active, onclick, label, count, tone) {
    const on = tone === 'amber' ? 'bg-amber-500 text-white shadow' : tone === 'sky' ? 'bg-sky-600 text-white shadow' : 'bg-indigo-600 text-white shadow';
    return `<button onclick="${onclick}" class="text-xs font-bold px-3 py-1.5 rounded-md transition-all whitespace-nowrap ${active ? on : 'text-gray-600 hover:bg-white'}">${label}${count !== undefined ? ` <span class="${active ? 'opacity-90' : 'text-gray-400'}">${count}</span>` : ''}</button>`;
}

function renderInboxToolbar(category, baseItems) {
    const machines = [...new Set(baseItems.map(it => it.data.machine).filter(Boolean))]
        .sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
    const isPm = category === 'pmTasks';
    const hasFilter = inboxSearch || inboxMachineFilter || inboxPmStatusFilter || (isPm && inboxPmShiftFilter);

    let pmRow = '';
    if (isPm) {
        // นับตามตัวกรองอื่นที่เหลือ เพื่อให้ตัวเลขบนปุ่มตรงกับผลจริง
        const tasks = baseItems.map(it => it.data).filter(t => !inboxMachineFilter || t.machine === inboxMachineFilter);
        const statusTest = (PM_STATUS_OPTS.find(o => o.key === inboxPmStatusFilter) || PM_STATUS_OPTS[0]).test;
        const forShift = tasks.filter(statusTest);
        const forStatus = tasks.filter(t => !inboxPmShiftFilter || t.assignedShift === inboxPmShiftFilter);
        const shiftOpts = [{ key: '', label: 'ทุกกะ' }].concat(PM_SHIFT_LIST.map(s => ({ key: s, label: `กะ ${s}`, tone: s === 'A' ? 'sky' : 'amber' })));
        pmRow = `<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div class="flex items-center gap-2">
                <span class="text-[11px] font-bold text-gray-500 uppercase tracking-wide">กะ</span>
                <div class="inline-flex bg-gray-100 rounded-lg p-0.5 gap-0.5">
                    ${shiftOpts.map(o => segBtn(inboxPmShiftFilter === o.key, `window.setInboxPmShiftFilter('${o.key}')`, o.label,
                        forShift.filter(t => !o.key || t.assignedShift === o.key).length, o.tone)).join('')}
                </div>
            </div>
            <div class="flex items-center gap-2">
                <span class="text-[11px] font-bold text-gray-500 uppercase tracking-wide">สถานะ</span>
                <div class="inline-flex bg-gray-100 rounded-lg p-0.5 gap-0.5 flex-wrap">
                    ${PM_STATUS_OPTS.map(o => segBtn(inboxPmStatusFilter === o.key, `window.setInboxPmStatusFilter('${o.key}')`, o.label, forStatus.filter(o.test).length)).join('')}
                </div>
            </div>
            <button type="button" onclick="window.toggleInboxPmGrouped()" class="flex items-center gap-2 text-xs font-bold text-gray-600 select-none ml-auto" title="รวมงานชื่อเดียวกันหลายเครื่องไว้ในการ์ดเดียว">
                <span>จัดกลุ่มตามงาน</span>
                <span class="relative inline-block w-9 h-5 rounded-full transition-colors ${inboxPmGrouped ? 'bg-indigo-600' : 'bg-gray-300'}">
                    <span class="absolute top-0.5 ${inboxPmGrouped ? 'left-4' : 'left-0.5'} w-4 h-4 bg-white rounded-full shadow transition-all"></span>
                </span>
            </button>
        </div>`;
    }

    return `<div class="sticky -top-3 lg:-top-4 z-10 -mx-3 lg:-mx-4 -mt-3 lg:-mt-4 mb-3 px-3 lg:px-4 py-3 bg-white/95 backdrop-blur border-b border-gray-200 space-y-2">
        <div class="flex flex-wrap items-center gap-2">
            <div class="relative flex-1 min-w-[180px]">
                <span class="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔎</span>
                <input id="inbox-search" type="search" value="${inboxEsc(inboxSearch)}" oninput="window.setInboxSearch(this.value)"
                    placeholder="ค้นหา ชื่องาน / เครื่อง / รหัส..." class="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-400">
            </div>
            <select onchange="window.setInboxMachineFilter(this.value)" class="py-2 px-3 text-sm border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300 ${inboxMachineFilter ? 'border-indigo-400 text-indigo-700 font-bold' : 'text-gray-700'}">
                <option value="">🏭 ทุกเครื่อง</option>
                ${machines.map(m => `<option value="${inboxEsc(m)}" ${m === inboxMachineFilter ? 'selected' : ''}>${inboxEsc(m)}</option>`).join('')}
            </select>
            ${hasFilter ? `<button onclick="window.clearInboxFilters()" class="text-xs font-bold text-gray-500 hover:text-red-600 px-2 py-2">✕ ล้างตัวกรอง</button>` : ''}
        </div>
        ${pmRow}
        <div id="inbox-result-count" class="text-[11px] text-gray-400"></div>
    </div>
    <div id="inbox-list"></div>`;
}

window.inboxCloseJob = function(jobId) {
    const job = inboxData && inboxData.categories.maintenance.find(m => m.jobId === jobId);
    if (!job) { alert('ไม่พบข้อมูลงาน ' + jobId); return; }
    if (typeof window.openMaintenanceModal === 'function') window.openMaintenanceModal();
    if (typeof window.loadPendingJob === 'function') window.loadPendingJob(job);
};

// โหลดข้อมูล Inbox ใหม่เบื้องหลัง (ไม่เปลี่ยนหน้าที่เปิดอยู่ เช่น Gantt) — ใช้หลังรวมชุด/เพิ่ม/ลบแผน PM
// จะได้ไม่ต้องกดรีเฟรชเองตอนกลับไปดูรายการ Inbox
async function refreshInboxDataSilently() {
    const user = window.currentUser;
    if (!user) return;
    try {
        const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'GET_INBOX', role: user.role, userName: user.name }) });
        const d = await res.json();
        if (d.status !== 'success') return;
        inboxData = d;
        renderInboxSidebar();
        updateInboxBadge(d.counts.total);
    } catch (e) { /* ไม่บังคับ — กดรีเฟรชเองได้ */ }
}

window.loadInbox = async function() {
    const container = document.getElementById('inbox-content');
    const sidebar = document.getElementById('inbox-sidebar');
    if (!container) return;

    const user = window.currentUser;
    if (!user) {
        container.innerHTML = '<div class="flex items-center justify-center h-64 text-gray-400">กรุณา Login ก่อนใช้งาน Inbox</div>';
        return;
    }

    container.innerHTML = '<div class="flex items-center justify-center h-64 text-gray-400 animate-pulse">⏳ กำลังโหลดข้อมูล...</div>';

    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({ action: 'GET_INBOX', role: user.role, userName: user.name })
        });
        inboxData = await res.json();
        if (inboxData.status !== 'success') throw new Error(inboxData.message || 'Unknown error');
        renderInboxSidebar();
        renderInboxList('all');
        updateInboxBadge(inboxData.counts.total);
    } catch (err) {
        container.innerHTML = `<div class="flex items-center justify-center h-64 text-red-500">❌ โหลดไม่สำเร็จ: ${err.message}</div>`;
    }
};

function updateInboxBadge(count) {
    const badge = document.getElementById('inbox-badge');
    const badgeMobile = document.getElementById('inbox-badge-mobile');
    [badge, badgeMobile].forEach(b => {
        if (!b) return;
        if (count > 0) {
            b.innerText = count > 99 ? '99+' : count;
            b.classList.remove('hidden');
        } else {
            b.classList.add('hidden');
        }
    });
}

function renderInboxSidebar() {
    const sidebar = document.getElementById('inbox-sidebar');
    if (!sidebar || !inboxData) return;
    const c = inboxData.counts;
    const role = (window.currentUser && window.currentUser.role) || '';

    const cats = [
        { key: 'all', icon: '📥', label: 'ทั้งหมด', count: c.total, color: 'blue' },
        { key: 'maintenance', icon: '⚡', label: 'งานซ่อมค้าง', count: c.maintenance, color: 'orange' },
        { key: 'pmTasks', icon: '📋', label: 'แผน PM', count: c.pmTasks, color: 'indigo' },
        { key: 'partsCheck', icon: '🔍', label: 'อะไหล่รอเช็ค', count: c.partsCheck, color: 'amber' },
        { key: 'partsNearEnd', icon: '🔴', label: 'ใกล้หมดอายุ', count: c.partsNearEnd, color: 'red' },
    ];
    if (role === 'QC' || role === 'Admin') {
        cats.push({ key: 'sortingWaitQC', icon: '🗂️', label: 'Sort รอ QC', count: c.sortingWaitQC, color: 'pink' });
    }

    sidebar.innerHTML = cats.map(cat => {
        const active = inboxActiveCategory === cat.key;
        const bg = active ? `bg-${cat.color}-50 border-${cat.color}-500 text-${cat.color}-800` : 'border-transparent text-gray-600 hover:bg-gray-50';
        return `<button onclick="window.filterInbox('${cat.key}')" class="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium border-l-4 ${bg} transition-all rounded-r-lg">
            <span class="flex items-center gap-2">${cat.icon} ${cat.label}</span>
            ${cat.count > 0 ? `<span class="bg-${cat.color}-100 text-${cat.color}-700 text-xs font-bold px-2 py-0.5 rounded-full min-w-[24px] text-center">${cat.count}</span>` : ''}
        </button>`;
    }).join('');

    sidebar.innerHTML += `<div class="border-t mt-3 pt-3 space-y-2">
        <button onclick="window.showPmGantt()" class="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-all">
            📊 Gantt Chart PM
        </button>
        <button onclick="window.showPmHistory()" class="w-full flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-green-700 bg-green-50 hover:bg-green-100 rounded-lg transition-all">
            🗂️ ประวัติ PM ที่ทำแล้ว
        </button>
    </div>`;
}

window.filterInbox = function(category) {
    inboxActiveCategory = category;
    renderInboxSidebar();
    renderInboxList(category);
};

function collectInboxItems(category) {
    const cats = inboxData.categories;
    let items = [];
    if (category === 'all') {
        cats.maintenance.forEach(m => items.push({ type: 'maintenance', data: m, priority: m.daysAgo >= 3 ? 1 : 2 }));
        (cats.pmTasks || []).forEach(p => items.push({ type: 'pmTasks', data: p, priority: p.daysOverdue >= 3 ? 1 : 2 }));
        cats.partsCheck.forEach(p => items.push({ type: 'partsCheck', data: p, priority: 1 }));
        cats.partsNearEnd.forEach(p => items.push({ type: 'partsNearEnd', data: p, priority: p.pct >= 95 ? 1 : 3 }));
        cats.sortingWaitQC.forEach(s => items.push({ type: 'sortingWaitQC', data: s, priority: 2 }));
        items.sort((a, b) => a.priority - b.priority);
    } else if (cats[category]) {
        cats[category].forEach(d => items.push({ type: category, data: d }));
        if (category === 'pmTasks') items.sort((a, b) => (b.data.daysOverdue || 0) - (a.data.daysOverdue || 0));
    }
    return items;
}

function filterInboxItems(category, items) {
    const q = inboxSearch.trim().toLowerCase();
    const statusTest = (PM_STATUS_OPTS.find(o => o.key === inboxPmStatusFilter) || PM_STATUS_OPTS[0]).test;
    return items.filter(it => {
        const d = it.data;
        if (inboxMachineFilter && d.machine !== inboxMachineFilter) return false;
        if (q && !inboxItemText(d).includes(q)) return false;
        if (category === 'pmTasks') {
            if (inboxPmShiftFilter && d.assignedShift !== inboxPmShiftFilter) return false;
            if (!statusTest(d)) return false;
        }
        return true;
    });
}

function renderInboxList(category) {
    const container = document.getElementById('inbox-content');
    if (!container || !inboxData) return;
    const baseItems = collectInboxItems(category);
    if (baseItems.length === 0 && !(category === 'pmTasks' && pmUpcomingRounds().length)) {
        container.innerHTML = `<div class="flex flex-col items-center justify-center h-64 text-gray-400">
            <div class="text-5xl mb-3">✅</div>
            <div class="text-lg font-bold">ไม่มีรายการค้าง</div>
            <div class="text-sm">หมวดนี้ว่างเปล่า — ทุกอย่างเรียบร้อย</div>
        </div>`;
        return;
    }
    // ถ้าเครื่องที่เลือกไว้ไม่มีในหมวดนี้ ให้ล้างทิ้ง จะได้ไม่เห็นหน้าว่างโดยไม่รู้สาเหตุ
    if (inboxMachineFilter && !baseItems.some(it => it.data.machine === inboxMachineFilter)) inboxMachineFilter = '';
    container.innerHTML = renderInboxToolbar(category, baseItems);
    renderInboxListBody(category);
}

function renderInboxListBody(category) {
    const list = document.getElementById('inbox-list');
    if (!list || !inboxData) return;
    const baseItems = collectInboxItems(category);
    const items = filterInboxItems(category, baseItems);
    const countEl = document.getElementById('inbox-result-count');
    if (countEl) countEl.textContent = items.length === baseItems.length
        ? `ทั้งหมด ${baseItems.length} รายการ`
        : `แสดง ${items.length} จาก ${baseItems.length} รายการ`;

    const upcomingHtml = category === 'pmTasks' ? renderPmUpcoming() : '';
    if (items.length === 0) {
        list.innerHTML = upcomingHtml
            ? `<div class="text-center text-sm text-gray-400 py-6">✅ ไม่มีงานที่ถึงกำหนดตามตัวกรองนี้</div>${upcomingHtml}`
            : `<div class="flex flex-col items-center justify-center py-16 text-gray-400">
            <div class="text-4xl mb-2">🔍</div>
            <div class="font-bold">ไม่พบรายการตามตัวกรอง</div>
            <button onclick="window.clearInboxFilters()" class="mt-3 text-xs font-bold text-indigo-600 hover:underline">ล้างตัวกรอง</button>
        </div>`;
        return;
    }
    if (category === 'pmTasks' && inboxPmGrouped) {
        list.innerHTML = renderPmGroups(items.map(it => it.data)) + upcomingHtml;
        return;
    }
    list.innerHTML = items.map((item, idx) => renderInboxItem(item, idx)).join('') + upcomingHtml;
}

function renderInboxItem(item, idx) {
    const d = item.data;
    switch (item.type) {
        case 'maintenance': return renderMaintenanceItem(d, idx);
        case 'pmTasks': return renderPmTaskItem(d, idx);
        case 'partsCheck': return renderPartsCheckItem(d, idx);
        case 'partsNearEnd': return renderPartsNearEndItem(d, idx);
        case 'sortingWaitQC': return renderSortingItem(d, idx);
        default: return '';
    }
}

function renderMaintenanceItem(d) {
    const urgency = d.daysAgo >= 3 ? 'border-l-red-500 bg-red-50/30' : d.daysAgo >= 1 ? 'border-l-orange-500' : 'border-l-yellow-400';
    const daysLabel = d.daysAgo === 0 ? 'วันนี้' : `ค้าง ${d.daysAgo} วัน`;
    return `<div class="border-l-4 ${urgency} bg-white rounded-r-lg shadow-sm p-4 mb-2 hover:shadow-md transition-shadow">
        <div class="flex items-start justify-between">
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 mb-1">
                    <span class="text-lg">⚡</span>
                    <span class="font-bold text-gray-800 text-sm">${d.jobId}</span>
                    <span class="bg-gray-100 text-gray-600 text-[10px] px-2 py-0.5 rounded-full font-mono">${d.machine}</span>
                    <span class="text-[10px] ${d.daysAgo >= 3 ? 'text-red-600 font-bold' : 'text-orange-600'}">${daysLabel}</span>
                </div>
                <div class="text-sm text-gray-700 font-medium">${d.issueType}</div>
                <div class="text-xs text-gray-500 mt-1 truncate">${d.remark || '-'}</div>
                <div class="text-[10px] text-gray-400 mt-1">แจ้งโดย: ${d.recorder} · ${d.date} ${d.startTime}</div>
            </div>
            <div class="flex flex-col gap-1 ml-3 shrink-0">
                <button onclick="window.inboxCloseJob('${d.jobId}')" class="text-xs bg-green-600 text-white px-3 py-1 rounded hover:bg-green-700 font-bold">✅ ปิดงาน</button>
            </div>
        </div>
    </div>`;
}

function renderPartsCheckItem(d) {
    const escName = (d.partName || '').replace(/'/g, "\\'");
    const hasLastCheck = !!d.lastCheckDate;
    const checkShots = Number(d.shotsSinceLastCheck !== undefined ? d.shotsSinceLastCheck : d.actualShots);
    const checkThreshold = Number(d.checkThresholdShots !== undefined ? d.checkThresholdShots : d.nextCheckShot);
    const reasonBadge = d.checkReason === 'overdue_life'
        ? `<span class="bg-red-100 text-red-700 text-[10px] px-2 py-0.5 rounded-full font-bold" title="ใช้งานเกินอายุที่คำนวณได้แล้ว (${d.pct}%) จึงเข้าคิวตรวจเช็คทันที แม้ยังไม่ถึง Next Check ที่ตั้งไว้">🔴 เกินอายุใช้งาน (${d.pct}%)</span>`
        : `<span class="bg-amber-100 text-amber-700 text-[10px] px-2 py-0.5 rounded-full font-bold" title="ใช้งานถึงรอบ Next Check ที่ตั้งไว้แล้ว">🟡 ถึงรอบตรวจตามกำหนด</span>`
          // ถึงรอบตรวจ + เกินอายุแล้ว → แสดงทั้ง 2 ป้าย ให้ช่างตัดสินใจ ตรวจต่ออายุ หรือ เปลี่ยน
          + (d.overLife && d.checkReason === 'due_shot'
              ? ` <span class="bg-red-100 text-red-700 text-[10px] px-2 py-0.5 rounded-full font-bold" title="ใช้งานเกินอายุที่คำนวณได้แล้ว — ตรวจแล้วถ้าไม่ผ่านให้เปลี่ยน">🔴 เกินอายุใช้งาน (${d.pct}%)</span>`
              : '');
    return `<div class="border-l-4 border-l-amber-500 bg-white rounded-r-lg shadow-sm p-4 mb-2 hover:shadow-md transition-shadow">
        <div class="flex items-start justify-between">
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 mb-1 flex-wrap">
                    <span class="text-lg">🔍</span>
                    <span class="font-bold text-gray-800 text-sm">${d.partName}</span>
                    <span class="text-[10px] text-gray-400 font-mono">(${d.partId})</span>
                    <span class="bg-amber-100 text-amber-700 text-[10px] px-2 py-0.5 rounded-full font-mono">${d.machine}</span>
                    ${reasonBadge}
                </div>
                <div class="text-xs text-gray-600">${hasLastCheck ? `Shot หลังตรวจ ${checkShots.toLocaleString()} / รอบถัดไป ${checkThreshold.toLocaleString()} shot (เริ่มนับหลัง ${d.lastCheckDate})` : `Actual: <b class="text-amber-700">${Number(d.actualShots).toLocaleString()}</b> / Next Check: <b>${Number(d.nextCheckShot).toLocaleString()}</b> shot`}</div>
                <div class="text-xs text-gray-500 mt-0.5">Actual: ${Number(d.actualShots).toLocaleString()} / Life: ${d.effectiveLife > 0 ? Number(d.effectiveLife).toLocaleString() : (d.lifeShots > 0 ? Number(d.lifeShots).toLocaleString() : '∞')} · ตรวจแล้ว ${d.checkCount} ครั้ง</div>
            </div>
            <div class="flex flex-col gap-1 ml-3 shrink-0">
                <button onclick="window.openCheckPartDialog('${d.installId}', '${d.partId}', '${escName}', '${d.machine}', ${d.actualShots}, ${d.lifeShots}, ${d.nextCheckShot}, ${d.checkIntervalShots || 0})" class="text-xs bg-amber-600 text-white px-3 py-1 rounded hover:bg-amber-700 font-bold">🔍 ตรวจเช็ค</button>
                ${d.overLife ? `<button title="เปลี่ยนอะไหล่ที่เกินอายุ" onclick="window.promptReplacepart('${d.installId}', '${d.machine}', '${d.partId}', '${escName}', ${d.lifeShots})" class="text-xs bg-red-600 text-white px-3 py-1 rounded hover:bg-red-700 font-bold">🔄 เปลี่ยน</button>` : ''}
                <button onclick="window.showCheckHistory('${d.installId}', '${escName}', '${d.partId}')" class="text-xs text-gray-500 hover:underline">📋 ประวัติ</button>
            </div>
        </div>
    </div>`;
}

function renderPartsNearEndItem(d) {
    const isOverLife = d.pct >= 100;
    const isOver95 = d.pct >= 95;
    const borderColor = isOver95 ? 'border-l-red-600' : 'border-l-red-400';
    const pctColor = isOver95 ? 'text-red-700 font-black' : 'text-red-600 font-bold';
    const escName = (d.partName || '').replace(/'/g, "\\'");
    return `<div class="border-l-4 ${borderColor} bg-white rounded-r-lg shadow-sm p-4 mb-2 hover:shadow-md transition-shadow ${isOver95 ? 'bg-red-50/40' : ''}">
        <div class="flex items-start justify-between">
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 mb-1">
                    <span class="text-lg">${isOver95 ? '🔴' : '🟡'}</span>
                    <span class="font-bold text-gray-800 text-sm">${d.partName}</span>
                    <span class="text-[10px] text-gray-400 font-mono">(${d.partId})</span>
                    <span class="bg-red-100 text-red-700 text-[10px] px-2 py-0.5 rounded-full font-mono">${d.machine}</span>
                </div>
                <div class="text-xs text-gray-600">Actual: <b class="${pctColor}">${Number(d.actualShots).toLocaleString()}</b> / Life: <b>${Number(d.effectiveLife || d.lifeShots).toLocaleString()}</b> shot${d.checkCount > 0 ? ` <span class="text-green-600">(ตรวจผ่าน ${d.checkCount} ครั้ง)</span>` : ''}</div>
                <div class="mt-1 w-full bg-gray-200 rounded-full h-2">
                    <div class="h-2 rounded-full ${isOver95 ? 'bg-red-600' : 'bg-yellow-500'}" style="width: ${Math.min(d.pct, 100)}%"></div>
                </div>
                <div class="text-[10px] ${pctColor} mt-0.5">${isOverLife ? `🔴 เกินอายุใช้งาน (${d.pct}%) — ควรเปลี่ยน` : `${d.pct}% ของอายุใช้งาน`}</div>
            </div>
            <div class="flex flex-col gap-1 ml-3 shrink-0">
                <button title="${isOverLife ? 'เปลี่ยนอะไหล่ที่เกินอายุ' : 'เปลี่ยนอะไหล่'}" onclick="window.promptReplacepart('${d.installId}', '${d.machine}', '${d.partId}', '${escName}', ${d.lifeShots})" class="text-xs bg-red-600 text-white px-3 py-1 rounded hover:bg-red-700 font-bold">🔄 เปลี่ยน</button>
            </div>
        </div>
    </div>`;
}

function renderSortingItem(d) {
    return `<div class="border-l-4 border-l-pink-500 bg-white rounded-r-lg shadow-sm p-4 mb-2 hover:shadow-md transition-shadow">
        <div class="flex items-start justify-between">
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 mb-1">
                    <span class="text-lg">🗂️</span>
                    <span class="font-bold text-gray-800 text-sm">${d.jobId}</span>
                    <span class="bg-pink-100 text-pink-700 text-[10px] px-2 py-0.5 rounded-full">${d.product}</span>
                </div>
                <div class="text-xs text-gray-600">อาการ: <b>${d.symptom}</b> · จำนวน: ${d.qty}</div>
                <div class="text-xs text-gray-500 mt-0.5">ผู้คัด: ${d.sorter || '-'} · FG: ${d.fgQty || '-'} / NG: ${d.ngQty || '-'}</div>
            </div>
            <div class="flex flex-col gap-1 ml-3 shrink-0">
                <span class="text-xs bg-pink-100 text-pink-700 px-3 py-1 rounded font-bold text-center">⏳ รอ QC</span>
            </div>
        </div>
    </div>`;
}

function pmDaysInfo(days) {
    days = days || 0;
    if (days >= 3) return { label: `เกิน ${days} วัน`, cls: 'bg-red-100 text-red-700', bar: 'border-l-red-500' };
    if (days >= 1) return { label: `เกิน ${days} วัน`, cls: 'bg-orange-100 text-orange-700', bar: 'border-l-orange-400' };
    return { label: 'ครบวันนี้', cls: 'bg-emerald-100 text-emerald-700', bar: 'border-l-indigo-400' };
}

function pmPhotoUrls(d) {
    return (Array.isArray(d.photoUrls) && d.photoUrls.length ? d.photoUrls : (d.photoUrl ? [d.photoUrl] : [])).filter(Boolean);
}

function pmThumbsHtml(d, size) {
    const thumbs = pmPhotoUrls(d)
        .map(u => ({ url: u, thumb: typeof getThumbUrl === 'function' ? getThumbUrl(u) : null }))
        .filter(t => t.thumb);
    if (!thumbs.length) return '';
    const sz = size || 'w-14 h-14';
    return `<div class="flex flex-wrap gap-1.5">${thumbs.map((t, i) => `
        <img src="${t.thumb}" onclick="window.open('${t.url}', '_blank')" onerror="this.style.display='none'" class="${sz} object-cover rounded-lg border border-gray-200 cursor-pointer hover:ring-2 hover:ring-indigo-300 transition" title="รูปอ้างอิง ${i + 1}/${thumbs.length} คลิกเพื่อดูขนาดเต็ม">`).join('')}</div>`;
}

// ขั้นตอนการทำ: พับเก็บไว้ก่อน กดเพื่อดู แต่ละบรรทัดแสดงเป็นข้อ อ่านง่าย
function pmInstructionHtml(instruction, open, title) {
    if (!instruction) return '';
    const lines = String(instruction).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const body = lines.map(l => {
        const isHead = /^\d+[.)]/.test(l) || /:$/.test(l) || /^(การ|หาก)[^\s]{0,20}:/.test(l);
        return `<li class="${isHead ? 'font-semibold text-gray-800 mt-2 first:mt-0' : 'text-gray-600 pl-3 border-l-2 border-gray-200'}">${inboxEsc(l)}</li>`;
    }).join('');
    return `<details class="group mt-2" ${open ? 'open' : ''}>
        <summary class="cursor-pointer list-none inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-800 select-none">
            <span class="transition-transform group-open:rotate-90">▶</span> 📝 ${title ? inboxEsc(title) + ' — ' : ''}ขั้นตอนการทำ (${lines.length} บรรทัด)
        </summary>
        <ul class="mt-2 space-y-1 text-[13px] leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">${body}</ul>
    </details>`;
}

function renderPmTaskItem(d) {
    const info = pmDaysInfo(d.daysOverdue);
    const photos = pmThumbsHtml(d);
    return `<div class="border-l-4 ${info.bar} bg-white rounded-r-xl shadow-sm p-4 mb-2 hover:shadow-md transition-shadow">
        <div class="flex items-start gap-3">
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-lg">📋</span>
                    <span class="font-bold text-gray-800">${inboxEsc(d.taskName)}</span>
                </div>
                <div class="flex items-center gap-1.5 flex-wrap mt-1.5">
                    <span class="bg-slate-800 text-white text-[11px] px-2 py-0.5 rounded font-mono font-bold">${inboxEsc(d.machine)}</span>
                    <span class="${info.cls} text-[11px] px-2 py-0.5 rounded-full font-bold">${info.label}</span>
                    ${pmShiftBadge(d.assignedShift, '🔄 ')}
                    <span class="bg-indigo-50 text-indigo-600 text-[10px] px-2 py-0.5 rounded-full">${inboxEsc(d.planType)}</span>
                    <span class="text-[11px] text-gray-500">กำหนด <b class="text-gray-700">${inboxEsc(d.dueDate)}</b> · ${inboxEsc(d.frequency)}</span>
                </div>
                ${d.note ? `<div class="text-xs text-gray-500 mt-1">💬 ${inboxEsc(d.note)}</div>` : ''}
                ${pmInstructionHtml(d.instruction)}
                <div class="text-[10px] text-gray-300 mt-1 font-mono">${inboxEsc(d.planId)}</div>
            </div>
            ${photos ? `<div class="shrink-0 max-w-[7.5rem]">${photos}</div>` : ''}
            <button onclick="window.openPmCompleteModal('${d.planId}')" class="shrink-0 text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 font-bold shadow-sm">📸 ทำเสร็จ</button>
        </div>
    </div>`;
}

// มุมมองจัดกลุ่ม: งานชื่อเดียวกันหลายเครื่อง → การ์ดเดียว ขั้นตอนแสดงครั้งเดียว แล้วไล่รายการเครื่องเป็นแถว
// 🕒 แผนล่วงหน้า — รอบถัดไปของแต่ละหัวข้อ (ยังไม่ถึงกำหนด) แสดงจาง ๆ บอกวัน/กะ/อีกกี่วัน ยังกดทำไม่ได้
function pmAddFreqStr(dateStr, frequency, interval) {
    const d = new Date(dateStr + 'T00:00:00');
    const f = String(frequency || '').trim().toLowerCase();
    if (f === 'daily') d.setDate(d.getDate() + 1);
    else if (f === 'weekly') d.setDate(d.getDate() + 7);
    else if (f === 'monthly') d.setMonth(d.getMonth() + 1);
    else if (f === 'quarterly') d.setMonth(d.getMonth() + 3);
    else if (f === 'yearly') d.setFullYear(d.getFullYear() + 1);
    else d.setDate(d.getDate() + (parseInt(interval) || 30));
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function pmUpcomingRounds() {
    if (!inboxData) return [];
    const due = (inboxData.categories && inboxData.categories.pmTasks) || [];
    const up = inboxData.pmUpcoming || inboxData.pmSetAhead || [];
    const keyOf = (t) => t.groupName ? 'set:' + t.groupName.trim().toLowerCase() : String(t.taskName || '').trim().toLowerCase() + '|' + String(t.frequency || '').trim().toLowerCase();
    const topics = new Map();
    const add = (t, kind) => {
        const k = keyOf(t);
        if (!topics.has(k)) topics.set(k, { key: k, name: t.groupName || t.taskName, isSet: !!t.groupName, planType: t.planType, due: [], up: [] });
        topics.get(k)[kind].push(t);
    };
    due.forEach(t => add(t, 'due'));
    up.forEach(t => add(t, 'up'));
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const other = (s) => s === 'A' ? 'B' : s === 'B' ? 'A' : '';
    const rounds = [];
    topics.forEach(tp => {
        // รอบถัดไป: จากแผนที่อยู่รอบหน้าแล้ว (ทำรอบนี้เสร็จ) หรือคำนวณจากรอบปัจจุบัน + ความถี่ (กะสลับ)
        let date = '', shift = '';
        tp.up.forEach(u => { if (!date || u.dueDate < date) { date = u.dueDate; shift = u.assignedShift; } });
        if (tp.due.length) {
            const cur = tp.due.reduce((m, t) => !m || t.dueDate < m.dueDate ? t : m, null);
            const d2 = pmAddFreqStr(cur.dueDate, cur.frequency, cur.intervalValue);
            if (!date || d2 < date) { date = d2; shift = other(cur.assignedShift); }
        }
        if (!date) return;
        // เครื่อง/หัวข้อในรอบนั้น: ทุกแผนที่ค้างรอบนี้ (ทำแล้วหรือขาดรอบก็จะมาอยู่รอบนั้น) + แผนที่อยู่รอบนั้นแล้ว
        const plans = tp.due.concat(tp.up.filter(u => u.dueDate === date)).map(t => ({ machine: t.machine, taskName: t.taskName }));
        const seen = new Set();
        const uniq = plans.filter(p => { const k = p.machine + '|' + p.taskName; if (seen.has(k)) return false; seen.add(k); return true; });
        const days = Math.round((new Date(date + 'T00:00:00') - today) / 86400000);
        rounds.push({ ...tp, date, shift, days, plans: uniq });
    });
    return rounds.sort((a, b) => a.date.localeCompare(b.date) || String(a.name).localeCompare(String(b.name), 'th'));
}

function renderPmUpcoming() {
    if (inboxPmStatusFilter) return ''; // กรองสถานะ "เกิน/ครบวันนี้" อยู่ → ไม่แสดงแผนล่วงหน้า
    const q = inboxSearch.trim().toLowerCase();
    const rounds = pmUpcomingRounds()
        .filter(r => !inboxPmShiftFilter || r.shift === inboxPmShiftFilter)
        .map(r => ({ ...r, plans: r.plans.filter(p => !inboxMachineFilter || p.machine === inboxMachineFilter) }))
        .filter(r => r.plans.length)
        .filter(r => !q || (r.name + ' ' + r.plans.map(p => p.machine + ' ' + p.taskName).join(' ')).toLowerCase().includes(q));
    if (!rounds.length) return '';
    const fmt = (s) => { const d = new Date(s + 'T00:00:00'); return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }); };
    return `<div class="mt-5 mb-2 flex items-center gap-2 text-xs font-bold text-gray-500">
        <span>🕒 แผนล่วงหน้า (ยังไม่ถึงกำหนด)</span><span class="flex-1 border-t border-dashed border-gray-300"></span>
    </div>` + rounds.map(r => {
        const machines = [...new Set(r.plans.map(p => p.machine))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
        const topicNames = [...new Set(r.plans.map(p => p.taskName))];
        return `<div class="bg-white/70 border border-dashed border-gray-300 rounded-xl mb-2 p-3 opacity-75 hover:opacity-100 transition-opacity">
            <div class="flex items-start gap-3 flex-wrap">
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span>${r.isSet ? '🧩' : '📋'}</span>
                        <span class="font-bold text-gray-600">${inboxEsc(r.name)}</span>
                        ${pmShiftBadge(r.shift, '🔄 ')}
                        <span class="bg-gray-100 text-gray-600 text-[11px] px-2 py-0.5 rounded-full font-bold">🏭 ${machines.length} เครื่อง</span>
                    </div>
                    ${r.isSet ? `<div class="text-[11px] text-gray-500 mt-1">${topicNames.map((n, i) => `${i + 1}. ${inboxEsc(pmShortName(n))}`).join(' · ')}</div>` : ''}
                    <div class="flex flex-wrap gap-1 mt-1.5">${machines.map(m => `<span class="bg-gray-100 text-gray-500 text-[10px] px-1.5 py-0.5 rounded font-mono">${inboxEsc(m)}</span>`).join('')}</div>
                </div>
                <div class="shrink-0 text-right">
                    <div class="text-sm font-bold text-gray-600">📅 ${fmt(r.date)}</div>
                    <div class="text-[11px] font-bold ${r.days <= 3 ? 'text-amber-600' : 'text-gray-500'}">${r.days <= 0 ? 'ถึงกำหนดวันนี้' : `อีก ${r.days} วัน`}</div>
                    <div class="text-[10px] text-gray-400 mt-0.5">⏳ ถึงวันแล้วจะขึ้นให้ทำ</div>
                </div>
            </div>
        </div>`;
    }).join('');
}

// 🧩 ชุดงาน: หลายหัวข้อ PM ที่ถึงกำหนดพร้อมกัน → การ์ดเดียว แถวละ 1 เครื่อง (กดทำเสร็จครั้งเดียว ปิดทุกหัวข้อของเครื่องนั้น)
function renderPmSetCard(name, tasks) {
    const key = String(name).trim().toLowerCase();
    const ahead = ((inboxData && inboxData.pmSetAhead) || []).filter(a => String(a.groupName).trim().toLowerCase() === key);
    const topics = [];
    tasks.concat(ahead).forEach(t => { if (!topics.some(x => x.taskName === t.taskName)) topics.push(t); });
    const byMachine = new Map();
    tasks.forEach(t => {
        const k = t.machine + '|' + t.dueDate;
        if (!byMachine.has(k)) byMachine.set(k, []);
        byMachine.get(k).push(t);
    });
    const machines = [...byMachine.values()].sort((a, b) => (b[0].daysOverdue || 0) - (a[0].daysOverdue || 0)
        || String(a[0].machine).localeCompare(String(b[0].machine), undefined, { numeric: true }));
    const worst = Math.max(...tasks.map(t => t.daysOverdue || 0));
    const info = pmDaysInfo(worst);
    const shifts = [...new Set(tasks.map(t => t.assignedShift).filter(Boolean))];
    const lateMachines = machines.filter(m => (m[0].daysOverdue || 0) >= 1).length;
    const topicIdx = (t) => topics.findIndex(x => x.taskName === t.taskName) + 1;
    // หัวข้อของเครื่องนี้ที่ทำรอบนี้ไปแล้ว (อยู่รอบหน้า) — แสดงเป็นป้ายสีเทา จะได้ไม่ดูเหมือนข้อมูลหาย
    const aheadOf = (machine) => ahead.filter(a => a.machine === machine && !tasks.some(t => t.machine === machine && t.taskName === a.taskName))
        .sort((a, b) => topicIdx(a) - topicIdx(b));
    const rows = machines.map(list => {
        const t = list[0];
        const ti = pmDaysInfo(t.daysOverdue);
        const ids = list.map(x => x.planId).join(',');
        return `<div class="flex items-center gap-3 px-4 py-2.5 hover:bg-indigo-50/40 transition-colors flex-wrap sm:flex-nowrap">
            <span class="bg-slate-800 text-white text-xs px-2 py-1 rounded font-mono font-bold w-20 text-center shrink-0">${inboxEsc(t.machine)}</span>
            <span class="text-xs text-gray-500 w-28 shrink-0 hidden sm:inline">📅 ${inboxEsc(t.dueDate)}</span>
            <span class="${ti.cls} text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0">${ti.label}</span>
            ${pmShiftBadge(t.assignedShift)}
            <span class="flex flex-wrap gap-1 min-w-0">${list.sort((a, b) => topicIdx(a) - topicIdx(b)).map(x => `<span class="bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] px-1.5 py-0.5 rounded font-bold" title="${inboxEsc(x.taskName)}">${topicIdx(x)}. ${inboxEsc(pmShortName(x.taskName))}</span>`).join('')}${
                aheadOf(t.machine).map(a => `<span class="bg-gray-50 text-gray-400 border border-gray-200 text-[11px] px-1.5 py-0.5 rounded" title="${inboxEsc(a.taskName)} — ทำรอบนี้แล้ว${a.lastDoneDate ? ' (' + inboxEsc(a.lastDoneDate) + ')' : ''} · รอบหน้า ${inboxEsc(a.dueDate)}${a.assignedShift ? ' กะ ' + a.assignedShift : ''}">✓ ${topicIdx(a)}. ${inboxEsc(pmShortName(a.taskName))} ทำแล้ว · รอบหน้า ${inboxEsc(a.dueDate)}${a.assignedShift ? ' กะ ' + a.assignedShift : ''}</span>`).join('')}</span>
            <button onclick="window.openPmCompleteModal('${ids}')" class="ml-auto shrink-0 text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 font-bold shadow-sm">📸 ทำเสร็จ${list.length > 1 ? ` (${list.length})` : ''}</button>
        </div>`;
    }).join('');
    const photos = pmThumbsHtml(topics[0], 'w-16 h-16');
    return { worst, html: `<div class="bg-white rounded-xl shadow-sm border border-gray-200 border-l-4 ${info.bar} mb-3 overflow-hidden">
        <div class="p-4 flex items-start gap-3">
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-lg">🧩</span>
                    <span class="font-bold text-gray-800 text-base">${inboxEsc(name)}</span>
                    <span class="bg-violet-100 text-violet-700 text-[10px] px-2 py-0.5 rounded-full font-bold">ชุดงาน ${topics.length} หัวข้อ</span>
                </div>
                <div class="flex items-center gap-1.5 flex-wrap mt-1.5 text-[11px]">
                    <span class="bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full font-bold">🏭 ${machines.length} เครื่อง</span>
                    ${lateMachines ? `<span class="${info.cls} px-2 py-0.5 rounded-full font-bold">⏰ เกินกำหนด ${lateMachines} · สูงสุด ${worst} วัน</span>` : `<span class="${info.cls} px-2 py-0.5 rounded-full font-bold">ครบวันนี้</span>`}
                    ${shifts.map(s => pmShiftBadge(s, '🔄 ')).join('')}
                </div>
                <div class="mt-2 space-y-0.5">${topics.map((t, i) => {
                    const due = tasks.filter(x => x.taskName === t.taskName).length;
                    const doneAhead = ahead.filter(x => x.taskName === t.taskName).length;
                    return `<div class="text-xs text-gray-700"><b class="text-indigo-700">${i + 1}.</b> ${inboxEsc(t.taskName)} <span class="text-gray-400">· ค้างรอบนี้ ${due} เครื่อง${doneAhead ? ` · ทำแล้ว ${doneAhead} เครื่อง` : ''}</span></div>`;
                }).join('')}</div>
                ${topics.filter(t => t.instruction).map(t => pmInstructionHtml(t.instruction, false, `${topicIdx(t)}. ${pmShortName(t.taskName)}`)).join('')}
            </div>
            ${photos ? `<div class="shrink-0 max-w-[9rem]">${photos}</div>` : ''}
        </div>
        <div class="border-t border-gray-100 divide-y divide-gray-100 bg-gray-50/40">${rows}</div>
    </div>` };
}

// ชื่อหัวข้อแบบสั้น (ตัดส่วนชื่อชุดอุปกรณ์ท้ายชื่อ เช่น " ชุด Stripper Cutter")
function pmShortName(name) {
    const s = String(name || '');
    const cut = s.replace(/\s+ชุด\s+.+$/, '').trim();
    return cut.length > 2 ? cut : s;
}

function renderPmGroups(tasks) {
    const sets = new Map();
    tasks.filter(t => t.groupName).forEach(t => {
        const k = t.groupName.trim().toLowerCase();
        if (!sets.has(k)) sets.set(k, { name: t.groupName.trim(), list: [] });
        sets.get(k).list.push(t);
    });
    const setCards = [...sets.values()].map(x => renderPmSetCard(x.name, x.list));
    tasks = tasks.filter(t => !t.groupName);
    const groups = new Map();
    tasks.forEach(t => {
        const key = (t.taskName || '') + '||' + (t.planType || '') + '||' + (t.instruction || '');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(t);
    });
    const arr = [...groups.values()].map(list => ({
        list: list.sort((a, b) => (b.daysOverdue || 0) - (a.daysOverdue || 0)
            || String(a.machine).localeCompare(String(b.machine), undefined, { numeric: true })),
        worst: Math.max(...list.map(t => t.daysOverdue || 0)),
    })).concat(setCards.map(c => ({ set: c, worst: c.worst }))).sort((a, b) => b.worst - a.worst);

    return arr.map(g => {
        if (g.set) return g.set.html;
        const first = g.list[0];
        const info = pmDaysInfo(g.worst);
        const shifts = [...new Set(g.list.map(t => t.assignedShift).filter(Boolean))];
        const lateCount = g.list.filter(t => (t.daysOverdue || 0) >= 1).length;
        const photos = pmThumbsHtml(first, 'w-16 h-16');
        const rows = g.list.map(t => {
            const ti = pmDaysInfo(t.daysOverdue);
            return `<div class="flex items-center gap-3 px-4 py-2.5 hover:bg-indigo-50/40 transition-colors">
                <span class="bg-slate-800 text-white text-xs px-2 py-1 rounded font-mono font-bold w-20 text-center shrink-0">${inboxEsc(t.machine)}</span>
                <span class="text-xs text-gray-500 w-28 shrink-0 hidden sm:inline">📅 ${inboxEsc(t.dueDate)}</span>
                <span class="${ti.cls} text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0">${ti.label}</span>
                ${pmShiftBadge(t.assignedShift)}
                <span class="text-[11px] text-gray-400 truncate hidden md:inline" title="${inboxEsc(t.planId)}">${inboxEsc(t.frequency)}${t.note ? ' · 💬 ' + inboxEsc(t.note) : ''}</span>
                <button onclick="window.openPmCompleteModal('${t.planId}')" class="ml-auto shrink-0 text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 font-bold shadow-sm">📸 ทำเสร็จ</button>
            </div>`;
        }).join('');
        return `<div class="bg-white rounded-xl shadow-sm border border-gray-200 border-l-4 ${info.bar} mb-3 overflow-hidden">
            <div class="p-4 flex items-start gap-3">
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-lg">📋</span>
                        <span class="font-bold text-gray-800 text-base">${inboxEsc(first.taskName)}</span>
                        <span class="bg-indigo-50 text-indigo-600 text-[10px] px-2 py-0.5 rounded-full">${inboxEsc(first.planType)}</span>
                    </div>
                    <div class="flex items-center gap-1.5 flex-wrap mt-1.5 text-[11px]">
                        <span class="bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full font-bold">🏭 ${g.list.length} เครื่อง</span>
                        ${lateCount ? `<span class="${info.cls} px-2 py-0.5 rounded-full font-bold">⏰ เกินกำหนด ${lateCount} · สูงสุด ${g.worst} วัน</span>` : `<span class="${info.cls} px-2 py-0.5 rounded-full font-bold">ครบวันนี้</span>`}
                        ${shifts.map(s => pmShiftBadge(s, '🔄 ')).join('')}
                    </div>
                    ${pmInstructionHtml(first.instruction)}
                </div>
                ${photos ? `<div class="shrink-0 max-w-[9rem]">${photos}</div>` : ''}
            </div>
            <div class="border-t border-gray-100 divide-y divide-gray-100 bg-gray-50/40">${rows}</div>
        </div>`;
    }).join('');
}

window.openPmCompleteModal = function(planId) {
    // planId อาจเป็นหลายแผนคั่นด้วย , (ชุดงาน: ทุกหัวข้อของเครื่องเดียวกัน)
    const ids = String(planId || '').split(',').filter(Boolean);
    const tasksSel = ids.map(id => inboxData && inboxData.categories.pmTasks.find(t => t.planId === id)).filter(Boolean);
    if (!tasksSel.length || tasksSel.length !== ids.length) { alert('ไม่พบแผน ' + planId); return; }
    const task = tasksSel[0];
    const refPhotos = Array.isArray(task.photoUrls) && task.photoUrls.length
        ? task.photoUrls
        : (task.photoUrl ? [task.photoUrl] : []);
    const refPhotoHtml = refPhotos.length
        ? `<div class="mt-2 flex flex-wrap gap-2">${refPhotos.map((u, i) => `<a href="${u}" target="_blank" class="text-xs font-bold text-indigo-700 underline">📸 ดูรูปอ้างอิงวิธีทำ${refPhotos.length > 1 ? ' ' + (i + 1) : ''}</a>`).join('')}</div>`
        : '';
    const savedShift = getSavedPmShift();
    // มือถือ: ใช้ flex column + body เลื่อนได้ เพื่อไม่ให้ปุ่มยืนยัน/ยกเลิกตกขอบจอเมื่อเนื้อหายาว
    const html = `<div id="modal-pm-complete" class="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-3 sm:p-4">
        <div class="bg-white w-full max-w-sm rounded-xl shadow-2xl flex flex-col overflow-hidden" style="max-height: 90vh; max-height: 90dvh;">
            <div class="px-5 pt-5 pb-3 flex-none">
                <h3 class="text-lg font-bold">📸 ยืนยันทำเสร็จ</h3>
            </div>
            <div class="px-5 flex-1 overflow-y-auto overscroll-contain">
                <div class="bg-indigo-50 p-3 rounded-lg mb-3 text-sm">
                    ${task.groupName ? `<div class="text-[11px] font-bold text-violet-700 mb-1">🧩 ชุดงาน: ${inboxEsc(task.groupName)}</div>` : ''}
                    <div class="text-indigo-600 text-xs">${task.machine} · ${task.planType} · กำหนด ${task.dueDate}</div>
                    ${tasksSel.map((t, i) => `<div class="mt-2 ${i ? 'pt-2 border-t border-indigo-100' : ''}">
                        <div class="font-bold text-indigo-800">${tasksSel.length > 1 ? (i + 1) + '. ' : ''}${inboxEsc(t.taskName)}</div>
                        ${t.instruction ? `<div class="text-gray-700 text-xs mt-1 whitespace-pre-line">📝 ${inboxEsc(t.instruction)}</div>` : ''}
                    </div>`).join('')}
                    ${tasksSel.length > 1 ? `<div class="mt-2 text-[11px] font-bold text-violet-700">✅ ยืนยันครั้งเดียว บันทึกทั้ง ${tasksSel.length} หัวข้อ</div>` : ''}
                    ${refPhotoHtml}
                </div>
                <div class="mb-3">
                    <label class="block text-sm font-bold text-gray-700 mb-1">👷 กะที่ทำ (บังคับ)</label>
                    <div class="grid grid-cols-2 gap-2">${PM_SHIFT_LIST.map(s => `
                        <label class="cursor-pointer">
                            <input type="radio" name="pm-shift" value="${s}" class="peer sr-only" ${savedShift === s ? 'checked' : ''} onchange="window.updatePmShiftHint()">
                            <div class="text-center py-2 rounded-lg border-2 border-gray-200 font-bold text-sm text-gray-500 peer-checked:border-indigo-600 peer-checked:bg-indigo-50 peer-checked:text-indigo-700">กะ ${s}</div>
                        </label>`).join('')}
                    </div>
                    <div id="pm-shift-hint" data-assigned="${task.assignedShift || ''}" class="text-[11px] mt-1 text-gray-500"></div>
                </div>
                <div class="mb-3">
                    <label class="block text-sm font-bold text-gray-700 mb-1">📸 แนบรูปถ่าย (บังคับ)</label>
                    <input type="file" id="pm-photo" accept="image/*" required class="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer">
                    <div id="pm-photo-preview" class="mt-2 hidden rounded-lg overflow-hidden border"><img id="pm-photo-img" src="" class="w-full max-h-40 object-contain bg-black"></div>
                </div>
                <div class="mb-3">
                    <label class="block text-sm font-bold text-gray-700 mb-1">หมายเหตุ</label>
                    <textarea id="pm-note" rows="2" class="w-full p-2 border rounded-lg text-sm" placeholder="รายละเอียดเพิ่มเติม..."></textarea>
                </div>
            </div>
            <div class="px-5 py-3 border-t bg-white flex-none flex gap-2">
                <button onclick="document.getElementById('modal-pm-complete').remove()" class="flex-1 bg-gray-200 text-gray-700 py-2 rounded-xl font-bold hover:bg-gray-300">ยกเลิก</button>
                <button onclick="window.submitPmComplete('${planId}')" id="btn-pm-submit" class="flex-1 bg-indigo-600 text-white py-2 rounded-xl font-bold hover:bg-indigo-700">📸 ยืนยัน</button>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    window.updatePmShiftHint();
    document.getElementById('pm-photo').addEventListener('change', function(e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function(ev) {
            document.getElementById('pm-photo-img').src = ev.target.result;
            document.getElementById('pm-photo-preview').classList.remove('hidden');
        };
        reader.readAsDataURL(file);
    });
};

window.updatePmShiftHint = function() {
    const hint = document.getElementById('pm-shift-hint');
    if (!hint) return;
    const assigned = hint.dataset.assigned;
    const picked = document.querySelector('input[name="pm-shift"]:checked')?.value || '';
    const parts = [];
    if (assigned) parts.push(`รอบนี้เป็นของ <b>กะ ${assigned}</b>`);
    if (picked) {
        if (assigned && picked !== assigned) parts.push(`<span class="text-orange-600 font-bold">⚠️ กะ ${picked} ทำแทน</span>`);
        const owner = assigned || picked;
        parts.push(`ทำเสร็จแล้วรอบถัดไปของเครื่องนี้เป็นของ <b>กะ ${owner === 'A' ? 'B' : 'A'}</b>`);
    } else {
        parts.push('<span class="text-red-500">กรุณาเลือกกะที่ทำ</span>');
    }
    hint.innerHTML = '🔄 ' + parts.join(' · ');
};

window.submitPmComplete = async function(planId) {
    const shift = document.querySelector('input[name="pm-shift"]:checked')?.value || '';
    if (!shift) { alert('กรุณาเลือกกะที่ทำงานนี้'); return; }
    const photoInput = document.getElementById('pm-photo');
    if (!photoInput || !photoInput.files[0]) { alert('กรุณาแนบรูปถ่าย'); return; }
    const btn = document.getElementById('btn-pm-submit');
    btn.disabled = true; btn.innerHTML = '⏳ กำลังบันทึก...';

    let imageBase64 = '';
    try {
        // ส่งเป็น data URL เต็ม (backend ต้องการ prefix "data:image/...;base64,") + บีบอัดให้ไฟล์เล็กลงสำหรับมือถือ
        imageBase64 = await compressPmImage(photoInput.files[0], 256);
    } catch (e) { alert('อ่านรูปไม่ได้'); btn.disabled = false; btn.innerHTML = '📸 ยืนยัน'; return; }

    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({
                action: 'COMPLETE_PM_TASK',
                planId: String(planId).split(',')[0],
                planIds: String(planId).split(',').filter(Boolean),
                username: window.currentUser?.name || window.currentUser?.username || 'Unknown',
                role: window.currentUser?.role || '',
                note: document.getElementById('pm-note').value,
                shift: shift,
                imageBase64: imageBase64
            })
        });
        const result = await res.json();
        if (result.status === 'success') {
            savePmShift(shift);
            alert(result.message);
            document.getElementById('modal-pm-complete')?.remove();
            window.loadInbox();
        } else {
            alert('Error: ' + result.message);
            btn.disabled = false; btn.innerHTML = '📸 ยืนยัน';
        }
    } catch (e) { alert('บันทึกไม่สำเร็จ: ' + e.message); btn.disabled = false; btn.innerHTML = '📸 ยืนยัน'; }
};

function escapePmAttr(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

window.deletePmPlan = async function(btn) {
    const planId = btn.dataset.planId;
    const taskName = btn.dataset.taskName;
    const machine = btn.dataset.machine;
    if (!planId) return;
    if (!confirm(`ยืนยันลบแผน PM นี้?\n\n${taskName} (${machine})\n\nการลบนี้ไม่สามารถย้อนกลับได้`)) return;

    btn.disabled = true;
    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({
                action: 'DELETE_PM_PLAN',
                planId,
                username: window.currentUser?.username || window.currentUser?.name || '',
                role: window.currentUser?.role || ''
            })
        });
        const result = await res.json();
        if (result.status !== 'success') throw new Error(result.message || 'ลบไม่สำเร็จ');
        window.showPmGantt();
        refreshInboxDataSilently();
    } catch (e) {
        alert('❌ เกิดข้อผิดพลาด: ' + e.message);
        btn.disabled = false;
    }
};

// === เพิ่มแผน PM จากหน้า Gantt Chart ===
window.openAddPmPlanModal = function() {
    const macGrid = document.getElementById('pmplan-machine-grid');
    if (macGrid) {
        let html = '';
        for (let i = 1; i <= 16; i++) {
            const mac = `CWM-${String(i).padStart(2, '0')}`;
            html += `<label class="flex items-center gap-1 text-xs font-medium text-gray-700 cursor-pointer">
                <input type="checkbox" value="${mac}" class="pmplan-machine-cb accent-indigo-600"> ${mac}
            </label>`;
        }
        macGrid.innerHTML = html;
    }
    const dueInput = document.getElementById('pmplan-nextdue');
    if (dueInput) dueInput.value = getShiftDateStr();
    const taskInput = document.getElementById('pmplan-taskname');
    if (taskInput) taskInput.value = '';
    const assignedInput = document.getElementById('pmplan-assignedto');
    if (assignedInput) assignedInput.value = '';
    const noteInput = document.getElementById('pmplan-note');
    if (noteInput) noteInput.value = '';
    const instructionInput = document.getElementById('pmplan-instruction');
    if (instructionInput) instructionInput.value = '';
    const startShiftInput = document.getElementById('pmplan-startshift');
    if (startShiftInput) startShiftInput.value = '';
    const groupInput = document.getElementById('pmplan-groupname');
    if (groupInput) groupInput.value = '';
    const groupList = document.getElementById('pmplan-group-list');
    if (groupList) groupList.innerHTML = [...new Set(((pmGanttData && pmGanttData.plans) || []).map(p => p.groupName).filter(Boolean))]
        .map(n => `<option value="${escapePmAttr(n)}">`).join('');
    const intervalInput = document.getElementById('pmplan-interval');
    if (intervalInput) intervalInput.value = '';
    document.getElementById('pmplan-interval-wrap').classList.add('hidden');
    const photoInput = document.getElementById('pmplan-photo');
    if (photoInput) photoInput.value = '';
    pmPlanPhotoFiles = [];
    renderPmPlanPhotoPreview();

    document.getElementById('modal-add-pm-plan').classList.remove('hidden');
};

window.togglePmPlanMachineAll = function() {
    const boxes = document.querySelectorAll('.pmplan-machine-cb');
    const allChecked = Array.from(boxes).every(b => b.checked);
    boxes.forEach(b => b.checked = !allChecked);
};

// === รูปแนบของแผน PM (รองรับหลายรูป) ===
const PM_PLAN_MAX_PHOTOS = 5;
let pmPlanPhotoFiles = [];

function renderPmPlanPhotoPreview() {
    const wrap = document.getElementById('pmplan-photo-preview');
    if (!wrap) return;
    if (pmPlanPhotoFiles.length === 0) {
        wrap.innerHTML = '';
        wrap.classList.add('hidden');
        return;
    }
    wrap.classList.remove('hidden');
    wrap.innerHTML = `<div class="col-span-3 text-[11px] font-bold text-gray-600">แนบแล้ว ${pmPlanPhotoFiles.length}/${PM_PLAN_MAX_PHOTOS} รูป</div>` + pmPlanPhotoFiles.map((f, i) => `
        <div class="relative rounded-lg overflow-hidden border border-gray-200 bg-black">
            <img src="${URL.createObjectURL(f)}" alt="Preview ${i + 1}" class="w-full h-24 object-contain" onload="window.URL.revokeObjectURL(this.src)">
            <button type="button" onclick="window.removePmPlanPhoto(${i})" title="ลบรูปนี้"
                class="absolute top-1 right-1 bg-black/60 text-white w-6 h-6 rounded-full text-xs font-bold leading-none hover:bg-red-600">&times;</button>
            <span class="absolute bottom-1 left-1 bg-black/60 text-white text-[10px] px-1.5 rounded">${i + 1}</span>
        </div>`).join('');
}

window.handlePmPlanPhotoSelect = function(input) {
    const picked = Array.from(input.files || []);
    const room = PM_PLAN_MAX_PHOTOS - pmPlanPhotoFiles.length;
    if (picked.length > room) alert(`แนบรูปได้สูงสุด ${PM_PLAN_MAX_PHOTOS} รูป (เพิ่มได้อีก ${room} รูป)`);
    pmPlanPhotoFiles = pmPlanPhotoFiles.concat(picked.slice(0, Math.max(room, 0)));
    input.value = ''; // เคลียร์เพื่อให้เลือกไฟล์เดิมซ้ำ / เลือกเพิ่มทีละรูปได้
    renderPmPlanPhotoPreview();
};

window.removePmPlanPhoto = function(idx) {
    pmPlanPhotoFiles.splice(idx, 1);
    renderPmPlanPhotoPreview();
};

// บีบอัดรูปภาพให้เล็กกว่า maxSizeKB ก่อนส่งขึ้น backend
function compressPmImage(file, maxSizeKB) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width, height = img.height;
                const MAX_DIMENSION = 1200;
                if (width > height && width > MAX_DIMENSION) { height *= MAX_DIMENSION / width; width = MAX_DIMENSION; }
                else if (height > MAX_DIMENSION) { width *= MAX_DIMENSION / height; height = MAX_DIMENSION; }
                canvas.width = width; canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                let quality = 0.8;
                let dataUrl = canvas.toDataURL('image/jpeg', quality);
                while (Math.round((dataUrl.length * 3 / 4) / 1024) > maxSizeKB && quality > 0.1) {
                    quality -= 0.1;
                    dataUrl = canvas.toDataURL('image/jpeg', quality);
                }
                resolve(dataUrl);
            };
            img.onerror = reject;
            img.src = event.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

window.submitAddPmPlan = async function() {
    const machines = Array.from(document.querySelectorAll('.pmplan-machine-cb:checked')).map(b => b.value);
    const planType = document.getElementById('pmplan-type').value;
    const frequency = document.getElementById('pmplan-frequency').value;
    const intervalValue = document.getElementById('pmplan-interval').value;
    const taskName = document.getElementById('pmplan-taskname').value.trim();
    const nextDueDate = document.getElementById('pmplan-nextdue').value;
    const assignedTo = document.getElementById('pmplan-assignedto').value.trim();
    const note = document.getElementById('pmplan-note').value.trim();
    const instruction = document.getElementById('pmplan-instruction').value.trim();
    const startShift = document.getElementById('pmplan-startshift')?.value || '';
    const groupName = (document.getElementById('pmplan-groupname')?.value || '').trim();
    const photoFiles = pmPlanPhotoFiles.slice(0, PM_PLAN_MAX_PHOTOS);

    if (machines.length === 0 || !taskName || !nextDueDate) {
        alert('กรุณาเลือกเครื่องจักรอย่างน้อย 1 เครื่อง และกรอกชื่องาน กับวันที่ครบกำหนดให้ครบ');
        return;
    }
    if (frequency === 'Custom' && !intervalValue) {
        alert('กรุณาระบุจำนวนวันสำหรับความถี่แบบกำหนดเอง');
        return;
    }

    const btn = document.getElementById('pmplan-submit-btn');
    const originalText = btn.innerHTML;
    btn.disabled = true;

    const imagesBase64 = [];
    for (let i = 0; i < photoFiles.length; i++) {
        try {
            btn.innerHTML = `⏳ กำลังบีบอัดรูปภาพ ${i + 1}/${photoFiles.length}...`;
            imagesBase64.push(await compressPmImage(photoFiles[i], 256));
        } catch (e) {
            alert(`❌ ไม่สามารถประมวลผลไฟล์ภาพที่ ${i + 1} ได้ กรุณาลองใหม่อีกครั้ง`);
            btn.disabled = false;
            btn.innerHTML = originalText;
            return;
        }
    }

    btn.innerHTML = '⏳ กำลังบันทึก...';

    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({
                action: 'ADD_PM_PLAN',
                machines, planType, taskName, frequency,
                intervalValue: intervalValue || 0,
                nextDueDate, assignedTo, note, instruction, startShift, groupName,
                imagesBase64,
                imageBase64: imagesBase64[0] || '', // เผื่อ backend เวอร์ชันเก่า
                username: window.currentUser?.username || window.currentUser?.name || '',
                role: window.currentUser?.role || ''
            })
        });
        const result = await res.json();
        if (result.status !== 'success') throw new Error(result.message || 'บันทึกไม่สำเร็จ');

        document.getElementById('modal-add-pm-plan').classList.add('hidden');
        window.showPmGantt();
        refreshInboxDataSilently();
    } catch (e) {
        alert('❌ เกิดข้อผิดพลาด: ' + e.message);
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
};

// === 🧩 ชุดงาน PM — รวมหลายหัวข้อให้ถึงกำหนดวันเดียวกัน กะเดียวกัน ทำพร้อมกัน ===
function pmSetTopics() {
    const plans = (pmGanttData && pmGanttData.plans) || [];
    const m = new Map();
    plans.forEach(p => {
        const key = p.groupName ? 'set:' + p.groupName.trim().toLowerCase() : String(p.taskName || '').trim().toLowerCase() + '|' + String(p.frequency || '').trim().toLowerCase();
        if (!m.has(key)) m.set(key, { key, isSet: !!p.groupName, name: p.groupName || p.taskName, frequency: p.frequency, intervalValue: p.intervalValue, tasks: new Set(), machines: new Set(), due: '', shift: '' });
        const t = m.get(key);
        t.tasks.add(p.taskName); t.machines.add(p.machine);
        if (p.nextDueDate && (!t.due || p.nextDueDate < t.due)) { t.due = p.nextDueDate; t.shift = p.assignedShift; }
    });
    return [...m.values()].sort((a, b) => (b.isSet - a.isSet) || String(a.name).localeCompare(String(b.name), 'th'));
}

window.openPmSetManager = function() {
    const topics = pmSetTopics();
    if (!topics.length) { alert('ยังไม่มีแผน PM'); return; }
    document.getElementById('modal-pm-set')?.remove();
    const freqOpts = [['Daily', 'ทุกวัน'], ['Weekly', 'ทุกสัปดาห์'], ['Monthly', 'ทุกเดือน'], ['Quarterly', 'ทุก 3 เดือน'], ['Yearly', 'ทุกปี'], ['Custom', 'กำหนดเอง (วัน)']];
    const html = `<div id="modal-pm-set" class="fixed inset-0 bg-black bg-opacity-50 z-[300] flex items-center justify-center p-3">
        <div class="bg-white w-full max-w-2xl rounded-xl shadow-2xl flex flex-col overflow-hidden" style="max-height:90vh;max-height:90dvh">
            <div class="bg-violet-600 text-white px-5 py-3 flex items-center justify-between">
                <h3 class="font-bold text-lg">🧩 ชุดงาน PM</h3>
                <button onclick="document.getElementById('modal-pm-set').remove()" class="text-2xl leading-none">&times;</button>
            </div>
            <div class="p-5 overflow-y-auto space-y-4 text-sm">
                <div class="bg-violet-50 border border-violet-200 rounded-lg p-3 text-xs text-violet-900 leading-relaxed">
                    รวมหลายหัวข้อเป็นชุดเดียว → <b>ถึงกำหนดวันเดียวกัน กะเดียวกัน</b> สลับ A/B พร้อมกัน · ใน Inbox แสดงการ์ดเดียว กดทำเสร็จครั้งเดียวปิดทุกหัวข้อของเครื่องนั้น<br>
                    หัวข้ออื่นจะเข้ารอบปัจจุบันของ <b>หัวข้อหลัก</b> — เครื่องที่ค้างรอบเดิมอยู่จะถูกบันทึก <b>"ขาดรอบ"</b> ในชื่อกะเดิม
                </div>
                <div>
                    <label class="block font-bold text-gray-700 mb-1">1) เลือกหัวข้อที่จะรวม (อย่างน้อย 2) และเลือกหัวข้อหลัก</label>
                    <div class="text-[11px] text-gray-500 mb-1">เลือกชุดเดิม 🧩 อย่างเดียว + กด "หลัก" ที่ชุดนั้น = จัดรอบของชุดใหม่ (ทุกเครื่องเข้ารอบปัจจุบันพร้อมกัน) / เปลี่ยนชื่อ / เปลี่ยนความถี่</div>
                    <div class="border rounded-lg divide-y max-h-64 overflow-y-auto">
                        ${topics.map(t => `<div class="flex items-start gap-2 px-3 py-2 hover:bg-gray-50">
                            <input type="checkbox" class="pm-set-topic mt-1 accent-violet-600" value="${escapePmAttr(t.key)}" data-freq="${escapePmAttr(t.frequency)}" data-iv="${t.intervalValue || ''}">
                            <div class="flex-1 min-w-0">
                                <div class="font-bold text-gray-800">${t.isSet ? '🧩 ' : ''}${pmEscapeHtml(t.name)}</div>
                                ${t.isSet ? `<div class="text-[11px] text-gray-500">${[...t.tasks].map(pmEscapeHtml).join(' · ')}</div>` : ''}
                                <div class="text-[11px] text-gray-500">${pmEscapeHtml(t.frequency)}${t.frequency === 'Custom' && t.intervalValue ? ' ' + t.intervalValue + ' วัน' : ''} · ${t.machines.size} เครื่อง · รอบปัจจุบัน ${pmEscapeHtml(t.due || '-')} ${pmShiftBadge(t.shift)}</div>
                            </div>
                            <label class="shrink-0 flex items-center gap-1 text-xs font-bold text-violet-700 cursor-pointer"><input type="radio" name="pm-set-main" value="${escapePmAttr(t.key)}" class="accent-violet-600" onchange="window.pmSetPickMain(this)"> หลัก</label>
                        </div>`).join('')}
                    </div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div class="sm:col-span-1">
                        <label class="block font-bold text-gray-700 mb-1">2) ชื่อชุดงาน</label>
                        <input id="pm-set-name" list="pm-set-name-list" class="w-full p-2 border rounded-lg" placeholder="เช่น ชุด Stripper Cutter">
                        <datalist id="pm-set-name-list">${topics.filter(t => t.isSet).map(t => `<option value="${escapePmAttr(t.name)}">`).join('')}</datalist>
                    </div>
                    <div>
                        <label class="block font-bold text-gray-700 mb-1">3) ความถี่ของชุด</label>
                        <select id="pm-set-freq" class="w-full p-2 border rounded-lg bg-white" onchange="document.getElementById('pm-set-iv-wrap').classList.toggle('hidden', this.value !== 'Custom')">
                            ${freqOpts.map(([v, l]) => `<option value="${v}" ${v === 'Monthly' ? 'selected' : ''}>${l}</option>`).join('')}
                        </select>
                    </div>
                    <div id="pm-set-iv-wrap" class="hidden">
                        <label class="block font-bold text-gray-700 mb-1">ทุกกี่วัน</label>
                        <input id="pm-set-iv" type="number" min="1" class="w-full p-2 border rounded-lg" placeholder="เช่น 14">
                    </div>
                </div>
            </div>
            <div class="px-5 py-3 border-t flex flex-wrap gap-2">
                <button onclick="window.submitPmSet(true)" class="text-xs font-bold text-red-600 border border-red-300 px-3 py-2 rounded-lg hover:bg-red-50">ยกเลิกชุด (หัวข้อที่เลือก)</button>
                <div class="ml-auto flex gap-2">
                    <button onclick="document.getElementById('modal-pm-set').remove()" class="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg font-bold">ปิด</button>
                    <button id="pm-set-submit" onclick="window.submitPmSet(false)" class="bg-violet-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-violet-700">🧩 รวมเป็นชุด</button>
                </div>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
};

window.pmSetPickMain = function(radio) {
    // หัวข้อหลักต้องถูกเลือกด้วย + ตั้งความถี่/ชื่อเริ่มต้นตามหัวข้อหลัก
    const cb = [...document.querySelectorAll('.pm-set-topic')].find(c => c.value === radio.value);
    if (!cb) return;
    cb.checked = true;
    const t = pmSetTopics().find(x => x.key === radio.value);
    const nameEl = document.getElementById('pm-set-name');
    if (t && t.isSet && nameEl && !nameEl.value) nameEl.value = t.name;
};

window.submitPmSet = async function(unset) {
    const topics = [...document.querySelectorAll('.pm-set-topic:checked')].map(c => c.value);
    const groupName = unset ? '' : (document.getElementById('pm-set-name').value || '').trim();
    const mainTopic = document.querySelector('input[name="pm-set-main"]:checked')?.value || '';
    const frequency = document.getElementById('pm-set-freq').value;
    const intervalValue = document.getElementById('pm-set-iv').value;
    if (!topics.length) { alert('กรุณาเลือกหัวข้อ'); return; }
    if (!unset) {
        const reapply = topics.length === 1 && topics[0].startsWith('set:');
        if (topics.length < 2 && !reapply) { alert('กรุณาเลือกอย่างน้อย 2 หัวข้อ (หรือเลือกชุดเดิม 1 ชุดเพื่อจัดรอบใหม่)'); return; }
        if (!mainTopic || topics.indexOf(mainTopic) < 0) { alert('กรุณาเลือกหัวข้อหลัก (ใช้วันครบกำหนดและกะของหัวข้อนี้)'); return; }
        if (!groupName) { alert('กรุณาตั้งชื่อชุดงาน'); return; }
        if (frequency === 'Custom' && !intervalValue) { alert('กรุณาระบุจำนวนวัน'); return; }
        const main = pmSetTopics().find(t => t.key === mainTopic);
        if (!confirm(`รวม ${topics.length} หัวข้อเป็นชุด "${groupName}"\nความถี่: ${frequency}${frequency === 'Custom' ? ' ' + intervalValue + ' วัน' : ''}\nเข้ารอบปัจจุบันของ "${main ? main.name : ''}" (${main ? main.due : '-'} กะ ${main ? main.shift : '-'})\n\nเครื่องที่ค้างรอบเดิมจะถูกบันทึก "ขาดรอบ" — ยืนยัน?`)) return;
    } else if (!confirm(`ยกเลิกชุดงานของหัวข้อที่เลือก (${topics.length})?\nวันครบกำหนดและกะจะคงเดิม แต่จะแยกเป็นหัวข้อของตัวเอง`)) return;

    const btn = document.getElementById('pm-set-submit');
    btn.disabled = true; btn.innerHTML = '⏳ กำลังบันทึก...';
    try {
        const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({
            action: 'SET_PM_GROUP', topics, groupName, mainTopic, frequency, intervalValue: intervalValue || 0,
            username: window.currentUser?.name || window.currentUser?.username || '', role: window.currentUser?.role || ''
        }) });
        const result = await res.json();
        if (result.status !== 'success') throw new Error(result.message || 'บันทึกไม่สำเร็จ');
        alert(result.message);
        document.getElementById('modal-pm-set')?.remove();
        window.showPmGantt();
        refreshInboxDataSilently();
    } catch (e) {
        alert('❌ ' + e.message);
        btn.disabled = false; btn.innerHTML = '🧩 รวมเป็นชุด';
    }
};

// === Gantt Chart ===
let pmGanttData = null;
const pmGanttCollapsed = new Set();   // กลุ่มงานที่ผู้ใช้ยุบไว้ (จำไว้ระหว่างรีเฟรช Gantt)

window.togglePmGanttGroup = function(el) {
    const gid = el.dataset.gid, key = el.dataset.key;
    const collapse = !pmGanttCollapsed.has(key);
    if (collapse) pmGanttCollapsed.add(key); else pmGanttCollapsed.delete(key);
    document.querySelectorAll(`[data-gantt-group="${gid}"]`).forEach(el => { el.style.display = collapse ? 'none' : ''; });
    const caret = document.querySelector(`[data-gantt-caret="${gid}"]`);
    if (caret) caret.classList.toggle('rotate-90', !collapse);
};

window.showPmGantt = async function() {
    const container = document.getElementById('inbox-content');
    if (!container) return;
    container.innerHTML = '<div class="flex items-center justify-center h-64 text-gray-400 animate-pulse">⏳ กำลังโหลดข้อมูล Gantt...</div>';

    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({ action: 'GET_PM_SUMMARY' })
        });
        const data = await res.json();
        if (data.status !== 'success') throw new Error(data.message);
        pmGanttData = data;
        renderGanttChart(container, data);
    } catch (e) {
        container.innerHTML = `<div class="text-red-500 text-center py-8">โหลดไม่สำเร็จ: ${e.message}</div>`;
    }
};

const GANTT_ROW_H = 46;  // สูงพอให้มีตัวเลขกำกับด้านบน + ป้ายกะด้านล่างจุด
const GANTT_MID = 21;    // แนวกึ่งกลางของจุด/เส้นเชื่อม

// opts.range = { start, end } → ใช้ช่วงวันที่นี้แทนการหาอัตโนมัติ
// opts.print = true → คืนค่า HTML ของกราฟ (ขยายทุกกลุ่ม ไม่มีปุ่ม/scroll) ไว้ใช้พิมพ์ — ใช้โค้ดวาดชุดเดียวกับบนเว็บ
function renderGanttChart(container, data, opts) {
    opts = opts || {};
    const { plans, logs, stats } = data;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // หาช่วงเวลาอัตโนมัติจากข้อมูลจริง (minimum ±14 วัน)
    const toDateEarly = (s) => { const d = new Date(s + 'T00:00:00'); return isNaN(d.getTime()) ? null : d; };
    let minDate = new Date(today), maxDate = new Date(today);
    plans.forEach(p => {
        const nd = toDateEarly(p.nextDueDate);
        const ld = toDateEarly(p.lastDoneDate);
        if (nd && nd < minDate) minDate = new Date(nd);
        if (nd && nd > maxDate) maxDate = new Date(nd);
        if (ld && ld < minDate) minDate = new Date(ld);
        if (ld && ld > maxDate) maxDate = new Date(ld);
    });
    logs.forEach(l => {
        const dd = toDateEarly(l.doneDate);
        const du = toDateEarly(l.dueDate);
        if (du && du < minDate) minDate = new Date(du);
        if (dd && dd < minDate) minDate = new Date(dd);
        if (dd && dd > maxDate) maxDate = new Date(dd);
    });
    const padBefore = Math.max(14, Math.round((today - minDate) / 86400000) + 7);
    const padAfter = Math.max(14, Math.round((maxDate - today) / 86400000) + 7);
    const startDate = opts.range ? new Date(opts.range.start) : new Date(today);
    if (!opts.range) startDate.setDate(startDate.getDate() - padBefore);
    const endDate = opts.range ? new Date(opts.range.end) : new Date(today);
    if (!opts.range) endDate.setDate(endDate.getDate() + padAfter);
    const totalDays = Math.round((endDate - startDate) / 86400000) + 1;
    const todayIndex = Math.round((today - startDate) / 86400000);
    // ความกว้างช่องวัน: บนเว็บ 20px, ตอนพิมพ์ขยายให้เต็มกระดาษ A3 แนวนอน (420mm - ขอบ 2×8mm ≈ 1520px ที่ 96dpi)
    const PRINT_W = 1520;
    const CW = opts.print ? Math.max(20, Math.min(60, Math.floor((PRINT_W - 192) / totalDays))) : 20; // อาจอยู่นอกช่วง (ติดลบ/เกิน) เมื่อกำหนดช่วงเอง

    const toDate = (s) => { const d = new Date(s + 'T00:00:00'); return isNaN(d.getTime()) ? null : d; };
    const dayIndex = (d) => Math.round((d - startDate) / 86400000);

    // เลื่อนวันที่ไปตามความถี่ของแผน (ใช้ตรรกะเดียวกับฝั่ง backend ตอนปิดงาน PM)
    const stepByFrequency = (date, frequency, intervalValue) => {
        const d = new Date(date);
        const freq = String(frequency || '').trim().toLowerCase();
        if (freq === 'daily') d.setDate(d.getDate() + 1);
        else if (freq === 'weekly') d.setDate(d.getDate() + 7);
        else if (freq === 'monthly') d.setMonth(d.getMonth() + 1);
        else if (freq === 'quarterly') d.setMonth(d.getMonth() + 3);
        else if (freq === 'yearly') d.setFullYear(d.getFullYear() + 1);
        else d.setDate(d.getDate() + (intervalValue || 30));
        return d;
    };

    // ปุ่มเพิ่มแผน PM
    let statsHtml = `<div class="flex justify-end gap-2 mb-3">
        <button onclick="window.showPmHistory()" class="bg-white border border-green-600 text-green-700 text-sm font-bold px-4 py-2 rounded-lg shadow-sm hover:bg-green-50 transition-colors flex items-center gap-1">
            🗂️ ประวัติที่ทำแล้ว
        </button>
        <button onclick="window.openPmSetManager()" class="bg-white border border-violet-600 text-violet-700 text-sm font-bold px-4 py-2 rounded-lg shadow-sm hover:bg-violet-50 transition-colors flex items-center gap-1">
            🧩 ชุดงาน
        </button>
        <button onclick="window.openAddPmPlanModal()" class="bg-indigo-600 text-white text-sm font-bold px-4 py-2 rounded-lg shadow-sm hover:bg-indigo-700 transition-colors flex items-center gap-1">
            ➕ เพิ่มแผน PM
        </button>
    </div>`;

    // Stats cards
    statsHtml += `<div class="grid grid-cols-2 md:grid-cols-6 gap-2 mb-4">
        <div class="bg-blue-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-blue-700">${stats.total}</div><div class="text-xs text-blue-600">งานทั้งหมด</div></div>
        <div class="bg-green-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-green-700">${stats.onTime}</div><div class="text-xs text-green-600">ตรงเวลา</div></div>
        <div class="bg-red-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-red-700">${stats.late}</div><div class="text-xs text-red-600">ช้ากว่ากำหนด</div></div>
        <div class="bg-orange-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-orange-700">${stats.overdue}</div><div class="text-xs text-orange-600">ค้าง (ยังไม่ทำ)</div></div>
        <div class="bg-rose-100 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-rose-700">${stats.missed || 0}</div><div class="text-xs text-rose-700">ขาดรอบ</div></div>
        <div class="bg-indigo-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-indigo-700">${stats.adherencePct}%</div><div class="text-xs text-indigo-600">On-time Rate</div></div>
    </div>`;

    // สรุปแยกกะ — เดือนนี้แต่ละกะทำไปเท่าไร และถือรอบถัดไปอยู่กี่งาน
    const shiftStats = data.shiftStats || {};
    if (Object.keys(shiftStats).length) {
        statsHtml += `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">${PM_SHIFT_LIST.map(s => {
            const st = shiftStats[s] || {};
            return `<div class="bg-white border rounded-lg p-3 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2">${pmShiftBadge(s, '🔄 ')}<span class="text-xs text-gray-500">เดือนนี้</span></div>
                <div class="flex gap-4 text-center text-xs">
                    <div><div class="text-lg font-bold text-gray-800">${st.doneMonth || 0}</div><div class="text-gray-500">ทำแล้ว</div></div>
                    <div><div class="text-lg font-bold text-green-700">${st.onTimeMonth || 0}</div><div class="text-gray-500">ตรงเวลา</div></div>
                    <div><div class="text-lg font-bold text-orange-600">${st.coverMonth || 0}</div><div class="text-gray-500">ทำแทนอีกกะ</div></div>
                    <div><div class="text-lg font-bold text-rose-700">${st.missedMonth || 0}</div><div class="text-gray-500">ขาดรอบ</div></div>
                    <div><div class="text-lg font-bold text-indigo-700">${st.planned || 0}</div><div class="text-gray-500">รอบถัดไป${st.overdue ? ` <span class="text-red-600 font-bold">(ค้าง ${st.overdue})</span>` : ''}</div></div>
                </div>
            </div>`;
        }).join('')}</div>`;
    }

    // สร้าง header วันที่
    const months = [];
    const dayHeaders = [];
    let prevMonth = '';
    for (let i = 0; i < totalDays; i++) {
        const d = new Date(startDate); d.setDate(d.getDate() + i);
        const monthLabel = d.toLocaleDateString('th-TH', { month: 'short' });
        if (monthLabel !== prevMonth) { months.push({ label: monthLabel, start: i, span: 0 }); prevMonth = monthLabel; }
        months[months.length - 1].span++;
        const isToday = d.getTime() === today.getTime();
        const isSun = d.getDay() === 0;
        dayHeaders.push(`<div class="inline-block text-center" style="width:${CW}px;min-width:${CW}px"><div class="${opts.print ? 'text-[11px]' : 'text-[8px]'} ${isToday ? 'bg-indigo-600 text-white rounded-full font-bold' : isSun ? 'text-red-400' : 'text-gray-400'}">${d.getDate()}</div></div>`);
    }
    const monthRow = months.map(m => `<div class="inline-block text-center ${opts.print ? 'text-xs' : 'text-[9px]'} font-bold text-gray-500 border-b" style="width:${m.span * CW}px">${m.label}</div>`).join('');

    // สร้างแถว Gantt ต่อ plan
    const planRowObjs = plans.map(plan => {
        const planLogs = logs.filter(l => l.planId === plan.planId);
        const nextDue = toDate(plan.nextDueDate);
        const lastDone = toDate(plan.lastDoneDate);

        // คาดการณ์รอบถัดๆ ไปตามความถี่ของแผน (เพื่อให้เห็นรอบ Weekly/Monthly ฯลฯ ล่วงหน้าในกราฟ)
        const projectedDueTimes = new Set();
        if (nextDue) {
            let pd = new Date(nextDue);
            let guard = 0;
            while (guard < 200) {
                pd = stepByFrequency(pd, plan.frequency, plan.intervalValue);
                if (pd > endDate) break;
                projectedDueTimes.add(pd.getTime());
                guard++;
            }
        }

        let cells = '';
        for (let i = 0; i < totalDays; i++) {
            const d = new Date(startDate); d.setDate(d.getDate() + i);
            const isToday = d.getTime() === today.getTime();
            let bg = '';
            let marker = '';

            // due date marker
            if (nextDue && d.getTime() === nextDue.getTime()) {
                marker = `<div class="absolute inset-x-0 flex items-center justify-center" style="top:${GANTT_MID - 6}px;height:12px;z-index:10"><div class="w-3 h-3 rounded-full ${isToday ? 'bg-indigo-600' : d < today ? 'bg-red-500' : 'bg-blue-500'} border-2 border-white shadow" title="กำหนด ${plan.nextDueDate}${plan.assignedShift ? ' · กะรับผิดชอบ: ' + plan.assignedShift : ''}"></div></div>`;
            } else if (projectedDueTimes.has(d.getTime()) && d >= today) { // ไม่แสดงรอบคาดการณ์ที่อยู่ในอดีต (ทำให้เข้าใจผิดว่ามีนัดที่ผ่านไปแล้ว)
                marker = `<div class="absolute inset-x-0 flex items-center justify-center" style="top:${GANTT_MID - 6}px;height:12px;z-index:10" title="กำหนดถัดไป (คาดการณ์)"><div class="w-2.5 h-2.5 rounded-full bg-white border-2 border-blue-300"></div></div>`;
            }

            // ❌ ขาดรอบ — วางที่วันครบกำหนดของรอบที่ไม่ได้ทำ
            planLogs.forEach(l => {
                if (l.status !== 'Missed') return;
                const dueM = toDate(l.dueDate);
                if (dueM && d.getTime() === dueM.getTime()) {
                    marker = `<div class="absolute inset-x-0 flex items-center justify-center" style="top:${GANTT_MID - 7}px;height:14px;z-index:10"><div class="w-3.5 h-3.5 rounded-full bg-red-600 text-white text-[9px] font-black leading-none flex items-center justify-center border border-white shadow" title="ขาดรอบ — กำหนด ${l.dueDate}${l.assignedShift ? ' · กะรับผิดชอบ ' + l.assignedShift : ''} · ไม่ได้ทำจนถึงรอบถัดไป ${l.closedDate || ''}">✕</div></div>`;
                }
            });

            // log markers — คลิกเพื่อย้อนดูรายละเอียดงานที่ทำไปแล้ว
            planLogs.forEach(l => {
                const doneD = toDate(l.doneDate);
                if (doneD && d.getTime() === doneD.getTime()) {
                    const dueL = toDate(l.dueDate);
                    const lDiff = dueL ? Math.round((doneD - dueL) / 86400000) : (l.daysDiff || 0);
                    const color = l.status === 'Approved' ? (lDiff <= 0 ? 'bg-green-500' : 'bg-orange-500') : l.status === 'Wait Approve' ? 'bg-yellow-400' : 'bg-gray-400';
                    marker = `<div class="absolute inset-x-0 flex items-center justify-center cursor-pointer" style="top:${GANTT_MID - 6}px;height:12px;z-index:10" onclick="window.openPmLogDetail('${escapePmAttr(l.logId)}')"><div class="w-3 h-3 ${color} rounded-sm border border-white shadow hover:scale-150 transition-transform" title="${l.status} (${lDiff > 0 ? 'ช้า ' + lDiff + ' วัน' : 'ตรงเวลา'})${l.dueDate ? ' · กำหนด ' + l.dueDate : ''} · ทำ ${l.doneDate}${l.assignedShift ? ' · กะรับผิดชอบ ' + l.assignedShift : ''}${l.doneShift ? ' · ทำโดยกะ ' + l.doneShift : ''} — คลิกดูรายละเอียด"></div></div>`;
                }
            });

            if (isToday) bg = 'bg-indigo-50';
            else if (d.getDay() === 0) bg = 'bg-gray-50';

            cells += `<div class="inline-block relative" style="width:${CW}px;min-width:${CW}px;height:${GANTT_ROW_H}px"><div class="h-full border-r border-gray-100 ${bg}"></div>${marker}</div>`;
        }

        // 🔗 เส้นเชื่อม "วันครบกำหนด" → "วันที่ทำจริง" + ตัวเลขช้า/เร็วกี่วัน
        const clampX = (idx) => Math.max(0, Math.min(totalDays - 1, idx)) * CW + CW / 2;
        const inRange = (idx) => idx >= 0 && idx < totalDays;
        let overlay = '';
        const link = (fromIdx, toIdx, color, dashed, label, labelColor, title) => {
            if ((fromIdx < 0 && toIdx < 0) || (fromIdx >= totalDays && toIdx >= totalDays)) return;
            const x1 = clampX(Math.min(fromIdx, toIdx)), x2 = clampX(Math.max(fromIdx, toIdx));
            if (x2 > x1) {
                overlay += `<div class="absolute pointer-events-none" style="left:${x1}px;width:${x2 - x1}px;top:${GANTT_MID - 1}px;height:0;border-top:2px ${dashed ? 'dashed' : 'solid'} ${color};opacity:.75"></div>`;
                // ขีดเล็ก ๆ ตรงวันครบกำหนด
                if (inRange(fromIdx)) overlay += `<div class="absolute pointer-events-none" style="left:${fromIdx * CW + CW / 2 - 1}px;top:${GANTT_MID - 5}px;width:2px;height:10px;background:${color};opacity:.75" title="${title}"></div>`;
            }
            if (label && inRange(toIdx)) {
                overlay += `<div class="absolute pointer-events-none text-[9px] font-black leading-none whitespace-nowrap" style="left:${toIdx * CW + CW / 2}px;top:1px;transform:translateX(-50%);color:${labelColor}">${label}</div>`;
            }
        };
        planLogs.forEach(l => {
            if (l.status !== 'Missed') return;
            const dueD = toDate(l.dueDate);
            if (!dueD) return;
            const closed = toDate(l.closedDate) || stepByFrequency(dueD, plan.frequency, plan.intervalValue);
            link(dayIndex(dueD), dayIndex(closed) - 0.5, '#dc2626', true, '', '', `ขาดรอบ ${l.dueDate}`);
            if (inRange(dayIndex(dueD))) overlay += `<div class="absolute pointer-events-none text-[9px] font-black leading-none whitespace-nowrap text-red-700" style="left:${dayIndex(dueD) * CW + CW / 2}px;top:1px;transform:translateX(-50%)">ขาดรอบ</div>`;
        });
        planLogs.forEach(l => {
            const doneD = toDate(l.doneDate);
            if (!doneD) return;
            const dueD = toDate(l.dueDate);
            const diff = dueD ? Math.round((doneD - dueD) / 86400000) : (l.daysDiff || 0);
            const label = diff > 0 ? `+${diff}` : diff < 0 ? `${diff}` : '✓';
            const color = diff > 0 ? '#f97316' : '#22c55e';
            if (dueD) link(dayIndex(dueD), dayIndex(doneD), color, false, label, diff > 0 ? '#c2410c' : '#15803d', `กำหนด ${l.dueDate}`);
            else link(dayIndex(doneD), dayIndex(doneD), color, false, label, diff > 0 ? '#c2410c' : '#15803d', '');
        });
        // 👷 ป้ายกะใต้จุด — วันครบกำหนดแสดงกะที่รับผิดชอบรอบนั้น ถ้าอีกกะทำแทน แสดง "แทน" ที่วันที่ทำจริง
        const shiftTag = (idx, shift, kind) => {
            if (!shift || !inRange(idx)) return;
            const base = shift === 'A' ? 'background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc' : 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d';
            const style = kind === 'cover' ? 'background:#fff;color:#c2410c;border:1px dashed #f97316'
                : kind === 'missed' ? 'background:#dc2626;color:#fff;border:1px solid #b91c1c' : base;
            const text = kind === 'cover' ? `แทน ${shift}` : kind === 'done' ? `ทำ ${shift}` : kind === 'missed' ? `${shift} ขาด` : shift;
            overlay += `<div class="absolute pointer-events-none text-[9px] font-black leading-none whitespace-nowrap rounded px-1" style="left:${idx * CW + CW / 2}px;top:${GANTT_MID + 9}px;padding-top:2px;padding-bottom:2px;transform:translateX(-50%);${style}">${text}</div>`;
        };
        const tags = new Map(); // dayIndex → { shift, kind } (ป้ายแรกที่ลงวันนั้นชนะ ยกเว้นการทำแทนซึ่งสำคัญกว่า)
        const putTag = (idx, shift, kind) => {
            if (!shift || idx < 0) return;
            const cur = tags.get(idx);
            if (!cur || (kind === 'missed' && cur.kind !== 'missed') || (kind === 'cover' && cur.kind !== 'cover' && cur.kind !== 'missed')) tags.set(idx, { shift, kind });
        };
        planLogs.forEach(l => {
            if (l.status === 'Missed') { const dm = toDate(l.dueDate); if (dm) putTag(dayIndex(dm), l.assignedShift, 'missed'); return; }
            const doneD = toDate(l.doneDate);
            const dueD = toDate(l.dueDate);
            const resp = l.assignedShift || '';
            const doneIdx = doneD ? dayIndex(doneD) : -1;
            putTag(dueD ? dayIndex(dueD) : doneIdx, resp, 'resp');
            if (l.doneShift && doneIdx >= 0) {
                if (resp && l.doneShift !== resp) putTag(doneIdx, l.doneShift, 'cover');
                else if (!resp) putTag(doneIdx, l.doneShift, 'done');
            }
        });
        if (nextDue) putTag(dayIndex(nextDue), plan.assignedShift, 'resp');
        tags.forEach((t, idx) => shiftTag(idx, t.shift, t.kind));

        // รอบปัจจุบันที่เลยกำหนดแล้วยังไม่ทำ: เส้นประแดงจากวันครบกำหนดถึงวันนี้
        if (nextDue && nextDue < today) {
            const late = dayIndex(today) - dayIndex(nextDue);
            link(dayIndex(nextDue), todayIndex, '#ef4444', true, '', '', `กำหนด ${plan.nextDueDate}`);
            if (inRange(dayIndex(nextDue))) overlay += `<div class="absolute pointer-events-none text-[9px] font-black leading-none whitespace-nowrap text-red-600" style="left:${dayIndex(nextDue) * CW + CW / 2}px;top:1px;transform:translateX(-50%)">ค้าง ${late}</div>`;
        }

        const overdueLabel = nextDue && nextDue <= today ? `<span class="text-red-600 text-[9px] font-bold ml-1">เกิน ${dayIndex(today) - dayIndex(nextDue)} วัน</span>` : '';

        const overdueDays = nextDue && nextDue <= today ? dayIndex(today) - dayIndex(nextDue) : -1;
        const deleteBtn = `<button data-plan-id="${escapePmAttr(plan.planId)}" data-task-name="${escapePmAttr(plan.taskName)}" data-machine="${escapePmAttr(plan.machine)}" onclick="window.deletePmPlan(this)" title="ลบแผนนี้" class="shrink-0 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity text-sm">🗑️</button>`;
        const timeline = `<div class="flex-1 whitespace-nowrap overflow-hidden relative">${cells}<div class="absolute inset-0 pointer-events-none" style="z-index:5">${overlay}</div></div>`;
        // แถวย่อยในกลุ่ม: ชื่องานอยู่ที่หัวกลุ่มแล้ว แสดงรหัสเครื่องตัวใหญ่แทน
        const childHtml = (gid, topicNo) => `<div class="flex border-b border-gray-100 hover:bg-gray-50 group" data-gantt-group="${gid}">
            <div class="shrink-0 w-48 py-1.5 pl-6 pr-1.5 border-r bg-white sticky left-0 z-20 flex items-center justify-between gap-1">
                <div class="min-w-0 flex items-center gap-1.5 flex-wrap">
                    <span class="bg-slate-800 text-white text-[11px] px-1.5 py-0.5 rounded font-mono font-bold">${plan.machine}</span>
                    ${topicNo ? `<span class="bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] px-1 rounded font-bold" title="${escapePmAttr(plan.taskName)}">${topicNo}. ${pmEscapeHtml(pmShortName(plan.taskName)).slice(0, 14)}</span>` : ''}
                    ${overdueDays >= 0 ? `<span class="text-red-600 text-[10px] font-bold">${overdueDays ? 'เกิน ' + overdueDays + ' วัน' : 'วันนี้'}</span>` : ''}
                </div>
                ${deleteBtn}
            </div>
            ${timeline}
        </div>`;
        return { plan, overdueDays, childHtml, html: `<div class="flex border-b border-gray-100 hover:bg-gray-50 group">
            <div class="shrink-0 w-48 p-1.5 border-r bg-white sticky left-0 z-20 flex items-start justify-between gap-1">
                <div class="min-w-0">
                    <div class="text-xs font-bold text-gray-800 truncate" title="${escapePmAttr(plan.taskName)}">${plan.taskName}${overdueLabel}</div>
                    <div class="text-[9px] text-gray-400">${plan.machine} · ${plan.frequency}${plan.assignedTo ? ' · ' + plan.assignedTo : ''} ${pmShiftBadge(plan.assignedShift)}</div>
                </div>
                <button data-plan-id="${escapePmAttr(plan.planId)}" data-task-name="${escapePmAttr(plan.taskName)}" data-machine="${escapePmAttr(plan.machine)}" onclick="window.deletePmPlan(this)" title="ลบแผนนี้" class="shrink-0 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity text-sm">🗑️</button>
            </div>
            ${timeline}
        </div>` };
    });

    // 🗂️ รวมงานชื่อเดียวกัน (ชื่อ + ความถี่ เหมือน backend pmGroupKey) เป็นกลุ่มเดียว กดหัวกลุ่มเพื่อยุบ/ขยาย
    const groupMap = new Map();
    planRowObjs.forEach(r => {
        const key = r.plan.groupName ? 'set:' + r.plan.groupName.trim().toLowerCase()
            : String(r.plan.taskName || '').trim().toLowerCase() + '|' + String(r.plan.frequency || '').trim().toLowerCase();
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key).push(r);
    });
    const planRows = [];
    [...groupMap.entries()].forEach(([key, list], gi) => {
        const isSet = key.startsWith('set:');
        if (list.length === 1 && !isSet) { planRows.push(list[0].html); return; }
        const topicNames = [];
        list.forEach(r => { if (topicNames.indexOf(r.plan.taskName) < 0) topicNames.push(r.plan.taskName); });
        const topicNo = (r) => isSet ? topicNames.indexOf(r.plan.taskName) + 1 : 0;
        list.sort((a, b) => String(a.plan.machine).localeCompare(String(b.plan.machine), undefined, { numeric: true }) || topicNo(a) - topicNo(b));
        const gid = 'g' + gi;
        const collapsed = !opts.print && pmGanttCollapsed.has(key);
        const first = list[0].plan;
        const overdueCount = list.filter(r => r.overdueDays >= 0).length;
        const maxLate = Math.max(...list.map(r => r.overdueDays));
        const shifts = [...new Set(list.map(r => r.plan.assignedShift).filter(Boolean))];
        planRows.push(`<div class="flex border-b border-indigo-100 bg-indigo-50/60 cursor-pointer hover:bg-indigo-100/60" data-gid="${gid}" data-key="${escapePmAttr(key)}" onclick="window.togglePmGanttGroup(this)">
            <div class="shrink-0 w-48 p-1.5 border-r bg-indigo-50 sticky left-0 z-20">
                <div class="flex items-start gap-1">
                    <span data-gantt-caret="${gid}" class="text-indigo-500 text-[10px] mt-0.5 transition-transform ${collapsed ? '' : 'rotate-90'}">▶</span>
                    <div class="min-w-0">
                        ${isSet ? `<div class="text-xs font-bold text-violet-800 leading-snug">🧩 ${pmEscapeHtml(first.groupName)}</div>
                        ${topicNames.map((n, i) => `<div class="text-[9px] text-gray-600 leading-snug truncate" title="${escapePmAttr(n)}"><b class="text-indigo-700">${i + 1}.</b> ${pmEscapeHtml(n)}</div>`).join('')}`
                        : `<div class="text-xs font-bold text-gray-800 leading-snug line-clamp-2" title="${escapePmAttr(first.taskName)}">${first.taskName}</div>`}
                        <div class="flex items-center gap-1 flex-wrap mt-0.5 text-[9px]">
                            <span class="bg-white text-gray-600 px-1.5 rounded-full font-bold border">🏭 ${new Set(list.map(r => r.plan.machine)).size} เครื่อง${isSet ? ' · ' + list.length + ' แผน' : ''}</span>
                            <span class="text-gray-400">${first.frequency}</span>
                            ${shifts.map(sh => pmShiftBadge(sh)).join('')}
                            ${overdueCount ? `<span class="bg-red-100 text-red-700 px-1.5 rounded-full font-bold">ค้าง ${overdueCount} · สูงสุด ${maxLate} วัน</span>` : ''}
                        </div>
                    </div>
                </div>
            </div>
            <div class="flex-1"></div>
        </div>`);
        list.forEach(r => planRows.push(collapsed ? r.childHtml(gid, topicNo(r)).replace('data-gantt-group=', 'style="display:none" data-gantt-group=') : r.childHtml(gid, topicNo(r))));
    });

    // Legend
    const legendHtml = `<div class="flex flex-wrap gap-x-4 gap-y-1 mb-2 px-3 py-2 bg-white border rounded-lg text-[11px] text-gray-600">
        <span><span class="inline-block w-3 h-3 bg-blue-500 rounded-full align-middle"></span> กำหนดถัดไป</span>
        <span><span class="inline-block w-3 h-3 bg-red-500 rounded-full align-middle"></span> เลยกำหนด</span>
        <span><span class="inline-block w-2.5 h-2.5 rounded-full bg-white border-2 border-blue-300 align-middle"></span> รอบถัดไป (คาดการณ์ตามความถี่)</span>
        <span><span class="inline-block w-3 h-3 bg-green-500 rounded-sm align-middle"></span> ทำตรงเวลา</span>
        <span><span class="inline-block w-3 h-3 bg-orange-500 rounded-sm align-middle"></span> ทำแต่ช้า</span>
        <span><span class="inline-block w-6 align-middle border-t-2 border-orange-500"></span> เส้นจากวันครบกำหนด → วันที่ทำจริง (<b class="text-orange-700">+3</b> = ช้า 3 วัน, <b class="text-green-700">✓</b> = ตรงเวลา)</span>
        <span><span class="inline-block w-6 align-middle border-t-2 border-dashed border-red-500"></span> ค้างอยู่ นับจากวันครบกำหนดถึงวันนี้ (<b class="text-red-600">ค้าง 5</b> = เลยมา 5 วัน)</span>
        <span><span class="inline-block w-3 h-3 bg-yellow-400 rounded-sm align-middle"></span> รออนุมัติ</span>
        <span><span class="inline-block text-[9px] font-black rounded px-1" style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d">B</span> ใต้วันครบกำหนด = กะที่รับผิดชอบรอบนั้น</span>
        <span><span class="inline-block text-[9px] font-black rounded px-1" style="background:#fff;color:#c2410c;border:1px dashed #f97316">แทน A</span> = อีกกะมาทำแทน</span>
        <span><span class="inline-flex w-3.5 h-3.5 rounded-full bg-red-600 text-white text-[9px] font-black items-center justify-center align-middle">✕</span> <span class="inline-block text-[9px] font-black rounded px-1" style="background:#dc2626;color:#fff">B ขาด</span> = ขาดรอบ: กะนั้นไม่ทำจนถึงรอบถัดไป ระบบโอนให้อีกกะ</span>
    </div>`;

    if (opts.print) {
        const width = 192 + totalDays * CW;
        // ช่วงยาวจนเกินกระดาษ → ย่อลง (ช่วงสั้นขยายด้วยการกว้างช่องวันแทน ตัวหนังสือจึงไม่ใหญ่เกิน)
        const zoom = Math.min(1, PRINT_W / width);
        return `${legendHtml}
        <div style="zoom:${zoom.toFixed(3)}">
            <div class="bg-white border" style="width:${width}px">
                <div class="flex border-b bg-gray-50">
                    <div class="shrink-0 w-48 p-2 border-r font-bold text-xs text-gray-600 bg-gray-50">แผน PM</div>
                    <div class="flex-1 whitespace-nowrap">
                        <div>${monthRow}</div>
                        <div>${dayHeaders.join('')}</div>
                    </div>
                </div>
                ${planRows.join('')}
            </div>
        </div>`;
    }

    container.innerHTML = `
        ${statsHtml}
        ${legendHtml}
        <!-- ปุ่มเลื่อนช่วงวันที่ (scrollbar แนวนอนอยู่ล่างสุดของกล่อง มักมองไม่เห็น) -->
        <div class="flex flex-wrap items-center gap-1.5 mb-2 text-xs font-bold">
            <button onclick="window.scrollPmGantt(-28)" class="px-2.5 py-1.5 bg-white border rounded-lg hover:bg-gray-50 text-gray-700">⏪ 4 สัปดาห์</button>
            <button onclick="window.scrollPmGantt(-7)" class="px-2.5 py-1.5 bg-white border rounded-lg hover:bg-gray-50 text-gray-700">◀ 1 สัปดาห์</button>
            <button onclick="window.scrollPmGantt(0)" class="px-3 py-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">📍 วันนี้</button>
            <button onclick="window.scrollPmGantt(7)" class="px-2.5 py-1.5 bg-white border rounded-lg hover:bg-gray-50 text-gray-700">1 สัปดาห์ ▶</button>
            <button onclick="window.scrollPmGantt(28)" class="px-2.5 py-1.5 bg-white border rounded-lg hover:bg-gray-50 text-gray-700">4 สัปดาห์ ⏩</button>
            <span class="text-[11px] font-normal text-gray-400 ml-1 hidden md:inline">หรือ กดค้างแล้วลากกราฟซ้าย-ขวา</span>
            <div class="ml-auto flex items-center gap-1.5">
                <select id="pm-print-shift" class="py-1.5 px-2 border rounded-lg bg-white font-normal">
                    <option value="">ทุกกะ</option><option value="A">กะ A</option><option value="B">กะ B</option>
                </select>
                <details id="pm-print-topics" class="relative">
                    <summary class="list-none cursor-pointer py-1.5 px-2 border rounded-lg bg-white font-normal select-none">📋 <span id="pm-print-topic-label">ทุกหัวข้อ</span> ▾</summary>
                    <div class="absolute right-0 mt-1 z-50 bg-white border rounded-lg shadow-lg p-2 w-80 max-h-72 overflow-y-auto font-normal">
                        <label class="flex items-center gap-2 px-1 py-1 border-b mb-1 font-bold cursor-pointer">
                            <input type="checkbox" checked onchange="window.pmPrintToggleAllTopics(this.checked)"> เลือกทั้งหมด
                        </label>
                        ${pmTopicOptions(plans).map(t => `<label class="flex items-start gap-2 px-1 py-1 hover:bg-gray-50 rounded cursor-pointer">
                            <input type="checkbox" class="pm-print-topic mt-0.5" value="${escapePmAttr(t.key)}" checked onchange="window.pmPrintUpdateTopicLabel()">
                            <span>${pmEscapeHtml(t.name)} <span class="text-gray-400">· ${pmEscapeHtml(t.frequency)} · ${t.count} เครื่อง</span></span>
                        </label>`).join('')}
                    </div>
                </details>
                <span class="font-normal text-gray-500">ช่วง</span>
                <input type="date" id="pm-print-from" value="${pmPrintDefaultRange().from}" class="py-1 px-2 border rounded-lg bg-white font-normal">
                <span class="font-normal text-gray-500">ถึง</span>
                <input type="date" id="pm-print-to" value="${pmPrintDefaultRange().to}" class="py-1 px-2 border rounded-lg bg-white font-normal">
                <button onclick="window.printPmPlan()" class="px-3 py-1.5 bg-slate-800 text-white rounded-lg hover:bg-slate-900">🖨️ พิมพ์แผน</button>
            </div>
        </div>
        <!-- เลื่อนทั้งแนวตั้ง/แนวนอนภายในกล่องนี้ เพื่อให้หัววันที่ (sticky top) และคอลัมน์ชื่อแผน (sticky left) ล็อคอยู่กับที่ -->
        <div class="bg-white rounded-lg shadow-sm border overflow-auto max-h-[70vh] lg:max-h-[calc(100vh-200px)] overscroll-contain" id="gantt-scroll-container">
            <div class="min-w-max">
                <div class="flex border-b bg-gray-50 sticky top-0 z-40 shadow-sm">
                    <div class="shrink-0 w-48 p-2 border-r font-bold text-xs text-gray-600 sticky left-0 bg-gray-50 z-30">แผน PM</div>
                    <div class="flex-1 whitespace-nowrap">
                        <div>${monthRow}</div>
                        <div>${dayHeaders.join('')}</div>
                    </div>
                </div>
                ${planRows.length > 0 ? planRows.join('') : '<div class="text-center text-gray-400 py-8">ยังไม่มีแผน PM — กรุณาเพิ่มข้อมูลในชีท Maintenance_Plan</div>'}
            </div>
        </div>
    `;

    // Auto-scroll ให้วันปัจจุบันอยู่กลางจอ
    const scrollEl = container.querySelector('#gantt-scroll-container');
    if (scrollEl) {
        const labelWidth = 192; // w-48 = 192px
        const todayPx = todayIndex * 20;
        const visibleWidth = scrollEl.clientWidth - labelWidth;
        const target = Math.max(0, todayPx - visibleWidth / 2);
        scrollEl.dataset.todayLeft = String(target);
        scrollEl.scrollLeft = target;
        // เผื่อสไตล์ยังไม่พร้อมตอน render (Tailwind CDN สร้างคลาสทีหลัง) → ลองอีกครั้งในเฟรมถัดไป
        requestAnimationFrame(() => { if (!scrollEl.scrollLeft) scrollEl.scrollLeft = target; });
        enablePmGanttDrag(scrollEl);
    }
}

function pmTopicKey(p) {
    return String(p.taskName || '').trim().toLowerCase() + '|' + String(p.frequency || '').trim().toLowerCase();
}

function pmTopicOptions(plans) {
    const m = new Map();
    plans.forEach(p => {
        const k = pmTopicKey(p);
        if (!m.has(k)) m.set(k, { key: k, name: p.taskName || '-', frequency: p.frequency || '', count: 0 });
        m.get(k).count++;
    });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'th'));
}

// ปิดรายการหัวข้อเมื่อคลิกที่อื่น
document.addEventListener('click', e => {
    const dd = document.getElementById('pm-print-topics');
    if (dd && dd.open && !dd.contains(e.target)) dd.open = false;
});

window.pmPrintToggleAllTopics = function(on) {
    document.querySelectorAll('.pm-print-topic').forEach(cb => { cb.checked = on; });
    window.pmPrintUpdateTopicLabel();
};

window.pmPrintUpdateTopicLabel = function() {
    const all = [...document.querySelectorAll('.pm-print-topic')];
    const on = all.filter(cb => cb.checked);
    const label = document.getElementById('pm-print-topic-label');
    if (label) label.textContent = on.length === all.length ? 'ทุกหัวข้อ' : on.length === 0 ? 'ยังไม่เลือกหัวข้อ' : `เลือก ${on.length} หัวข้อ`;
};

function pmPrintDefaultRange() {
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const t = new Date();
    const a = new Date(t); a.setDate(a.getDate() - 14);
    const b = new Date(t); b.setDate(b.getDate() + 14);
    return { from: fmt(a), to: fmt(b) };
}

// 🖨️ พิมพ์แผน PM — ใบงานให้ช่างเซ็น แยกกลุ่มตามงาน แสดงกะรับผิดชอบชัด ๆ
window.printPmPlan = function() {
    const plans = (pmGanttData && pmGanttData.plans) || [];
    if (!plans.length) { alert('ยังไม่มีแผน PM'); return; }
    const shift = (document.getElementById('pm-print-shift') || {}).value || '';
    const def = pmPrintDefaultRange();
    const fromStr = (document.getElementById('pm-print-from') || {}).value || def.from;
    const toStr = (document.getElementById('pm-print-to') || {}).value || def.to;
    const start = new Date(fromStr + 'T00:00:00'), end = new Date(toStr + 'T00:00:00');
    if (isNaN(start) || isNaN(end) || end < start) { alert('กรุณาเลือกช่วงวันที่ให้ถูกต้อง (วันเริ่มต้องไม่เกินวันสิ้นสุด)'); return; }
    if ((end - start) / 86400000 > 92) { alert('เลือกช่วงได้ไม่เกิน 3 เดือน เพื่อให้กราฟพิมพ์ลงหน้ากระดาษได้'); return; }
    const pad = (n) => String(n).padStart(2, '0');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    // แผนที่มีอะไรเกิดขึ้นในช่วงที่เลือก: ครบกำหนดในช่วง, ค้างอยู่ (กำหนดก่อนช่วงแต่ยังไม่ทำ), หรือมีการทำ/ครบกำหนดของรอบที่ทำไปแล้วในช่วง
    const logs = (pmGanttData && pmGanttData.logs) || [];
    const inR = (s) => s && s >= fromStr && s <= toStr;
    const topicBoxes = [...document.querySelectorAll('.pm-print-topic')];
    const topics = new Set(topicBoxes.filter(cb => cb.checked).map(cb => cb.value));
    if (topicBoxes.length && !topics.size) { alert('กรุณาเลือกหัวข้อ PM อย่างน้อย 1 หัวข้อ'); return; }
    const list = plans.filter(p => {
        if (topicBoxes.length && !topics.has(pmTopicKey(p))) return false;
        if (shift && p.assignedShift !== shift) return false;
        const nd = p.nextDueDate || '';
        if (inR(nd) || (nd && nd < fromStr && nd <= todayStr)) return true;
        return logs.some(l => l.planId === p.planId && (inR(l.doneDate) || inR(l.dueDate)));
    });
    if (!list.length) { alert('ไม่มีแผนตามเงื่อนไขที่เลือก'); return; }

    // วาดด้วยโค้ดเดียวกับ Gantt บนเว็บ แล้วคัดลอกสไตล์ของหน้าเว็บ (Tailwind) ไปใช้ในหน้าพิมพ์ → หน้าตาเหมือนกันทุกจุด
    const chartHtml = renderGanttChart(null, { plans: list, logs, stats: pmGanttData.stats || {} }, { range: { start, end }, print: true });
    const pageStyles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map(n => n.outerHTML).join('\n');
    const rangeLabel = `ช่วง ${fromStr} ถึง ${toStr}`;
    const html = `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>Chart แผน PM ${todayStr}</title>
    ${pageStyles}
    <style>
        body { background: #fff !important; padding: 12px; color: #1f2937; width: 1544px; }
        .pm-print-title { font-size: 18px; font-weight: bold; margin: 0 0 2px; }
        .pm-print-meta { font-size: 11px; color: #6b7280; margin-bottom: 8px; line-height: 1.6; }
        .pm-print-sign { margin-top: 28px; display: flex; gap: 40px; font-size: 11px; }
        .pm-print-sign div { flex: 1; border-top: 1px dotted #6b7280; padding-top: 4px; text-align: center; color: #6b7280; }
        .group { break-inside: avoid; page-break-inside: avoid; }
        @media print { * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } body { padding: 0; } @page { size: A3 landscape; margin: 8mm; } }
    </style></head><body>
    <div class="pm-print-title">📊 Chart แผน PM</div>
    <div class="pm-print-meta">
        เงื่อนไข: ${pmEscapeHtml(rangeLabel)} · ${shift ? 'กะ ' + shift : 'ทุกกะ'} · ${list.length} รายการ (กะ A ${list.filter(p => p.assignedShift === 'A').length} · กะ B ${list.filter(p => p.assignedShift === 'B').length})<br>
        พิมพ์โดย: ${pmEscapeHtml((window.currentUser && (window.currentUser.name || window.currentUser.username)) || '-')} · วันที่พิมพ์: ${pmEscapeHtml(new Date().toLocaleString('th-TH'))}
    </div>
    ${chartHtml}
    <div class="pm-print-sign"><div>หัวหน้ากะ A</div><div>หัวหน้ากะ B</div><div>หัวหน้าแผนก</div></div>
    </body></html>`;
    const w = window.open('', '_blank');
    if (!w) { alert('เบราว์เซอร์บล็อกป๊อปอัพ — กรุณาอนุญาตป๊อปอัพเพื่อพิมพ์แผน'); return; }
    w.document.write(html);
    w.document.close();
    setTimeout(() => { try { w.print(); } catch (e) { /* ผู้ใช้สั่งพิมพ์เองได้ */ } }, 600);
};

window.scrollPmGantt = function(days) {
    const el = document.getElementById('gantt-scroll-container');
    if (!el) return;
    if (!days) el.scrollTo({ left: Number(el.dataset.todayLeft || 0), behavior: 'smooth' });
    else el.scrollBy({ left: days * 20, behavior: 'smooth' });
};

// กดค้างแล้วลากเพื่อเลื่อนกราฟ (ขยับเกิน 5px ถึงนับเป็นการลาก เพื่อให้คลิกจุด/หัวกลุ่มยังใช้ได้)
let pmGanttDrag = null;
let pmGanttDragBound = false;
function enablePmGanttDrag(el) {
    el.style.cursor = 'grab';
    el.addEventListener('mousedown', e => {
        if (e.button !== 0 || e.target.closest('button, a, input, select')) return;
        pmGanttDrag = { el, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, moved: false };
    });
    if (pmGanttDragBound) return;
    pmGanttDragBound = true;
    window.addEventListener('mousemove', e => {
        const d = pmGanttDrag;
        if (!d) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.moved && Math.abs(dx) + Math.abs(dy) > 5) { d.moved = true; d.el.style.cursor = 'grabbing'; d.el.style.userSelect = 'none'; }
        if (d.moved) { d.el.scrollLeft = d.left - dx; d.el.scrollTop = d.top - dy; }
    });
    window.addEventListener('mouseup', () => {
        const d = pmGanttDrag;
        if (!d) return;
        pmGanttDrag = null;
        d.el.style.cursor = 'grab'; d.el.style.userSelect = '';
        // กันไม่ให้การปล่อยเมาส์หลังลากไปนับเป็นคลิก (เช่น ยุบกลุ่มโดยไม่ตั้งใจ)
        if (d.moved) {
            const swallow = ev => { ev.stopPropagation(); ev.preventDefault(); };
            d.el.addEventListener('click', swallow, { capture: true, once: true });
            setTimeout(() => d.el.removeEventListener('click', swallow, { capture: true }), 0); // ถ้าปล่อยนอกกล่อง จะไม่มี click ตามมา
        }
    });
}


// ==================================================
// 🗂️ ประวัติแผน PM ที่ทำ/ปิดงานไปแล้ว — ย้อนกลับมาตรวจดูได้
// ==================================================
let pmHistoryData = null;
let pmHistoryFilters = { machine: '', shift: '', fromDate: '', toDate: '', keyword: '' };

function pmHistoryDefaultRange() {
    // ใช้วันที่ปฏิทินจริง (ไม่ใช้ cutoff 08:00) เพราะ Maintenance_Log บันทึกด้วยวันที่ปฏิทิน
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const today = new Date();
    const from = new Date(today);
    from.setDate(from.getDate() - 90);
    return { fromDate: fmt(from), toDate: fmt(today) };
}

window.showPmHistory = async function(keepFilters) {
    const container = document.getElementById('inbox-content');
    if (!container) return;
    if (!keepFilters) {
        const range = pmHistoryDefaultRange();
        pmHistoryFilters = { machine: '', shift: '', fromDate: range.fromDate, toDate: range.toDate, keyword: '' };
    }
    container.innerHTML = '<div class="flex items-center justify-center h-64 text-gray-400 animate-pulse">⏳ กำลังโหลดประวัติ PM...</div>';

    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({
                action: 'GET_PM_HISTORY',
                fromDate: pmHistoryFilters.fromDate,
                toDate: pmHistoryFilters.toDate,
                machine: pmHistoryFilters.machine,
                shift: pmHistoryFilters.shift,
                keyword: pmHistoryFilters.keyword
            })
        });
        const data = await res.json();
        if (data.status !== 'success') throw new Error(data.message || 'โหลดไม่สำเร็จ');
        pmHistoryData = data;
        renderPmHistory(container, data);
    } catch (e) {
        container.innerHTML = `<div class="text-red-500 text-center py-8">โหลดประวัติไม่สำเร็จ: ${e.message}</div>`;
    }
};

window.applyPmHistoryFilter = function() {
    pmHistoryFilters = {
        machine: document.getElementById('pmhist-machine')?.value || '',
        shift: document.getElementById('pmhist-shift')?.value || '',
        fromDate: document.getElementById('pmhist-from')?.value || '',
        toDate: document.getElementById('pmhist-to')?.value || '',
        keyword: document.getElementById('pmhist-keyword')?.value.trim() || ''
    };
    window.showPmHistory(true);
};

window.resetPmHistoryFilter = function() {
    window.showPmHistory(false);
};

function renderPmHistory(container, data) {
    const { logs, stats, machines } = data;
    const machineOptions = ['<option value="">ทุกเครื่อง</option>']
        .concat((machines || []).map(m => `<option value="${m}" ${pmHistoryFilters.machine === m ? 'selected' : ''}>${m}</option>`))
        .join('');

    const filterHtml = `<div class="bg-white rounded-lg shadow-sm border p-3 mb-3">
        <div class="flex items-center justify-between mb-2">
            <h3 class="font-bold text-sm text-gray-700 flex items-center gap-2">🗂️ ประวัติ PM ที่ทำแล้ว</h3>
            <button onclick="window.showPmGantt()" class="text-xs font-bold text-indigo-600 hover:underline">📊 กลับไป Gantt</button>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-5 gap-2">
            <div>
                <label class="block text-[11px] font-bold text-gray-500 mb-0.5">เครื่องจักร</label>
                <select id="pmhist-machine" class="w-full p-2 text-sm border border-gray-300 rounded-lg bg-white">${machineOptions}</select>
            </div>
            <div>
                <label class="block text-[11px] font-bold text-gray-500 mb-0.5">กะที่ทำ</label>
                <select id="pmhist-shift" class="w-full p-2 text-sm border border-gray-300 rounded-lg bg-white">
                    <option value="">ทุกกะ</option>
                    ${PM_SHIFT_LIST.map(s => `<option value="${s}" ${pmHistoryFilters.shift === s ? 'selected' : ''}>กะ ${s}</option>`).join('')}
                </select>
            </div>
            <div>
                <label class="block text-[11px] font-bold text-gray-500 mb-0.5">ตั้งแต่วันที่</label>
                <input type="date" id="pmhist-from" value="${pmHistoryFilters.fromDate}" class="w-full p-2 text-sm border border-gray-300 rounded-lg bg-white">
            </div>
            <div>
                <label class="block text-[11px] font-bold text-gray-500 mb-0.5">ถึงวันที่</label>
                <input type="date" id="pmhist-to" value="${pmHistoryFilters.toDate}" class="w-full p-2 text-sm border border-gray-300 rounded-lg bg-white">
            </div>
            <div>
                <label class="block text-[11px] font-bold text-gray-500 mb-0.5">ค้นหา (ชื่องาน / ผู้ทำ)</label>
                <input type="text" id="pmhist-keyword" value="${escapePmAttr(pmHistoryFilters.keyword)}" placeholder="เช่น อัดจารบี" onkeydown="if(event.key==='Enter') window.applyPmHistoryFilter()" class="w-full p-2 text-sm border border-gray-300 rounded-lg bg-white">
            </div>
        </div>
        <div class="flex flex-wrap gap-2 mt-2">
            <button onclick="window.applyPmHistoryFilter()" class="bg-indigo-600 text-white text-sm font-bold px-4 py-1.5 rounded-lg hover:bg-indigo-700">🔍 ค้นหา</button>
            <button onclick="window.resetPmHistoryFilter()" class="bg-gray-200 text-gray-700 text-sm font-bold px-4 py-1.5 rounded-lg hover:bg-gray-300">ล้างตัวกรอง (90 วันล่าสุด)</button>
            <div class="flex-1"></div>
            <button id="pmhist-pdf-btn" onclick="window.downloadPmHistoryPdf()" class="bg-red-600 text-white text-sm font-bold px-4 py-1.5 rounded-lg hover:bg-red-700">⬇️ ดาวน์โหลด PDF</button>
            <button onclick="window.printPmHistoryReport()" class="bg-white border border-indigo-600 text-indigo-700 text-sm font-bold px-4 py-1.5 rounded-lg hover:bg-indigo-50">🖨️ พิมพ์</button>
            <button onclick="window.exportPmHistoryCSV()" class="bg-white border border-green-600 text-green-700 text-sm font-bold px-4 py-1.5 rounded-lg hover:bg-green-50">📄 CSV (Excel)</button>
        </div>
    </div>`;

    const statsHtml = `<div class="grid grid-cols-3 gap-2 mb-3">
        <div class="bg-blue-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-blue-700">${stats.total}</div><div class="text-xs text-blue-600">งานที่ทำแล้ว</div></div>
        <div class="bg-green-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-green-700">${stats.onTime}</div><div class="text-xs text-green-600">ตรงเวลา</div></div>
        <div class="bg-orange-50 rounded-lg p-3 text-center"><div class="text-2xl font-bold text-orange-700">${stats.late}</div><div class="text-xs text-orange-600">ช้ากว่ากำหนด</div></div>
    </div>`;

    const listHtml = logs.length === 0
        ? `<div class="flex flex-col items-center justify-center h-48 text-gray-400 bg-white rounded-lg border">
            <div class="text-4xl mb-2">🗂️</div>
            <div class="font-bold">ไม่พบประวัติในช่วงที่เลือก</div>
            <div class="text-sm">ลองขยายช่วงวันที่ หรือล้างตัวกรอง</div>
        </div>`
        : logs.map(renderPmHistoryItem).join('');

    const moreHtml = data.totalFound > logs.length
        ? `<div class="text-center text-xs text-gray-400 py-2">แสดง ${logs.length} จาก ${data.totalFound} รายการ — กรองช่วงวันที่ให้แคบลงเพื่อดูรายการที่เหลือ</div>`
        : '';

    container.innerHTML = filterHtml + statsHtml + listHtml + moreHtml;
}

function renderPmHistoryItem(l) {
    const late = l.daysDiff > 0;
    const border = late ? 'border-l-orange-500' : 'border-l-green-500';
    const badge = late
        ? `<span class="bg-orange-100 text-orange-700 text-[10px] px-2 py-0.5 rounded-full font-bold">ช้า ${l.daysDiff} วัน</span>`
        : `<span class="bg-green-100 text-green-700 text-[10px] px-2 py-0.5 rounded-full font-bold">ตรงเวลา</span>`;
    const thumbs = (l.photoUrls || [])
        .map(u => ({ url: u, thumb: typeof getThumbUrl === 'function' ? getThumbUrl(u) : null }))
        .filter(t => t.thumb);
    const photoHtml = thumbs.length
        ? `<div class="flex flex-wrap gap-1.5 mt-2">${thumbs.map((t, i) => `
            <img src="${t.thumb}" onclick="window.openPmPhoto('${t.url}', '${escapePmAttr(l.taskName)} · ${l.machine} · ${l.doneDate}')" onerror="this.style.display='none'" class="w-16 h-16 object-cover rounded-lg border border-gray-200 cursor-pointer hover:opacity-80 transition-opacity" title="รูปหลังทำเสร็จ ${i + 1}/${thumbs.length}">`).join('')}</div>`
        : '<div class="text-[11px] text-gray-400 mt-2">— ไม่มีรูปแนบ —</div>';

    return `<div class="border-l-4 ${border} bg-white rounded-r-lg shadow-sm p-4 mb-2 hover:shadow-md transition-shadow">
        <div class="flex items-start justify-between gap-3">
            <div class="flex-1 min-w-0">
                <div class="flex items-center flex-wrap gap-2 mb-1">
                    <span class="text-lg">✅</span>
                    <span class="font-bold text-gray-800 text-sm">${l.taskName}</span>
                    ${l.planType ? `<span class="bg-indigo-100 text-indigo-700 text-[10px] px-2 py-0.5 rounded-full">${l.planType}</span>` : ''}
                    <span class="bg-gray-100 text-gray-600 text-[10px] px-2 py-0.5 rounded-full font-mono">${l.machine}</span>
                    ${badge}
                    ${pmShiftBadge(l.doneShift)}
                    ${pmIsCover(l) ? `<span class="bg-orange-100 text-orange-700 text-[10px] px-2 py-0.5 rounded-full font-bold">ทำแทนกะ ${l.assignedShift}</span>` : ''}
                </div>
                <div class="text-xs text-gray-600">ทำเมื่อ: <b>${l.doneDate || '-'}</b> · กำหนด: ${l.dueDate || '-'} · ผู้ทำ: <b>${pmDoneByText(l)}</b></div>
                ${l.note ? `<div class="text-xs text-gray-600 bg-gray-50 p-2 rounded mt-2 whitespace-pre-line">📝 ${l.note}</div>` : ''}
                ${photoHtml}
                <div class="text-[10px] text-gray-400 mt-2">${l.logId} · ${l.planId}${l.frequency ? ' · ' + l.frequency : ''}</div>
            </div>
            <button onclick="window.openPmLogDetail('${escapePmAttr(l.logId)}')" class="shrink-0 text-xs bg-gray-100 text-gray-700 px-3 py-1 rounded hover:bg-gray-200 font-bold">🔍 รายละเอียด</button>
        </div>
    </div>`;
}

window.openPmPhoto = function(url, caption) {
    // ลิงก์ Drive แบบ /file/d/.../view ใส่ใน <img> ตรง ๆ ไม่ได้ — แปลงเป็นลิงก์รูปโดยตรงก่อน
    const m = String(url || '').match(/\/d\/([^/?#]+)/) || String(url || '').match(/id=([^&]+)/);
    if (!m || typeof window.viewMaintImage !== 'function') { window.open(url, '_blank'); return; }
    const fileId = m[1];
    window.viewMaintImage(`https://lh3.googleusercontent.com/d/${fileId}`, caption);
    const img = document.getElementById('viewer-img');
    if (img) {
        // สำรอง: lh3 โหลดไม่ได้ → ใช้ thumbnail ขนาดใหญ่ → ยังไม่ได้อีกเปิดลิงก์ Drive ในแท็บใหม่
        img.onerror = function() {
            this.onerror = function() { this.onerror = null; window.open(url, '_blank'); };
            this.src = `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
        };
    }
};

// เปิดรายละเอียดงาน PM ที่ทำไปแล้ว (เรียกได้จากทั้งหน้าประวัติและ Gantt)
window.openPmLogDetail = async function(logId) {
    let log = (pmHistoryData && pmHistoryData.logs || []).find(l => l.logId === logId);

    if (!log) {
        // กดมาจาก Gantt — ดึงรายละเอียดเต็ม (วิธีทำ/รูปอ้างอิง) จาก backend ก่อน
        try {
            const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'GET_PM_HISTORY', logId: logId }) });
            const data = await res.json();
            if (data.status === 'success') log = (data.logs || []).find(l => l.logId === logId);
        } catch (e) { /* ใช้ข้อมูลเท่าที่มีใน Gantt แทน */ }
    }
    if (!log) log = (pmGanttData && pmGanttData.logs || []).find(l => l.logId === logId);
    if (!log) { alert('ไม่พบประวัติงาน ' + logId); return; }

    const late = log.daysDiff > 0;
    const thumbs = (log.photoUrls || [])
        .map(u => ({ url: u, thumb: typeof getThumbUrl === 'function' ? getThumbUrl(u) : null }))
        .filter(t => t.thumb);
    const photoHtml = thumbs.length
        ? `<div class="grid grid-cols-2 gap-2">${thumbs.map((t, i) => `
            <img src="${t.thumb}" onclick="window.openPmPhoto('${t.url}', '${escapePmAttr(log.taskName)} · ${log.machine} · ${log.doneDate}')" onerror="this.style.display='none'" class="w-full h-28 object-cover rounded-lg border cursor-pointer hover:opacity-80" title="รูปที่ ${i + 1}">`).join('')}</div>`
        : '<div class="text-xs text-gray-400">— ไม่มีรูปแนบตอนปิดงาน —</div>';
    const refHtml = (log.referencePhotos || []).length
        ? `<div class="flex flex-wrap gap-2 mt-1">${log.referencePhotos.map((u, i) => `<a href="${u}" target="_blank" class="text-xs font-bold text-indigo-700 underline">📸 รูปอ้างอิงวิธีทำ ${i + 1}</a>`).join('')}</div>`
        : '';

    document.getElementById('modal-pm-log-detail')?.remove();
    const html = `<div id="modal-pm-log-detail" class="fixed inset-0 bg-black bg-opacity-50 z-[400] flex items-center justify-center p-3 sm:p-4">
        <div class="bg-white w-full max-w-md rounded-xl shadow-2xl flex flex-col overflow-hidden" style="max-height: 90vh; max-height: 90dvh;">
            <div class="px-5 pt-5 pb-3 flex-none flex items-start justify-between gap-2">
                <h3 class="text-lg font-bold">🗂️ รายละเอียดงาน PM ที่ทำแล้ว</h3>
                <button onclick="document.getElementById('modal-pm-log-detail').remove()" class="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
            </div>
            <div class="px-5 flex-1 overflow-y-auto overscroll-contain space-y-3">
                <div class="bg-indigo-50 p-3 rounded-lg text-sm">
                    <div class="font-bold text-indigo-800">${log.taskName}</div>
                    <div class="text-indigo-600 text-xs">${log.machine}${log.planType ? ' · ' + log.planType : ''}${log.frequency ? ' · ' + log.frequency : ''}</div>
                    ${log.instruction ? `<div class="text-gray-700 text-xs mt-2 whitespace-pre-line">📝 ${log.instruction}</div>` : ''}
                    ${refHtml}
                </div>
                <div class="grid grid-cols-2 gap-2 text-xs">
                    <div class="bg-gray-50 p-2 rounded"><div class="text-gray-500">กำหนด</div><div class="font-bold text-gray-800">${log.dueDate || '-'}</div></div>
                    <div class="bg-gray-50 p-2 rounded"><div class="text-gray-500">ทำเสร็จ</div><div class="font-bold text-gray-800">${log.doneDate || '-'}</div></div>
                    <div class="bg-gray-50 p-2 rounded"><div class="text-gray-500">ผู้ทำ</div><div class="font-bold text-gray-800">${pmDoneByText(log)}${pmIsCover(log) ? ` <span class="text-orange-600">· ทำแทนกะ ${log.assignedShift}</span>` : ''}</div></div>
                    <div class="${late ? 'bg-orange-50' : 'bg-green-50'} p-2 rounded"><div class="text-gray-500">สถานะ</div><div class="font-bold ${late ? 'text-orange-700' : 'text-green-700'}">${late ? 'ช้า ' + log.daysDiff + ' วัน' : 'ตรงเวลา'}</div></div>
                </div>
                ${log.note ? `<div class="text-xs text-gray-700 bg-gray-50 p-2 rounded whitespace-pre-line">📝 หมายเหตุ: ${log.note}</div>` : ''}
                <div>
                    <div class="text-sm font-bold text-gray-700 mb-1">📸 รูปหลังทำเสร็จ</div>
                    ${photoHtml}
                </div>
                <div class="text-[10px] text-gray-400">${log.logId} · ${log.planId}</div>
            </div>
            <div class="px-5 py-3 border-t bg-white flex-none flex justify-end">
                <button onclick="document.getElementById('modal-pm-log-detail').remove()" class="bg-gray-200 text-gray-700 px-5 py-2 rounded-xl font-bold hover:bg-gray-300">ปิด</button>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
};

// ==================================================
// 📤 Export รายงานประวัติ PM (พิมพ์/PDF และ CSV)
// ==================================================
function pmHistoryFilterLabel() {
    const parts = [];
    parts.push(`ช่วงวันที่: ${pmHistoryFilters.fromDate || 'ทั้งหมด'} ถึง ${pmHistoryFilters.toDate || 'ทั้งหมด'}`);
    parts.push(`เครื่องจักร: ${pmHistoryFilters.machine || 'ทุกเครื่อง'}`);
    parts.push(`กะ: ${pmHistoryFilters.shift || 'ทุกกะ'}`);
    if (pmHistoryFilters.keyword) parts.push(`คำค้น: ${pmHistoryFilters.keyword}`);
    return parts.join(' · ');
}

function pmEscapeHtml(s) {
    return String(s === null || s === undefined ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

window.printPmHistoryReport = function() {
    const logs = (pmHistoryData && pmHistoryData.logs) || [];
    if (logs.length === 0) { alert('ไม่มีข้อมูลให้พิมพ์ — กรุณาค้นหาก่อน'); return; }

    const stats = pmHistoryData.stats || { total: logs.length, onTime: 0, late: 0 };
    const adherence = stats.total > 0 ? Math.round(stats.onTime / stats.total * 1000) / 10 : 0;
    const printedBy = (window.currentUser && (window.currentUser.name || window.currentUser.username)) || '-';
    const printedAt = new Date().toLocaleString('th-TH');

    const rows = logs.map((l, idx) => {
        const photos = (l.photoUrls || [])
            .map(u => (typeof getThumbUrl === 'function' ? getThumbUrl(u) : null))
            .filter(Boolean)
            .slice(0, 4)
            .map(t => `<img src="${pmEscapeHtml(t)}" class="ph">`)
            .join('');
        return `<tr>
            <td class="c">${idx + 1}</td>
            <td class="c">${pmEscapeHtml(l.doneDate)}</td>
            <td class="c">${pmEscapeHtml(l.machine)}</td>
            <td>${pmEscapeHtml(l.taskName)}${l.planType ? ` <span class="tag">${pmEscapeHtml(l.planType)}</span>` : ''}${l.frequency ? `<div class="sub">ความถี่: ${pmEscapeHtml(l.frequency)}</div>` : ''}</td>
            <td class="c">${pmEscapeHtml(l.dueDate)}</td>
            <td class="c">${pmEscapeHtml(pmDoneByText(l))}</td>
            <td class="c ${l.daysDiff > 0 ? 'late' : 'ontime'}">${l.daysDiff > 0 ? 'ช้า ' + l.daysDiff + ' วัน' : 'ตรงเวลา'}</td>
            <td>${pmEscapeHtml(l.note)}</td>
            <td class="c">${photos || '<span class="sub">ไม่มีรูป</span>'}</td>
        </tr>`;
    }).join('');

    const html = `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8">
    <title>รายงานประวัติการซ่อมบำรุง (PM)</title>
    <style>
        * { box-sizing: border-box; }
        body { font-family: "Segoe UI", Tahoma, sans-serif; padding: 16px; color: #1f2937; font-size: 12px; }
        h1 { font-size: 18px; margin: 0 0 4px; }
        .meta { font-size: 11px; color: #6b7280; margin-bottom: 12px; line-height: 1.6; }
        .cards { display: flex; gap: 8px; margin-bottom: 12px; }
        .card { flex: 1; border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px; text-align: center; }
        .card .n { font-size: 20px; font-weight: bold; }
        .card .l { font-size: 10px; color: #6b7280; }
        /* table-layout: fixed + ความกว้างเป็น % เพื่อให้ช่อง "งานที่ทำ" ไม่ถูกบีบจนตัดคำทีละบรรทัด */
        table.data { width: 100%; border-collapse: collapse; table-layout: fixed; }
        th, td { border: 1px solid #d1d5db; padding: 5px 6px; vertical-align: top; word-wrap: break-word; overflow-wrap: break-word; }
        th { background: #eef2ff; font-size: 11px; }
        td.c { text-align: center; }
        tr { page-break-inside: avoid; }
        thead { display: table-header-group; }
        .sub { font-size: 10px; color: #6b7280; }
        .tag { background: #eef2ff; color: #4338ca; border-radius: 8px; padding: 1px 5px; font-size: 10px; }
        .late { color: #c2410c; font-weight: bold; }
        .ontime { color: #15803d; font-weight: bold; }
        .ph { width: 46px; height: 46px; max-width: 48%; object-fit: cover; border: 1px solid #e5e7eb; border-radius: 4px; margin: 1px; }
        .sign { margin-top: 24px; display: flex; gap: 40px; font-size: 11px; }
        .sign div { flex: 1; border-top: 1px dotted #9ca3af; padding-top: 4px; text-align: center; color: #6b7280; }
        @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 0; } }
    </style></head><body>
    <h1>🗂️ รายงานประวัติการซ่อมบำรุง (PM / AM)</h1>
    <div class="meta">
        ${pmEscapeHtml(pmHistoryFilterLabel())}<br>
        พิมพ์โดย: ${pmEscapeHtml(printedBy)} · วันที่พิมพ์: ${pmEscapeHtml(printedAt)} · จำนวน ${logs.length} รายการ
    </div>
    <div class="cards">
        <div class="card"><div class="n">${stats.total}</div><div class="l">งานที่ทำแล้ว</div></div>
        <div class="card"><div class="n" style="color:#15803d">${stats.onTime}</div><div class="l">ตรงเวลา</div></div>
        <div class="card"><div class="n" style="color:#c2410c">${stats.late}</div><div class="l">ช้ากว่ากำหนด</div></div>
        <div class="card"><div class="n" style="color:#4338ca">${adherence}%</div><div class="l">On-time Rate</div></div>
    </div>
    <table class="data">
        <colgroup>
            <col style="width:3%"><col style="width:9%"><col style="width:7%"><col style="width:27%"><col style="width:9%">
            <col style="width:11%"><col style="width:8%"><col style="width:14%"><col style="width:12%">
        </colgroup>
        <thead><tr>
            <th>#</th><th>วันที่ทำ</th><th>เครื่อง</th><th>งานที่ทำ</th><th>กำหนด</th>
            <th>ผู้ทำ</th><th>สถานะ</th><th>หมายเหตุ</th><th>รูปหลังทำเสร็จ</th>
        </tr></thead>
        <tbody>${rows}</tbody>
    </table>
    <div class="sign"><div>ผู้จัดทำ</div><div>หัวหน้าแผนก</div><div>ผู้อนุมัติ</div></div>
    </body></html>`;

    const w = window.open('', '_blank');
    if (!w) { alert('เบราว์เซอร์บล็อกป๊อปอัพ — กรุณาอนุญาตป๊อปอัพเพื่อพิมพ์รายงาน'); return; }
    w.document.write(html);
    w.document.close();
    setTimeout(() => { try { w.print(); } catch (e) { /* ผู้ใช้สั่งพิมพ์เองได้ */ } }, 800);
};

window.exportPmHistoryCSV = function() {
    const logs = (pmHistoryData && pmHistoryData.logs) || [];
    if (logs.length === 0) { alert('ไม่มีข้อมูลให้ export — กรุณาค้นหาก่อน'); return; }

    const q = (v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
    const header = ['Log_ID', 'Plan_ID', 'วันที่ทำ', 'เครื่องจักร', 'ชื่องาน', 'ประเภท', 'ความถี่', 'วันครบกำหนด', 'ผู้ทำ', 'กะที่ทำ', 'กะที่ได้รับมอบหมาย', 'สถานะ', 'ช้า (วัน)', 'หมายเหตุ', 'ลิงก์รูปหลังทำเสร็จ'];
    let csv = `# รายงานประวัติการซ่อมบำรุง (PM) — ${pmHistoryFilterLabel()}\n`;
    csv += header.map(q).join(',') + '\n';
    logs.forEach(l => {
        csv += [
            l.logId, l.planId, l.doneDate, l.machine, l.taskName, l.planType, l.frequency,
            l.dueDate, l.doneBy, l.doneShift || '', l.assignedShift || '', l.daysDiff > 0 ? 'ช้ากว่ากำหนด' : 'ตรงเวลา', l.daysDiff > 0 ? l.daysDiff : 0,
            l.note, (l.photoUrls || []).join(' | ')
        ].map(q).join(',') + '\n';
    });

    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PM_History_${pmHistoryFilters.fromDate || 'all'}_${pmHistoryFilters.toDate || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
};

// ดาวน์โหลดเป็นไฟล์ PDF ทันที (backend สร้างไฟล์ให้ ไม่ต้องผ่านหน้าต่างพิมพ์)
window.downloadPmHistoryPdf = async function() {
    const logs = (pmHistoryData && pmHistoryData.logs) || [];
    if (logs.length === 0) { alert('ไม่มีข้อมูลให้ดาวน์โหลด — กรุณาค้นหาก่อน'); return; }

    const btn = document.getElementById('pmhist-pdf-btn');
    const originalText = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ กำลังสร้าง PDF...'; }
    const translating = !!(window.i18n && window.i18n.lang !== 'th');

    try {
        const res = await fetch(SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({
                action: 'EXPORT_PM_HISTORY_PDF',
                fromDate: pmHistoryFilters.fromDate,
                toDate: pmHistoryFilters.toDate,
                machine: pmHistoryFilters.machine,
                shift: pmHistoryFilters.shift,
                keyword: pmHistoryFilters.keyword,
                username: (window.currentUser && (window.currentUser.name || window.currentUser.username)) || '',
                role: (window.currentUser && window.currentUser.role) || '',
                htmlOnly: translating // ภาษาอื่น: ขอ HTML มาแปลก่อน แล้วค่อยแปลงเป็น PDF
            })
        });
        let result = await res.json();
        if (translating && result.status === 'success' && result.html) {
            const res2 = await fetch(SCRIPT_URL, {
                method: 'POST',
                body: JSON.stringify({ action: 'HTML_TO_PDF', html: window.i18n.html(result.html), filename: result.filename })
            });
            result = await res2.json();
        }
        if (result.status !== 'success' || !result.base64) throw new Error(result.message || 'สร้าง PDF ไม่สำเร็จ');

        const bin = atob(result.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = result.filename || `PM_History_${pmHistoryFilters.fromDate || 'all'}_${pmHistoryFilters.toDate || 'all'}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
        alert('❌ ดาวน์โหลด PDF ไม่สำเร็จ: ' + e.message + '\nลองใช้ปุ่ม "🖨️ พิมพ์" แล้วเลือกบันทึกเป็น PDF แทนได้');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = originalText; }
    }
};
