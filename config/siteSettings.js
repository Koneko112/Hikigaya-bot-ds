/**
 * Настройки оформления сайта.
 *
 *  - background  — фон по умолчанию для всех (может задать админ);
 *  - users[id]   — личный фон пользователя (перекрывает общий).
 *
 * Хранится в data/site-settings.json через jsonStore — значит автоматически
 * уезжает в облако Supabase и переживает рестарты Render.
 */
const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const DEFAULTS = {
    background: {
        url: '',
        fileKey: '',
        filePath: '',
        overlay: 0.55,
        version: 0,
    },
    users: {},
    updatedAt: null,
};

const store = createStore(dataPath('site-settings.json'), DEFAULTS);

function normalizeBackground(raw) {
    const bg = raw && typeof raw === 'object' ? raw : {};
    const result = {
        url: typeof bg.url === 'string' ? bg.url : '',
        fileKey: typeof bg.fileKey === 'string' ? bg.fileKey : '',
        filePath: typeof bg.filePath === 'string' ? bg.filePath : '',
        overlay: Number.isFinite(Number(bg.overlay)) ? Number(bg.overlay) : 0.55,
        version: Number.isFinite(Number(bg.version)) ? Number(bg.version) : 0,
    };
    result.overlay = Math.min(0.92, Math.max(0, result.overlay));
    return result;
}

function hasImage(bg) {
    return Boolean(bg && (bg.fileKey || bg.filePath || String(bg.url || '').trim()));
}

function normalize() {
    const data = store.get();
    if (!data.background || typeof data.background !== 'object') data.background = {};
    if (!data.users || typeof data.users !== 'object' || Array.isArray(data.users)) data.users = {};
    data.background = normalizeBackground(data.background);
    return data;
}

function getSettings() {
    return normalize();
}

function getGlobalBackground() {
    return normalizeBackground(normalize().background);
}

function getUserBackground(userId) {
    if (!userId) return null;
    const entry = normalize().users[String(userId)];
    if (!entry) return null;
    const bg = normalizeBackground(entry);
    return hasImage(bg) ? bg : null;
}

/** Что реально показываем пользователю: его личный фон или общий. */
function getEffectiveBackground(userId) {
    return getUserBackground(userId) || getGlobalBackground();
}

function bump(bg, patch) {
    const next = { ...bg, ...patch };
    next.overlay = Math.min(0.92, Math.max(0, Number(next.overlay)));
    if (!Number.isFinite(next.overlay)) next.overlay = 0.55;
    next.version = Number(bg.version || 0) + 1;
    return next;
}

function setGlobalBackground(patch) {
    return store.update((data) => {
        if (!data.background || typeof data.background !== 'object') data.background = {};
        data.background = bump(normalizeBackground(data.background), patch);
        data.updatedAt = new Date().toISOString();
        return data;
    });
}

function resetGlobalBackground() {
    return setGlobalBackground({ url: '', fileKey: '', filePath: '' });
}

function setUserBackground(userId, patch) {
    const id = String(userId);
    return store.update((data) => {
        if (!data.users || typeof data.users !== 'object') data.users = {};
        const current = normalizeBackground(data.users[id]);
        const next = bump(current, patch);
        data.users[id] = next;
        data.updatedAt = new Date().toISOString();
        return data;
    });
}

function resetUserBackground(userId) {
    const id = String(userId);
    return store.update((data) => {
        if (!data.users || typeof data.users !== 'object') return data;
        delete data.users[id];
        data.updatedAt = new Date().toISOString();
        return data;
    });
}

module.exports = {
    getSettings,
    getGlobalBackground,
    getUserBackground,
    getEffectiveBackground,
    setGlobalBackground,
    resetGlobalBackground,
    setUserBackground,
    resetUserBackground,
};
