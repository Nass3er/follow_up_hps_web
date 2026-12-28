// alert_permissions.js

let ALL_USERS = [];

document.addEventListener('DOMContentLoaded', async () => {
    checkAuth();

    const auth = typeof getAuthData === 'function' ? getAuthData() : null;
    if (!auth || (auth.UserId != '1' && auth.IsAdmin != '1')) {
        appAlert('هذه الشاشة متاحة لمدير النظام فقط', 'error');
        setTimeout(() => { window.location.href = 'index.html'; }, 1200);
        return;
    }

    await loadUsers();
});

function goBack() {
    if (window.history.length > 1) window.history.back();
    else window.location.href = 'index.html';
}

async function loadUsers() {
    const container = document.getElementById('users-list-container');
    try {
        const res = await fetch(`${getBaseApiUrl()}/Alerts/permissions/users`, {
            method: 'GET',
            headers: getHeaders()
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'فشل تحميل المستخدمين');

        ALL_USERS = Array.isArray(data) ? data : [];
        renderUsers(ALL_USERS);
    } catch (e) {
        container.innerHTML = `<div style="text-align:center; padding:25px; color:#c62828;">${e.message}</div>`;
    }
}

function filterUsers() {
    const term = (document.getElementById('user-search-input')?.value || '').toLowerCase();
    const filtered = ALL_USERS.filter(u =>
        (u.userName && u.userName.toLowerCase().includes(term)) ||
        (u.userId && u.userId.toString().includes(term))
    );
    renderUsers(filtered);
}

function renderUsers(list) {
    const container = document.getElementById('users-list-container');
    container.innerHTML = '';

    if (!list || list.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:20px; color:#64748b;">لا يوجد مستخدمون مطابقون.</div>';
        return;
    }

    list.forEach(u => {
        const row = document.createElement('div');
        row.className = 'user-perm-row';

        const rightHtml = u.isAdmin
            ? '<span class="admin-badge">مدير النظام (تلقائي)</span>'
            : `<label class="switch">
                   <input type="checkbox" ${u.canAckAlerts ? 'checked' : ''} onchange="togglePermission(${u.userId}, this.checked, this)">
                   <span class="slider"></span>
               </label>`;

        row.innerHTML = `
            <div class="user-info-col">
                <div class="user-name">${u.userName || ('مستخدم #' + u.userId)}</div>
                <div class="user-id-sub">رقم المستخدم: ${u.userId}</div>
            </div>
            ${rightHtml}
        `;
        container.appendChild(row);
    });
}

async function togglePermission(userId, canAckAlerts, checkboxEl) {
    try {
        const res = await fetch(`${getBaseApiUrl()}/Alerts/permissions/set`, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({ userId, canAckAlerts })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'فشل حفظ الصلاحية');

        const item = ALL_USERS.find(x => x.userId === userId);
        if (item) item.canAckAlerts = canAckAlerts;
    } catch (e) {
        checkboxEl.checked = !canAckAlerts;
        appAlert(e.message, 'error');
    }
}
