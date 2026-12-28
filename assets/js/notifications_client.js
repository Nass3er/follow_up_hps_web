// notifications_client.js - SignalR + FCM Bridge for WebView & PWA

let ALERT_HUB_CONNECTION = null;
let LAST_KNOWN_UNREAD_COUNT = null;

function getHubUrl() {
    return getBaseApiUrl().replace(/\/api\/?$/, '') + '/hubs/alerts';
}

// Called by Flutter WebView or on page load if token is cached
window.registerFcmTokenFromFlutter = async function (fcmToken, doctorNo = '') {
    if (!fcmToken) return;
    localStorage.setItem('flutter_fcm_token', fcmToken);
    if (doctorNo) localStorage.setItem('flutter_doctor_no', doctorNo);
    await syncFcmTokenWithServer();
};

async function syncFcmTokenWithServer() {
    const fcmToken = localStorage.getItem('flutter_fcm_token');
    const authToken = getToken();
    if (!fcmToken || !authToken) return;

    try {
        await fetch(`${getBaseApiUrl()}/Alerts/register-device`, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({
                fcmToken: fcmToken,
                doctorNo: localStorage.getItem('flutter_doctor_no') || '',
                deviceSerial: typeof getDeviceSerial === 'function' ? getDeviceSerial() : ''
            })
        });
    } catch (e) {
        console.warn('FCM token sync deferred:', e);
    }
}

async function refreshUnreadAlertsBadge() {
    const badge = document.getElementById('alerts-badge');
    if (!getToken()) return;

    try {
        const res = await fetch(`${getBaseApiUrl()}/Alerts/unread-count`, {
            method: 'GET',
            headers: getHeaders()
        });
        if (!res.ok) return;
        const data = await res.json();
        const count = data.count || 0;

        if (badge) {
            if (count > 0) {
                badge.innerText = count > 99 ? '99+' : count;
                badge.style.display = 'inline-flex';
            } else {
                badge.style.display = 'none';
            }
        }

        if (LAST_KNOWN_UNREAD_COUNT !== null && count > LAST_KNOWN_UNREAD_COUNT) {
            playAlertBeep();
        }
        LAST_KNOWN_UNREAD_COUNT = count;
    } catch (e) {
        // Ignore offline errors
    }
}

function playAlertBeep() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.4);
    } catch (_) { }
}

function showInAppAlertToast(alert) {
    if (!alert) return;
    playAlertBeep();

    let toast = document.getElementById('clinical-alert-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'clinical-alert-toast';
        toast.style.cssText = [
            'position:fixed', 'top:14px', 'left:50%', 'transform:translateX(-50%)',
            'z-index:99999', 'width:92%', 'max-width:440px',
            'background:#b71c1c', 'color:#fff', 'border-radius:12px',
            'padding:12px 14px', 'box-shadow:0 8px 24px rgba(0,0,0,0.28)',
            'font-family:Tajawal,sans-serif', 'cursor:pointer', 'direction:rtl'
        ].join(';');
        toast.onclick = () => { window.location.href = 'alerts.html'; };
        document.body.appendChild(toast);
    }

    const isHigh = alert.riskLevel === 'HIGH' || alert.RiskLevel === 'HIGH';
    toast.style.background = isHigh ? '#b71c1c' : '#e65100';
    const score = alert.news2Score ?? alert.News2Score ?? '';
    const pName = alert.patientName || alert.PatientName || `مريض ${alert.patientNo || alert.PatientNo || ''}`;
    const room = alert.roomNo || alert.RoomNo;
    const bed = alert.bedNo || alert.BedNo;
    const loc = (room && room !== '0') ? ` | غرفة ${room} سرير ${bed || ''}` : '';
    const reason = alert.reasonSummary || alert.ReasonSummary || '';

    toast.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong style="font-size:14px;">${isHigh ? '🔴 تنبيه حرج' : '🟠 تنبيه سريري'} (NEWS2 = ${score})</strong>
            <span style="font-size:11px; background:rgba(255,255,255,0.2); padding:2px 8px; border-radius:10px;">عرض ⬅</span>
        </div>
        <div style="font-size:13px; font-weight:700;">${pName}${loc}</div>
        <div style="font-size:11.5px; opacity:0.95; margin-top:2px;">${reason}</div>
    `;
    toast.style.display = 'block';

    setTimeout(() => {
        if (toast) toast.style.display = 'none';
    }, 9000);
}

async function initRealtimeAlerts() {
    if (!getToken()) return;

    await syncFcmTokenWithServer();
    await refreshUnreadAlertsBadge();

    // Notify Flutter if bridge exists that WebView is authenticated
    try {
        if (window.HpsNativeBridge && typeof window.HpsNativeBridge.postMessage === 'function') {
            window.HpsNativeBridge.postMessage(JSON.stringify({ type: 'REQUEST_FCM_TOKEN' }));
        }
    } catch (_) { }

    // Connect SignalR if client library is available
    if (window.signalR && !ALERT_HUB_CONNECTION) {
        try {
            ALERT_HUB_CONNECTION = new window.signalR.HubConnectionBuilder()
                .withUrl(getHubUrl(), {
                    accessTokenFactory: () => getToken() || ''
                })
                .withAutomaticReconnect()
                .build();

            ALERT_HUB_CONNECTION.on('ReceiveClinicalAlert', (alert) => {
                refreshUnreadAlertsBadge();
                showInAppAlertToast(alert);

                // Forward to Flutter native bridge for local notification if needed
                try {
                    if (window.HpsNativeBridge && typeof window.HpsNativeBridge.postMessage === 'function') {
                        window.HpsNativeBridge.postMessage(JSON.stringify({ type: 'NEW_ALERT', alert }));
                    }
                } catch (_) { }

                if (typeof window.onNewClinicalAlertReceived === 'function') {
                    window.onNewClinicalAlertReceived(alert);
                }
            });

            await ALERT_HUB_CONNECTION.start();
            const authData = typeof getAuthData === 'function' ? getAuthData() : null;
            if (authData && authData.BranchNo) {
                await ALERT_HUB_CONNECTION.invoke('JoinBranchGroup', parseInt(authData.BranchNo));
            }
        } catch (err) {
            console.warn('SignalR connection fallback to polling:', err);
        }
    }

    // Lightweight polling fallback every 25s (works even if SignalR CDN is blocked)
    setInterval(refreshUnreadAlertsBadge, 25000);
}

document.addEventListener('DOMContentLoaded', () => {
    if (getToken()) {
        initRealtimeAlerts();
    }
});
