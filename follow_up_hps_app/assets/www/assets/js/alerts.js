// alerts.js

let ONLY_UNREAD = true;
let CAN_ACK_ALERTS = false;
let IS_SYSTEM_ADMIN = false;

document.addEventListener('DOMContentLoaded', async () => {
    checkAuth();
    await loadMyAlertPermissions();
    await loadAlerts();
});

async function loadMyAlertPermissions() {
    try {
        const res = await fetch(`${getBaseApiUrl()}/Alerts/my-permissions`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (res.ok) {
            const p = await res.json();
            CAN_ACK_ALERTS = !!p.canAckAlerts;
            IS_SYSTEM_ADMIN = !!p.isSystemAdmin;
        }
    } catch (_) {
        const auth = typeof getAuthData === 'function' ? getAuthData() : null;
        IS_SYSTEM_ADMIN = !!(auth && (auth.UserId == '1' || auth.IsAdmin == '1'));
        CAN_ACK_ALERTS = IS_SYSTEM_ADMIN;
    }

    const permBtn = document.getElementById('btn-alert-perms');
    if (permBtn && IS_SYSTEM_ADMIN) {
        permBtn.style.display = 'inline-block';
    }
}

window.onNewClinicalAlertReceived = function () {
    loadAlerts();
};

function setAlertFilter(unreadOnly) {
    ONLY_UNREAD = unreadOnly;
    document.getElementById('tab-unread').classList.toggle('active', unreadOnly);
    document.getElementById('tab-all').classList.toggle('active', !unreadOnly);
    loadAlerts();
}

async function loadAlerts() {
    const container = document.getElementById('alerts-container');
    if (!container) return;

    container.innerHTML = '<div style="text-align:center; padding:30px; color:#64748b;">⏳ جاري تحميل التنبيهات...</div>';

    try {
        const res = await fetch(`${getBaseApiUrl()}/Alerts?unreadOnly=${ONLY_UNREAD}`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const list = await res.json();
        renderAlerts(list);
    } catch (e) {
        container.innerHTML = `<div style="text-align:center; padding:30px; color:#c62828;">تعذر تحميل التنبيهات: ${e.message}</div>`;
    }
}

function renderAlerts(list) {
    const container = document.getElementById('alerts-container');
    container.innerHTML = '';

    if (!list || list.length === 0) {
        container.innerHTML = `
            <div class="card" style="text-align:center; padding:40px 20px; color:#64748b;">
                <div style="font-size:40px; margin-bottom:10px;">✅</div>
                <p style="margin:0; font-size:15px;">لا توجد تنبيهات سريرية ${ONLY_UNREAD ? 'نشطة حالياً' : 'مسجلة'}.</p>
            </div>
        `;
        return;
    }

    const riskLabels = {
        'HIGH': 'حرج 🔴',
        'MEDIUM': 'متوسط 🟠',
        'LOW_MEDIUM': 'منخفض-متوسط 🟡'
    };

    list.forEach(a => {
        const isAcked = a.status === 2;
        const card = document.createElement('div');
        card.className = `alert-card risk-${a.riskLevel} ${isAcked ? 'acked' : ''}`;

        const dt = a.createdAt ? new Date(a.createdAt).toLocaleString('ar-YE') : '';
        const loc = (a.roomNo && a.roomNo !== '0') ? `غرفة ${a.roomNo} | سرير ${a.bedNo || '-'}` : '';
        const pTitle = a.patientName ? `${a.patientName} (${a.patientNo})` : `مريض رقم: ${a.patientNo}`;

        let footerHtml = '';
        if (isAcked) {
            const ackTime = a.ackAt ? new Date(a.ackAt).toLocaleTimeString('ar-YE') : '';
            const ackWho = a.ackByName ? `بواسطة: ${a.ackByName}` : '';
            footerHtml = `<span class="ack-done">✅ تم الاطلاع ${ackWho} ${ackTime ? '(' + ackTime + ')' : ''}</span>`;
        } else if (CAN_ACK_ALERTS) {
            footerHtml = `<button class="btn-ack" onclick="ackAlert(${a.id})">✅ تم الاطلاع / جاري المتابعة</button>`;
        }

        card.innerHTML = `
            <div class="alert-top">
                <div>
                    <div class="alert-patient">${pTitle}</div>
                    <div class="alert-meta">${loc ? loc + ' • ' : ''}${dt}</div>
                </div>
                <span class="alert-badge badge-${a.riskLevel}">NEWS2: ${a.news2Score} — ${riskLabels[a.riskLevel] || a.riskLevel}</span>
            </div>
            <div class="alert-reason">${a.reasonSummary || ''}</div>
            ${footerHtml ? `<div class="alert-footer">${footerHtml}</div>` : ''}
        `;
        container.appendChild(card);
    });
}

async function ackAlert(id) {
    if (!CAN_ACK_ALERTS) return;
    try {
        const res = await fetch(`${getBaseApiUrl()}/Alerts/ack/${id}`, {
            method: 'POST',
            headers: getHeaders()
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'فشل تأكيد الاستلام');
        await loadAlerts();
        if (typeof refreshUnreadAlertsBadge === 'function') {
            refreshUnreadAlertsBadge();
        }
    } catch (e) {
        appAlert(e.message, 'error');
    }
}
