// reports.js

let LAST_REPORT_META = null;
let ALL_ADMISSIONS = [];
let SELECTED_ADM_SRL = null;
let SELECTED_ADM_LABEL = '';

document.addEventListener('DOMContentLoaded', async () => {
    checkAuth();

    const now = new Date();
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const curDayEl = document.getElementById('cur-day');
    const curDateEl = document.getElementById('cur-date');
    if (curDayEl) curDayEl.innerText = days[now.getDay()];

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    if (curDateEl) curDateEl.innerText = `${year}/${month}/${day}`;

    // Default date/time range: today 00:00 to 23:59
    const fromInput = document.getElementById('from-date');
    const toInput = document.getElementById('to-date');
    if (fromInput) fromInput.value = `${year}-${month}-${day}T00:00`;
    if (toInput) toInput.value = `${year}-${month}-${day}T23:59`;

    await loadNursesList();

    window.onclick = function (event) {
        if (event.target.classList && event.target.classList.contains('modal')) {
            event.target.style.display = 'none';
        }
    };
});

async function openAdmModal() {
    const modal = document.getElementById('modal-adm');
    const searchInput = document.getElementById('adm-search-input');
    if (searchInput) searchInput.value = '';
    modal.style.display = 'block';

    try {
        let list = [];
        try {
            const res = await fetch(`${getBaseApiUrl()}/VitalSigns/admissions`, {
                method: 'POST',
                headers: getHeaders()
            });
            if (res.ok) {
                list = await res.json();
                await saveToDB('admissions', list);
            } else {
                throw new Error('HTTP ' + res.status);
            }
        } catch (netErr) {
            console.warn('Offline: Fetching admissions from local DB', netErr);
            list = (await getFromDB('admissions')) || [];
        }
        ALL_ADMISSIONS = list;
        renderAdmissions(list);
        if (searchInput) searchInput.focus();
    } catch (e) {
        appAlert('خطأ في جلب قائمة الترقيدات', 'error');
    }
}

function renderAdmissions(list) {
    const tbody = document.querySelector('#adm-list-table tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!list || list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#7f8c8d; padding:20px;">لا توجد ترقيدات حالية</td></tr>';
        return;
    }

    list.forEach(a => {
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        tr.innerHTML = `
            <td style="font-weight:bold; color:#1565c0;">${a.docNo}</td>
            <td>${a.patientName || '-'}</td>
            <td style="font-size:12px; color:#78909c;">${a.date ? new Date(a.date).toLocaleDateString('ar-YE') : ''}</td>
        `;
        tr.onclick = () => selectAdmissionForReport(a);
        tbody.appendChild(tr);
    });
}

function filterAdmissions() {
    const term = (document.getElementById('adm-search-input')?.value || '').toLowerCase();
    const filtered = ALL_ADMISSIONS.filter(a =>
        (a.patientName && a.patientName.toLowerCase().includes(term)) ||
        (a.docNo && a.docNo.toString().includes(term))
    );
    renderAdmissions(filtered);
}

function selectAdmissionForReport(adm) {
    const srl = adm.docSerial || adm.docSrl || '';
    SELECTED_ADM_SRL = srl ? srl.toString() : null;
    SELECTED_ADM_LABEL = `${adm.docNo} - ${adm.patientName || ''}`;

    const displayInput = document.getElementById('adm-display-input');
    const clearBtn = document.getElementById('btn-clear-adm');
    if (displayInput) displayInput.value = SELECTED_ADM_LABEL;
    if (clearBtn) clearBtn.style.display = 'inline-flex';

    closeModal('modal-adm');
}

function clearAdmissionFilter() {
    SELECTED_ADM_SRL = null;
    SELECTED_ADM_LABEL = '';
    const displayInput = document.getElementById('adm-display-input');
    const clearBtn = document.getElementById('btn-clear-adm');
    if (displayInput) displayInput.value = '';
    if (clearBtn) clearBtn.style.display = 'none';
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
}

async function loadNursesList() {
    const select = document.getElementById('nurse-select');
    if (!select) return;

    let nurses = [];
    try {
        const res = await fetch(`${getBaseApiUrl()}/staff/nurses`, {
            method: 'POST',
            headers: getHeaders()
        });
        if (res.ok) {
            nurses = await res.json();
            await saveToDB('nurses', nurses);
        } else {
            throw new Error('HTTP ' + res.status);
        }
    } catch (e) {
        console.warn('Offline or error loading nurses, falling back to local DB:', e);
        nurses = (await getFromDB('nurses')) || [];
    }

    select.innerHTML = '<option value="">-- جميع الممرضين --</option>';
    nurses.forEach(n => {
        const opt = document.createElement('option');
        opt.value = n.empNo;
        opt.textContent = `${n.empNo} - ${n.empName}`;
        select.appendChild(opt);
    });
}

function onReportTypeChange() {
    const type = document.getElementById('report-type').value;
    const titleEl = document.getElementById('report-title');
    if (type === '1') {
        titleEl.innerText = '🩺 تفاصيل تقرير العلامات الحيوية';
    } else if (type === '2') {
        titleEl.innerText = '💧 تفاصيل تقرير السوائل الداخلة والخارجة';
    } else {
        titleEl.innerText = '📑 تفاصيل التقرير';
    }

    LAST_REPORT_META = null;
    document.getElementById('vitals-table-wrap').style.display = 'none';
    document.getElementById('io-table-wrap').style.display = 'none';
    document.getElementById('records-count').style.display = 'none';
    document.getElementById('btn-export-pdf').style.display = 'none';
    document.getElementById('empty-state').style.display = 'block';
    document.getElementById('empty-state-msg').innerHTML = 'اضغط على <strong>عرض التقرير</strong> لتحميل البيانات';
}

async function loadReport() {
    const reportType = document.getElementById('report-type').value;
    const fromDate = document.getElementById('from-date').value;
    const toDate = document.getElementById('to-date').value;
    const nurseSelect = document.getElementById('nurse-select');
    const empNo = nurseSelect.value;
    const nurseText = empNo ? nurseSelect.options[nurseSelect.selectedIndex].text : '';

    if (!reportType) {
        appAlert('يرجى اختيار نوع التقرير أولاً', 'warning');
        document.getElementById('report-type').focus();
        return;
    }

    if (!fromDate || !toDate) {
        appAlert('يرجى تحديد الفترة الزمنية (من تاريخ وإلى تاريخ)', 'warning');
        return;
    }

    if (new Date(fromDate) > new Date(toDate)) {
        appAlert('تاريخ البداية يجب أن يكون قبل أو مساوياً لتاريخ النهاية', 'warning');
        return;
    }

    const btn = document.getElementById('btn-show-report');
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span><span>جاري التحميل...</span>';

    try {
        const params = new URLSearchParams({
            fromDate: fromDate,
            toDate: toDate
        });
        if (empNo) {
            params.append('empNo', empNo);
        }
        if (SELECTED_ADM_SRL) {
            params.append('docSrlAdmt', SELECTED_ADM_SRL);
        }

        const endpoint = reportType === '1'
            ? `${getBaseApiUrl()}/VitalSigns/report?${params.toString()}`
            : `${getBaseApiUrl()}/IntakeOutput/report?${params.toString()}`;

        const res = await fetch(endpoint, {
            method: 'GET',
            headers: getHeaders()
        });

        if (!res.ok) {
            let errMsg = `خطأ في السيرفر (${res.status})`;
            try {
                const err = await res.json();
                if (err && err.message) errMsg = err.message;
            } catch (_) { }
            throw new Error(errMsg);
        }

        const rows = await res.json();
        LAST_REPORT_META = {
            reportType,
            fromDate,
            toDate,
            nurseText,
            patientText: SELECTED_ADM_LABEL,
            count: rows ? rows.length : 0
        };
        updatePrintHeader(LAST_REPORT_META);

        if (reportType === '1') {
            renderVitalsReport(rows);
        } else {
            renderIntakeOutputReport(rows);
        }
    } catch (err) {
        console.error('Report load error:', err);
        appAlert('تعذر جلب التقرير: ' + err.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
    }
}

function updatePrintHeader(meta) {
    const headerEl = document.getElementById('print-report-header');
    if (!headerEl || !meta) return;

    const title = meta.reportType === '1'
        ? 'تقرير العلامات الحيوية'
        : 'تقرير السوائل الداخلة والخارجة';
    const fromFormatted = meta.fromDate.replace('T', ' ');
    const toFormatted = meta.toDate.replace('T', ' ');
    const companyName = localStorage.getItem('cached_company_name') || '';

    headerEl.innerHTML = `
        ${companyName ? `<p style="font-weight:700; margin-bottom:4px;">${companyName}</p>` : ''}
        <h2>${title}</h2>
        <p>من تاريخ: <strong>${fromFormatted}</strong> &nbsp;|&nbsp; إلى تاريخ: <strong>${toFormatted}</strong></p>
        ${meta.patientText ? `<p>المريض (الترقيد): <strong>${meta.patientText}</strong></p>` : ''}
        ${meta.nurseText ? `<p>الممرض: <strong>${meta.nurseText}</strong></p>` : ''}
    `;
}

function exportReportPDF() {
    if (!LAST_REPORT_META || LAST_REPORT_META.count === 0) {
        appAlert('لا توجد بيانات لتصديرها', 'warning');
        return;
    }
    window.print();
}

function formatTimeDisplay(docDate, docTime) {
    const timeShort = docTime ? docTime.substring(0, 5) : '--:--';
    const datePart = docDate || '';
    return `<span class="time-cell">${timeShort}<span class="time-sub">${datePart}</span></span>`;
}

function renderVitalsReport(rows) {
    const vitalsWrap = document.getElementById('vitals-table-wrap');
    const ioWrap = document.getElementById('io-table-wrap');
    const emptyEl = document.getElementById('empty-state');
    const countBadge = document.getElementById('records-count');
    const exportBtn = document.getElementById('btn-export-pdf');
    const tbody = document.getElementById('report-vitals-tbody');

    ioWrap.style.display = 'none';
    tbody.innerHTML = '';

    countBadge.style.display = 'inline-block';
    countBadge.innerText = `${rows.length} سجل`;

    if (!rows || rows.length === 0) {
        vitalsWrap.style.display = 'none';
        exportBtn.style.display = 'none';
        emptyEl.style.display = 'block';
        document.getElementById('empty-state-msg').innerText = 'لا توجد سجلات علامات حيوية مطابقة لمعايير البحث.';
        return;
    }

    emptyEl.style.display = 'none';
    vitalsWrap.style.display = 'block';
    exportBtn.style.display = 'inline-flex';

    rows.forEach(r => {
        const tr = document.createElement('tr');
        tr.className = 'record-end';
        const temp = r.temperature ?? r.Temperature ?? '-';
        const pulse = r.pulseRate ?? r.PulseRate ?? '-';
        const resp = r.respirationRate ?? r.RespirationRate ?? '-';
        const spo2 = r.spO2 ?? r.SpO2 ?? '-';
        const bp1 = r.bloodPressureOne ?? r.BloodPressureOne;
        const bp2 = r.bloodPressureTwo ?? r.BloodPressureTwo;
        const bp = (bp1 != null && bp2 != null) ? `${bp1}/${bp2}` : (bp1 ?? '-');
        const patientNo = r.patientNo ?? r.PatientNo ?? '-';
        const patientName = r.patientName ?? r.PatientName ?? '';
        const docDate = r.docDate ?? r.DocDate ?? '';
        const docTime = r.docTime ?? r.DocTime ?? '';

        tr.innerHTML = `
            <td>${formatTimeDisplay(docDate, docTime)}</td>
            <td>${temp !== '-' ? temp + '°' : '-'}</td>
            <td>${pulse}</td>
            <td>${resp}</td>
            <td>${spo2 !== '-' ? spo2 + '%' : '-'}</td>
            <td>${bp}</td>
            <td>
                <span class="patient-cell">${patientNo}</span>
                ${patientName ? `<span class="patient-sub">${patientName}</span>` : ''}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function numVal(v) {
    const n = parseFloat(v);
    return isNaN(n) ? 0 : n;
}

function fmtCell(v) {
    if (v === null || v === undefined || v === '') return '-';
    const n = parseFloat(v);
    return isNaN(n) ? '-' : n.toFixed(1);
}

function renderIntakeOutputReport(rows) {
    const vitalsWrap = document.getElementById('vitals-table-wrap');
    const ioWrap = document.getElementById('io-table-wrap');
    const emptyEl = document.getElementById('empty-state');
    const countBadge = document.getElementById('records-count');
    const exportBtn = document.getElementById('btn-export-pdf');
    const tbody = document.getElementById('report-io-tbody');

    vitalsWrap.style.display = 'none';
    tbody.innerHTML = '';

    countBadge.style.display = 'inline-block';
    countBadge.innerText = `${rows.length} سجل`;

    let totalDayIn = 0;
    let totalDayOut = 0;

    if (!rows || rows.length === 0) {
        document.getElementById('total-day-in').innerText = '(إجمالي اليوم: 0.0)';
        document.getElementById('total-day-out').innerText = '(إجمالي اليوم: 0.0)';
        ioWrap.style.display = 'none';
        exportBtn.style.display = 'none';
        emptyEl.style.display = 'block';
        document.getElementById('empty-state-msg').innerText = 'لا توجد سجلات سوائل مطابقة لمعايير البحث.';
        return;
    }

    emptyEl.style.display = 'none';
    ioWrap.style.display = 'block';
    exportBtn.style.display = 'inline-flex';

    rows.forEach(r => {
        const ivf = numVal(r.inIvf ?? r.InIvf);
        const oral = numVal(r.inOral ?? r.InOral);
        const ngt = numVal(r.inNgt ?? r.InNgt);
        const bld = numVal(r.inBld ?? r.InBld);
        const inOthr = numVal(r.inOthr ?? r.InOthr);
        const sumIn = ivf + oral + ngt + bld + inOthr;

        const urine = numVal(r.outUrine ?? r.OutUrine);
        const gstrc = numVal(r.outGstrc ?? r.OutGstrc);
        const drng1 = numVal(r.outDrng1 ?? r.OutDrng1);
        const drng2 = numVal(r.outDrng2 ?? r.OutDrng2);
        const outOthr = numVal(r.outOthr ?? r.OutOthr);
        const emss = numVal(r.outEmss ?? r.OutEmss);
        const sumOut = urine + gstrc + drng1 + drng2 + outOthr + emss;

        totalDayIn += sumIn;
        totalDayOut += sumOut;

        const docDate = r.docDate ?? r.DocDate ?? '';
        const docTime = r.docTime ?? r.DocTime ?? '';
        const patientNo = r.patientNo ?? r.PatientNo ?? '-';
        const patientName = r.patientName ?? r.PatientName ?? '';
        const notes = (r.notes ?? r.Notes ?? '').trim();
        const hasNote = notes.length > 0;

        const tr = document.createElement('tr');
        tr.className = hasNote ? 'has-note-row' : 'record-end';
        tr.innerHTML = `
            <td>${formatTimeDisplay(docDate, docTime)}</td>
            <td>${fmtCell(r.inIvf ?? r.InIvf)}</td>
            <td>${fmtCell(r.inOral ?? r.InOral)}</td>
            <td>${fmtCell(r.inNgt ?? r.InNgt)}</td>
            <td>${fmtCell(r.inBld ?? r.InBld)}</td>
            <td>${fmtCell(r.inOthr ?? r.InOthr)}</td>
            <td class="sum-in-cell">${sumIn.toFixed(1)}</td>
            <td>${fmtCell(r.outUrine ?? r.OutUrine)}</td>
            <td>${fmtCell(r.outGstrc ?? r.OutGstrc)}</td>
            <td>${fmtCell(r.outDrng1 ?? r.OutDrng1)}</td>
            <td>${fmtCell(r.outDrng2 ?? r.OutDrng2)}</td>
            <td>${fmtCell(r.outOthr ?? r.OutOthr)}</td>
            <td class="sum-out-cell">${sumOut.toFixed(1)}</td>
            <td>
                <span class="patient-cell">${patientNo}</span>
                ${patientName ? `<span class="patient-sub">${patientName}</span>` : ''}
            </td>
        `;
        tbody.appendChild(tr);

        if (hasNote) {
            const noteTr = document.createElement('tr');
            noteTr.className = 'io-note-row';
            noteTr.innerHTML = `<td colspan="14">📝 <strong>ملاحظة:</strong> ${notes}</td>`;
            tbody.appendChild(noteTr);
        }
    });

    document.getElementById('total-day-in').innerText = `(إجمالي اليوم: ${totalDayIn.toFixed(1)})`;
    document.getElementById('total-day-out').innerText = `(إجمالي اليوم: ${totalDayOut.toFixed(1)})`;
}
