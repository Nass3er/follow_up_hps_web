// doctor_orders.js
window.openHistoryModal = openHistoryModal; // Explicitly attach to window to avoid "not defined" errors

let CURRENT_ADMISSION = null;
let CACHED_ITEMS = [];
let CURRENT_ROW_TO_POPULATE = null;
let DETAIL_ROWS_COUNT = 0;
let CURRENT_ORDER_SRL = null;
let IS_EDIT_MODE = false;
let CACHED_HISTORY = [];
let CACHED_CURRENCIES = [];
window.onCurrencyChanged = onCurrencyChanged;
window.onManualPriceInput = onManualPriceInput;
window.onManualPriceBlur = onManualPriceBlur;

// Helper to safely set values on elements that might be missing from DOM
const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
const getVal = (id) => { const el = document.getElementById(id); return el ? el.value : ""; };
const getInt = (id) => parseInt(getVal(id)) || 0;

document.addEventListener('DOMContentLoaded', async () => {
    checkAuth();

    const now = new Date();
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    if (document.getElementById('cur-day')) document.getElementById('cur-day').innerText = days[now.getDay()];

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    if (document.getElementById('cur-date')) document.getElementById('cur-date').innerText = `${year}/${month}/${day}`;
    if (document.getElementById('doc-date')) document.getElementById('doc-date').value = `${year}-${month}-${day}`;

    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    if (document.getElementById('doc-time')) document.getElementById('doc-time').value = `${hh}:${mm}:${ss}`;

    await Promise.all([
        loadBranches(),
        loadCurrencies(),
        loadProcedureTypes(),
        loadUsageMethods()
    ]);
    if (navigator.onLine) preloadAllItems();

    document.getElementById('adm-no-input')?.addEventListener('keydown', async (e) => {
        if (e.key === 'Enter' || e.key === 'Tab') {
            await searchAdmission(e.target.value);
            e.preventDefault();
        }
    });

    document.getElementById('adm-no-input')?.addEventListener('change', async (e) => {
        const val = e.target.value.trim();
        if (val && (!CURRENT_ADMISSION || CURRENT_ADMISSION.docNo != val)) {
            await searchAdmission(val);
        }
    });

    window.onclick = function (event) {
        if (event.target.classList.contains('modal')) {
            event.target.style.display = "none";
        }
    }

    onProcedureTypeChanged();
    updateUIForState('INIT'); // عند تحميل الصفحة: زر الإضافة فعّال دائماً

    // Auto-select patient if coming from patient-dashboard
    const savedPatient = localStorage.getItem('selected_patient');
    if (savedPatient) {
        try {
            const details = JSON.parse(savedPatient);
            const rawDocNo = details.docNo || details.doc_no || "";
            const rawSrl = (details.docSrl || details.docSerial || details.docSrlAdmt || details.doc_srl || "").toString();

            if (details.branchNo) {
                document.getElementById('branch-list').value = details.branchNo;
            }
            if (rawDocNo) {
                document.getElementById('adm-no-input').value = rawDocNo;
            }

            if (rawDocNo && rawSrl && rawSrl !== "0") {
                await selectAdmission(rawDocNo, rawSrl);
            } else if (rawDocNo) {
                await searchAdmission(rawDocNo);
            }
            if (rawDocNo) {
                const pendingEdit = localStorage.getItem('edit_unsynced_order');
                if (pendingEdit) {
                    try {
                        const ref = JSON.parse(pendingEdit);
                        localStorage.removeItem('edit_unsynced_order');
                        setTimeout(() => { loadOrder(ref.localSrl); }, 200);
                    } catch (e) { }
                }
            }
            updateUIForState('NEW'); // Prepare for a new order for this patient
            localStorage.removeItem('selected_patient');
        } catch (e) { console.error("Error loading saved patient", e); }
    }
});

function goBack() {
    if (CURRENT_ADMISSION) {
        localStorage.setItem('selected_patient', JSON.stringify(CURRENT_ADMISSION));
    }
    if (window.history.length > 1) {
        window.history.back();
    } else {
        window.location.href = 'index.html';
    }
}

function updateUIForState(state) {
    const btnAdd = document.getElementById('btn-add');
    const btnEdit = document.getElementById('btn-edit');
    const btnDelete = document.getElementById('btn-delete');
    const btnSave = document.getElementById('btn-save');
    const inputs = document.querySelectorAll('.main-content input, .main-content select, .main-content textarea');
    const innerButtons = document.querySelectorAll('.main-content button:not(#btn-add):not(#btn-edit):not(#btn-delete):not(#btn-search-orders):not(#btn-save)');

    if (state === 'INIT') {
        // الحالة الابتدائية: زر الإضافة فعّال، باقي أزرار العمل معطّلة
        IS_EDIT_MODE = false;
        CURRENT_ORDER_SRL = null;
        if (btnAdd) { btnAdd.disabled = false; }
        if (btnEdit) btnEdit.disabled = true;
        if (btnDelete) btnDelete.disabled = true;
        if (btnSave) btnSave.disabled = true;
        inputs.forEach(i => i.disabled = true);
        innerButtons.forEach(b => b.disabled = true);
    } else if (state === 'NEW') {
        // المستخدم ضغط على إضافة: زر الإضافة يصبح باهتاً
        IS_EDIT_MODE = false;
        CURRENT_ORDER_SRL = null;
        if (btnAdd) btnAdd.disabled = true;
        if (btnEdit) btnEdit.disabled = true;
        if (btnDelete) btnDelete.disabled = true;
        if (btnSave) btnSave.disabled = false;
        inputs.forEach(i => {
            if (!i.readOnly && i.style.backgroundColor !== 'rgb(238, 238, 238)') {
                i.disabled = false;
            }
        });
        innerButtons.forEach(b => b.disabled = false);
    } else if (state === 'VIEW') {
        IS_EDIT_MODE = false;
        if (btnAdd) btnAdd.disabled = false;
        if (btnEdit) btnEdit.disabled = false;
        if (btnDelete) btnDelete.disabled = false;
        if (btnSave) btnSave.disabled = true;
        inputs.forEach(i => i.disabled = true);
        innerButtons.forEach(b => b.disabled = true);
    } else if (state === 'EDIT') {
        IS_EDIT_MODE = true;
        if (btnAdd) btnAdd.disabled = true;
        if (btnEdit) btnEdit.disabled = true;
        if (btnDelete) btnDelete.disabled = true;
        if (btnSave) btnSave.disabled = false;
        inputs.forEach(i => {
            if (i.id !== 'adm-no-input' && i.id !== 'doc-no' && i.id !== 'prcdr-typ') {
                i.disabled = false;
            }
        });
        innerButtons.forEach(b => b.disabled = false);
        // زر البحث عن الترقيد يتم تعطيله لأن رقم الترقيد غير قابل للتعديل
        const admSearchBtn = document.querySelector('.section-search button');
        if (admSearchBtn) admSearchBtn.disabled = true;
    }
}

function addNewOrder() {
    document.getElementById('doc-no').value = '1';
    document.getElementById('doc-dsc').value = '';
    document.getElementById('ref-no').value = '';
    document.getElementById('adm-no-input').value = '';
    document.getElementById('patient-info-section').style.display = 'none';
    document.getElementById('table-area').style.display = 'none';
    CURRENT_ADMISSION = null;

    const defaultCur = getDefaultCurrencyCode();
    if (document.getElementById('cur-code') && defaultCur) {
        document.getElementById('cur-code').value = defaultCur;
    }

    document.getElementById('prcdr-typ').value = ""; // Default empty
    onProcedureTypeChanged(); // Will clear table area
    updateUIForState('NEW');

    // Focus on admission input first since it's the first step usually
    document.getElementById('adm-no-input').focus();
}

function enableEditing() {
    updateUIForState('EDIT');
}

async function deleteOrder() {
    if (!CURRENT_ORDER_SRL) return;
    const confirmed = await appConfirm("هل أنت متأكد من حذف هذا السجل؟");
    if (!confirmed) return;

    try {
        if (CURRENT_ORDER_SRL.toString().startsWith('local_')) {
            const localId = parseInt(CURRENT_ORDER_SRL.toString().replace('local_', ''));
            await removeUnsyncedDoctorOrder(localId);
            appAlert("تم حذف الطلب المحلي المعلق بنجاح", 'success');
            addNewOrder();
            checkSyncStatus();
            return;
        }

        const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/${CURRENT_ORDER_SRL}`, {
            method: 'DELETE',
            headers: getHeaders()
        });
        if (res.ok) {
            const result = await res.json();
            appAlert(result.message, 'success');
            addNewOrder();
        } else {
            const err = await res.json();
            appAlert(err.message || "فشل الحذف", 'error');
        }
    } catch (e) {
        appAlert("خطأ في الاتصال بالسيرفر", 'error');
    }
}

async function openHistoryModal() {
    try {
        let history = [];
        let historyUrl = `${getBaseApiUrl()}/DoctorOrder/history`;
        
        const admInputVal = (getVal('adm-no-input') || "").trim();
        let patientNoVal = (getVal('patient-no') || "").trim();

        if (CURRENT_ADMISSION && (CURRENT_ADMISSION.docNo == admInputVal || !admInputVal)) {
            patientNoVal = CURRENT_ADMISSION.patientNo || patientNoVal;
        } else if (admInputVal) {
            try {
                await searchAdmission(admInputVal);
                if (CURRENT_ADMISSION) {
                    patientNoVal = CURRENT_ADMISSION.patientNo || patientNoVal;
                }
            } catch (e) { }
        }

        if (admInputVal && patientNoVal) {
            historyUrl += `?patientNo=${encodeURIComponent(patientNoVal)}`;
        }

        try {
            const res = await fetch(historyUrl, {
                method: 'GET',
                headers: getHeaders()
            });
            if (res.ok) {
                history = await res.json();
            }
        } catch (e) {
            console.warn("Offline, loading local only");
        }

        const unsynced = await getFromDB('unsynced_doctor_orders') || [];
        let localUnsynced = unsynced;
        if (admInputVal && patientNoVal) {
            localUnsynced = unsynced.filter(item => item.dto && item.dto.patientNo === patientNoVal);
        }

        const localHistory = localUnsynced.map(item => {
            const pType = parseInt(item.dto.procedureType);
            return {
                docSrl: `local_${item.id}`,
                docNo: item.dto.docNo + ' (معلق)',
                docDate: item.dto.docDate,
                procedureTypeName: pType === 1 ? 'أدوية' : pType === 2 ? 'فحوصات' : pType === 3 ? 'أشعة' : pType === 4 ? 'عمليات' : pType === 5 ? 'إجراءات أخرى' : pType === 6 ? 'معاينة' : 'إجراءات أخرى',
                doctorName: item.dto.doctorName || item.dto.doctorNo || '',
                patientName: item.dto.patientName || item.dto.patientNo || 'مريض غير معروف',
                isLocal: true
            };
        });

        CACHED_HISTORY = [...localHistory, ...history];

        // Sort DESCENDING: Latest added orders FIRST at the top of the list
        CACHED_HISTORY.sort((a, b) => {
            const getSortWeight = (item) => {
                if (!item || !item.docSrl) return 0;
                const str = item.docSrl.toString();
                if (str.startsWith('local_')) {
                    return 99999999999999999999;
                }
                return parseFloat(str) || 0;
            };
            return getSortWeight(b) - getSortWeight(a);
        });

        renderHistory(CACHED_HISTORY);
        document.getElementById('modal-history').style.display = 'block';
    } catch (e) {
        console.error(e);
        appAlert("خطأ في جلب بيانات السجل", 'error');
    }
}

function renderHistory(list) {
    const tbody = document.querySelector('#history-list-table tbody');
    tbody.innerHTML = '';
    list.forEach(item => {
        let tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${item.docNo}</td>
            <td>${item.docDate}</td>
            <td>${item.procedureTypeName}</td>
            <td>${item.doctorName}</td>
            <td>${item.patientName}</td>
        `;
        tr.onclick = () => loadOrder(item.docSrl);
        tbody.appendChild(tr);
    });
}

function filterHistory() {
    const term = document.getElementById('history-search-input').value.toLowerCase();
    const filtered = CACHED_HISTORY.filter(i =>
        Object.values(i).some(val => val && val.toString().toLowerCase().includes(term))
    );
    renderHistory(filtered);
}

async function loadOrder(docSrl) {
    try {
        closeModal('modal-history');
        let data = null;

        if (docSrl.toString().startsWith('local_')) {
            const localId = parseInt(docSrl.toString().replace('local_', ''));
            const record = await getFromDB('unsynced_doctor_orders', localId);
            if (record) {
                data = {
                    master: {
                        ...record.dto,
                        docDate: record.dto.docDate,
                        docTime: record.dto.docTime.split('T')[1]
                    },
                    details: record.dto.details
                };
            }
        } else {
            const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/details/${docSrl}`, {
                method: 'GET',
                headers: getHeaders()
            });
            if (res.ok) {
                data = await res.json();
            } else {
                let errData = {}; try { errData = await res.json(); } catch (e) { }
                appAlert("فشل تحميل تفاصيل السجل: " + (errData.message || res.statusText || res.status), 'error');
                return;
            }
        }

        if (data && data.master) {
            const m = data.master;
            CURRENT_ORDER_SRL = docSrl;

            document.getElementById('branch-list').value = m.branchNo || "";
            document.getElementById('adm-no-input').value = m.docNoAdmission;
            document.getElementById('doc-no').value = m.docNo;
            document.getElementById('doc-date').value = m.docDate;

            const timePart = (m.docTime || '').substring(0, 8);
            document.getElementById('doc-time').value = timePart;
            document.getElementById('prcdr-typ').value = m.procedureType;
            document.getElementById('prorty-no').value = m.priorityNo || 1;
            document.getElementById('doc-dsc').value = m.notes || '';
            document.getElementById('ref-no').value = m.refNo || '';
            setCurrencySelectValue(m.curCode);

            document.getElementById('patient-no').value = m.patientNo;
            document.getElementById('patient-name').value = m.patientName || '';
            document.getElementById('doctor-no').value = m.doctorNo || '';
            document.getElementById('doctor-name').value = m.doctorName || '';
            document.getElementById('p-room').value = m.roomNo || '';
            document.getElementById('p-bed').value = m.bedNo || '';
            document.getElementById('p-dept').value = m.deptNo || '';
            setVal('p-gender', m.gender == 1 ? "ذكر" : "أنثى");
            setVal('p-age', m.age || '');
            setVal('p-adm-date', m.admDate || '');

            // Important: Populate CURRENT_ADMISSION so saveOrder works correctly for edits
            const orderAdmSrl = (m.docSrlAdmission || "").toString();
            CURRENT_ADMISSION = {
                docNo: m.docNoAdmission,
                docSrl: orderAdmSrl,
                docSerial: orderAdmSrl,
                patientNo: m.patientNo,
                patientName: m.patientName,
                roomNo: m.roomNo,
                bedNo: m.bedNo,
                deptNo: m.deptNo,
                buldNo: m.buildNo,
                roomService: m.roomSer,
                gender: m.gender,
                age: m.age,
                ageType: m.ageType,
                dctrNo: m.doctorNo
            };

            document.getElementById('patient-info-section').style.display = 'block';
            document.getElementById('table-area').style.display = 'block';

            onProcedureTypeChanged();
            const tbody = document.getElementById('details-tbody');
            tbody.innerHTML = '';
            DETAIL_ROWS_COUNT = 0;

            const procedureType = parseInt(m.procedureType);
            data.details.forEach(det => {
                DETAIL_ROWS_COUNT++;
                const rowId = DETAIL_ROWS_COUNT;
                const tr = document.createElement('tr');
                tr.id = `detail-row-${rowId}`;

                const expectedDateFormatted = det.expectedDate ? det.expectedDate.split('T')[0] : '';
                const codeVal = det.itemCode || det.I_CODE || '';
                const nameVal = det.itemName || det.I_NAME || '';
                const detPrice = parseFormattedNumber(det.price ?? det.PRICE ?? 0);
                const detPriceFormatted = formatPriceDisplay(detPrice);
                const detBasePrice = convertSelectedCurrencyPriceToLocal(detPrice, m.curRate);

                if (procedureType === 2) {
                    tr.innerHTML = `
                        <td><div class="input-with-btn"><button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button><input type="text" id="row-code-${rowId}" value="${codeVal}" readonly></div></td>
                        <td><input type="text" id="row-name-${rowId}" value="${nameVal}" readonly></td>
                        <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" value="${detPriceFormatted}" data-base-price="${detBasePrice}" readonly></td>
                        <td><input type="text" id="row-unit-${rowId}" value="${det.unit || det.UNIT || ''}" readonly></td>
                        <td><input type="number" id="row-qty-${rowId}" value="${det.quantity || det.I_QTY || 1}"></td>
                        <td><input type="date" id="row-date-${rowId}" value="${expectedDateFormatted}"></td>
                        <td><input type="text" id="row-note-${rowId}" value="${det.notes || det.DOC_DSC_DTL || ''}"></td>
                        <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
                    `;
                } else if (procedureType === 3) {
                    tr.innerHTML = `
                        <td><div class="input-with-btn"><button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button><input type="text" id="row-code-${rowId}" value="${codeVal}" readonly></div></td>
                        <td><input type="text" id="row-name-${rowId}" value="${nameVal}" readonly></td>
                        <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" value="${detPriceFormatted}" data-base-price="${detBasePrice}" readonly></td>
                        <td><input type="number" id="row-qty-${rowId}" value="${det.quantity || det.I_QTY || 1}"></td>
                        <td><input type="date" id="row-date-${rowId}" value="${expectedDateFormatted}"></td>
                        <td><input type="text" id="row-note-${rowId}" value="${det.notes || det.DOC_DSC_DTL || ''}"></td>
                        <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
                    `;
                } else if (procedureType === 1) {
                    tr.innerHTML = `
                        <td><div class="input-with-btn"><button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button><input type="text" id="row-code-${rowId}" value="${codeVal}" data-psize="${det.pSize || det.P_SIZE || 1}"></div></td>
                        <td><input type="text" id="row-name-${rowId}" value="${nameVal}"></td>
                        <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" value="${detPriceFormatted}" data-base-price="${detBasePrice}" oninput="onManualPriceInput(${rowId})" onblur="onManualPriceBlur(${rowId})"></td>
                        <td>
                            <div class="input-with-btn">
                                <button class="mini-search-btn" onclick="openUnitsModal(${rowId})">🔍</button>
                                <input type="text" id="row-unit-${rowId}" value="${det.unit || det.UNIT || ''}" readonly>
                            </div>
                        </td>
                        <td><input type="number" id="row-qty-${rowId}" value="${det.quantity || det.I_QTY || 1}"></td>
                        <td>
                            <div class="input-with-btn">
                                <button class="mini-search-btn" onclick="openUsagesModal(${rowId})">🔍</button>
                                <input type="text" id="row-use-${rowId}" value="${det.useDesc || ''}" data-mthduse="${det.mthdUse || ''}" oninput="this.removeAttribute('data-mthduse')">
                            </div>
                        </td>
                        <td><input type="number" id="row-duration-${rowId}" value="${det.durtion || ''}" style="width:70px;"></td>
                        <td>
                            <select id="row-durtyp-${rowId}" style="width:80px;">
                                <option value="">-- اختر --</option>
                                <option value="1" ${det.durTyp == 1 ? 'selected' : ''}>يوم</option>
                                <option value="2" ${det.durTyp == 2 ? 'selected' : ''}>شهر</option>
                                <option value="3" ${det.durTyp == 3 ? 'selected' : ''}>سنة</option>
                            </select>
                        </td>
                        <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
                    `;
                } else {
                    tr.innerHTML = `
                        <td><div class="input-with-btn"><button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button><input type="text" id="row-code-${rowId}" value="${codeVal}"></div></td>
                        <td><input type="text" id="row-name-${rowId}" value="${nameVal}"></td>
                        <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" value="${detPriceFormatted}" data-base-price="${detBasePrice}" oninput="onManualPriceInput(${rowId})" onblur="onManualPriceBlur(${rowId})"></td>
                        <td><input type="number" id="row-qty-${rowId}" value="${det.quantity || det.I_QTY || 1}"></td>
                        <td><input type="text" id="row-note-${rowId}" value="${det.notes || det.DOC_DSC_DTL || ''}"></td>
                        <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
                    `;
                }
                tbody.appendChild(tr);
            });
            addNewDetailRow();
            updateUIForState('VIEW');
        }
    } catch (e) {
        console.error(e);
        appAlert("خطأ في الاتصال بالسيرفر: " + e.message, 'error');
    }
}

async function loadBranches() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/branches`, {
            method: 'POST',
            headers: getHeaders()
        });
        if (res.ok) {
            const list = await res.json();
            await saveToDB('branches', list);
            renderBranches(list);
        } else {
            throw new Error('API Error');
        }
    } catch (e) {
        console.warn('Offline: Loading branches from DB');
        const list = await getFromDB('branches') || [];
        renderBranches(list);
    }
}

function renderBranches(list) {
    const select = document.getElementById('branch-list');
    if (!select) return;
    select.innerHTML = '<option value="">اختر الفرع...</option>';
    if (list) {
        list.forEach(b => select.add(new Option(b.branchName, b.branchNo)));

        // Auto-select the branch from localStorage
        const savedBranch = localStorage.getItem('last_u_brn');
        if (savedBranch) {
            select.value = savedBranch;
        } else if (list.length === 1) {
            select.value = list[0].branchNo;
        }
    }
}

async function loadCurrencies() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/currencies`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (res.ok) {
            const list = await res.json();
            localStorage.setItem('doctor_order_currencies', JSON.stringify(list));
            CACHED_CURRENCIES = list || [];
            renderCurrencies(CACHED_CURRENCIES);
        } else {
            throw new Error('API Error');
        }
    } catch (e) {
        console.warn('Offline: Loading currencies from localStorage', e);
        const stored = localStorage.getItem('doctor_order_currencies');
        CACHED_CURRENCIES = stored ? JSON.parse(stored) : [];
        renderCurrencies(CACHED_CURRENCIES);
    }
}

function getDefaultCurrencyCode() {
    if (!CACHED_CURRENCIES || CACHED_CURRENCIES.length === 0) return '';
    const dflt = CACHED_CURRENCIES.find(c => c.isDefault || c.IsDefault);
    if (dflt) return (dflt.curCode || dflt.CurCode || '').trim();
    const local = CACHED_CURRENCIES.find(c => c.isLocal || c.IsLocal || (c.lf ?? c.LF) == 1);
    if (local) return (local.curCode || local.CurCode || '').trim();
    return (CACHED_CURRENCIES[0].curCode || CACHED_CURRENCIES[0].CurCode || '').trim();
}

function renderCurrencies(list) {
    const select = document.getElementById('cur-code');
    if (!select) return;

    const currentVal = select.value;
    select.innerHTML = '';

    if (list && list.length > 0) {
        list.forEach(c => {
            const code = (c.curCode || c.CurCode || '').trim();
            const name = (c.curName || c.CurName || code).trim();
            const opt = new Option(`${code} - ${name}`, code);
            opt.dataset.rate = c.curRate ?? c.CurRate ?? 1;
            opt.dataset.lf = c.lf ?? c.LF ?? 2;
            opt.dataset.stndr = (c.curCodeStndr || c.CurCodeStndr || '').trim();
            select.add(opt);
        });

        if (currentVal && Array.from(select.options).some(o => o.value === currentVal)) {
            select.value = currentVal;
        } else {
            const defCode = getDefaultCurrencyCode();
            if (defCode) select.value = defCode;
        }
    } else {
        select.innerHTML = '<option value="">-- اختر العملة --</option>';
    }
}

function setCurrencySelectValue(targetCurCode) {
    const select = document.getElementById('cur-code');
    if (!select) return;
    const cleanTarget = (targetCurCode || '').toString().trim().toUpperCase();
    if (!cleanTarget) {
        const defCode = getDefaultCurrencyCode();
        if (defCode) select.value = defCode;
        return;
    }

    const matchedOpt = Array.from(select.options).find(o =>
        o.value.toUpperCase() === cleanTarget ||
        (o.dataset.stndr && o.dataset.stndr.toUpperCase() === cleanTarget)
    );
    if (matchedOpt) {
        select.value = matchedOpt.value;
    } else {
        const defCode = getDefaultCurrencyCode();
        if (defCode) select.value = defCode;
    }
}

function getLocalCurrencyRate() {
    if (!CACHED_CURRENCIES || CACHED_CURRENCIES.length === 0) return 1;
    const localCur = CACHED_CURRENCIES.find(c => (c.lf ?? c.LF) == 1 || c.isLocal || c.IsLocal);
    if (!localCur) return 1;
    const r = parseFloat(localCur.curRate ?? localCur.CurRate ?? 1);
    return (r && r > 0) ? r : 1;
}

function getSelectedCurrencyObj() {
    const code = (getVal('cur-code') || '').trim().toUpperCase();
    if (!code || !CACHED_CURRENCIES || CACHED_CURRENCIES.length === 0) return null;
    return CACHED_CURRENCIES.find(c =>
        (c.curCode || c.CurCode || '').trim().toUpperCase() === code ||
        (c.curCodeStndr || c.CurCodeStndr || '').trim().toUpperCase() === code
    ) || null;
}

function getSelectedCurrencyRate() {
    const curObj = getSelectedCurrencyObj();
    if (curObj) {
        const r = parseFloat(curObj.curRate ?? curObj.CurRate ?? 1);
        return (r && r > 0) ? r : 1;
    }
    const select = document.getElementById('cur-code');
    if (select && select.selectedOptions && select.selectedOptions[0]) {
        const r = parseFloat(select.selectedOptions[0].dataset.rate || 1);
        return (r && r > 0) ? r : 1;
    }
    return 1;
}

function parseFormattedNumber(val) {
    if (val === null || val === undefined || val === '') return 0;
    const cleaned = val.toString().replace(/,/g, '').trim();
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
}

function formatPriceDisplay(val) {
    const num = parseFormattedNumber(val);
    return num.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function formatConvertedPrice(val) {
    const num = parseFormattedNumber(val);
    if (num === 0) return formatPriceDisplay(0);
    return formatPriceDisplay(num);
}

function convertLocalPriceToSelectedCurrency(localPrice) {
    const base = parseFormattedNumber(localPrice);
    if (base === 0) return formatPriceDisplay(0);

    const curObj = getSelectedCurrencyObj();
    const isLocal = curObj ? ((curObj.lf ?? curObj.LF) == 1 || curObj.isLocal || curObj.IsLocal) : true;
    if (isLocal) {
        return formatPriceDisplay(base);
    }

    const localRate = getLocalCurrencyRate();
    const selectedRate = getSelectedCurrencyRate();
    if (selectedRate <= 0 || selectedRate === localRate) {
        return formatPriceDisplay(base);
    }

    // السعر بالعملة المختارة = السعر بالعملة المحلية (L_F = 1) × (سعر صرف العملة المحلية ÷ سعر صرف العملة المختارة)
    const converted = (base * localRate) / selectedRate;
    return formatPriceDisplay(converted);
}

function convertSelectedCurrencyPriceToLocal(priceInSelectedCur, customCurRate = null) {
    const val = parseFormattedNumber(priceInSelectedCur);
    if (val === 0) return 0;

    const localRate = getLocalCurrencyRate();
    const effectiveRate = (customCurRate !== null && customCurRate !== undefined && parseFloat(customCurRate) > 0)
        ? parseFloat(customCurRate)
        : getSelectedCurrencyRate();

    if (effectiveRate <= 0 || effectiveRate === localRate) {
        return val;
    }
    return (val * effectiveRate) / localRate;
}

function onManualPriceInput(rowId) {
    const priceEl = document.getElementById(`row-price-${rowId}`);
    if (!priceEl) return;
    const entered = parseFormattedNumber(priceEl.value);
    priceEl.dataset.basePrice = convertSelectedCurrencyPriceToLocal(entered);
}

function onManualPriceBlur(rowId) {
    const priceEl = document.getElementById(`row-price-${rowId}`);
    if (!priceEl || priceEl.value.trim() === '') return;
    priceEl.value = formatPriceDisplay(priceEl.value);
}

function onCurrencyChanged() {
    const allRows = document.querySelectorAll('#details-tbody tr');
    allRows.forEach(tr => {
        const id = tr.id.split('-')[2];
        const codeEl = document.getElementById(`row-code-${id}`);
        const priceEl = document.getElementById(`row-price-${id}`);
        if (!priceEl) return;

        const hasItem = codeEl && codeEl.value.trim() !== '';
        const hasBase = priceEl.dataset.basePrice !== undefined && priceEl.dataset.basePrice !== '';

        if (hasItem && hasBase) {
            const basePrice = parseFloat(priceEl.dataset.basePrice) || 0;
            priceEl.value = convertLocalPriceToSelectedCurrency(basePrice);
        }
    });
}

async function loadProcedureTypes() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/procedure-types`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (res.ok) {
            const list = await res.json();
            localStorage.setItem('procedure_types', JSON.stringify(list));
            renderProcedureTypes(list);
        } else {
            throw new Error('API Error');
        }
    } catch (e) {
        console.warn('Offline: Loading procedure types from localStorage', e);
        const stored = localStorage.getItem('procedure_types');
        const list = stored ? JSON.parse(stored) : [];
        renderProcedureTypes(list);
    }
}

function renderProcedureTypes(list) {
    const select = document.getElementById('prcdr-typ');
    if (!select) return;

    const curVal = select.value;
    select.innerHTML = '<option value="">-- اختر النوع --</option>';
    if (list && list.length > 0) {
        list.forEach(p => {
            select.add(new Option(`${p.procedureType}- ${p.procedureTypeName}`, p.procedureType));
        });
    }

    if (curVal) {
        select.value = curVal;
    }
}

let CACHED_USAGES = [];
window.openUsagesModal = openUsagesModal;
window.filterUsages = filterUsages;
window.openUnitsModal = openUnitsModal;

async function openUnitsModal(rowId) {
    CURRENT_ROW_TO_POPULATE = rowId;
    const codeElem = document.getElementById(`row-code-${rowId}`);
    const itemCode = codeElem ? codeElem.value.trim() : '';

    if (!itemCode) {
        appAlert("⚠️ يرجى اختيار الصنف أولاً قبل تحديد الوحدة.", "warning");
        return;
    }

    const modal = document.getElementById('modal-units');
    const tbody = document.getElementById('units-tbody');
    if (!modal || !tbody) return;

    modal.style.display = 'block';
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; padding:20px; color:#666;">⏳ جاري تحميل الوحدات...</td></tr>`;

    try {
        let units = [];
        if (navigator.onLine) {
            try {
                const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/item-units?itemCode=${encodeURIComponent(itemCode)}`, {
                    method: 'GET',
                    headers: getHeaders()
                });
                if (res.ok) {
                    units = await res.json();
                }
            } catch (err) {
                console.warn("Offline or error fetching item units from API, falling back to cache", err);
            }
        }

        if (!units || units.length === 0) {
            let itemsSource = CACHED_ITEMS || [];
            if (itemsSource.length === 0) {
                const prcdrType = parseInt(document.getElementById('prcdr-typ')?.value) || 1;
                const cached = await getFromDB('items_cache', `items_${prcdrType}`);
                if (cached && cached.items) itemsSource = cached.items;
            }
            const matchedItem = itemsSource.find(i => (i.itemCode || i.I_CODE) === itemCode);
            if (matchedItem) {
                const embeddedUnits = matchedItem.units || matchedItem.Units;
                if (Array.isArray(embeddedUnits) && embeddedUnits.length > 0) {
                    units = embeddedUnits;
                } else if (matchedItem.unit || matchedItem.UNIT) {
                    units = [{
                        unit: matchedItem.unit || matchedItem.UNIT,
                        pSize: matchedItem.pSize || matchedItem.P_SIZE || 1,
                        price: matchedItem.price ?? matchedItem.PRICE ?? 0
                    }];
                }
            }
        }

        tbody.innerHTML = '';
        if (!units || units.length === 0) {
            tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; padding:20px; color:red;">⚠️ لا توجد وحدات مسجلة لهذا الصنف.</td></tr>`;
            return;
        }

        units.forEach(u => {
            const tr = document.createElement('tr');
            const unitName = u.unit || u.UNIT || u.itmUnt || u.ITM_UNT || '';
            const pSize = u.pSize || u.P_SIZE || 1;
            const rawBasePrice = parseFloat(u.price ?? u.PRICE ?? u.iPrice ?? u.I_PRICE ?? 0) || 0;
            const convertedPrice = convertLocalPriceToSelectedCurrency(rawBasePrice);
            tr.innerHTML = `<td>${unitName}</td><td>${pSize}</td><td>${convertedPrice}</td>`;
            tr.onclick = () => selectUnit({ unit: unitName, pSize: pSize, price: convertedPrice, basePrice: rawBasePrice });
            tbody.appendChild(tr);
        });
    } catch (e) {
        console.error("Error loading item units:", e);
        tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; padding:20px; color:red;">⚠️ تعذر جلب وحدات الصنف.</td></tr>`;
    }
}

function selectUnit(unitData) {
    if (!CURRENT_ROW_TO_POPULATE) return;
    const rId = CURRENT_ROW_TO_POPULATE;

    const unitEl = document.getElementById(`row-unit-${rId}`);
    if (unitEl) {
        unitEl.value = unitData.unit || '';
        unitEl.readOnly = true;
    }

    const codeEl = document.getElementById(`row-code-${rId}`);
    if (codeEl) {
        codeEl.dataset.psize = unitData.pSize || 1;
    }

    const priceEl = document.getElementById(`row-price-${rId}`);
    if (priceEl) {
        const basePrice = unitData.basePrice ?? 0;
        priceEl.dataset.basePrice = basePrice;
        priceEl.value = convertLocalPriceToSelectedCurrency(basePrice);
    }

    closeModal('modal-units');
}

async function loadUsageMethods() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/usage-methods`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (res.ok) {
            const list = await res.json();
            localStorage.setItem('usage_methods', JSON.stringify(list));
            CACHED_USAGES = list;
        } else {
            throw new Error('API Error');
        }
    } catch (e) {
        console.warn('Offline: Loading usage methods from localStorage', e);
        const stored = localStorage.getItem('usage_methods');
        CACHED_USAGES = stored ? JSON.parse(stored) : [];
    }
}

function openUsagesModal(rowId) {
    CURRENT_ROW_TO_POPULATE = rowId;
    document.getElementById('modal-usages').style.display = 'block';
    renderUsagesFilter(CACHED_USAGES);
}

function filterUsages() {
    const term = document.getElementById('usage-search-input').value.toLowerCase();
    const filtered = CACHED_USAGES.filter(i =>
        (i.codeNo && i.codeNo.toString().toLowerCase().includes(term)) ||
        (i.codeName && i.codeName.toLowerCase().includes(term))
    );
    renderUsagesFilter(filtered);
}

function renderUsagesFilter(list) {
    const tbody = document.getElementById('usages-tbody');
    tbody.innerHTML = '';

    const limit = list.slice(0, 100);
    limit.forEach(i => {
        let tr = document.createElement('tr');
        tr.innerHTML = `<td>${i.codeNo}</td><td>${i.codeName}</td>`;
        tr.onclick = () => selectUsage(i);
        tbody.appendChild(tr);
    });
}

function selectUsage(usageData) {
    if (!CURRENT_ROW_TO_POPULATE) return;
    const rId = CURRENT_ROW_TO_POPULATE;

    const useInput = document.getElementById(`row-use-${rId}`);
    if (useInput) {
        useInput.value = usageData.codeName || '';
        useInput.dataset.mthduse = usageData.codeNo || '';
    }

    closeModal('modal-usages');
}

async function searchAdmission(docNo) {
    if (!docNo) return;
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/admissions`, {
            method: 'POST',
            headers: getHeaders()
        });
        if (res.ok) {
            const list = await res.json();
            await saveToDB('admissions', list);
            await handleFoundAdmission(list, docNo);
        } else {
            throw new Error('API Error');
        }
    } catch (e) {
        console.warn('Offline: Searching admissions from DB');
        const list = await getFromDB('admissions') || [];
        await handleFoundAdmission(list, docNo);
    }
}

async function handleFoundAdmission(list, docNo) {
    const admission = list.find(a => a.docNo == docNo);
    if (admission) await selectAdmission(admission.docNo, (admission.docSerial || admission.docSrl || "").toString());
    else appAlert("رقم الترقيد غير موجود", 'error');
}

async function openAdmModal() {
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
                throw new Error("HTTP " + res.status);
            }
        } catch (e) {
            console.warn("Offline: Fetching admissions from DB for modal");
            list = await getFromDB('admissions') || [];
        }

        window.CURRENT_ADM_LIST = list;
        const tbody = document.querySelector('#adm-list-table tbody');
        tbody.innerHTML = '';
        list.forEach(a => {
            let tr = document.createElement('tr');
            tr.innerHTML = `<td>${a.docNo}</td><td>${new Date(a.date).toLocaleDateString()}</td><td>${a.patientName}</td>`;
            tr.onclick = () => { selectAdmission(a.docNo, a.docSerial); closeModal('modal-adm'); };
            tbody.appendChild(tr);
        });
        document.getElementById('modal-adm').style.display = 'block';
    } catch (e) {
        appAlert("خطأ في جلب بيانات الترقيد", "error");
    }
}

function filterAdmissions() {
    const term = document.getElementById('adm-search-input').value.toLowerCase();
    const list = window.CURRENT_ADM_LIST || [];
    const filtered = list.filter(a =>
        (a.patientName && a.patientName.toLowerCase().includes(term)) ||
        (a.docNo && a.docNo.toString().includes(term))
    );
    const tbody = document.querySelector('#adm-list-table tbody');
    tbody.innerHTML = '';
    filtered.forEach(a => {
        let tr = document.createElement('tr');
        tr.innerHTML = `<td>${a.docNo}</td><td>${new Date(a.date).toLocaleDateString()}</td><td>${a.patientName}</td>`;
        tr.onclick = () => { selectAdmission(a.docNo, a.docSerial); closeModal('modal-adm'); };
        tbody.appendChild(tr);
    });
}

async function selectAdmission(no, srl) {
    if (!no) return;
    document.getElementById('adm-no-input').value = no;
    
    let srlStr = (srl || "").toString().trim();
    if (!srlStr || srlStr === "0") {
        const cachedAdmList = window.CURRENT_ADM_LIST || (await getFromDB('admissions')) || [];
        const matchedAdm = Array.isArray(cachedAdmList) ? cachedAdmList.find(a => a && a.docNo == no) : null;
        if (matchedAdm) {
            srlStr = (matchedAdm.docSerial || matchedAdm.docSrl || "").toString().trim();
        }
    }
    const cacheKey = srlStr ? `${no}_${srlStr}` : `${no}`;

    try {
        let details = null;
        if (navigator.onLine && srlStr && srlStr !== "0") {
            try {
                const res = await fetch(`${getBaseApiUrl()}/VitalSigns/admissions/details?docNo=${no}&docSrl=${srlStr}`, {
                    method: 'POST',
                    headers: getHeaders()
                });

                if (res.ok) {
                    details = await res.json();
                    const cacheObj = { ...details, cacheKey, docNo: no, docSrl: srlStr, docSerial: srlStr };
                    await saveToDB('patients_details', cacheObj, false);
                    details = cacheObj;
                }
            } catch (e) {
                console.warn("Offline or fetch error: Fetching patient details from DB", e);
            }
        }

        if (!details) {
            const detailsList = await getFromDB('patients_details') || [];
            const listArr = Array.isArray(detailsList) ? detailsList : [detailsList];
            details = listArr.find(d => 
                d && (
                    (cacheKey && d.cacheKey === cacheKey) ||
                    (srlStr && srlStr !== "0" && (d.docSrl == srlStr || d.docSerial == srlStr))
                )
            ) || listArr.find(d => d && no && d.docNo == no);
        }

        if (!details) throw new Error("لا توجد بيانات محفوظة لهذا الترقيد. يرجى فتحه مرة واحدة أثناء توفر الإنترنت.");

        const finalSrl = (srlStr && srlStr !== "0") ? srlStr : (details.docSrl || details.docSerial || "").toString();
        CURRENT_ADMISSION = { ...details, docNo: no, docSrl: finalSrl, docSerial: finalSrl };

        setVal('patient-no', details.patientNo);
        setVal('patient-name', details.patientName);
        setVal('doctor-no', details.dctrNo || details.doctorNo || '');
        setVal('doctor-name', details.doctorName || '');
        setVal('p-room', details.roomNo);
        setVal('p-bed', details.bedNo);
        setVal('p-dept', details.deptNo || '');
        setVal('p-gender', details.gender == 1 ? "ذكر" : "أنثى");
        setVal('p-age', details.age || '');
        setVal('p-adm-date', details.admDate ? new Date(details.admDate).toLocaleDateString() : '');

        document.getElementById('patient-info-section').style.display = 'block';

        // Only show table-area if a procedure type is already selected (e.g. during an edit/load)
        const prcdrTyp = document.getElementById('prcdr-typ').value;
        if (prcdrTyp) {
            document.getElementById('table-area').style.display = 'block';
        } else {
            document.getElementById('table-area').style.display = 'none';
        }

        // Focus on procedure type after selection
        document.getElementById('prcdr-typ').focus();

    } catch (e) {
        appAlert("فشل استرجاع تفاصيل الترقيد: " + e.message, "error");
    }
}

function onProcedureTypeChanged() {
    const procedureTypeStr = document.getElementById('prcdr-typ').value;
    const procedureType = parseInt(procedureTypeStr);
    CACHED_ITEMS = [];

    const theadTr = document.getElementById('details-thead-tr');
    const tbody = document.getElementById('details-tbody');

    if (!procedureTypeStr) {
        document.getElementById('table-area').style.display = 'none';
        theadTr.innerHTML = '';
        tbody.innerHTML = '';
        return;
    }

    document.getElementById('table-area').style.display = 'block';
    tbody.innerHTML = '';
    DETAIL_ROWS_COUNT = 0;

    let html = '';
    if (procedureType === 2) {
        html = `
            <th style="width:160px;">كود الفحص</th>
            <th>اسم الفحص</th>
            <th>سعر الفحص</th>
            <th>العينة</th>
            <th style="width:80px;">العدد</th>
            <th style="width:140px;">التاريخ</th>
            <th>ملاحظة</th>
            <th style="width:50px;">🗑️</th>
        `;
    } else if (procedureType === 3) {
        html = `
            <th style="width:160px;">كود الأشعة</th>
            <th>اسم الأشعة</th>
            <th>سعر الأشعة</th>
            <th style="width:80px;">العدد</th>
            <th style="width:140px;">التاريخ</th>
            <th>ملاحظة</th>
            <th style="width:50px;">🗑️</th>
        `;
    } else if (procedureType === 1) {
        html = `
            <th style="width:160px;">رقم الصنف</th>
            <th>اسم الصنف</th>
            <th>السعر</th>
            <th>الوحدة</th>
            <th style="width:80px;">العدد</th>
            <th>طريقة الاستخدام</th>
            <th style="width:80px;">المدة</th>
            <th style="width:90px;">نوع المدة</th>
            <th style="width:50px;">🗑️</th>
        `;
    } else {
        html = `
            <th style="width:160px;">رقم الإجراء</th>
            <th>اسم الإجراء</th>
            <th>السعر</th>
            <th style="width:80px;">العدد</th>
            <th>ملاحظات</th>
            <th style="width:50px;">🗑️</th>
         `;
    }

    theadTr.innerHTML = html;
    addNewDetailRow();
}

function addNewDetailRow() {
    const procedureType = parseInt(document.getElementById('prcdr-typ').value);
    const tbody = document.getElementById('details-tbody');

    DETAIL_ROWS_COUNT++;
    const rowId = DETAIL_ROWS_COUNT;

    const tr = document.createElement('tr');
    tr.id = `detail-row-${rowId}`;

    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    if (procedureType === 2) {
        tr.innerHTML = `
            <td>
                <div class="input-with-btn">
                    <button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button>
                    <input type="text" id="row-code-${rowId}" readonly>
                </div>
            </td>
            <td><input type="text" id="row-name-${rowId}" readonly></td>
            <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" readonly></td>
            <td><input type="text" id="row-unit-${rowId}" readonly></td>
            <td><input type="number" id="row-qty-${rowId}" value="1"></td>
            <td><input type="date" id="row-date-${rowId}" value="${todayStr}"></td>
            <td><input type="text" id="row-note-${rowId}" placeholder="ملاحظة..."></td>
            <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
        `;
    } else if (procedureType === 3) {
        tr.innerHTML = `
            <td>
                <div class="input-with-btn">
                    <button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button>
                    <input type="text" id="row-code-${rowId}" readonly>
                </div>
            </td>
            <td><input type="text" id="row-name-${rowId}" readonly></td>
            <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" readonly></td>
            <td><input type="number" id="row-qty-${rowId}" value="1"></td>
            <td><input type="date" id="row-date-${rowId}" value="${todayStr}"></td>
            <td><input type="text" id="row-note-${rowId}" placeholder="ملاحظة..."></td>
            <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
        `;
    } else if (procedureType === 1) {
        tr.innerHTML = `
            <td>
                <div class="input-with-btn">
                     <button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button>
                     <input type="text" id="row-code-${rowId}">
                </div>
            </td>
            <td><input type="text" id="row-name-${rowId}"></td>
            <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" oninput="onManualPriceInput(${rowId})" onblur="onManualPriceBlur(${rowId})"></td>
            <td>
                <div class="input-with-btn">
                    <button class="mini-search-btn" onclick="openUnitsModal(${rowId})">🔍</button>
                    <input type="text" id="row-unit-${rowId}" readonly>
                </div>
            </td>
            <td><input type="number" id="row-qty-${rowId}" value="1"></td>
            <td>
                <div class="input-with-btn">
                     <button class="mini-search-btn" onclick="openUsagesModal(${rowId})">🔍</button>
                     <input type="text" id="row-use-${rowId}" oninput="this.removeAttribute('data-mthduse')">
                </div>
            </td>
            <td><input type="number" id="row-duration-${rowId}" style="width:70px;" placeholder="المدة"></td>
            <td>
                <select id="row-durtyp-${rowId}" style="width:80px;">
                    <option value="">-- اختر --</option>
                    <option value="1">يوم</option>
                    <option value="2">شهر</option>
                    <option value="3">سنة</option>
                </select>
            </td>
            <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
        `;
    } else {
        tr.innerHTML = `
            <td>
                <div class="input-with-btn">
                     <button class="mini-search-btn" onclick="openItemsModal(${rowId})">🔍</button>
                     <input type="text" id="row-code-${rowId}">
                </div>
            </td>
            <td><input type="text" id="row-name-${rowId}"></td>
            <td><input type="text" inputmode="decimal" dir="ltr" style="text-align:center;" id="row-price-${rowId}" oninput="onManualPriceInput(${rowId})" onblur="onManualPriceBlur(${rowId})"></td>
            <td><input type="number" id="row-qty-${rowId}" value="1"></td>
            <td><input type="text" id="row-note-${rowId}"></td>
            <td><button class="btn btn-secondary" onclick="removeDetailRow(${rowId})" style="padding:5px;">❌</button></td>
        `;
    }
    tbody.appendChild(tr);
}

function removeDetailRow(rowId) {
    const tr = document.getElementById(`detail-row-${rowId}`);
    if (tr) tr.remove();
}

async function openItemsModal(rowId) {
    CURRENT_ROW_TO_POPULATE = rowId;
    const prcdrSelect = document.getElementById('prcdr-typ');
    const procedureType = parseInt(prcdrSelect ? prcdrSelect.value : '');

    if (!procedureType || isNaN(procedureType)) {
        appAlert("⚠️ يرجى اختيار (نوع الإجراء الطبي) من الترويسة أعلى الصفحة أولاً.", 'warning');
        if (prcdrSelect) prcdrSelect.focus();
        return;
    }

    document.getElementById('modal-items-title').innerText = procedureType === 2 ? 'قائمة الفحوصات' : procedureType === 3 ? 'قائمة الأشعة' : 'قائمة الإجراءات';

    const thead = document.getElementById('items-thead-tr');
    if (procedureType === 2) {
        thead.innerHTML = `<th>كود</th><th>اسم الفحص</th><th>العينة</th>`;
    } else {
        thead.innerHTML = `<th>كود</th><th>اسم الإجراء</th>`;
    }

    document.getElementById('modal-items').style.display = 'block';
    document.getElementById('items-tbody').innerHTML = `<tr><td colspan="3" style="text-align:center; padding:20px; color:#666;">⏳ جاري تحميل القائمة...</td></tr>`;

    try {
        let items = [];
        let isOnlineSuccess = false;

        if (navigator.onLine) {
            try {
                const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/items?procedureType=${procedureType}`, {
                    method: 'GET',
                    headers: getHeaders()
                });

                if (res.ok) {
                    items = await res.json();
                    isOnlineSuccess = true;
                    if (items && items.length > 0) {
                        await saveToDB('items_cache', { items, cacheKey: `items_${procedureType}` }, false);
                    }
                } else {
                    const errText = await res.text();
                    console.error("API error fetching items:", res.status, errText);
                }
            } catch (e) {
                console.warn("Fetch error, switching to local DB", e);
            }
        }

        if (!isOnlineSuccess || !items || items.length === 0) {
            const cached = await getFromDB('items_cache', `items_${procedureType}`);
            if (cached && cached.items && cached.items.length > 0) {
                items = cached.items;
            }
        }

        CACHED_ITEMS = items || [];
        if (CACHED_ITEMS.length === 0) {
            document.getElementById('items-tbody').innerHTML = `<tr><td colspan="3" style="text-align:center; padding:20px; color:red;">⚠️ لا توجد بيانات مسجلة لهذا الإجراء حالياً.</td></tr>`;
            return;
        }
        renderItemsFilter(CACHED_ITEMS);
    } catch (e) {
        console.error(e);
        appAlert("خطأ في الاتصال بالسيرفر: " + e.message, "error");
    }
}

async function preloadAllItems() {
    try {
        const stored = localStorage.getItem('procedure_types');
        const list = stored ? JSON.parse(stored) : [];
        let types = list.map(p => parseInt(p.procedureType)).filter(t => !isNaN(t));
        if (types.length === 0) {
            types = [1, 2, 3, 4, 5];
        }
        for (const type of types) {
            const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/items?procedureType=${type}`, {
                method: 'GET', headers: getHeaders()
            });
            if (res.ok) {
                const items = await res.json();
                await saveToDB('items_cache', { items, cacheKey: `items_${type}` }, false);
            }
        }
        console.log("All doctor items preloaded to cache.");
    } catch (e) { }
}

function filterItems() {
    const term = document.getElementById('item-search-input').value.toLowerCase();
    const filtered = CACHED_ITEMS.filter(i =>
        (i.itemCode && i.itemCode.toLowerCase().includes(term)) ||
        (i.itemName && i.itemName.toLowerCase().includes(term))
    );
    renderItemsFilter(filtered);
}

function renderItemsFilter(list) {
    const procedureType = parseInt(document.getElementById('prcdr-typ').value);
    const tbody = document.getElementById('items-tbody');
    tbody.innerHTML = '';

    const limit = list.slice(0, 100);
    limit.forEach(i => {
        let tr = document.createElement('tr');
        const code = i.itemCode || i.I_CODE || i.item_CODE || '';
        const name = i.itemName || i.I_NAME || i.item_NAME || '';
        const sample = i.sampleType || i.SAMPLE_TYPE || '-';

        if (procedureType === 2) {
            tr.innerHTML = `<td>${code}</td><td>${name}</td><td>${sample}</td>`;
        } else {
            tr.innerHTML = `<td>${code}</td><td>${name}</td>`;
        }
        tr.onclick = () => selectItem(i);
        tbody.appendChild(tr);
    });
}

async function selectItem(itemData) {
    if (!CURRENT_ROW_TO_POPULATE) return;
    const rId = CURRENT_ROW_TO_POPULATE;
    const procedureTypeNow = parseInt(document.getElementById('prcdr-typ').value);
    const itemCode = itemData.itemCode || itemData.I_CODE || itemData.item_CODE || '';
    const itemPSize = parseFloat(itemData.pSize || itemData.P_SIZE) || 1;

    // عندما يكون نوع الأمر أدوية (1): فحص صلاحية المستخدم ALLOW_DRG_ORDR_WITHOUT_QTY_CHK والكمية المتوفرة بشكل مستقل تماماً
    if (procedureTypeNow === 1 && itemCode && navigator.onLine) {
        try {
            const res = await fetch(`${getBaseApiUrl()}/DoctorOrder/check-item-qty?itemCode=${encodeURIComponent(itemCode)}&pSize=${encodeURIComponent(itemPSize)}`, {
                method: 'GET',
                headers: getHeaders()
            });
            if (res.ok) {
                const chk = await res.json();
                if (!chk.allowed) {
                    await appAlert(chk.message || "لا توجد كمية متوفرة من هذا الصنف، ولا يُسمح بإنزاله.", "error");
                    return;
                }
                if (chk.warning) {
                    await appAlert(chk.message || "تنبيه: لا توجد كمية متوفرة من هذا الصنف في المخزن.", "warning");
                }
            }
        } catch (e) {
            console.warn("Error checking drug item availability:", e);
        }
    }

    try {
        const codeElem = document.getElementById(`row-code-${rId}`);
        codeElem.value = itemCode;
        codeElem.dataset.psize = itemPSize;

        document.getElementById(`row-name-${rId}`).value = itemData.itemName || itemData.I_NAME || '';
        const priceEl = document.getElementById(`row-price-${rId}`);
        if (priceEl) {
            const rawBasePrice = parseFloat(itemData.price ?? itemData.PRICE ?? 0) || 0;
            priceEl.dataset.basePrice = rawBasePrice;
            priceEl.value = convertLocalPriceToSelectedCurrency(rawBasePrice);
        }

        if (document.getElementById(`row-unit-${rId}`)) {
            const unitEl = document.getElementById(`row-unit-${rId}`);
            const itemUnit = itemData.unit || itemData.UNIT || itemData.itmUnt || itemData.ITM_UNT || '';
            if (procedureTypeNow === 2) {
                // عرض اسم العينة للمستخدم (sampleType)
                unitEl.value = itemData.sampleType || itemData.SAMPLE_TYPE || '';
                // الاحتفاظ بالقيمة الأصلية (LAB) في data attribute للحفظ لاحقاً
                unitEl.dataset.saveUnit = itemUnit || 'LAB';
                unitEl.readOnly = true;
            } else {
                unitEl.value = itemUnit;
                unitEl.readOnly = true;
                delete unitEl.dataset.saveUnit;
            }
        }
    } catch (e) { }

    closeModal('modal-items');

    const allRows = document.querySelectorAll('#details-tbody tr');
    const isLastRow = allRows[allRows.length - 1].id === `detail-row-${rId}`;
    if (isLastRow) {
        addNewDetailRow();
    }
}

function closeModal(id) { document.getElementById(id).style.display = 'none'; }

async function saveOrder() {
    const admNoInput = getInt('adm-no-input');
    const currentSrl = CURRENT_ADMISSION ? (CURRENT_ADMISSION.docSrl || CURRENT_ADMISSION.docSerial || CURRENT_ADMISSION.docSrlAdmt || CURRENT_ADMISSION.doc_srl || "").toString().trim() : "";
    if (admNoInput > 0 && (!CURRENT_ADMISSION || CURRENT_ADMISSION.docNo != admNoInput || !currentSrl || currentSrl === "0")) {
        await searchAdmission(admNoInput);
    }

    if (!CURRENT_ADMISSION && !IS_EDIT_MODE) return appAlert("يرجى اختيار مريض أولاً", "error");

    const procedureType = document.getElementById('prcdr-typ').value;
    if (!procedureType) {
        appAlert("يرجى اختيار نوع الإجراء الطبي أولاً", "warning");
        document.getElementById('prcdr-typ').focus();
        return;
    }

    let ageVal = getVal('p-age');
    let genderVal = getVal('p-gender') === "ذكر" ? 1 : 2;

    if (CURRENT_ADMISSION) {
        ageVal = CURRENT_ADMISSION.age || ageVal;
        genderVal = parseInt(CURRENT_ADMISSION.gender) || genderVal;
    }

    const dto = {
        branchNo: getInt('branch-list'),
        procedureType: parseInt(procedureType) || 1,
        docNo: getInt('doc-no') || 1,
        docDate: getVal('doc-date'),
        docTime: `2000-01-01T${getVal('doc-time')}`,
        priorityNo: getInt('prorty-no') || 1,

        docNoAdmission: getInt('adm-no-input'),
        docSrlAdmission: CURRENT_ADMISSION ? ((CURRENT_ADMISSION.docSrl || CURRENT_ADMISSION.docSerial || CURRENT_ADMISSION.docSrlAdmt || CURRENT_ADMISSION.doc_srl || "0").toString()) : "0",
        patientNo: getVal('patient-no'),
        patientName: getVal('patient-name') || (CURRENT_ADMISSION ? (CURRENT_ADMISSION.patientName || '') : ''),
        roomSer: CURRENT_ADMISSION ? (parseInt(CURRENT_ADMISSION.roomService) || 0) : 0,
        roomNo: CURRENT_ADMISSION ? (parseInt(CURRENT_ADMISSION.roomNo) || 0) : 0,
        deptNo: CURRENT_ADMISSION ? (parseInt(CURRENT_ADMISSION.deptNo) || 0) : 0,
        buildNo: CURRENT_ADMISSION ? (parseInt(CURRENT_ADMISSION.buldNo) || 0) : 0,
        bedNo: CURRENT_ADMISSION ? (parseInt(CURRENT_ADMISSION.bedNo) || 0) : 0,
        gender: genderVal,
        age: ageVal,
        ageType: CURRENT_ADMISSION ? (parseInt(CURRENT_ADMISSION.ageType) || 0) : 0,
        doctorNo: getVal('doctor-no') || (CURRENT_ADMISSION ? CURRENT_ADMISSION.dctrNo : ""),
        doctorName: getVal('doctor-name') || (CURRENT_ADMISSION ? (CURRENT_ADMISSION.doctorName || '') : ''),

        notes: getVal('doc-dsc'),
        refNo: getVal('ref-no'),
        curCode: getVal('cur-code') || getDefaultCurrencyCode(),
        curRate: getSelectedCurrencyRate(),

        details: []
    };

    // If we are editing an existing record, include its serial in the body too
    if (CURRENT_ORDER_SRL && !CURRENT_ORDER_SRL.toString().startsWith('local_')) {
        dto.docSrl = CURRENT_ORDER_SRL.toString();
    }

    const allRows = document.querySelectorAll('#details-tbody tr');
    allRows.forEach(tr => {
        const id = tr.id.split('-')[2];
        const codeElement = document.getElementById(`row-code-${id}`);

        if (codeElement && codeElement.value.trim() !== "") {
            const useInput = document.getElementById(`row-use-${id}`);
            const detailItem = {
                itemCode: codeElement.value,
                pSize: codeElement.dataset.psize ? parseFloat(codeElement.dataset.psize) : 1,
                price: document.getElementById(`row-price-${id}`) ? parseFormattedNumber(document.getElementById(`row-price-${id}`).value) : 0,
                // للفحوصات (2): يُحفظ القيمة الأصلية (LAB) من data-save-unit وليس ما يظهر للمستخدم
                unit: (() => {
                    const el = document.getElementById(`row-unit-${id}`);
                    if (!el) return 'NA';
                    return parseInt(procedureType) === 2
                        ? (el.dataset.saveUnit || 'LAB')
                        : (el.value || 'NA');
                })(),
                quantity: document.getElementById(`row-qty-${id}`) ? parseFloat(document.getElementById(`row-qty-${id}`).value) : 1,
                expectedDate: document.getElementById(`row-date-${id}`) ? document.getElementById(`row-date-${id}`).value : new Date().toISOString().split('T')[0],
                notes: document.getElementById(`row-note-${id}`) ? document.getElementById(`row-note-${id}`).value : "",
                mthdUse: useInput && useInput.dataset.mthduse ? parseInt(useInput.dataset.mthduse) : null,
                mthdUseDsc: useInput ? useInput.value : "",
                durtion: document.getElementById(`row-duration-${id}`) && document.getElementById(`row-duration-${id}`).value.trim() !== "" ? parseFloat(document.getElementById(`row-duration-${id}`).value) : null,
                durTyp: document.getElementById(`row-durtyp-${id}`) && document.getElementById(`row-durtyp-${id}`).value !== "" ? parseInt(document.getElementById(`row-durtyp-${id}`).value) : null
            };
            dto.details.push(detailItem);
        }
    });

    if (dto.details.length === 0) {
        return appAlert("يجب إضافة إجراء واحد (أشعة/فحوصات) على الأقل في الجدول قبل الحفظ", "error");
    }

    try {
        const isEdit = CURRENT_ORDER_SRL && !CURRENT_ORDER_SRL.toString().startsWith('local_');
        const method = 'POST';
        const url = isEdit
            ? `${getBaseApiUrl()}/DoctorOrder/update/${CURRENT_ORDER_SRL}`
            : `${getBaseApiUrl()}/DoctorOrder`;

        if (!navigator.onLine) {
            if (CURRENT_ORDER_SRL && CURRENT_ORDER_SRL.toString().startsWith('local_')) {
                const localId = parseInt(CURRENT_ORDER_SRL.toString().replace('local_', ''));
                await updateUnsyncedDoctorOrder(localId, dto);
            } else {
                await addUnsyncedDoctorOrder(url, method, dto, isEdit);
            }
            appAlert("⚠️ لا يتوفر اتصال بالإنترنت. تم حفظ الطلب محلياً في هاتفك وسيتم مزامنته عند توفر الشبكة.", 'warning');
            addNewOrder();
            return;
        }

        const isActuallyLocal = CURRENT_ORDER_SRL && CURRENT_ORDER_SRL.toString().startsWith('local_');

        const res = await fetch(url, {
            method: method,
            headers: getHeaders(),
            body: JSON.stringify(dto)
        });

        if (res.ok) {
            if (isActuallyLocal) {
                const localId = parseInt(CURRENT_ORDER_SRL.toString().replace('local_', ''));
                await removeUnsyncedDoctorOrder(localId);
            }
            const result = await res.json();
            appAlert(`✅ ${result.message}`, "success");
            addNewOrder();
            checkSyncStatus();
        } else {
            let errorMsg = 'حصل خطأ في الخادم';
            try {
                const errorData = await res.json();
                errorMsg = errorData.message || errorMsg;
            } catch (je) { }
            appAlert(`❌ فشل الحفظ: ${errorMsg}`, "error");
        }
    } catch (e) {
        console.error("Save Order Exception Details:", e);
        console.error("Payload was:", dto);
        const isEdit = CURRENT_ORDER_SRL && !CURRENT_ORDER_SRL.toString().startsWith('local_');
        const method = 'POST';
        const url = isEdit
            ? `${getBaseApiUrl()}/DoctorOrder/update/${CURRENT_ORDER_SRL}`
            : `${getBaseApiUrl()}/DoctorOrder`;

        if (CURRENT_ORDER_SRL && CURRENT_ORDER_SRL.toString().startsWith('local_')) {
            const localId = parseInt(CURRENT_ORDER_SRL.toString().replace('local_', ''));
            await updateUnsyncedDoctorOrder(localId, dto);
        } else {
            await addUnsyncedDoctorOrder(url, method, dto, isEdit);
        }
        appAlert("⚠️ تم حفظ الطلب محلياً (تعذر الاتصال بالسيرفر)", 'warning');
        addNewOrder();
    }
}
