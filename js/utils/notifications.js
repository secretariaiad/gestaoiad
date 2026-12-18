/**
 * Controle local de notificações lidas por usuário.
 * Quando o usuário lê as notificações atuais, o ícone do sino desaparece
 * e só reaparece se surgir uma nova notificação ou se o conteúdo (signature) mudar.
 */

export function getNotificationUserKey(user) {
    if (!user || typeof user !== 'object') return 'anon';
    return String(user.email || user.id || user.nome || 'anon')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._@-]/g, '_');
}

export function getNotificationReadKey(user) {
    return `iad_v2_notif_read_${getNotificationUserKey(user)}`;
}

export function getNotificationSignature(notif) {
    return String(notif?.signature || `${notif?.title || ''}|${notif?.subtitle || ''}`);
}

export function getReadNotificationMap(user = null, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
        const raw = storage?.getItem(getNotificationReadKey(user));
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch (_) {}
    return {};
}

export function getUnreadNotifications(notifications = [], user = null, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    const list = Array.isArray(notifications) ? notifications : [];
    if (list.length === 0) return [];
    const readMap = getReadNotificationMap(user, storage);
    return list.filter(n => {
        if (!n || !n.id) return true;
        return readMap[n.id] !== getNotificationSignature(n);
    });
}

export function markNotificationsRead(notifications = [], user = null, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    const readMap = { ...getReadNotificationMap(user, storage) };
    const list = Array.isArray(notifications) ? notifications : [];
    for (const n of list) {
        if (n && n.id) {
            readMap[n.id] = getNotificationSignature(n);
        }
    }
    try {
        storage?.setItem(getNotificationReadKey(user), JSON.stringify(readMap));
    } catch (_) {}
    return readMap;
}
