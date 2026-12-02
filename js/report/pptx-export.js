(function () {
    const PAGE = { width: 13.333, height: 7.5 };
    // ชุดสีเดียวกับ PowerPoint ของระบบ H1 Lug&Screw
    const COLORS = {
        ink: '0F172A', muted: '64748B', faint: '94A3B8', line: 'E2E8F0', soft: 'F8FAFC', head: '1E293B',
        primary: '1A73E8', good: '1E8E3E', bad: 'D93025', warn: 'E37400', white: 'FFFFFF',
        setup: 'FB923C', setupText: 'C2410C' // ส้ม = เสียตอน Setup (สีเดียวกับกราฟ Dashboard)
    };
    // ข้อความในสไลด์ — {ชื่อ} ในข้อความ = ค่าที่เติมตอนสร้าง (ดู fmt)
    const TEXT = {
        th: {
            report: 'รายงานผลการผลิตและคุณภาพ', executive: 'สำหรับผู้บริหาร', customer: 'สำหรับลูกค้า',
            period: 'ช่วงข้อมูล', filters: 'ตัวกรอง', generated: 'สร้างรายงานเมื่อ',
            filterShift: 'กะ', filterType: 'ประเภทกะ', all: 'ทั้งหมด', stale: 'ช่องกรองเปลี่ยนแล้ว รายงานนี้ยังใช้ผลการค้นหาครั้งล่าสุด',
            pieces: 'ชิ้น', kg: 'กก.', pts: 'จุด', noData: 'ไม่มีข้อมูลในหัวข้อนี้สำหรับช่วงที่เลือก',
            noWeight: 'ไม่มีข้อมูลน้ำหนักเพียงพอสำหรับคำนวณ NG %', pageSource: 'CWM Production System',
            customerNote: 'ชุดลูกค้าไม่ใส่ชื่อเครื่อง, Job Order, ประเด็นภายใน หรือข้อมูลต้นทุน',
            executiveNote: 'ข้อมูลอิงผลการค้นหาล่าสุดใน Dashboard',
            thanks: 'ขอบคุณ', thanksSub: 'ตัวเลขทุกหน้ามาจากระบบ CWM Production System ชุดเดียวกับหน้า Dashboard',
            // สรุปผู้บริหาร
            summaryTitle: 'สรุปผู้บริหาร', totalOutput: 'ยอดผลิตรวม (FG + NG)', ngRate: 'NG % (ตามน้ำหนัก)',
            yieldRate: 'Yield % (ตามน้ำหนัก)', ngPcs: 'NG (ชิ้น)', latest: 'เดือนล่าสุด', targetIs: 'เป้า ≤ {t}%',
            pass: 'ผ่านเป้า', fail: 'เกินเป้า', vsPrev: '{arrow} {diff} จุด เทียบ {prev}', keyMessages: 'ประเด็นสำคัญ',
            msgDown: 'NG % เดือน {cur} = {rate} ลดลง {diff} จุดจาก {prev} ({prevRate})',
            msgUp: 'NG % เดือน {cur} = {rate} เพิ่มขึ้น {diff} จุดจาก {prev} ({prevRate})',
            msgFlat: 'NG % เดือน {cur} = {rate} ใกล้เคียงเดือน {prev} ({prevRate})',
            msgPass: 'NG % ทั้งช่วง {rate} ผ่านเป้า ≤ {t}%',
            msgFail: 'NG % ทั้งช่วง {rate} สูงกว่าเป้า {t}% อยู่ {diff} จุด',
            msgDefect: 'อาการหลัก: {name} = {share} ของ NG · {n} อาการแรกรวม {cum}',
            msgModel: 'รุ่นที่ NG % สูงสุด: {name} ({rate})',
            msgMachine: 'เครื่องที่ NG สูงสุด: {name} ({share} ของ NG ทั้งหมด)',
            unitNote: 'NG % และ Yield คิดจากน้ำหนัก (กก.) ของยอดรวมทั้งช่วง · จำนวนชิ้นเป็นข้อมูลประกอบ',
            // แนวโน้ม
            trendTitle: 'แนวโน้มการผลิตรายเดือน', trendDown: 'NG % ลดลงจาก {prevRate} ({prev}) เหลือ {rate} ({cur})',
            trendUp: 'NG % เพิ่มขึ้นจาก {prevRate} ({prev}) เป็น {rate} ({cur})',
            axisNote: 'แท่ง = จำนวนชิ้น (แกนซ้าย) · เส้น = NG % ตามน้ำหนัก (แกนขวา) · ตัวเลขใต้เดือน = NG %',
            fgLegend: 'FG (ชิ้น)', ngLegend: 'NG (ชิ้น)', ngRateLegend: 'NG %', targetLegend: 'เป้า NG',
            quarterly: 'สรุปรายไตรมาส', quarterCol: 'ไตรมาส', outputCol: 'ยอดผลิต',
            // รายรุ่น
            modelsTitle: 'เทียบรายรุ่น', modelsMsg: 'รุ่น {name} มี NG % สูงสุด ({rate})', modelCol: 'รุ่น',
            vsTarget: 'เทียบเป้า', trendCol: 'เดือนล่าสุด',
            // Pareto
            paretoTitle: 'Pareto อาการ NG', paretoMsg: '{n} อาการแรกคิดเป็น {cum} ของ NG — อาการหลัก: {name}',
            paretoSub: 'เรียงอาการจากมากไปน้อย (ชิ้น) · เส้น = % สะสม', cumLegend: '% สะสม', defect: 'อาการ',
            share: '% ของ NG', cum: '% สะสม', ngProduction: 'NG ระหว่างผลิต', ngSetup: 'NG ตอน Setup', setupCol: 'Setup', setupNote: 'แท่งส้ม = ส่วนที่เสียตอน Setup ของอาการเดียวกัน ("Setup - อาการ") รวมอยู่ในยอดของอาการนั้นแล้ว เหมือนกราฟ Pareto บน Dashboard', otherDefects: 'อาการอื่น ๆ',
            // เครื่องจักร
            machinesTitle: 'เครื่องจักรที่มี NG สูง', machinesMsg: 'เครื่อง {name} มี NG สูงสุด ({share} ของ NG ทั้งหมด)',
            machinesSub: '10 อันดับตามจำนวน NG · NG % ตามน้ำหนักของแต่ละเครื่อง', machine: 'เครื่อง', ngShare: '% ของ NG ทั้งหมด',
            // Sorting
            sortingTitle: 'ผลคัดแยกรายเดือน (Sorting)', sortingMsg: 'คัดได้ FG {good} ของงานที่คัดแล้ว · รอคัด {pending} ชิ้น',
            sortFg: 'FG หลังคัด', sortNg: 'NG หลังคัด', sortPending: 'รอคัด',
            sortingCapacity: 'Capacity เฉลี่ยรวมผู้คัด', sortingCapacityUnit: 'ชิ้น/วันที่มีผลคัด',
            sortingScope: 'จัดกลุ่มตามวันที่บันทึก Sorting ไม่ใช้ตัวกรองกะ',
            // Job Order
            jobsTitle: 'สถานะ Job Order', jobsMsg: '{open} จาก {total} ใบงานยังไม่ครบเป้า', jobsAllDone: 'ทุกใบงาน ({total}) ครบเป้าแล้ว',
            jobsSub: 'แสดงใบงานที่ยังไม่ครบ เรียงจากคืบหน้าน้อยสุด · ยอดสะสมทั้งหมดของใบงาน (ไม่ใช่เฉพาะช่วงที่เลือก)',
            job: 'Job Order', product: 'รุ่น', jobTarget: 'เป้าหมาย', accounted: 'ยอดสะสม', progress: 'ความคืบหน้า', status: 'สถานะ',
            // ประเด็นที่ต้องติดตาม
            issuesTitle: 'ประเด็นที่ต้องติดตาม', issuesSub: 'ระบบดึงประเด็นจากข้อมูล — เติมแนวทางแก้ไข ผู้รับผิดชอบ และกำหนดเสร็จก่อนนำเสนอ',
            issueCol: 'ประเด็น', actionCol: 'แนวทางแก้ไข', ownerCol: 'ผู้รับผิดชอบ', dueCol: 'กำหนด',
            issueDefect: 'อาการ {name} — {share} ของ NG ({pcs} ชิ้น)', issueMachine: 'เครื่อง {name} — NG {pcs} ชิ้น ({rate})',
            issueModel: 'รุ่น {name} — NG % {rate} เกินเป้า {t}%',
            // ภาคผนวก
            appendix: 'ภาคผนวก: นิยามและขอบเขตข้อมูล', definition: 'นิยาม',
            formula: 'NG % = NG กก. ÷ (FG กก. + NG กก.) × 100', yieldFormula: 'Yield % = FG กก. ÷ (FG กก. + NG กก.) × 100',
            periodMethod: 'คำนวณเปอร์เซ็นต์จากยอดรวมของช่วง ไม่เฉลี่ยเปอร์เซ็นต์รายวัน',
            dayBoundary: 'วันผลิตนับตั้งแต่ 08:00 ถึง 07:59 ของวันถัดไป',
            missingWeight: 'หากไม่มีข้อมูลน้ำหนัก ระบบจะแสดง N/A และไม่แทนด้วยอัตราตามจำนวนชิ้น',
            targetDef: 'เป้า NG ที่ใช้ในรายงานนี้ = ≤ {t}% (ตั้งได้ตอนสร้างไฟล์)',
            modelDetail: 'รายละเอียดรุ่น {name}', topDefects: 'อาการหลัก'
        },
        en: {
            report: 'Production & Quality Review', executive: 'Executive', customer: 'Customer',
            period: 'Data period', filters: 'Filters', generated: 'Generated',
            filterShift: 'Shift', filterType: 'Shift type', all: 'All', stale: 'Filters have changed; this deck still uses the most recent search result',
            pieces: 'pcs', kg: 'kg', pts: 'pts', noData: 'No data for this section in the selected period',
            noWeight: 'Insufficient weight data to calculate NG %', pageSource: 'CWM Production System',
            customerNote: 'Customer decks omit machine names, Job Orders, internal issues and cost data',
            executiveNote: 'Data reflects the most recent Dashboard search',
            thanks: 'Thank you', thanksSub: 'All figures come from the CWM Production System — the same data as the Dashboard',
            summaryTitle: 'Executive summary', totalOutput: 'Total output (FG + NG)', ngRate: 'NG % (by weight)',
            yieldRate: 'Yield % (by weight)', ngPcs: 'NG (pcs)', latest: 'Latest month', targetIs: 'Target ≤ {t}%',
            pass: 'On target', fail: 'Above target', vsPrev: '{arrow} {diff} pts vs {prev}', keyMessages: 'Key messages',
            msgDown: 'NG % in {cur} = {rate}, down {diff} pts from {prev} ({prevRate})',
            msgUp: 'NG % in {cur} = {rate}, up {diff} pts from {prev} ({prevRate})',
            msgFlat: 'NG % in {cur} = {rate}, about the same as {prev} ({prevRate})',
            msgPass: 'Overall NG % {rate} meets the ≤ {t}% target',
            msgFail: 'Overall NG % {rate} is {diff} pts above the {t}% target',
            msgDefect: 'Top defect: {name} = {share} of NG · top {n} defects = {cum}',
            msgModel: 'Highest NG % model: {name} ({rate})',
            msgMachine: 'Highest NG machine: {name} ({share} of all NG)',
            unitNote: 'NG % and Yield are weight-based (kg) on period totals · piece counts are supporting figures',
            trendTitle: 'Monthly production trend', trendDown: 'NG % fell from {prevRate} ({prev}) to {rate} ({cur})',
            trendUp: 'NG % rose from {prevRate} ({prev}) to {rate} ({cur})',
            axisNote: 'Bars = pieces (left axis) · Line = weight-based NG % (right axis) · figure under each month = NG %',
            fgLegend: 'FG (pcs)', ngLegend: 'NG (pcs)', ngRateLegend: 'NG %', targetLegend: 'NG target',
            quarterly: 'Quarterly summary', quarterCol: 'Quarter', outputCol: 'Output',
            modelsTitle: 'Comparison by model', modelsMsg: 'Model {name} has the highest NG % ({rate})', modelCol: 'Model',
            vsTarget: 'vs target', trendCol: 'Latest month',
            paretoTitle: 'NG defect Pareto', paretoMsg: 'Top {n} defects make up {cum} of NG — top: {name}',
            paretoSub: 'Defects sorted by pieces · line = cumulative %', cumLegend: 'Cumulative %', defect: 'Defect',
            share: '% of NG', cum: 'Cum. %', ngProduction: 'NG in production', ngSetup: 'NG at setup', setupCol: 'Setup', setupNote: 'Orange = the Setup part of the same defect ("Setup - defect"), already included in the defect total, as on the Dashboard Pareto', otherDefects: 'Other defects',
            machinesTitle: 'Machines with highest NG', machinesMsg: 'Machine {name} has the most NG ({share} of all NG)',
            machinesSub: 'Top 10 by NG pieces · weight-based NG % per machine', machine: 'Machine', ngShare: '% of all NG',
            sortingTitle: 'Monthly sorting results', sortingMsg: 'Sorted FG = {good} of sorted work · {pending} pcs waiting to sort',
            sortFg: 'FG after sorting', sortNg: 'NG after sorting', sortPending: 'Waiting to sort',
            sortingCapacity: 'Avg. capacity (all sorters)', sortingCapacityUnit: 'pcs/active sorting day',
            sortingScope: 'Grouped by Sorting record date; shift filters do not apply',
            jobsTitle: 'Job Order status', jobsMsg: '{open} of {total} job orders have not reached target', jobsAllDone: 'All {total} job orders reached target',
            jobsSub: 'Open job orders, least progress first · cumulative totals of each job (not only the selected period)',
            job: 'Job Order', product: 'Model', jobTarget: 'Target', accounted: 'Accounted', progress: 'Progress', status: 'Status',
            issuesTitle: 'Issues to follow up', issuesSub: 'Issues pulled from the data — fill in action, owner and due date before presenting',
            issueCol: 'Issue', actionCol: 'Action', ownerCol: 'Owner', dueCol: 'Due',
            issueDefect: 'Defect {name} — {share} of NG ({pcs} pcs)', issueMachine: 'Machine {name} — NG {pcs} pcs ({rate})',
            issueModel: 'Model {name} — NG % {rate} above {t}% target',
            appendix: 'Appendix: definitions & data scope', definition: 'Definition',
            formula: 'NG % = NG kg ÷ (FG kg + NG kg) × 100', yieldFormula: 'Yield % = FG kg ÷ (FG kg + NG kg) × 100',
            periodMethod: 'Percentages use period totals; daily percentages are not averaged',
            dayBoundary: 'Production day runs from 08:00 to 07:59 the following day',
            missingWeight: 'When weight data is unavailable, the rate is N/A and is not replaced with a piece-based rate',
            targetDef: 'NG target used in this deck = ≤ {t}% (set when the file is created)',
            modelDetail: 'Model detail: {name}', topDefects: 'Top defects'
        },
        zh: {
            report: '生产与质量报告', executive: '管理层版', customer: '客户版',
            period: '数据范围', filters: '筛选条件', generated: '报告生成时间',
            filterShift: '班次', filterType: '班次类型', all: '全部', stale: '筛选条件已更改，本报告仍使用最近一次查询结果',
            pieces: '件', kg: 'kg', pts: '个百分点', noData: '所选期间此主题无数据',
            noWeight: '重量数据不足，无法计算 NG %', pageSource: 'CWM Production System',
            customerNote: '客户版不包含机台名称、工单、内部问题或成本数据',
            executiveNote: '数据依据仪表板最近一次查询',
            thanks: '谢谢', thanksSub: '所有数据均来自 CWM Production System，与仪表板一致',
            summaryTitle: '管理层摘要', totalOutput: '总产量 (FG + NG)', ngRate: 'NG % (按重量)',
            yieldRate: '良率 % (按重量)', ngPcs: 'NG (件)', latest: '最近月份', targetIs: '目标 ≤ {t}%',
            pass: '达标', fail: '超出目标', vsPrev: '{arrow} {diff} 个百分点 (对比 {prev})', keyMessages: '重点结论',
            msgDown: '{cur} NG % = {rate}，较 {prev} ({prevRate}) 下降 {diff} 个百分点',
            msgUp: '{cur} NG % = {rate}，较 {prev} ({prevRate}) 上升 {diff} 个百分点',
            msgFlat: '{cur} NG % = {rate}，与 {prev} ({prevRate}) 基本持平',
            msgPass: '整体 NG % {rate}，达到 ≤ {t}% 目标',
            msgFail: '整体 NG % {rate}，高于 {t}% 目标 {diff} 个百分点',
            msgDefect: '主要不良：{name} 占 NG 的 {share} · 前 {n} 项合计 {cum}',
            msgModel: 'NG % 最高型号：{name} ({rate})',
            msgMachine: 'NG 最多机台：{name} (占全部 NG 的 {share})',
            unitNote: 'NG % 与良率按整个期间合计重量 (kg) 计算 · 件数为辅助数据',
            trendTitle: '月度生产趋势', trendDown: 'NG % 从 {prevRate} ({prev}) 降至 {rate} ({cur})',
            trendUp: 'NG % 从 {prevRate} ({prev}) 升至 {rate} ({cur})',
            axisNote: '柱 = 件数 (左轴) · 线 = 按重量 NG % (右轴) · 月份下方数字 = NG %',
            fgLegend: 'FG (件)', ngLegend: 'NG (件)', ngRateLegend: 'NG %', targetLegend: 'NG 目标',
            quarterly: '季度汇总', quarterCol: '季度', outputCol: '产量',
            modelsTitle: '按型号对比', modelsMsg: '型号 {name} 的 NG % 最高 ({rate})', modelCol: '型号',
            vsTarget: '对比目标', trendCol: '最近月份',
            paretoTitle: 'NG 不良柏拉图', paretoMsg: '前 {n} 项不良占 NG 的 {cum} — 主要：{name}',
            paretoSub: '按件数从多到少排序 · 线 = 累计 %', cumLegend: '累计 %', defect: '不良',
            share: '占 NG %', cum: '累计 %', ngProduction: '生产中 NG', ngSetup: '调机 NG', setupCol: '调机', setupNote: '橙色 = 同一不良在调机 (Setup) 时产生的部分 ("Setup - 不良")，已计入该不良合计，与仪表板柏拉图一致', otherDefects: '其他不良',
            machinesTitle: 'NG 较高的机台', machinesMsg: '机台 {name} 的 NG 最多 (占全部 NG 的 {share})',
            machinesSub: '按 NG 件数前 10 名 · 各机台按重量 NG %', machine: '机台', ngShare: '占全部 NG %',
            sortingTitle: '月度分选结果 (Sorting)', sortingMsg: '已分选中良品占 {good} · 待分选 {pending} 件',
            sortFg: '分选后 FG', sortNg: '分选后 NG', sortPending: '待分选',
            sortingCapacity: '分选人员平均产能合计', sortingCapacityUnit: '件/有分选结果的天',
            sortingScope: '按分选记录日期分组，不使用班次筛选',
            jobsTitle: '工单状态', jobsMsg: '{total} 张工单中有 {open} 张未达目标', jobsAllDone: '全部 {total} 张工单已达目标',
            jobsSub: '显示未完成工单，进度最低在前 · 为工单累计数量 (不仅限所选期间)',
            job: '工单', product: '型号', jobTarget: '目标', accounted: '累计', progress: '进度', status: '状态',
            issuesTitle: '需跟进事项', issuesSub: '系统根据数据提取的事项 — 演示前请填写对策、负责人及完成日期',
            issueCol: '事项', actionCol: '对策', ownerCol: '负责人', dueCol: '完成日期',
            issueDefect: '不良 {name} — 占 NG 的 {share} ({pcs} 件)', issueMachine: '机台 {name} — NG {pcs} 件 ({rate})',
            issueModel: '型号 {name} — NG % {rate} 超出 {t}% 目标',
            appendix: '附录：定义与数据范围', definition: '定义',
            formula: 'NG % = NG kg ÷ (FG kg + NG kg) × 100', yieldFormula: '良率 % = FG kg ÷ (FG kg + NG kg) × 100',
            periodMethod: '百分比根据期间合计计算，而非每日百分比的平均',
            dayBoundary: '生产日为 08:00 至次日 07:59',
            missingWeight: '若无重量数据，系统显示 N/A，不以件数比率代替',
            targetDef: '本报告使用的 NG 目标 = ≤ {t}% (生成文件时设置)',
            modelDetail: '型号详情：{name}', topDefects: '主要不良'
        }
    };

    // เติมค่าในข้อความ: fmt('เป้า ≤ {t}%', { t: 0.5 })
    function fmt(template, values) {
        return String(template).replace(/\{(\w+)\}/g, (m, k) => (values && values[k] !== undefined ? values[k] : m));
    }

    let pptxLoadPromise = null;

    function number(value) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    }

    function formatNumber(value, language, digits) {
        return number(value).toLocaleString(language === 'th' ? 'th-TH' : 'en-US', {
            minimumFractionDigits: digits || 0,
            maximumFractionDigits: digits || 0
        });
    }

    function formatAxisQuantity(value, language) {
        const amount = number(value);
        if (amount >= 1000000) return `${formatNumber(amount / 1000000, language, amount >= 10000000 ? 0 : 1)}M`;
        if (amount >= 1000) return `${formatNumber(amount / 1000, language, amount >= 100000 ? 0 : 1)}k`;
        return formatNumber(amount, language);
    }

    function formatPercent(value, language) {
        return value === null || value === undefined ? 'N/A' : `${formatNumber(value, language, 2)}%`;
    }

    function getData() {
        return (typeof currentDashboardData !== 'undefined' && currentDashboardData) ? currentDashboardData : null;
    }

    function getMeta(data) {
        const meta = data.queryMeta || {};
        const startInput = document.getElementById('startDate');
        const endInput = document.getElementById('endDate');
        return Object.assign({}, meta, {
            start: meta.start || (startInput ? startInput.value : ''),
            end: meta.end || (endInput ? endInput.value : ''),
            shiftLabel: meta.shiftLabel || meta.shift || '',
            shiftTypeLabel: meta.shiftTypeLabel || meta.shiftType || ''
        });
    }

    function getPeriodLabel(meta) {
        if (meta.allTime && (meta.dataStart || meta.dataEnd)) {
            return `${meta.dataStart || '—'} – ${meta.dataEnd || '—'}`;
        }
        const start = meta.dataStart || meta.start || '—';
        const end = meta.dataEnd || meta.end || start;
        return start === end ? start : `${start} – ${end}`;
    }

    function getFiltersLabel(meta, labels) {
        const shift = !meta.shift || meta.shift === 'All' ? labels.all : (meta.shiftLabel || meta.shift);
        const type = !meta.shiftType || meta.shiftType === 'All' ? labels.all : (meta.shiftTypeLabel || meta.shiftType);
        return `${labels.filterShift}: ${shift} · ${labels.filterType}: ${type}`;
    }

    function getNgPcs(data) {
        return data.totalNgPcs !== undefined ? number(data.totalNgPcs) : number(data.totalNg);
    }

    function getWeightedRates(data) {
        const hasFgKg = data.totalFgKg !== undefined && data.totalFgKg !== null && Number.isFinite(Number(data.totalFgKg));
        const hasNgKg = data.totalNgKg !== undefined && data.totalNgKg !== null && Number.isFinite(Number(data.totalNgKg));
        const fgKg = hasFgKg ? number(data.totalFgKg) : 0;
        const ngKg = hasNgKg ? number(data.totalNgKg) : 0;
        const totalKg = fgKg + ngKg;
        const hasCompleteWeightData = hasFgKg && hasNgKg && totalKg > 0;
        return {
            fgKg: fgKg,
            ngKg: ngKg,
            ngRate: hasCompleteWeightData ? (ngKg / totalKg) * 100 : null,
            yieldRate: hasCompleteWeightData ? (fgKg / totalKg) * 100 : null
        };
    }

    function isSectionSelected(name) {
        const input = document.querySelector(`[data-pptx-section="${name}"]`);
        return !!(input && input.checked && !input.disabled);
    }

    function getModelNames(data, section) {
        const names = new Set();
        const add = value => {
            const model = String(value || '').trim();
            if (model) names.add(model);
        };
        if (!section || section === 'production' || section === 'summary' || section === 'quality' || section === 'machines') {
            Object.keys(data.productData || {}).forEach(add);
            (data.dailyTrend || []).forEach(row => Object.keys(row && row.byModel || {}).forEach(add));
        }
        if (!section || section === 'sorting') {
            (data.sortingTrend || []).forEach(row => Object.keys(row && row.byModel || {}).forEach(add));
            (data.dailyTrend || []).forEach(row => {
                Object.keys(row && row.sortByModel || {}).forEach(add);
                Object.keys(row && row.pendingSortByModel || {}).forEach(add);
            });
        }
        if (!section || section === 'jobOrders') {
            (data.jobOrders || []).forEach(job => {
                if (job && job.status !== 'Cancelled') add(job.product);
            });
        }
        return [...names].sort((a, b) => a.localeCompare(b));
    }

    // โครงใหม่: เล่าเป็นเรื่องเดียว ~8-10 สไลด์ ไม่ว่าจะมีกี่รุ่น (รายรุ่นละเอียดอยู่ในภาคผนวกแบบเลือกได้)
    function getSelectedSlideCount() {
        const data = getData() || {};
        const audience = document.getElementById('pptx-audience');
        const internal = !(audience && audience.value === 'customer');
        const models = getModelNames(data, 'summary').length;
        let count = 3; // ปก + สรุปผู้บริหาร + ปิด
        if (isSectionSelected('production')) count += 1;
        if (isSectionSelected('models') && models >= 2) count += 1;
        if (isSectionSelected('quality')) count += 1;
        if (internal && isSectionSelected('machines')) count += 1;
        if (isSectionSelected('sorting')) count += 1;
        if (internal && isSectionSelected('jobOrders')) count += 1;
        if (internal && isSectionSelected('issues')) count += 1;
        if (isSectionSelected('appendix')) count += 1;
        if (isSectionSelected('modelDetail')) count += models;
        return count;
    }

    const DEFAULT_NG_TARGET = 0.5; // เป้า NG % เริ่มต้นทุกครั้งที่เปิดหน้าต่าง (แก้ได้เฉพาะไฟล์นั้น)
    function getNgTarget() {
        const input = document.getElementById('pptx-ng-target');
        const value = parseFloat(input ? input.value : '');
        return Number.isFinite(value) && value >= 0 ? value : DEFAULT_NG_TARGET;
    }

    function updateSlideCount() {
        const count = document.getElementById('pptx-slide-count');
        if (count) count.textContent = `${count.dataset.label || 'จำนวนสไลด์'}: ${getSelectedSlideCount()}`;
    }

    function updateAudienceNote() {
        const audience = document.getElementById('pptx-audience');
        const language = document.getElementById('pptx-language');
        const note = document.getElementById('pptx-audience-note');
        if (!audience || !language || !note) return;
        const labels = TEXT[language.value] || TEXT.th;
        note.textContent = audience.value === 'customer' ? labels.customerNote : labels.executiveNote;
    }

    window.applyPptxPreset = function () {
        const modal = document.getElementById('modal-pptx-export');
        const audience = document.getElementById('pptx-audience');
        if (!modal || !audience) return;

        const previous = modal.dataset.lastAudience || 'executive';
        const isCustomer = audience.value === 'customer';
        modal.querySelectorAll('[data-pptx-internal-option] input[data-pptx-section]').forEach(input => {
            if (isCustomer) {
                if (previous !== 'customer') input.dataset.executiveWasChecked = input.checked ? '1' : '0';
                input.checked = false;
                input.disabled = true;
                input.closest('[data-pptx-internal-option]').classList.add('opacity-50', 'cursor-not-allowed');
            } else {
                if (previous === 'customer') input.checked = input.dataset.executiveWasChecked !== '0';
                input.disabled = false;
                input.closest('[data-pptx-internal-option]').classList.remove('opacity-50', 'cursor-not-allowed');
            }
        });
        modal.dataset.lastAudience = audience.value;
        updateAudienceNote();
        updateSlideCount();
    };

    window.openPptxExportModal = function () {
        const data = getData();
        if (!data) {
            alert('กรุณาค้นหาข้อมูลบน Dashboard ก่อนสร้าง PowerPoint');
            return;
        }

        const modal = document.getElementById('modal-pptx-export');
        const audience = document.getElementById('pptx-audience');
        const language = document.getElementById('pptx-language');
        const meta = getMeta(data);
        const period = getPeriodLabel(meta);
        const range = document.getElementById('pptx-data-range');
        const staleNotice = document.getElementById('pptx-stale-notice');

        audience.value = 'executive';
        // ภาษาในสไลด์เริ่มตามภาษาหน้าเว็บ
        const pageLang = window.i18n && window.i18n.lang;
        language.value = TEXT[pageLang] ? pageLang : 'th';
        modal.dataset.lastAudience = 'executive';
        modal.querySelectorAll('[data-pptx-section]').forEach(input => {
            input.checked = input.dataset.default !== '0';
            input.disabled = false;
        });
        const targetInput = document.getElementById('pptx-ng-target');
        if (targetInput) targetInput.value = String(DEFAULT_NG_TARGET);
        modal.querySelectorAll('[data-pptx-internal-option]').forEach(option => {
            option.classList.remove('opacity-50', 'cursor-not-allowed');
        });

        const labels = TEXT[language.value] || TEXT.th;
        range.textContent = `${labels.period}: ${period} · ${getFiltersLabel(meta, labels)}`;
        const isStale = typeof window.isFilterStale === 'function' && window.isFilterStale();
        staleNotice.textContent = labels.stale;
        staleNotice.classList.toggle('hidden', !isStale);
        const count = document.getElementById('pptx-slide-count');
        count.dataset.label = { th: 'จำนวนสไลด์โดยประมาณ', en: 'Estimated slides', zh: '预计幻灯片数量' }[language.value];
        updateAudienceNote();
        updateSlideCount();

        modal.querySelectorAll('[data-pptx-section]').forEach(input => {
            input.onchange = updateSlideCount;
        });
        language.onchange = function () {
            const currentLabels = TEXT[language.value] || TEXT.th;
            count.dataset.label = { th: 'จำนวนสไลด์โดยประมาณ', en: 'Estimated slides', zh: '预计幻灯片数量' }[language.value];
            range.textContent = `${currentLabels.period}: ${period} · ${getFiltersLabel(meta, currentLabels)}`;
            staleNotice.textContent = currentLabels.stale;
            updateAudienceNote();
            updateSlideCount();
        };

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    };

    // เปลี่ยนภาษาหน้าเว็บ → ภาษาในสไลด์เปลี่ยนตาม (ยังเลือกภาษาอื่นเองในหน้าต่างได้)
    document.addEventListener('cwm:langchange', function (e) {
        const language = document.getElementById('pptx-language');
        const next = e.detail && e.detail.lang;
        if (!language || !TEXT[next] || language.value === next) return;
        language.value = next;
        if (typeof language.onchange === 'function') language.onchange();
    });

    window.closePptxExportModal = function () {
        const modal = document.getElementById('modal-pptx-export');
        if (!modal) return;
        modal.classList.add('hidden');
        modal.classList.remove('flex');
    };

    function loadPptxGenJs() {
        if (typeof window.PptxGenJS === 'function') return Promise.resolve(window.PptxGenJS);
        if (pptxLoadPromise) return pptxLoadPromise;

        pptxLoadPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            // Keep export independent of third-party CDN access on the user's network.
            script.src = 'js/vendor/pptxgen.bundle.js?v=3.12.0';
            script.onload = function () {
                if (typeof window.PptxGenJS === 'function') resolve(window.PptxGenJS);
                else {
                    pptxLoadPromise = null;
                    reject(new Error('PowerPoint library loaded without its browser API'));
                }
            };
            script.onerror = function () {
                pptxLoadPromise = null;
                reject(new Error('Unable to load the PowerPoint generation library'));
            };
            document.head.appendChild(script);
        });
        return pptxLoadPromise;
    }


    // ==========================================
    // เทมเพลตสไลด์ (แบบเดียวกับระบบ H1 Lug&Screw)
    // แถบน้ำเงินบนสุด · หัวข้อ/คำอธิบาย · ท้ายหน้า + เลขหน้า · ปก/ปิดพื้นเข้ม
    // กราฟเป็นกราฟจริงของ PowerPoint (แก้ข้อมูล/สีต่อได้) · ตารางหัวเข้ม แถวสลับสี
    // ==========================================
    let FONT = 'Tahoma'; // ภาษาจีนใช้ Microsoft YaHei (ตั้งตอนสร้างไฟล์)
    const MASTER = 'CWM_BODY';

    function addText(slide, text, options) {
        slide.addText(String(text === undefined || text === null ? '' : text), Object.assign({
            fontFace: FONT, color: COLORS.ink, margin: 0, valign: 'mid'
        }, options || {}));
    }

    function defineMaster(pptx, footer) {
        pptx.defineSlideMaster({
            title: MASTER,
            background: { color: COLORS.white },
            objects: [
                { rect: { x: 0, y: 0, w: PAGE.width, h: 0.12, fill: { color: COLORS.primary } } },
                { text: { text: footer, options: { x: 0.5, y: 7.05, w: 10, h: 0.3, fontFace: FONT, fontSize: 9, color: COLORS.faint } } }
            ],
            slideNumber: { x: 12.2, y: 7.05, w: 0.7, h: 0.3, fontFace: FONT, fontSize: 9, color: COLORS.faint, align: 'right' }
        });
    }

    function bodySlide(deck, title, subtitle) {
        const slide = deck.pptx.addSlide({ masterName: MASTER });
        deck.page += 1;
        addText(slide, title, { x: 0.5, y: 0.3, w: 12.3, h: 0.6, fontSize: 24, bold: true, fit: 'shrink' });
        if (subtitle) addText(slide, subtitle, { x: 0.5, y: 0.88, w: 12.3, h: 0.4, fontSize: 13, color: COLORS.muted, fit: 'shrink' });
        return slide;
    }

    function emptyNote(slide, text, y) {
        addText(slide, text, { x: 0.5, y: y || 3.2, w: 12.3, h: 0.6, fontSize: 16, color: COLORS.muted, align: 'center' });
    }

    function footNote(slide, text) {
        addText(slide, text, { x: 0.5, y: 6.62, w: 12.3, h: 0.32, fontSize: 9, italic: true, color: COLORS.muted, fit: 'shrink' });
    }

    // การ์ด KPI: เลขใหญ่ (สีตามความหมาย) + ป้าย + คำอธิบายบรรทัดเล็ก
    function addCards(slide, pptx, cards, y, perRow) {
        perRow = perRow || 4;
        const gap = 0.2, w = (12.3 - gap * (perRow - 1)) / perRow, h = 1.35;
        cards.forEach((card, i) => {
            const x = 0.5 + (i % perRow) * (w + gap);
            const yy = y + Math.floor(i / perRow) * (h + gap);
            slide.addShape(pptx.ShapeType.roundRect, { x: x, y: yy, w: w, h: h, fill: { color: COLORS.soft }, line: { color: COLORS.line }, rectRadius: 0.08 });
            addText(slide, card.value, { x: x + 0.15, y: yy + 0.12, w: w - 0.3, h: 0.65, fontSize: String(card.value).length > 12 ? 20 : 28, bold: true, color: card.color || COLORS.ink, fit: 'shrink' });
            addText(slide, card.label, { x: x + 0.15, y: yy + 0.78, w: w - 0.3, h: 0.3, fontSize: 12, color: COLORS.muted, fit: 'shrink' });
            if (card.sub) addText(slide, card.sub, { x: x + 0.15, y: yy + 1.04, w: w - 0.3, h: 0.25, fontSize: 10, color: card.subColor || COLORS.muted, bold: !!card.subColor, fit: 'shrink' });
        });
        return y + Math.ceil(cards.length / perRow) * (h + gap);
    }

    // ตาราง: หัวเข้ม ตัวขาว · แถวสลับสี · คอลัมน์ตัวเลขชิดขวา
    function addTable(slide, table, x, y, w, opt) {
        opt = opt || {};
        if (table.caption) {
            addText(slide, table.caption, { x: x, y: y, w: w, h: 0.35, fontSize: 13, bold: true });
            y += 0.4;
        }
        if (!table.rows.length) {
            addText(slide, table.empty || '-', { x: x, y: y, w: w, h: 0.4, fontSize: 12, color: COLORS.muted });
            return;
        }
        const rows = [table.headers.map((h, i) => ({
            text: h, options: { bold: true, color: COLORS.white, fill: { color: COLORS.head }, align: table.numeric[i] ? 'right' : 'left' }
        }))];
        table.rows.forEach((row, ri) => {
            rows.push(row.map((v, i) => ({
                text: String(v), options: Object.assign({ align: table.numeric[i] ? 'right' : 'left', fill: { color: ri % 2 ? COLORS.soft : COLORS.white } }, (table.cellOpts && table.cellOpts(ri, i)) || {})
            })));
        });
        slide.addTable(rows, {
            x: x, y: y, w: w, colW: opt.colW, fontFace: FONT, fontSize: opt.fontSize || 11, color: COLORS.ink,
            border: { type: 'solid', pt: 0.5, color: COLORS.line }, rowH: opt.rowH || 0.32, valign: 'middle', autoPage: false
        });
    }

    function barChart(slide, pptx, chart, box, opt) {
        opt = opt || {};
        // แท่งซ้อน (stacked) ห้ามใช้ป้ายตัวเลข outEnd — PowerPoint จะแจ้งว่าไฟล์เสียและต้อง Repair
        const stacked = /stacked/i.test((opt.extra && opt.extra.barGrouping) || '');
        slide.addChart(pptx.charts.BAR, chart.series.map(s => ({ name: s.name, labels: chart.labels, values: s.values })), Object.assign({
            x: box.x, y: box.y, w: box.w, h: box.h,
            barDir: opt.horizontal ? 'bar' : 'col',
            chartColors: opt.colors || [COLORS.primary],
            catAxisLabelFontFace: FONT, catAxisLabelFontSize: chart.labels.length > 20 ? 8 : 10,
            valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valAxisLabelFormatCode: '#,##0',
            valGridLine: { color: 'EEEEEE', size: 0.5 },
            showLegend: chart.series.length > 1, legendPos: 't', legendFontFace: FONT, legendFontSize: 10,
            showValue: !!opt.showValue, dataLabelFormatCode: '#,##0', dataLabelFontFace: FONT, dataLabelFontSize: 9, dataLabelPosition: stacked ? 'ctr' : 'outEnd'
        }, opt.extra || {}));
    }

    function addCover(deck) {
        const slide = deck.pptx.addSlide();
        deck.page += 1;
        slide.background = { color: COLORS.ink };
        slide.addShape(deck.pptx.ShapeType.rect, { x: 0, y: 0, w: 0.25, h: PAGE.height, fill: { color: COLORS.primary }, line: { color: COLORS.primary } });
        addText(slide, `${deck.labels.report} · ${deck.audience === 'customer' ? deck.labels.customer : deck.labels.executive}`, {
            x: 0.9, y: 2.2, w: 11.5, h: 1.2, fontSize: 36, bold: true, color: COLORS.white, fit: 'shrink'
        });
        addText(slide, [
            `${deck.labels.period}: ${deck.period}`,
            `${deck.labels.filters}: ${deck.filters}`,
            `${deck.labels.generated}: ${deck.generatedAt}`
        ].join('\n'), { x: 0.9, y: 3.6, w: 11.5, h: 1.6, fontSize: 16, color: 'CBD5E1', valign: 'top', paraSpaceAfter: 6 });
        addText(slide, 'CWM Production System', { x: 0.9, y: 6.6, w: 11.5, h: 0.4, fontSize: 12, color: '94A3B8' });
    }

    function addClosing(deck) {
        const slide = deck.pptx.addSlide();
        deck.page += 1;
        slide.background = { color: COLORS.ink };
        addText(slide, deck.labels.thanks, { x: 0.5, y: 2.6, w: 12.3, h: 1, fontSize: 40, bold: true, color: COLORS.white, align: 'center' });
        addText(slide, deck.labels.thanksSub, { x: 0.5, y: 3.7, w: 12.3, h: 0.6, fontSize: 14, color: 'CBD5E1', align: 'center' });
    }

    // ---------- วิเคราะห์ข้อมูลครั้งเดียว ใช้ทั้ง deck (ข้อความสรุป + ทุกสไลด์อิงตัวเลขชุดเดียวกัน) ----------
    function sumBy(rows, key) { return rows.reduce((a, r) => a + number(r[key]), 0); }

    function compareMonths(rows) {
        const rated = rows.filter(b => b.ngRate !== null && b.ngRate !== undefined);
        const cur = rated[rated.length - 1] || null;
        const prev = rated.length > 1 ? rated[rated.length - 2] : null;
        const diff = cur && prev ? cur.ngRate - prev.ngRate : null;
        return { cur, prev, diff, dir: diff === null ? null : diff < -0.005 ? 'down' : diff > 0.005 ? 'up' : 'flat' };
    }

    function getMachineRows(data) {
        return Object.entries(data.machineData || {}).map(([name, item]) => {
            let fgKg = 0, ngKg = 0, complete = true;
            Object.entries(item.byModel || {}).forEach(([product, v]) => {
                if (typeof window.getWppStrict === 'function' && window.getWppStrict(product) !== null) {
                    fgKg += window.getKgFromPcs(product, number(v.fg));
                    ngKg += number(v.ngKg);
                } else if (number(v.fg) + number(v.ngPcs) > 0) complete = false;
            });
            const ngPcs = item.ngTotalPcs !== undefined ? number(item.ngTotalPcs) : number(item.ngTotal);
            return { name, ngPcs, ngRate: complete && fgKg + ngKg > 0 ? ngKg / (fgKg + ngKg) * 100 : null };
        }).filter(r => r.ngPcs > 0).sort((a, b) => b.ngPcs - a.ngPcs);
    }

    // ชื่ออาการ (ข้อมูลจากชีต) ตามภาษาของสไลด์: พจนานุกรมหน้าเว็บก่อน ไม่มีก็ใช้ภาษาอังกฤษในวงเล็บ
    //   short = ตัดวงเล็บท้ายออก ใช้ในหัวข้อ/แกนกราฟ
    // ค้นพจนานุกรมแบบไม่สนช่องว่าง/ตัวพิมพ์ (ชื่อในชีตพิมพ์เว้นวรรคไม่เหมือนกันทุกครั้ง)
    let dictIndex = null;
    function lookupDict(name) {
        const dict = window.I18N_DICT || {};
        if (dict[name]) return dict[name];
        const key = s => String(s).toLowerCase().replace(/\s+/g, '');
        if (!dictIndex) { dictIndex = new Map(); Object.keys(dict).forEach(k => dictIndex.set(key(k), dict[k])); }
        return dictIndex.get(key(name)) || null;
    }

    function defectName(deck, raw, short) {
        let name = String(raw || '').replace(/\s+/g, ' ').trim();
        if (deck.language !== 'th') {
            // อังกฤษ: ใช้คำอังกฤษในวงเล็บที่ทีมตั้งไว้ในชีตก่อน · จีน: ใช้พจนานุกรมก่อน
            const own = name.match(/\(([^()]*[A-Za-z][^()]*)\)\s*$/);
            const d = lookupDict(name);
            if (deck.language === 'en' && own) name = own[1].trim().replace(/^./, c => c.toUpperCase());
            else if (d) name = d[deck.language === 'en' ? 0 : 1];
            else if (own) name = own[1].trim();
            // ชื่อที่ไม่มีในพจนานุกรมและไม่มีภาษาอังกฤษกำกับ (เช่น อาการใหม่ในชีต) → แปลทีละวลีแบบเดียวกับหน้าเว็บ
            else if (window.i18n && typeof window.i18n.tIn === 'function') name = window.i18n.tIn(name, deck.language);
            if (deck.language === 'en') name = name.replace(/^[a-z]/, c => c.toUpperCase());
        }
        if (short) {
            const cut = name.replace(/\s*\([^()]*\)\s*$/, '').trim();
            if (cut) name = cut;
        }
        return name;
    }

    // รวมอาการ "Setup - X" เข้ากับอาการ X แบบเดียวกับกราฟ Pareto บน Dashboard (separateSetupData)
    //   value = รวม (ผลิต + Setup) · setup = ส่วนที่เสียตอน Setup
    function mergeDefects(deck, map) {
        const sep = typeof window.separateSetupData === 'function' ? window.separateSetupData(map) : null;
        const rows = sep
            ? sep.labels.map((label, i) => ({ raw: label, value: number(sep.total[i]), setup: number(sep.setup[i]) }))
            : Object.entries(map || {}).map(([label, v]) => ({ raw: label, value: number(v), setup: 0 }));
        return rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value)
            .map(r => Object.assign(r, { label: defectName(deck, r.raw), short: defectName(deck, r.raw, true) }));
    }

    function analyze(deck, data) {
        const lang = deck.language;
        const rates = getWeightedRates(data);
        const fg = number(data.totalFg), ng = getNgPcs(data);
        const months = getTrendBuckets(data, 'month', lang).filter(b => b.fg + b.ng > 0);
        const vals = data.ngValuesPcs || data.ngValues || [];
        const ngMap = {};
        (data.ngLabels || []).forEach((name, i) => { ngMap[name] = (ngMap[name] || 0) + number(vals[i]); });
        const defects = mergeDefects(deck, ngMap);
        const defectTotal = sumBy(defects, 'value');
        const models = getModelNames(data, 'summary').map(name => {
            const pd = getModelProductionData(data, name);
            return Object.assign({ name, fg: pd.totalFg, ng: pd.totalNgPcs, ngRate: getWeightedRates(pd).ngRate },
                compareMonths(getTrendBuckets(data, 'month', lang, name).filter(b => b.fg + b.ng > 0)));
        }).filter(m => m.fg + m.ng > 0);
        const machines = getMachineRows(data);
        return { rates, fg, ng, months, trend: compareMonths(months), defects, defectTotal, models, machines,
                 machineNgTotal: sumBy(machines, 'ngPcs') };
    }

    const pct = (deck, v) => formatPercent(v, deck.language);
    const pts = (deck, v) => formatNumber(Math.abs(v), deck.language, 2);
    const isOver = (deck, rate) => rate !== null && rate !== undefined && rate > deck.target + 1e-9;
    const rateColor = (deck, rate) => rate === null || rate === undefined ? COLORS.muted : isOver(deck, rate) ? COLORS.bad : COLORS.good;
    const dirColor = dir => dir === 'down' ? COLORS.good : dir === 'up' ? COLORS.bad : COLORS.muted;
    const dirArrow = dir => dir === 'down' ? '▼' : dir === 'up' ? '▲' : '≈';

    // ข้อความสรุปอัตโนมัติ (สูงสุด 5 ข้อ) — tone: good / bad / info
    function buildMessages(deck, f) {
        const L = deck.labels, out = [];
        const t = f.trend;
        if (t.cur && t.prev) {
            const key = t.dir === 'down' ? 'msgDown' : t.dir === 'up' ? 'msgUp' : 'msgFlat';
            out.push({ tone: t.dir === 'down' ? 'good' : t.dir === 'up' ? 'bad' : 'info',
                text: fmt(L[key], { cur: t.cur.label, rate: pct(deck, t.cur.ngRate), diff: pts(deck, t.diff), prev: t.prev.label, prevRate: pct(deck, t.prev.ngRate) }) });
        }
        if (f.rates.ngRate !== null) {
            const over = isOver(deck, f.rates.ngRate);
            out.push({ tone: over ? 'bad' : 'good', text: fmt(L[over ? 'msgFail' : 'msgPass'], {
                rate: pct(deck, f.rates.ngRate), t: deck.target, diff: pts(deck, f.rates.ngRate - deck.target) }) });
        }
        if (f.defects.length) {
            const n = Math.min(3, f.defects.length);
            out.push({ tone: 'info', text: fmt(L.msgDefect, {
                name: f.defects[0].short, share: pct(deck, f.defects[0].value / f.defectTotal * 100), n: n,
                cum: pct(deck, sumBy(f.defects.slice(0, n), 'value') / f.defectTotal * 100) }) });
        }
        const rated = f.models.filter(m => m.ngRate !== null);
        if (rated.length >= 2) {
            const worst = rated.slice().sort((a, b) => b.ngRate - a.ngRate)[0];
            out.push({ tone: isOver(deck, worst.ngRate) ? 'bad' : 'info', text: fmt(L.msgModel, { name: worst.name, rate: pct(deck, worst.ngRate) }) });
        }
        if (deck.internal && f.machines.length) {
            const m = f.machines[0];
            out.push({ tone: 'info', text: fmt(L.msgMachine, { name: m.name, share: pct(deck, m.ngPcs / f.machineNgTotal * 100) }) });
        }
        return out.slice(0, 5);
    }

    // ---------- สไลด์ ----------
    function addSummarySlide(deck, data, f) {
        const L = deck.labels;
        const slide = bodySlide(deck, L.summaryTitle, `${L.period}: ${deck.period} · ${deck.filters}`);
        const over = isOver(deck, f.rates.ngRate);
        const cards = [
            { label: L.totalOutput, value: `${formatNumber(f.fg + f.ng, deck.language)} ${L.pieces}`, color: COLORS.primary,
              sub: `FG ${formatNumber(f.fg, deck.language)} · NG ${formatNumber(f.ng, deck.language)}` },
            { label: L.ngRate, value: pct(deck, f.rates.ngRate), color: rateColor(deck, f.rates.ngRate),
              sub: `${fmt(L.targetIs, { t: deck.target })} · ${f.rates.ngRate === null ? 'N/A' : over ? L.fail : L.pass}` },
            { label: L.yieldRate, value: pct(deck, f.rates.yieldRate), color: COLORS.good }
        ];
        const t = f.trend;
        if (t.cur) {
            cards.push({ label: `${L.latest} (${t.cur.label})`, value: pct(deck, t.cur.ngRate), color: rateColor(deck, t.cur.ngRate),
                sub: t.prev ? fmt(L.vsPrev, { arrow: dirArrow(t.dir), diff: pts(deck, t.diff), prev: t.prev.label }) : '', subColor: dirColor(t.dir) });
        } else {
            cards.push({ label: L.ngPcs, value: `${formatNumber(f.ng, deck.language)} ${L.pieces}`, color: COLORS.bad });
        }
        addCards(slide, deck.pptx, cards, 1.45, 4);

        const messages = buildMessages(deck, f);
        addText(slide, L.keyMessages, { x: 0.5, y: 3.15, w: 12.3, h: 0.45, fontSize: 18, bold: true });
        messages.forEach((m, i) => {
            const y = 3.72 + i * 0.56;
            const color = m.tone === 'good' ? COLORS.good : m.tone === 'bad' ? COLORS.bad : COLORS.primary;
            slide.addShape(deck.pptx.ShapeType.ellipse, { x: 0.6, y: y + 0.15, w: 0.18, h: 0.18, fill: { color: color }, line: { color: color } });
            addText(slide, m.text, { x: 0.95, y: y, w: 11.85, h: 0.48, fontSize: 16, fit: 'shrink' });
        });
        if (!messages.length) emptyNote(slide, L.noData, 4.2);
        footNote(slide, f.rates.ngRate === null ? L.noWeight : L.unitNote);
    }

    // กราฟแท่ง FG/NG (ชิ้น) + เส้น NG % และเส้นเป้า (แกนขวา) — ใต้ชื่อเดือนแสดง NG % ของเดือนนั้น
    function addTrendChart(slide, deck, buckets, box) {
        const L = deck.labels;
        const hasRate = buckets.some(b => b.ngRate !== null);
        const labels = buckets.map(b => hasRate ? `${b.label}\n${pct(deck, b.ngRate)}` : b.label);
        const charts = [{
            type: deck.pptx.charts.BAR,
            data: [
                { name: L.fgLegend, labels: labels, values: buckets.map(b => b.fg) },
                { name: L.ngLegend, labels: labels, values: buckets.map(b => b.ng) }
            ],
            options: { chartColors: [COLORS.good, COLORS.bad], barGrouping: 'stacked', barGapWidthPct: 50 }
        }];
        if (hasRate) {
            charts.push({
                type: deck.pptx.charts.LINE,
                data: [
                    { name: L.ngRateLegend, labels: labels, values: buckets.map(b => b.ngRate === null ? null : Math.round(b.ngRate * 100) / 100) },
                    { name: `${L.targetLegend} ${deck.target}%`, labels: labels, values: buckets.map(() => deck.target) }
                ],
                options: { chartColors: [COLORS.warn, COLORS.faint], lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 6,
                    secondaryValAxis: true, secondaryCatAxis: true }
            });
        }
        const axisBase = { valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10 };
        slide.addChart(charts, {
            x: box.x, y: box.y, w: box.w, h: box.h,
            catAxisLabelFontFace: FONT, catAxisLabelFontSize: buckets.length > 12 ? 8 : 10,
            valAxes: hasRate ? [
                Object.assign({ valAxisLabelFormatCode: '#,##0', valGridLine: { color: 'EEEEEE', size: 0.5 } }, axisBase),
                Object.assign({ valAxisLabelFormatCode: '0.0"%"', valAxisMinVal: 0, valGridLine: { style: 'none' } }, axisBase)
            ] : [Object.assign({ valAxisLabelFormatCode: '#,##0', valGridLine: { color: 'EEEEEE', size: 0.5 } }, axisBase)],
            catAxes: hasRate ? [{ catAxisTitle: '' }, { catAxisHidden: true }] : undefined,
            showLegend: true, legendPos: 't', legendFontFace: FONT, legendFontSize: 11
        });
        return hasRate;
    }

    function addTrendSlide(deck, data, f) {
        const L = deck.labels, t = f.trend;
        const title = t.cur && t.prev && t.dir !== 'flat'
            ? fmt(L[t.dir === 'down' ? 'trendDown' : 'trendUp'], { prevRate: pct(deck, t.prev.ngRate), prev: t.prev.label, rate: pct(deck, t.cur.ngRate), cur: t.cur.label })
            : L.trendTitle;
        const slide = bodySlide(deck, title, `${L.period}: ${deck.period} · ${L.axisNote}`);
        if (!f.months.length) { emptyNote(slide, L.noData); return; }
        const quarters = getTrendBuckets(data, 'quarter', deck.language).filter(b => b.fg + b.ng > 0).slice(-6);
        const withQuarters = quarters.length >= 2;
        const hasRate = addTrendChart(slide, deck, f.months.slice(-12), { x: 0.5, y: 1.4, w: withQuarters ? 8.5 : 12.3, h: 5.2 });
        if (withQuarters) {
            addTable(slide, {
                caption: L.quarterly,
                headers: [L.quarterCol, L.outputCol, L.ngRateLegend],
                rows: quarters.map(q => [q.label, formatAxisQuantity(q.fg + q.ng, deck.language), pct(deck, q.ngRate)]),
                numeric: [false, true, true],
                cellOpts: (ri, ci) => ci === 2 ? { bold: true, color: rateColor(deck, quarters[ri].ngRate) } : null
            }, 9.25, 1.5, 3.55, { fontSize: 12, rowH: 0.42, colW: [1.25, 1.15, 1.15] });
        }
        if (!hasRate) footNote(slide, L.noWeight);
    }

    function addModelsSlide(deck, data, f) {
        const L = deck.labels;
        const models = f.models.slice().sort((a, b) => (b.ngRate === null ? -1 : b.ngRate) - (a.ngRate === null ? -1 : a.ngRate));
        if (models.length < 2) return;
        const worst = models.find(m => m.ngRate !== null);
        const slide = bodySlide(deck, worst ? fmt(L.modelsMsg, { name: worst.name, rate: pct(deck, worst.ngRate) }) : L.modelsTitle,
            `${L.modelsTitle} · ${L.period}: ${deck.period} · ${fmt(L.targetIs, { t: deck.target })}`);
        const rated = models.filter(m => m.ngRate !== null);
        if (rated.length) {
            slide.addChart([
                { type: deck.pptx.charts.BAR, data: [{ name: L.ngRateLegend, labels: rated.map(m => m.name), values: rated.map(m => Math.round(m.ngRate * 100) / 100) }],
                  options: { chartColors: [COLORS.warn], barGapWidthPct: 60, showValue: true, dataLabelFormatCode: '0.00"%"', dataLabelFontFace: FONT, dataLabelFontSize: 11 } },
                { type: deck.pptx.charts.LINE, data: [{ name: `${L.targetLegend} ${deck.target}%`, labels: rated.map(m => m.name), values: rated.map(() => deck.target) }],
                  options: { chartColors: [COLORS.bad], lineSize: 2, lineDataSymbol: 'none' } }
            ], {
                x: 0.5, y: 1.45, w: 5.4, h: 5.1, catAxisLabelFontFace: FONT, catAxisLabelFontSize: 11,
                valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valAxisLabelFormatCode: '0.0"%"', valAxisMinVal: 0,
                valGridLine: { color: 'EEEEEE', size: 0.5 }, showLegend: true, legendPos: 't', legendFontFace: FONT, legendFontSize: 10
            });
        }
        addTable(slide, {
            headers: [L.modelCol, L.outputCol, L.ngPcs, L.ngRateLegend, L.vsTarget, L.trendCol],
            rows: models.map(m => [
                m.name, formatNumber(m.fg + m.ng, deck.language), formatNumber(m.ng, deck.language), pct(deck, m.ngRate),
                m.ngRate === null ? '—' : isOver(deck, m.ngRate) ? `✗ ${L.fail}` : `✓ ${L.pass}`,
                m.cur ? `${pct(deck, m.cur.ngRate)}${m.prev ? ` ${dirArrow(m.dir)}` : ''}` : '—'
            ]),
            numeric: [false, true, true, true, false, true],
            cellOpts: (ri, ci) => {
                const m = models[ri];
                if (ci === 3 || ci === 4) return { bold: true, color: rateColor(deck, m.ngRate) };
                if (ci === 5) return { color: dirColor(m.dir) };
                return ci === 0 ? { bold: true } : null;
            }
        }, 6.1, 1.5, 6.7, { fontSize: models.length > 8 ? 10 : 12, rowH: models.length > 8 ? 0.34 : 0.42, colW: [1.35, 1.25, 1.0, 0.95, 1.15, 1.0] });
    }

    function addParetoSlide(deck, data, f) {
        const L = deck.labels;
        const top = f.defects.slice(0, 8);
        if (f.defects.length > 8) top.push({ label: L.otherDefects, short: L.otherDefects, value: sumBy(f.defects.slice(8), 'value'), setup: sumBy(f.defects.slice(8), 'setup') });
        const hasSetup = top.some(r => r.setup > 0);
        let run = 0;
        const rows = top.map(r => { run += r.value; return Object.assign({ share: r.value / f.defectTotal * 100, cum: run / f.defectTotal * 100 }, r); });
        const n = Math.min(3, f.defects.length);
        const title = f.defects.length ? fmt(L.paretoMsg, { n: n, cum: pct(deck, sumBy(f.defects.slice(0, n), 'value') / f.defectTotal * 100), name: f.defects[0].short }) : L.paretoTitle;
        const slide = bodySlide(deck, title, `${L.paretoTitle} · ${L.period}: ${deck.period} · ${L.paretoSub}`);
        if (!rows.length) { emptyNote(slide, L.noData); return; }
        const labels = rows.map(r => r.short.length > 22 ? r.short.slice(0, 21) + '…' : r.short);
        slide.addChart([
            { type: deck.pptx.charts.BAR,
              data: hasSetup ? [
                  { name: L.ngProduction, labels: labels, values: rows.map(r => r.value - r.setup) },
                  { name: L.ngSetup, labels: labels, values: rows.map(r => r.setup) }
              ] : [{ name: L.ngPcs, labels: labels, values: rows.map(r => r.value) }],
              options: { chartColors: hasSetup ? [COLORS.bad, COLORS.setup] : [COLORS.bad], barGrouping: hasSetup ? 'stacked' : 'clustered', barGapWidthPct: 40 } },
            { type: deck.pptx.charts.LINE, data: [{ name: L.cumLegend, labels: labels, values: rows.map(r => Math.round(r.cum * 10) / 10) }],
              options: { chartColors: [COLORS.primary], lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 6, secondaryValAxis: true, secondaryCatAxis: true } }
        ], {
            x: 0.5, y: 1.45, w: 7.0, h: 5.1, catAxisLabelFontFace: FONT, catAxisLabelFontSize: 9,
            valAxes: [
                { valAxisLabelFormatCode: '#,##0', valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valGridLine: { color: 'EEEEEE', size: 0.5 } },
                { valAxisLabelFormatCode: '0"%"', valAxisMinVal: 0, valAxisMaxVal: 100, valAxisLabelFontFace: FONT, valAxisLabelFontSize: 10, valGridLine: { style: 'none' } }
            ],
            catAxes: [{ catAxisTitle: '' }, { catAxisHidden: true }],
            showLegend: true, legendPos: 't', legendFontFace: FONT, legendFontSize: 10
        });
        addTable(slide, {
            headers: hasSetup ? [L.defect, L.pieces, L.setupCol, L.share, L.cum] : [L.defect, L.pieces, L.share, L.cum],
            rows: rows.map(r => [r.label, formatNumber(r.value, deck.language)]
                .concat(hasSetup ? [r.setup > 0 ? formatNumber(r.setup, deck.language) : '—'] : [])
                .concat([pct(deck, r.share), pct(deck, r.cum)])),
            numeric: hasSetup ? [false, true, true, true, true] : [false, true, true, true],
            cellOpts: (ri, ci) => {
                if (hasSetup && ci === 2 && rows[ri].setup > 0) return { color: COLORS.setupText };
                return rows[ri].cum <= 80.0001 || ri === 0 ? (ci === 0 ? { bold: true } : null) : { color: COLORS.muted };
            }
        }, 7.65, 1.5, 5.15, { fontSize: 10, rowH: 0.38, colW: hasSetup ? [1.75, 0.95, 0.85, 0.8, 0.8] : [2.35, 1.0, 0.9, 0.9] });
        if (hasSetup) footNote(slide, L.setupNote);
    }

    function addMachineSlide(deck, data, f) {
        const L = deck.labels;
        const rows = f.machines.slice(0, 10);
        const slide = bodySlide(deck, rows.length ? fmt(L.machinesMsg, { name: rows[0].name, share: pct(deck, rows[0].ngPcs / f.machineNgTotal * 100) }) : L.machinesTitle,
            `${L.machinesTitle} · ${L.period}: ${deck.period} · ${L.machinesSub}`);
        if (!rows.length) { emptyNote(slide, L.noData); return; }
        barChart(slide, deck.pptx, { labels: rows.map(r => r.name), series: [{ name: L.ngPcs, values: rows.map(r => r.ngPcs) }] },
            { x: 0.5, y: 1.45, w: 6.6, h: 5.1 }, { horizontal: true, showValue: true, colors: [COLORS.bad], extra: { catAxisOrientation: 'maxMin', catAxisLabelFontSize: 11 } });
        addTable(slide, {
            headers: [L.machine, L.ngPcs, L.ngRateLegend, L.ngShare],
            rows: rows.map(r => [r.name, formatNumber(r.ngPcs, deck.language), pct(deck, r.ngRate), pct(deck, r.ngPcs / f.machineNgTotal * 100)]),
            numeric: [false, true, true, true],
            cellOpts: (ri, ci) => ci === 2 ? { bold: true, color: rateColor(deck, rows[ri].ngRate) } : null
        }, 7.3, 1.5, 5.5, { fontSize: 11, rowH: 0.4, colW: [1.5, 1.3, 1.2, 1.5] });
    }

    function addSortingSlide(deck, data) {
        const L = deck.labels;
        const buckets = getSortingBuckets(data, 'month', deck.language).filter(b => b.fgPcs + b.ngPcs + b.pendingPcs > 0).slice(-12);
        const fg = sumBy(buckets, 'fgPcs'), ng = sumBy(buckets, 'ngPcs'), pending = buckets.length ? buckets[buckets.length - 1].pendingPcs : 0;
        const pendingTotal = sumBy(buckets, 'pendingPcs');
        const activeDays = sumBy(buckets, 'activeDays');
        const capacity = activeDays > 0 ? formatNumber((fg + ng) / activeDays, deck.language) : 'N/A';
        const title = fg + ng > 0 ? fmt(L.sortingMsg, { good: pct(deck, fg / (fg + ng) * 100), pending: formatNumber(pendingTotal || pending, deck.language) }) : L.sortingTitle;
        const slide = bodySlide(deck, title, `${L.sortingTitle} · ${L.sortingCapacity}: ${capacity} ${L.sortingCapacityUnit} · ${L.sortingScope}`);
        if (!buckets.length) { emptyNote(slide, L.noData); return; }
        barChart(slide, deck.pptx, {
            labels: buckets.map(b => b.label),
            series: [
                { name: L.sortFg, values: buckets.map(b => b.fgPcs) },
                { name: L.sortNg, values: buckets.map(b => b.ngPcs) },
                { name: L.sortPending, values: buckets.map(b => b.pendingPcs) }
            ]
        }, { x: 0.5, y: 1.45, w: 12.3, h: 5.2 }, { colors: [COLORS.good, COLORS.bad, COLORS.faint], extra: { barGrouping: 'stacked', barGapWidthPct: 50 } });
    }

    function getJobRows(data) {
        return (data.jobOrders || []).filter(job => job && job.status !== 'Cancelled').map(job => {
            const qty = typeof window.getJobOrderQty === 'function' ? window.getJobOrderQty(job) : { accounted: number(job.accountedPcs) };
            const target = number(job.targetQty), accounted = number(qty.accounted);
            return { job: String(job.jobOrder || '—'), product: String(job.product || '—'), target, accounted,
                     progress: target > 0 ? Math.min(100, accounted / target * 100) : 0, status: String(job.status || '—') };
        });
    }

    function addJobOrderSlide(deck, data) {
        const L = deck.labels;
        const all = getJobRows(data);
        const open = all.filter(r => r.progress < 100).sort((a, b) => a.progress - b.progress);
        const slide = bodySlide(deck, all.length ? (open.length ? fmt(L.jobsMsg, { open: open.length, total: all.length }) : fmt(L.jobsAllDone, { total: all.length })) : L.jobsTitle,
            `${L.jobsTitle} · ${L.jobsSub}`);
        if (!all.length) { emptyNote(slide, L.noData); return; }
        const rows = (open.length ? open : all).slice(0, 12);
        addTable(slide, {
            headers: [L.job, L.product, L.jobTarget, L.accounted, L.progress, L.status],
            rows: rows.map(r => [r.job, r.product, formatNumber(r.target, deck.language), formatNumber(r.accounted, deck.language), pct(deck, r.progress), r.status]),
            numeric: [false, false, true, true, true, false],
            cellOpts: (ri, ci) => ci === 4 ? { bold: true, color: rows[ri].progress >= 100 ? COLORS.good : rows[ri].progress < 50 ? COLORS.bad : COLORS.warn } : null
        }, 0.5, 1.5, 12.3, { fontSize: 12, rowH: 0.4, colW: [2.2, 3.6, 1.6, 1.7, 1.5, 1.7] });
    }

    function addIssuesSlide(deck, data, f) {
        const L = deck.labels;
        const issues = [];
        f.defects.slice(0, 3).forEach(d => issues.push(fmt(L.issueDefect, { name: d.label, share: pct(deck, d.value / f.defectTotal * 100), pcs: formatNumber(d.value, deck.language) })));
        f.machines.slice(0, 2).forEach(m => issues.push(fmt(L.issueMachine, { name: m.name, pcs: formatNumber(m.ngPcs, deck.language), rate: pct(deck, m.ngRate) })));
        f.models.filter(m => isOver(deck, m.ngRate)).sort((a, b) => b.ngRate - a.ngRate).slice(0, 2)
            .forEach(m => issues.push(fmt(L.issueModel, { name: m.name, rate: pct(deck, m.ngRate), t: deck.target })));
        const slide = bodySlide(deck, L.issuesTitle, L.issuesSub);
        const rows = issues.concat(['', '']).slice(0, 9).map((text, i) => [i + 1, text, '', '', '']);
        addTable(slide, {
            headers: ['#', L.issueCol, L.actionCol, L.ownerCol, L.dueCol],
            rows: rows, numeric: [true, false, false, false, false]
        }, 0.5, 1.5, 12.3, { fontSize: 12, rowH: 0.52, colW: [0.5, 4.6, 4.2, 1.7, 1.3] });
    }

    function addAppendixSlide(deck) {
        const L = deck.labels;
        const slide = bodySlide(deck, L.appendix, `${L.period}: ${deck.period} · ${deck.filters}`);
        addTable(slide, {
            headers: ['#', L.definition],
            rows: [L.formula, L.yieldFormula, fmt(L.targetDef, { t: deck.target }), L.periodMethod, L.dayBoundary, L.missingWeight]
                .map((item, i) => [i + 1, item]),
            numeric: [true, false]
        }, 0.5, 1.5, 12.3, { fontSize: 13, rowH: 0.55, colW: [0.6, 11.7] });
    }

    // ภาคผนวก (เลือกได้): รุ่นละ 1 สไลด์ — การ์ดสั้น + แนวโน้มรายเดือน + อาการหลักของรุ่น
    function addModelDetailSlide(deck, data, model) {
        const L = deck.labels;
        const pd = getModelProductionData(data, model);
        const rates = getWeightedRates(pd);
        const slide = bodySlide(deck, fmt(L.modelDetail, { name: model }), `${L.period}: ${deck.period} · ${fmt(L.targetIs, { t: deck.target })}`);
        [[L.totalOutput, `${formatNumber(pd.totalFg + pd.totalNgPcs, deck.language)} ${L.pieces}`, COLORS.primary],
         [L.ngRate, pct(deck, rates.ngRate), rateColor(deck, rates.ngRate)],
         [L.ngPcs, `${formatNumber(pd.totalNgPcs, deck.language)} ${L.pieces}`, COLORS.bad]].forEach(([label, value, color], i) => {
            const x = 0.5 + i * 2.85;
            addText(slide, value, { x: x, y: 1.35, w: 2.75, h: 0.5, fontSize: 22, bold: true, color: color, fit: 'shrink' });
            addText(slide, label, { x: x, y: 1.85, w: 2.75, h: 0.3, fontSize: 11, color: COLORS.muted, fit: 'shrink' });
        });
        const buckets = getTrendBuckets(data, 'month', deck.language, model).filter(b => b.fg + b.ng > 0).slice(-12);
        if (buckets.length) addTrendChart(slide, deck, buckets, { x: 0.5, y: 2.3, w: 8.5, h: 4.3 });
        else emptyNote(slide, L.noData, 4);
        const bd = data.productData && data.productData[model] && data.productData[model].ngBreakdownPcs || {};
        const defects = mergeDefects(deck, bd);
        const total = sumBy(defects, 'value');
        addTable(slide, {
            caption: L.topDefects,
            headers: [L.defect, L.pieces, L.share],
            rows: defects.slice(0, 6).map(r => [r.label, formatNumber(r.value, deck.language), pct(deck, r.value / total * 100)]),
            numeric: [false, true, true], empty: L.noData
        }, 9.25, 2.35, 3.55, { fontSize: 10, rowH: 0.36, colW: [1.85, 0.9, 0.8] });
    }


    function getModelProductionData(data, model) {
        const product = data.productData && data.productData[model] || {};
        const totalFg = number(product.fg);
        const totalNgPcs = number(product.ngTotalPcs);
        const hasStrictWeight = typeof window.getWppStrict === 'function'
            && typeof window.getKgFromPcs === 'function'
            && window.getWppStrict(model) !== null;
        const totalFgKg = hasStrictWeight ? window.getKgFromPcs(model, totalFg) : null;
        const backendNgKg = Number(product.ngTotalKg);
        const totalNgKg = hasStrictWeight
            ? (Number.isFinite(backendNgKg) ? backendNgKg : window.getKgFromPcs(model, totalNgPcs))
            : null;
        return {
            totalFg: totalFg,
            totalNgPcs: totalNgPcs,
            totalFgKg: totalFgKg,
            totalNgKg: totalNgKg
        };
    }

    function formatGroupedPeriodLabel(key, period, language, fallback) {
        if (language === 'zh') {
            const m = String(key).match(/^(\d{4})-(\d{2})$/), q = String(key).match(/^(\d{4})-Q([1-4])$/);
            if (period === 'month' && m) return `${m[1].slice(2)}年${Number(m[2])}月`;
            if (period === 'quarter' && q) return `${q[1]} Q${q[2]}`;
        }
        if (period === 'month' && language === 'en') {
            const match = String(key).match(/^(\d{4})-(\d{2})$/);
            if (match) return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' });
        } else if (period === 'quarter' && language === 'en') {
            const match = String(key).match(/^(\d{4})-Q([1-4])$/);
            if (match) return `Q${match[2]} ${match[1]}`;
        }
        return fallback;
    }

    function getTrendBuckets(data, period, language, model) {
        const getWppStrict = window.getWppStrict;
        const getKgFromPcs = window.getKgFromPcs;
        const rows = (data.dailyTrend || []).filter(row => row && row.date).map(row => {
            let fgKg = 0;
            let ngKg = 0;
            let weightComplete = typeof getWppStrict === 'function' && typeof getKgFromPcs === 'function';
            const models = row.byModel && typeof row.byModel === 'object' ? Object.entries(row.byModel) : [];
            if ((number(row.fg) > 0 || number(row.ng) > 0) && !models.length) weightComplete = false;

            models.forEach(([modelName, values]) => {
                if (model && modelName !== model) return;
                const fgPcs = number(values && values.fg);
                const ngPcs = values && values.ng !== undefined ? number(values.ng) : number(values && values.ngPcs);
                if (fgPcs <= 0 && ngPcs <= 0) return;
                if (typeof getWppStrict !== 'function' || getWppStrict(modelName) === null) {
                    weightComplete = false;
                    return;
                }
                fgKg += getKgFromPcs(modelName, fgPcs);
                ngKg += getKgFromPcs(modelName, ngPcs);
            });

            const modelValues = model && row.byModel && row.byModel[model];
            const fg = model ? number(modelValues && modelValues.fg) : number(row.fg);
            const ng = model ? number(modelValues && (modelValues.ng !== undefined ? modelValues.ng : modelValues.ngPcs)) : number(row.ng);
            return {
                date: row.date,
                fg: fg,
                ng: ng,
                fgKg: fgKg,
                ngKg: ngKg,
                weightComplete: weightComplete
            };
        });

        if (typeof window.groupRowsByPeriod !== 'function') return [];
        return window.groupRowsByPeriod(rows, period, row => row.date,
            () => ({ fg: 0, ng: 0, fgKg: 0, ngKg: 0, weightComplete: true }),
            (bucket, row) => {
                bucket.fg += row.fg;
                bucket.ng += row.ng;
                bucket.fgKg += row.fgKg;
                bucket.ngKg += row.ngKg;
                bucket.weightComplete = bucket.weightComplete && row.weightComplete;
            }
        ).map(bucket => {
            const totalKg = bucket.fgKg + bucket.ngKg;
            return Object.assign(bucket, {
                label: formatGroupedPeriodLabel(bucket.key, period, language, bucket.label),
                ngRate: bucket.weightComplete && totalKg > 0 ? (bucket.ngKg / totalKg) * 100 : null
            });
        });
    }

    function getSortingBuckets(data, period, language, model) {
        const currentRows = Array.isArray(data.sortingTrend) && data.sortingTrend.length
            ? data.sortingTrend
            : (data.dailyTrend || []).map(row => ({
                date: row.date,
                fgPcs: row.sortYield && row.sortYield.fg,
                ngPcs: row.sortYield && row.sortYield.ng,
                pendingPcs: row.pendingSortQty,
                byModel: Object.fromEntries([...new Set([
                    ...Object.keys(row.sortByModel || {}),
                    ...Object.keys(row.pendingSortByModel || {})
                ])].map(name => [name, {
                    fgPcs: number(row.sortByModel && row.sortByModel[name] && row.sortByModel[name].fg),
                    ngPcs: number(row.sortByModel && row.sortByModel[name] && row.sortByModel[name].ng),
                    pendingPcs: number(row.pendingSortByModel && row.pendingSortByModel[name] && row.pendingSortByModel[name].qty)
                }]))
            }));
        const dailyByDate = new Map((data.dailyTrend || []).map(row => [row && row.date, row]));
        const rows = currentRows.filter(row => row && row.date).map(row => {
            if (row.byModel) return row;
            const daily = dailyByDate.get(row.date) || {};
            const modelNames = new Set([
                ...Object.keys(daily.sortByModel || {}),
                ...Object.keys(daily.pendingSortByModel || {})
            ]);
            const byModel = {};
            modelNames.forEach(name => {
                const sorted = daily.sortByModel && daily.sortByModel[name] || {};
                const pending = daily.pendingSortByModel && daily.pendingSortByModel[name] || {};
                byModel[name] = { fgPcs: sorted.fg || 0, ngPcs: sorted.ng || 0, pendingPcs: pending.qty || 0 };
            });
            return Object.assign({}, row, { byModel: byModel });
        });
        if (typeof window.groupRowsByPeriod !== 'function') return [];
        return window.groupRowsByPeriod(rows, period, row => row.date,
            () => ({ fgPcs: 0, ngPcs: 0, pendingPcs: 0, activeDays: 0 }),
            (bucket, row) => {
                const values = model && row.byModel && row.byModel[model];
                const fgPcs = model ? number(values && (values.fgPcs !== undefined ? values.fgPcs : values.fg)) : number(row.fgPcs !== undefined ? row.fgPcs : row.fg);
                const ngPcs = model ? number(values && (values.ngPcs !== undefined ? values.ngPcs : values.ng)) : number(row.ngPcs !== undefined ? row.ngPcs : row.ng);
                bucket.pendingPcs += model ? number(values && (values.pendingPcs !== undefined ? values.pendingPcs : values.pending)) : number(row.pendingPcs !== undefined ? row.pendingPcs : row.pending);
                bucket.fgPcs += fgPcs;
                bucket.ngPcs += ngPcs;
                if (fgPcs + ngPcs > 0) bucket.activeDays += 1;
            }
        ).map(bucket => Object.assign(bucket, {
            label: formatGroupedPeriodLabel(bucket.key, period, language, bucket.label)
        }));
    }

    window.generatePptxPresentation = async function () {
        const data = getData();
        if (!data) {
            alert('กรุณาค้นหาข้อมูลบน Dashboard ก่อนสร้าง PowerPoint');
            return;
        }

        const button = document.getElementById('btn-generate-pptx');
        const originalText = button.textContent;
        button.disabled = true;
        button.textContent = 'กำลังสร้างไฟล์...';
        try {
            const PptxGenJS = await loadPptxGenJs();
            const langValue = document.getElementById('pptx-language').value;
            const language = TEXT[langValue] ? langValue : 'th';
            const labels = TEXT[language];
            const audience = document.getElementById('pptx-audience').value === 'customer' ? 'customer' : 'executive';
            const meta = getMeta(data);
            FONT = language === 'zh' ? 'Microsoft YaHei' : 'Tahoma';
            const pptx = new PptxGenJS();
            pptx.layout = 'LAYOUT_WIDE';
            pptx.author = 'CWM Production System';
            pptx.company = 'CWM';
            pptx.subject = `${labels.report} · ${getPeriodLabel(meta)}`;
            pptx.title = `${labels.report} - ${audience}`;
            pptx.lang = { th: 'th-TH', en: 'en-US', zh: 'zh-CN' }[language];
            pptx.theme = { headFontFace: FONT, bodyFontFace: FONT, lang: pptx.lang };

            const now = new Date();
            const deck = {
                pptx: pptx,
                language: language,
                labels: labels,
                audience: audience,
                internal: audience !== 'customer',
                target: getNgTarget(),
                period: getPeriodLabel(meta),
                filters: getFiltersLabel(meta, labels),
                generatedAt: now.toLocaleString({ th: 'th-TH', en: 'en-GB', zh: 'zh-CN' }[language]),
                page: 0
            };
            defineMaster(pptx, `${labels.pageSource} · ${deck.period} · ${(audience === 'customer' ? labels.customer : labels.executive).toUpperCase()}`);

            // เรื่องเดียวจบใน ~8-10 สไลด์: สรุป → แนวโน้ม → รายรุ่น → อาการ → เครื่อง → Sorting → Job Order → ประเด็น → ภาคผนวก
            const facts = analyze(deck, data);
            addCover(deck);
            addSummarySlide(deck, data, facts);
            if (isSectionSelected('production')) addTrendSlide(deck, data, facts);
            if (isSectionSelected('models')) addModelsSlide(deck, data, facts);
            if (isSectionSelected('quality')) addParetoSlide(deck, data, facts);
            if (deck.internal && isSectionSelected('machines')) addMachineSlide(deck, data, facts);
            if (isSectionSelected('sorting')) addSortingSlide(deck, data);
            if (deck.internal && isSectionSelected('jobOrders')) addJobOrderSlide(deck, data);
            if (deck.internal && isSectionSelected('issues')) addIssuesSlide(deck, data, facts);
            if (isSectionSelected('appendix')) addAppendixSlide(deck);
            if (isSectionSelected('modelDetail')) facts.models.forEach(m => addModelDetailSlide(deck, data, m.name));
            addClosing(deck);

            const filePeriod = `${meta.dataStart || meta.start || 'report'}_${meta.dataEnd || meta.end || ''}`.replace(/[^0-9A-Za-z_-]+/g, '_').replace(/^_+|_+$/g, '');
            const fileName = `CWM_${audience === 'customer' ? 'Customer' : 'Executive'}_${filePeriod || now.toISOString().slice(0, 10)}.pptx`;
            await pptx.writeFile({ fileName: fileName });
            window.closePptxExportModal();
            alert(`สร้างไฟล์ ${fileName} เรียบร้อยแล้ว`); // แปลตามภาษาหน้าเว็บโดย i18n
        } catch (error) {
            console.error('PowerPoint export failed:', error);
            const detail = error && error.message ? error.message : String(error || 'Unknown error');
            alert(`สร้าง PowerPoint ไม่สำเร็จ: ${detail.slice(0, 180)}`);
        } finally {
            button.disabled = false;
            button.textContent = originalText;
        }
    };
})();
