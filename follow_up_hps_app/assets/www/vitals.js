// vitals.js - Offline First Vitals Controller
let NURSE_LIST = [];
let CURRENT_ADMISSION = null;
let SELECTED_TIME = "";
let lastFetchedData = [];
let CURRENT_DOC_SRL = null;

document.addEventListener('DOMContentLoaded', () => {
    checkAuth();

    const now = new Date();
    const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    if (document.getElementById('cur-day')) document.getElementById('cur-day').innerText = days[now.getDay()];

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    if (document.getElementById('cur-date')) document.getElementById('cur-date').innerText = `${year}/${month}/${day}`;
    if (document.getElementById('doc-date-input')) document.getElementById('doc-date-input').value = `${year}-${month}-${day}`;

    initData();

    document.getElementById('adm-no-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === 'Tab') {
            searchAdmission(e.target.value);
            e.preventDefault();
        }
    });

    document.getElementById('n-id')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === 'Tab') {
            const nurse = NURSE_LIST.find(n => n.empNo == e.target.value);
            if (nurse) document.getElementById('n-name').value = nurse.empName;
            else { appAlert("الممرض غير موجود", 'error'); document.getElementById('n-name').value = "ممرض غير معروف"; }
            e.preventDefault();
        }
    });

    document.getElementById('n-id')?.addEventListener('blur', (e) => {
        const val = parseInt(e.target.value) || 0;
        if (val > 0) {
            const nurse = NURSE_LIST.find(n => n.empNo == val);
            document.getElementById('n-name').value = nurse ? nurse.empName : "ممرض غير معروف";
        } else {
            document.getElementById('n-name').value = "";
        }
    });

    // Handle closing modal outside clicks
    window.onclick = function (event) {
        if (event.target.classList.contains('modal')) {
            event.target.style.display = "none";
        }
    }

    // Auto-select patient if coming from patient-dashboard
    const savedPatient = localStorage.getItem('selected_patient');
    if (savedPatient) {
        try {
            const details = JSON.parse(savedPatient);
            if (details) {
                details.docSrl = (details.docSrl || details.docSerial || details.docSrlAdmt || details.doc_srl || "").toString();
            }
            CURRENT_ADMISSION = details;
            document.getElementById('adm-no-input').value = details.docNo;
            renderPatientDetails(details);

            // Auto-load branches and nurses then show table
            initData().then(() => {
                // If branch is already in details, select it
                if (details.branchNo) {
                    const branchSelect = document.getElementById('branch-list');
                    if (branchSelect) branchSelect.value = details.branchNo;
                }
                return loadAndShowTable();
            }).then(() => {
                const pendingEdit = localStorage.getItem('edit_unsynced_vitals');
                if (pendingEdit) {
                    try {
                        const ref = JSON.parse(pendingEdit);
                        localStorage.removeItem('edit_unsynced_vitals');
                        setTimeout(() => { openEditModal(ref.localSrl); }, 150);
                    } catch (e) { }
                }
            });
            // Important: Clear it from localStorage so it doesn't persist to other pages 
            // or stick around after the user leaves this page.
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

async function initData() {
    loadBranches();
    fetchNurses();
}

async function loadBranches() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/branches`, {
            method: 'POST',
            headers: getHeaders()
        });
        if (!res.ok) {
            if (res.status === 401) logout();
            throw new Error('Network issues');
        }
        const list = await res.json();
        await saveToDB('branches', list);
        renderBranches(list);
    } catch (e) {
        console.warn('استخدام فروع الكاش المحلي');
        const list = await getFromDB('branches');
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

async function searchAdmission(docNo) {
    if (!docNo) return;
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/admissions`, {
            method: 'POST',
            headers: getHeaders()
        });
        const list = await res.json();
        await saveToDB('admissions', list);
        handleFoundAdmission(list, docNo);
    } catch (e) {
        console.warn('Offline mode for searchAdmission');
        const list = await getFromDB('admissions');
        handleFoundAdmission(list, docNo);
    }
}

function handleFoundAdmission(list, docNo) {
    if (!list) { appAlert('خطأ في الاتصال ولا توجد بيانات مخزنة', 'error'); return; }
    const admission = list.find(a => a.docNo == docNo);
    if (admission) selectAdmission(admission.docNo, admission.docSerial);
    else appAlert("رقم الترقيد غير موجود", 'error');
}

async function openAdmModal() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/admissions`, {
            method: 'POST',
            headers: getHeaders()
        });
        const list = await res.json();
        await saveToDB('admissions', list);
        renderAdmissionsTable(list);
    } catch (e) {
        console.warn('Offline mode for admissions modal');
        const list = await getFromDB('admissions');
        if (list && list.length > 0) renderAdmissionsTable(list);
        else alert("لا يتوفر اتصال بالإنترنت ولا توجد بيانات سابقة لترقيدات المرضى");
    }
}

function renderAdmissionsTable(list) {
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
    document.getElementById('adm-no-input').value = no;
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/admissions/details?docNo=${no}&docSrl=${srl}`, {
            method: 'POST',
            headers: getHeaders()
        });
        const details = await res.json();

        CURRENT_ADMISSION = { ...details, docNo: no, docSrl: srl, cacheKey: `${no}_${srl}` };
        await saveToDB('patients_details', [CURRENT_ADMISSION], false);
        renderPatientDetails(CURRENT_ADMISSION);

    } catch (e) {
        console.warn("Offline fetching patient details");
        const detailsList = await getFromDB('patients_details');
        const details = detailsList.find(d => d.cacheKey === `${no}_${srl}`);
        if (details) {
            CURRENT_ADMISSION = details;
            renderPatientDetails(CURRENT_ADMISSION);
        } else {
            appAlert("لا يتوفر اتصال بالإنترنت وليس لديك بيانات هذا المريض مخزنة محلياً", 'error');
        }
    }
}

function renderPatientDetails(details) {
    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
    setVal('p-name', details.patientName || details.patientNo);
    setVal('p-no', details.patientNo);
    setVal('p-age', details.age);
    setVal('p-room', details.roomNo);
    setVal('p-bed', details.bedNo);
    setVal('p-gender', details.gender == 1 ? "ذكر" : "أنثى");
    const tableArea = document.getElementById('table-area');
    if (tableArea) tableArea.style.display = 'none';
}

async function loadAndShowTable() {
    if (!CURRENT_ADMISSION) return appAlert("الرجاء اختيار مريض أولاً", 'warning');

    const docDate = document.getElementById('doc-date-input').value;
    const interval = parseInt(document.getElementById('time-interval').value) || 30;
    const cacheString = `${CURRENT_ADMISSION.patientNo}_${docDate}`;

    let savedData = [];
    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/history?patientNo=${CURRENT_ADMISSION.patientNo}&date=${docDate}`, {
            method: 'GET',
            headers: getHeaders()
        });

        if (!res.ok) {
            if (res.status == 401) return logout();
            throw new Error();
        }

        savedData = await res.json();
        // Save to DB in separate try-catch so failing to save locally doesn't clear the table
        try {
            await saveToDB('vitals_history', [{ cacheKey: cacheString, data: savedData }], false);
        } catch (dbErr) {
            console.error("Local caching failed", dbErr);
        }

    } catch (e) {
        console.warn("Offline loading history");
        try {
            const record = await getFromDB('vitals_history', cacheString);
            if (record && record.data) {
                savedData = record.data;
            }
        } catch (dbErr) {
            console.error("Error reading cache", dbErr);
        }
    }

    // Now inject any unsynced local changes dynamically so user sees them offline!
    const unsynced = await getFromDB('unsynced_vitals');
    if (unsynced && unsynced.length > 0) {
        // filter unsynced items belonging to this patient and date
        const localItems = unsynced.filter(u => u.dto.patientNo == CURRENT_ADMISSION.patientNo && u.dto.docTime.startsWith(`2000-01-01T`));
        localItems.forEach(u => {
            const timePart = u.dto.docTime.split('T')[1];
            // Override or push into saved data
            const existingIndex = savedData.findIndex(d => d.docTime && d.docTime.split('T')[1] === timePart);
            let localFormat = {
                docSrl: u.dto.docSrl || `local_${u.id}`,
                docTime: u.dto.docTime,
                temperature: u.dto.temperature,
                pulseRate: u.dto.pulseRate,
                respirationRate: u.dto.respirationRate,
                spO2: u.dto.spO2,
                bloodPressureOne: u.dto.bloodPressureOne,
                bloodPressureTwo: u.dto.bloodPressureTwo,
                nurseEmpNo: u.dto.nurseEmpNo,
                notes: u.dto.notes
            };
            if (existingIndex >= 0) savedData[existingIndex] = localFormat;
            else savedData.push(localFormat);
        });
    }

    lastFetchedData = Array.isArray(savedData) ? savedData : [];

    // UI processing for table
    let timeSlots = [];
    for (let totalMin = 0; totalMin < 24 * 60; totalMin += interval) {
        let h = Math.floor(totalMin / 60);
        let m = totalMin % 60;
        timeSlots.push(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:00`);
    }

    lastFetchedData.forEach(item => {
        if (item.docTime) {
            let savedTime = item.docTime.split('T')[1];
            if (!timeSlots.includes(savedTime)) { timeSlots.push(savedTime); }
        }
    });

    timeSlots.sort();
    const tbody = document.querySelector('#vitals-table tbody');
    tbody.innerHTML = '';

    timeSlots.forEach(time => {
        const record = lastFetchedData.find(d => d.docTime && d.docTime.split('T')[1] === time);
        const tr = document.createElement('tr');

        if (record) {
            tr.className = "saved-row";
            if (record.docSrl && record.docSrl.toString().startsWith('local_')) tr.style.borderRight = "5px solid #e67e22"; // highlight unsynced

            const nScore = record.news2Score ?? record.News2Score;
            const nRisk = record.riskLevel ?? record.RiskLevel;
            let news2Badge = '';
            if (nScore !== null && nScore !== undefined) {
                const badgeColors = {
                    'HIGH': 'background:#ffebee; color:#c62828; border:1px solid #ef9a9a;',
                    'MEDIUM': 'background:#fff3e0; color:#e65100; border:1px solid #ffcc80;',
                    'LOW_MEDIUM': 'background:#fffde7; color:#f57f17; border:1px solid #fff59d;',
                    'LOW': 'background:#e8f5e9; color:#2e7d32; border:1px solid #a5d6a7;'
                };
                const styleStr = badgeColors[nRisk] || badgeColors['LOW'];
                news2Badge = `<div style="margin-top:3px;"><span style="${styleStr} padding:1px 6px; border-radius:10px; font-size:10.5px; font-weight:700;">NEWS2: ${nScore}</span></div>`;
            }

            tr.innerHTML = `
                <td><b>${time}</b>${news2Badge}</td>
                <td>${record.temperature || '-'}</td>
                <td>${record.pulseRate || '-'}</td>
                <td>${record.respirationRate || '-'}</td>
                <td>${record.spO2 || '-'}</td>
                <td>${record.bloodPressureOne || '-'}/${record.bloodPressureTwo || '-'}</td>
                <td>
                    <div style="display: flex; gap: 2px; width: 100%;">
                        <button class="btn-edit" style="flex:1; padding: 5px; font-size: 14px; margin:0;" onclick="openEditModal('${record.docSrl}')">✏️</button>
                        <button class="btn-delete" style="flex:1; padding: 5px; font-size: 14px; background: #e74c3c; color: white; border: none; border-radius: 4px; margin:0; cursor:pointer;" onclick="deleteVitalSign('${record.docSrl}')">🗑️</button>
                    </div>
                </td>
            `;
        } else {
            tr.innerHTML = `
                <td>${time}</td>
                <td style="color:#aaa">-</td><td style="color:#aaa">-</td><td style="color:#aaa">-</td><td style="color:#aaa">-</td><td style="color:#aaa">-</td>
                <td>
                    <button class="btn-add" style="width:100%; padding: 5px; font-size: 14px;" onclick="openVitalsModal('${time}')">➕</button>
                </td>
            `;
        }
        tbody.appendChild(tr);
    });

    document.getElementById('table-area').style.display = 'block';
}

function openEditModal(docSrl) {
    CURRENT_DOC_SRL = docSrl;
    const record = lastFetchedData.find(d => d.docSrl == docSrl);

    if (record) {
        SELECTED_TIME = record.docTime.split('T')[1];
        document.getElementById('vitals-title').innerText = "تعديل علامات الساعة " + SELECTED_TIME;

        document.getElementById('n-id').value = record.nurseEmpNo || "";
        findNurseName(record.nurseEmpNo);

        document.getElementById('v-temp').value = record.temperature || "";
        document.getElementById('v-pulse').value = record.pulseRate || "";
        document.getElementById('v-resp').value = record.respirationRate || "";
        document.getElementById('v-spo2').value = record.spO2 || "";
        document.getElementById('v-bp1').value = record.bloodPressureOne || "";
        document.getElementById('v-bp2').value = record.bloodPressureTwo || "";
        document.getElementById('v-oxygen').value = (record.onOxygen || record.OnOxygen) ? "1" : "0";
        document.getElementById('v-consciousness').value = (record.consciousness || record.Consciousness || "A");
        document.getElementById('v-notes').value = record.notes || "";

        updateLiveNews2Banner();
        document.getElementById('modal-vitals').style.display = 'block';
    } else {
        appAlert("تعذر العثور على بيانات السجل", 'error');
    }
}

function findNurseName(empNo) {
    if (!empNo) return;
    const nurse = NURSE_LIST.find(n => n.empNo == empNo);
    document.getElementById('n-name').value = nurse ? nurse.empName : "ممرض غير معروف";
}

async function fetchNurses() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/staff/nurses`, {
            method: 'POST',
            headers: getHeaders()
        });
        if (res.ok) {
            NURSE_LIST = await res.json();
            await saveToDB('nurses', NURSE_LIST);
        }
    } catch (e) {
        console.warn("Offline fallback for nurses");
        NURSE_LIST = await getFromDB('nurses') || [];
    }
}

function openNurseModal() {
    const tbody = document.querySelector('#nurse-list-table tbody');
    tbody.innerHTML = '';
    NURSE_LIST.forEach(n => {
        let tr = document.createElement('tr');
        tr.innerHTML = `<td>${n.empNo}</td><td>${n.empName}</td>`;
        tr.onclick = () => {
            document.getElementById('n-id').value = n.empNo;
            document.getElementById('n-name').value = n.empName;
            closeModal('modal-nurse');
        };
        tbody.appendChild(tr);
    });
    document.getElementById('modal-nurse').style.display = 'block';
}

function openVitalsModal(time) {
    if (!CURRENT_ADMISSION) return appAlert("اختر مريضاً أولاً", 'warning');
    if (!document.getElementById('branch-list').value) return appAlert("يرجى اختيار الفرع", 'warning');

    CURRENT_DOC_SRL = null;
    SELECTED_TIME = time;

    document.getElementById('vitals-title').innerText = "تسجيل علامات الساعة " + time;

    document.getElementById('v-temp').value = "";
    document.getElementById('v-pulse').value = "";
    document.getElementById('v-resp').value = "";
    document.getElementById('v-spo2').value = "";
    document.getElementById('v-bp1').value = "";
    document.getElementById('v-bp2').value = "";
    document.getElementById('v-oxygen').value = "0";
    document.getElementById('v-consciousness').value = "A";
    document.getElementById('v-notes').value = "";

    updateLiveNews2Banner();
    document.getElementById('modal-vitals').style.display = 'block';
}

async function saveVitals() {
    let currentMethod = 'POST';
    if (!CURRENT_ADMISSION) {
        appAlert("⚠️ الرجاء اختيار مريض أولاً", 'warning');
        return;
    }

    let isUpdate = false;
    let dto = null;
    let url = '';

    try {
        const getValue = (id) => parseFloat(document.getElementById(id).value) || 0;

        // If docSrl contains local_, it means it's an offline generated ID that hasn't synced yet, 
        // we can't do a real PUT update on server. We treat it as POST/Offline re-update.
        const isActuallyLocal = CURRENT_DOC_SRL && CURRENT_DOC_SRL.toString().startsWith('local_');
        isUpdate = CURRENT_DOC_SRL !== null && !isActuallyLocal;

        currentMethod = 'POST';

        const rawDocSrlAdmt = CURRENT_ADMISSION.docSrl || CURRENT_ADMISSION.docSrlAdmt || CURRENT_ADMISSION.docSerial || CURRENT_ADMISSION.doc_srl;
        const docSrlAdmtStr = (rawDocSrlAdmt || "").toString();

        if (!docSrlAdmtStr || docSrlAdmtStr === "0") {
            appAlert("⚠️ لم يتم العثور على رقم الترقيد (docSrlAdmt). الرجاء إعادة اختيار المريض.", 'error');
            return;
        }

        const nurseEmpNoVal = parseInt(document.getElementById('n-id').value) || 0;
        if (!nurseEmpNoVal) {
            appAlert("⚠️ لا يمكن الحفظ! حقل رقم الممرض إجباري. الرجاء اختيار أو إدخال رقم الممرض.", 'warning');
            return;
        }

        if (!NURSE_LIST || NURSE_LIST.length === 0) {
            await fetchNurses();
        }

        const validNurse = (NURSE_LIST || []).find(n => n.empNo == nurseEmpNoVal);
        if (!validNurse) {
            document.getElementById('n-name').value = "ممرض غير معروف";
            appAlert(`⚠️ لا يمكن الحفظ! رقم الممرض المدخل (${nurseEmpNoVal}) غير موجود ضمن قائمة الممرضين المعتمدين. الرجاء التحقق من الرقم.`, 'error');
            return;
        } else {
            document.getElementById('n-name').value = validNurse.empName;
        }

        dto = {
            docSrl: isUpdate ? (parseInt(CURRENT_DOC_SRL) || 0) : 0,
            branchNo: parseInt(document.getElementById('branch-list').value) || 0,
            docNo: (document.getElementById('adm-no-input').value || CURRENT_ADMISSION.docNo || "").toString(),
            docSrlAdmt: docSrlAdmtStr,
            patientNo: CURRENT_ADMISSION.patientNo ? CURRENT_ADMISSION.patientNo.toString() : "",
            age: CURRENT_ADMISSION.age ? CURRENT_ADMISSION.age.toString() : "",
            ageType: parseInt(CURRENT_ADMISSION.ageType) || 0,
            roomNo: parseInt(CURRENT_ADMISSION.roomNo) || 0,
            bedNo: parseInt(CURRENT_ADMISSION.bedNo) || 0,
            roomSer: (CURRENT_ADMISSION.roomService || CURRENT_ADMISSION.roomSer || "0").toString(),
            buildingNo: parseInt(CURRENT_ADMISSION.buldNo || CURRENT_ADMISSION.buildingNo) || 0,
            docTime: `2000-01-01T${SELECTED_TIME}`,
            nurseEmpNo: parseInt(document.getElementById('n-id').value) || 0,
            temperature: getValue('v-temp'),
            pulseRate: getValue('v-pulse'),
            respirationRate: getValue('v-resp'),
            spO2: getValue('v-spo2'),
            bloodPressureOne: getValue('v-bp1'),
            bloodPressureTwo: getValue('v-bp2'),
            onOxygen: document.getElementById('v-oxygen')?.value === '1',
            consciousness: document.getElementById('v-consciousness')?.value || 'A',
            notes: document.getElementById('v-notes').value || ""
        };

        if (!dto.temperature && !dto.pulseRate && !dto.respirationRate && !dto.spO2 && !dto.bloodPressureOne && !dto.bloodPressureTwo && !dto.notes.trim()) {
            appAlert("⚠️ لا يمكن الحفظ! يجب إدخال علامة حيوية واحدة على الأقل أو كتابة ملاحظة.", 'warning');
            return;
        }

        url = isUpdate
            ? `${getBaseApiUrl()}/VitalSigns/update/${CURRENT_DOC_SRL}`
            : `${getBaseApiUrl()}/VitalSigns`;

        if (!navigator.onLine) {
            // OfFLINE SAVING OR UPDATING LOCAL
            if (isActuallyLocal) {
                const localId = parseInt(CURRENT_DOC_SRL.toString().replace('local_', ''));
                await updateUnsyncedVital(localId, dto);
            } else {
                await addUnsyncedVital(url, currentMethod, dto, isUpdate);
            }
            appAlert("⚠️ لا يتوفر اتصال بالإنترنت. تم حفظ القيم في هاتفك مؤقتاً وسيتم مزامنتها لاحقاً عند توفر الشبكة.", 'warning');
            closeModal('modal-vitals');
            CURRENT_DOC_SRL = null;
            checkSyncStatus();
            loadAndShowTable();
            return;
        }

        const res = await fetch(url, {
            method: currentMethod,
            headers: getHeaders(),
            body: JSON.stringify(dto)
        });

        if (res.ok) {
            if (isActuallyLocal) {
                const localId = parseInt(CURRENT_DOC_SRL.toString().replace('local_', ''));
                await removeUnsyncedVital(localId);
            }
            appAlert(isUpdate ? "✅ تم التعديل بنجاح" : "✅ تم الحفظ بنجاح", 'success');
            closeModal('modal-vitals');
            CURRENT_DOC_SRL = null;
            checkSyncStatus();
            loadAndShowTable();
        } else {
            try {
                const jsonErr = await res.json();
                let errorMessages = [];
                if (jsonErr.errors) {
                    for (const key in jsonErr.errors) { errorMessages.push(`- ${key}: ${jsonErr.errors[key].join(', ')}`); }
                } else if (jsonErr.message) {
                    errorMessages.push(jsonErr.message);
                } else {
                    errorMessages.push(JSON.stringify(jsonErr, null, 2));
                }
                appAlert(`❌ فشلت العملية (${res.status}):\n${errorMessages.join('\n')}`, 'error');
            } catch (e) {
                const errText = await res.text();
                appAlert(`❌ فشلت العملية (${res.status}):\n${errText}`, 'error');
            }
        }
    } catch (error) {
        console.error("Fetch error caught in saveVitals:", error);

        // If the server is unreachable (even if wifi is ON)
        if (error.name === 'TypeError' || error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
            console.warn("Server unavailable. Falling back to offline local save.");
            if (CURRENT_DOC_SRL && CURRENT_DOC_SRL.toString().startsWith('local_')) {
                const localId = parseInt(CURRENT_DOC_SRL.toString().replace('local_', ''));
                await updateUnsyncedVital(localId, dto);
            } else {
                await addUnsyncedVital(url, currentMethod, dto, isUpdate);
            }
            appAlert("⚠️ السيرفر غير متاح حالياً! تم حفظ القيم في الجوال مؤقتاً وسيتم مزامنتها لاحقاً.", 'warning');
            closeModal('modal-vitals');
            CURRENT_DOC_SRL = null;
            checkSyncStatus();
            loadAndShowTable();
        } else {
            appAlert(`⚠️ خطأ غير متوقع: ${error.message}`, 'error');
        }
    }
}

async function deleteVitalSign(docSrl) {
    const isConfirmed = await appConfirm("هل أنت متأكد من حذف هذا السجل؟");
    if (!isConfirmed) return;

    if (docSrl.toString().startsWith('local_')) {
        // Unsynced offline document
        const id = parseInt(docSrl.toString().replace('local_', ''));
        await removeUnsyncedVital(id);
        appAlert("✅ تم الحذف من السجلات المؤقتة بنجاح", 'success');
        checkSyncStatus();
        loadAndShowTable();
        return;
    }

    if (!navigator.onLine) {
        appAlert("⚠️ لا يمكن حذف سجل تم مزامنته سابقاً بدون اتصال. يرجى الاتصال بالسيرفر أولاً.", 'warning');
        return;
    }

    try {
        const res = await fetch(`${getBaseApiUrl()}/VitalSigns/delete/${docSrl}`, {
            method: 'POST',
            headers: getHeaders()
        });

        if (res.ok) {
            appAlert("✅ تم الحذف بنجاح من قاعدة البيانات", 'success');
            loadAndShowTable();
        } else {
            const err = await res.text();
            appAlert(`❌ فشل الحذف: ${err}`, 'error');
        }
    } catch (e) {
        console.error("Delete Error", e);
        appAlert("⚠️ خطأ في الاتصال بالخادم أثناء محاولة الحذف", 'error');
    }
}

function calculateNews2Client() {
    const temp = parseFloat(document.getElementById('v-temp')?.value) || 0;
    const pulse = parseFloat(document.getElementById('v-pulse')?.value) || 0;
    const resp = parseFloat(document.getElementById('v-resp')?.value) || 0;
    const spo2 = parseFloat(document.getElementById('v-spo2')?.value) || 0;
    const bp1 = parseFloat(document.getElementById('v-bp1')?.value) || 0;
    const onOxygen = document.getElementById('v-oxygen')?.value === '1';
    const consciousness = document.getElementById('v-consciousness')?.value || 'A';

    let total = 0;
    let hasSingle3 = false;
    const add = (pts) => {
        if (pts <= 0) return;
        total += pts;
        if (pts === 3) hasSingle3 = true;
    };

    if (resp > 0) add(resp <= 8 ? 3 : resp <= 11 ? 1 : resp <= 20 ? 0 : resp <= 24 ? 2 : 3);
    if (spo2 > 0) add(spo2 <= 91 ? 3 : spo2 <= 93 ? 2 : spo2 <= 95 ? 1 : 0);
    if (onOxygen) add(2);
    if (bp1 > 0) add(bp1 <= 90 ? 3 : bp1 <= 100 ? 2 : bp1 <= 110 ? 1 : bp1 <= 219 ? 0 : 3);
    if (pulse > 0) add(pulse <= 40 ? 3 : pulse <= 50 ? 1 : pulse <= 90 ? 0 : pulse <= 110 ? 1 : pulse <= 130 ? 2 : 3);
    if (consciousness !== 'A') add(3);
    if (temp > 0) add(temp <= 35.0 ? 3 : temp <= 36.0 ? 1 : temp <= 38.0 ? 0 : temp <= 39.0 ? 1 : 2);

    let risk = 'LOW', label = 'منخفض 🟢', bg = '#e8f5e9', border = '#a5d6a7', color = '#1b5e20';
    if (total >= 7) {
        risk = 'HIGH'; label = 'حرج 🔴'; bg = '#ffebee'; border = '#ef9a9a'; color = '#b71c1c';
    } else if (total >= 5) {
        risk = 'MEDIUM'; label = 'متوسط 🟠'; bg = '#fff3e0'; border = '#ffcc80'; color = '#e65100';
    } else if (hasSingle3) {
        risk = 'LOW_MEDIUM'; label = 'منخفض-متوسط 🟡'; bg = '#fffde7'; border = '#fff59d'; color = '#f57f17';
    }
    return { total, risk, label, bg, border, color };
}

function updateLiveNews2Banner() {
    const banner = document.getElementById('news2-live-banner');
    const textEl = document.getElementById('news2-live-text');
    if (!banner || !textEl) return;
    const res = calculateNews2Client();
    banner.style.background = res.bg;
    banner.style.borderColor = res.border;
    banner.style.color = res.color;
    textEl.innerText = `مؤشر الخطورة (NEWS2): ${res.total} — ${res.label}`;
}

document.addEventListener('DOMContentLoaded', () => {
    ['v-temp', 'v-pulse', 'v-resp', 'v-spo2', 'v-bp1', 'v-oxygen', 'v-consciousness'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', updateLiveNews2Banner);
            el.addEventListener('change', updateLiveNews2Banner);
        }
    });
});

function closeModal(id) { document.getElementById(id).style.display = 'none'; }
