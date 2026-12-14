/**
 * Настройки оформления сайта.
 *
 *  - background      — фон по умолчанию для всех (может задать админ);
 *  - users[id]       — личный фон пользователя (перекрывает общий);
 *  - profiles[id]    — личная карточка: иконка, баннер, акцент, подпись, даты визитов.
 *
 * Хранится в data/site-settings.json через jsonStore — значит автоматически
 * уезжает в облако Supabase и переживает рестарты Render.
 */
const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const PROFILE_TITLE_MAX = 32;
const PROFILE_TAGLINE_MAX = 120;

const DEFAULTS = {
    background: {
        url: '',
        fileKey: '',
        filePath: '',
        overlay: 0.55,
        version: 0,
    },
    users: {},
    profiles: {},
    updatedAt: null,
};

const store = createStore(dataPath('site-settings.json'), DEFAULTS);

function normalizeImage(raw) {
    const image = raw && typeof raw === 'object' ? raw : {};
    return {
        url: typeof image.url === 'string' ? image.url.trim() : '',
        fileKey: typeof image.fileKey === 'string' ? image.fileKey.trim() : '',
        filePath: typeof image.filePath === 'string' ? image.filePath.trim() : '',
        version: Number.isFinite(Number(image.version)) ? Number(image.version) : 0,
    };
}

function normalizeBackground(raw) {
    const bg = raw && typeof raw === 'object' ? raw : {};
    const image = normalizeImage(bg);
    const result = {
        ...image,
        overlay: Number.isFinite(Number(bg.overlay)) ? Number(bg.overlay) : 0.55,
    };
    result.overlay = Math.min(0.92, Math.max(0, result.overlay));
    return result;
}

function cleanText(value, max) {
    return String(value == null ? '' : value)
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

function cleanAccent(value) {
    const accent = String(value == null ? '' : value).trim();
    if (!accent) return '';
    if (!/^#[0-9a-f]{6}$/i.test(accent)) return '';
    return accent.toLowerCase();
}

function cleanDate(value) {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function emptyProfile() {
    return {
        title: '',
        tagline: '',
        accent: '',
        icon: normalizeImage(null),
        banner: normalizeImage(null),
        firstSeenAt: null,
        lastSeenAt: null,
        lastLoginAt: null,
        updatedAt: null,
    };
}

function normalizeProfile(raw) {
    const profile = raw && typeof raw === 'object' ? raw : {};
    return {
        title: cleanText(profile.title, PROFILE_TITLE_MAX),
        tagline: cleanText(profile.tagline, PROFILE_TAGLINE_MAX),
        accent: cleanAccent(profile.accent),
        icon: normalizeImage(profile.icon),
        banner: normalizeImage(profile.banner),
        firstSeenAt: cleanDate(profile.firstSeenAt),
        lastSeenAt: cleanDate(profile.lastSeenAt),
        lastLoginAt: cleanDate(profile.lastLoginAt),
        updatedAt: cleanDate(profile.updatedAt),
    };
}

function hasImage(image) {
    return Boolean(image && (image.fileKey || image.filePath || String(image.url || '').trim()));
}

function normalize() {
    const data = store.get();
    if (!data.background || typeof data.background !== 'object') data.background = {};
    if (!data.users || typeof data.users !== 'object' || Array.isArray(data.users)) data.users = {};
    if (!data.profiles || typeof data.profiles !== 'object' || Array.isArray(data.profiles)) {
        data.profiles = {};
    }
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

// ============= ПРОФИЛЬ ПОЛЬЗОВАТЕЛЯ =============

function ensureProfiles(data) {
    if (!data.profiles || typeof data.profiles !== 'object' || Array.isArray(data.profiles)) {
        data.profiles = {};
    }
    return data.profiles;
}

function getProfile(userId) {
    if (!userId) return emptyProfile();
    const entry = ensureProfiles(normalize())[String(userId)];
    return normalizeProfile(entry);
}

function setProfile(userId, patch) {
    const id = String(userId);
    return store.update((data) => {
        const profiles = ensureProfiles(data);
        const current = normalizeProfile(profiles[id]);
        const next = { ...current };
        const raw = patch && typeof patch === 'object' ? patch : {};

        if (raw.title !== undefined) next.title = cleanText(raw.title, PROFILE_TITLE_MAX);
        if (raw.tagline !== undefined) next.tagline = cleanText(raw.tagline, PROFILE_TAGLINE_MAX);
        if (raw.accent !== undefined) next.accent = cleanAccent(raw.accent);

        for (const kind of ['icon', 'banner']) {
            if (raw[kind] !== undefined) {
                const image = normalizeImage(raw[kind]);
                image.version = Number(current[kind].version || 0) + 1;
                next[kind] = image;
            }
        }

        next.updatedAt = new Date().toISOString();
        profiles[id] = next;
        data.updatedAt = next.updatedAt;
        return next;
    });
}

/** Отметить визит: первый заход, последний заход, последний вход через Discord. */
function touchProfile(userId, options = {}) {
    if (!userId) return emptyProfile();
    const id = String(userId);
    return store.update((data) => {
        const profiles = ensureProfiles(data);
        const current = normalizeProfile(profiles[id]);
        const now = new Date().toISOString();
        if (!current.firstSeenAt) current.firstSeenAt = now;
        current.lastSeenAt = now;
        if (options.login) current.lastLoginAt = now;
        profiles[id] = current;
        data.updatedAt = now;
        return current;
    });
}

/** Ссылка на личную картинку профиля или пустая строка. */
function getProfileImageUrl(userId, kind) {
    if (!userId || (kind !== 'icon' && kind !== 'banner')) return '';
    const image = getProfile(userId)[kind];
    if (!hasImage(image)) return '';
    if (image.url) return image.url;
    const id = encodeURIComponent(String(userId));
    return `/site/profile-image/${id}/${kind}?v=${Number(image.version) || 0}`;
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
    getProfile,
    setProfile,
    touchProfile,
    getProfileImageUrl,
    hasImage,
};
