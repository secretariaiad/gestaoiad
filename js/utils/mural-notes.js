/**
 * Serialização, leitura e controle de recados não lidos do Mural (Quadro Branco Escolar)
 * Mantém 100% compatibilidade com a coluna `text` de `v2_notes`.
 */

export const MURAL_NOTE_PREFIX = '__IAD_NOTE_V2__:';

export const POSTIT_COLORS = [
    { id: 'yellow', label: 'Amarelo', bg: '#FEF08A', border: '#EAB308' },
    { id: 'orange', label: 'Laranja IAD', bg: '#FED7AA', border: '#F7941E' },
    { id: 'blue', label: 'Azul', bg: '#BAE6FD', border: '#0284C7' },
    { id: 'pink', label: 'Rosa', bg: '#FBCFE8', border: '#DB2777' },
    { id: 'green', label: 'Verde', bg: '#BBF7D0', border: '#16A34A' }
];

export function isSafeDataImageUrl(url) {
    return typeof url === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(url.trim());
}

export function isSafeDataAudioUrl(url) {
    return typeof url === 'string' && /^data:audio\/(webm|ogg|mp3|mpeg|wav|mp4|aac)(?:;[a-z0-9=.-]+)*;base64,[A-Za-z0-9+/=\s]+$/i.test(url.trim());
}

export function serializeMuralNote(payload = {}) {
    const clean = {
        kind: payload.kind || 'postit',
        color: payload.color || '#FEF08A',
        text: String(payload.text || '').trim(),
        caption: String(payload.caption || '').trim(),
        imageDataUrl: isSafeDataImageUrl(payload.imageDataUrl) ? payload.imageDataUrl.trim() : '',
        audioDataUrl: isSafeDataAudioUrl(payload.audioDataUrl) ? payload.audioDataUrl.trim() : '',
        durationSec: Number(payload.durationSec) || 0
    };
    return `${MURAL_NOTE_PREFIX}${JSON.stringify(clean)}`;
}

export function parseMuralNote(rawText) {
    const str = String(rawText || '');
    if (str.startsWith(MURAL_NOTE_PREFIX)) {
        try {
            const parsed = JSON.parse(str.slice(MURAL_NOTE_PREFIX.length));
            if (parsed && typeof parsed === 'object') {
                return {
                    kind: parsed.kind || 'postit',
                    color: parsed.color || '#FEF08A',
                    text: parsed.text || '',
                    caption: parsed.caption || '',
                    imageDataUrl: isSafeDataImageUrl(parsed.imageDataUrl) ? parsed.imageDataUrl.trim() : '',
                    audioDataUrl: isSafeDataAudioUrl(parsed.audioDataUrl) ? parsed.audioDataUrl.trim() : '',
                    durationSec: Number(parsed.durationSec) || 0,
                    legacy: false
                };
            }
        } catch (_) {}
    }
    return {
        kind: 'postit',
        color: '#FEF08A',
        text: str,
        caption: '',
        imageDataUrl: '',
        audioDataUrl: '',
        durationSec: 0,
        legacy: true
    };
}

export function getMuralUserKey(user) {
    if (!user || typeof user !== 'object') return 'anon';
    return String(user.email || user.id || user.nome || 'anon')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._@-]/g, '_');
}

export function getMuralSeenKey(user) {
    return `iad_v2_mural_seen_${getMuralUserKey(user)}`;
}

function parseTimestampMs(val) {
    if (!val) return NaN;
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) ? ms : NaN;
}

export function getUnreadMuralNotes(notes = [], user = null, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    const activeNotes = (notes || []).filter(n => n && n.active !== false);
    if (!activeNotes.length) return [];
    let lastSeen = '';
    try {
        lastSeen = storage?.getItem(getMuralSeenKey(user)) || '';
    } catch (_) {}
    if (!lastSeen) return activeNotes;
    const lastSeenMs = parseTimestampMs(lastSeen);
    return activeNotes.filter(n => {
        const noteMs = parseTimestampMs(n.created_at);
        if (Number.isFinite(noteMs) && Number.isFinite(lastSeenMs)) {
            return noteMs > lastSeenMs;
        }
        return String(n.created_at || '') > lastSeen;
    });
}

export function markMuralSeen(user = null, timestamp = new Date().toISOString(), storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
        storage?.setItem(getMuralSeenKey(user), timestamp);
    } catch (_) {}
}

export function getLatestMuralTimestamp(notes = [], fallback = new Date().toISOString()) {
    let maxMs = parseTimestampMs(fallback);
    if (!Number.isFinite(maxMs)) maxMs = Date.now();
    for (const n of (notes || [])) {
        if (!n || n.active === false) continue;
        const ms = parseTimestampMs(n.created_at);
        if (Number.isFinite(ms) && ms > maxMs) {
            maxMs = ms;
        }
    }
    return new Date(maxMs).toISOString();
}
