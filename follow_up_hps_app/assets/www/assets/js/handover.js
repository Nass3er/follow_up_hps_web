// handover.js

let CURRENT_ADM = null;
let ALL_ADMISSIONS = [];

document.addEventListener('DOMContentLoaded', async () => {
    checkAuth();

    const saved = localStorage.getItem('selected_patient');
    if (saved) {
        try {
            const p = JSON.parse(saved);
            const srl = (p.docSrl || p.docSerial || p.docSrlAdmt || p.doc_srl || '').toString();
            const docNo = p.docNo || p.doc_no || '';
            if (srl) {
                CURRENT_ADM = {
                    docSrl: srl,
                    docNo: docNo,
                    patientNo: p.patientNo || '',
                    patientName: p.patientName || ''
                };
                document.getElementById('adm-display-input').value = `${docNo} - ${CURRENT_ADM.patientName}`;
                await loadHandoverHistory();
            }
            localStorage.removeItem('selected_patient');
        } catch (e) { console.error(e); }
    }
});

function goBack() {
    if (window.history.length > 1) window.history.back();
    else window.location.href = 'index.html';
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
}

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
        } catch (_) {
            list = (await getFromDB('admissions')) || [];
        }
        ALL_ADMISSIONS = list;
        renderAdmissions(list);
    } catch (e) {
        appAlert('تعذر جلب قائمة الترقيدات', 'error');
    }
}

function renderAdmissions(list) {
    const tbody = document.querySelector('#adm-list-table tbody');
    tbody.innerHTML = '';
    if (!list || list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; padding:20px;">لا توجد ترقيدات</td></tr>';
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
        tr.onclick = () => selectAdm(a);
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

async function selectAdm(a) {
    const srl = (a.docSerial || a.docSrl || '').toString();
    CURRENT_ADM = {
        docSrl: srl,
        docNo: a.docNo,
        patientNo: '',
        patientName: a.patientName || ''
    };
    document.getElementById('adm-display-input').value = `${a.docNo} - ${a.patientName || ''}`;
    closeModal('modal-adm');
    await loadHandoverHistory();
}

async function generateAiHandover() {
    if (!CURRENT_ADM || !CURRENT_ADM.docSrl) {
        return appAlert('يرجى اختيار المريض أولاً', 'warning');
    }

    const hours = parseInt(document.getElementById('hours-window').value) || 12;
    const btn = document.getElementById('btn-generate-ai');
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span>⏳</span><span>جاري التحليل وتلخيص البيانات...</span>';

    try {
        const res = await fetch(`${getBaseApiUrl()}/Handover/generate`, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({
                docSrlAdmt: CURRENT_ADM.docSrl.toString(),
                hours: hours
            })
        });

        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.message || `HTTP ${res.status}`);
        }

        if (data.patientNo) CURRENT_ADM.patientNo = data.patientNo;
        if (data.patientName) CURRENT_ADM.patientName = data.patientName;

        const statsBar = document.getElementById('ai-stats-bar');
        statsBar.style.display = 'flex';
        statsBar.innerHTML = `
            <span class="stat-pill">🩺 علامات: ${data.vitalsCount || 0}</span>
            <span class="stat-pill">💧 سوائل: ${data.ioCount || 0}</span>
            <span class="stat-pill">📋 أوامر: ${data.ordersCount || 0}</span>
            <span class="stat-pill">🧪 مختبر: ${data.alertsCount || 0}</span>
            <span class="stat-pill" style="background:#f3e5f5; color:#6a1b9a;">🤖 ${data.source || 'AI'}</span>
        `;
        document.getElementById('handover-summary-text').value = data.summary || '';
    } catch (e) {
        appAlert('تعذر إنشاء الملخص: ' + e.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = orig;
    }
}

async function saveHandoverSummary() {
    if (!CURRENT_ADM || !CURRENT_ADM.docSrl) {
        return appAlert('يرجى اختيار المريض (الترقيد) أولاً', 'warning');
    }
    const summaryText = (document.getElementById('handover-summary-text').value || '').trim();
    if (!summaryText) return appAlert('لا يوجد نص لحفظه', 'warning');

    const hours = parseInt(document.getElementById('hours-window').value) || 12;
    try {
        const res = await fetch(`${getBaseApiUrl()}/Handover/save`, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({
                docSrlAdmt: CURRENT_ADM.docSrl.toString(),
                patientNo: CURRENT_ADM.patientNo,
                patientName: CURRENT_ADM.patientName,
                hoursWindow: hours,
                summaryText: summaryText
            })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'فشل الحفظ');

        appAlert(data.message || 'تم حفظ التسليم بنجاح', 'success');
        await loadHandoverHistory();
    } catch (e) {
        appAlert(e.message, 'error');
    }
}

async function loadHandoverHistory() {
    if (!CURRENT_ADM || !CURRENT_ADM.docSrl) return;
    const listEl = document.getElementById('handover-history-list');
    listEl.innerHTML = '<div style="text-align:center; color:#64748b; padding:15px;">⏳ جاري التحميل...</div>';

    try {
        const res = await fetch(`${getBaseApiUrl()}/Handover/history/${CURRENT_ADM.docSrl}`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const list = await res.json();

        if (!list || list.length === 0) {
            listEl.innerHTML = '<div style="text-align:center; color:#64748b; padding:15px;">لا توجد ملخصات تسليم محفوظة لهذا المريض بعد.</div>';
            return;
        }

        listEl.innerHTML = '';
        list.forEach(h => {
            const div = document.createElement('div');
            div.className = 'history-card';
            const dt = h.createdAt ? new Date(h.createdAt).toLocaleString('ar-YE') : '';
            div.innerHTML = `
                <div class="history-meta">
                    <span>⏱️ آخر ${h.hoursWindow} ساعة</span>
                    <span>${dt}</span>
                </div>
                <div class="history-body">${h.summaryText}</div>
            `;
            listEl.appendChild(div);
        });
    } catch (e) {
        listEl.innerHTML = '<div style="text-align:center; color:#c62828; padding:15px;">تعذر تحميل السجل.</div>';
    }
}
