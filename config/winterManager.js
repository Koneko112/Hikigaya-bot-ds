/**
 * Зимний сезонный модуль.
 *
 * Хранит прогресс заданий для роли "Любитель Ёлки" и кулдаун !nw.
 * Данные лежат в data/winter.json (через jsonStore, уходит в облако).
 */
const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const WINTER_FILE = dataPath('winter.json');
const store = createStore(WINTER_FILE, {});

const ROLE_NAME = 'Любитель Ёлки';
const SPECIAL_ROLE_NAME = 'Любит Егермейстер';

const QUEST = {
    messages: 30,
    works: 3,
    daily: 1,
};

const NW_AMOUNT = 100_000;
const NW_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function ensureUser(userId) {
    const id = String(userId);
    const data = store.get();
    if (!data[id] || typeof data[id] !== 'object') {
        data[id] = {
            messages: 0,
            works: 0,
            daily: 0,
            claimedAt: null,
            lastNwAt: null,
            nwTotal: 0,
        };
        store.markDirty();
    }

    const user = data[id];
    for (const [key, value] of Object.entries({
        messages: 0,
        works: 0,
        daily: 0,
        claimedAt: null,
        lastNwAt: null,
        nwTotal: 0,
    })) {
        if (user[key] === undefined) {
            user[key] = value;
            store.markDirty();
        }
    }
    return user;
}

function getProgress(userId) {
    const user = ensureUser(userId);
    return {
        messages: Number(user.messages) || 0,
        works: Number(user.works) || 0,
        daily: Number(user.daily) || 0,
        claimedAt: user.claimedAt || null,
        lastNwAt: user.lastNwAt || null,
        nwTotal: Number(user.nwTotal) || 0,
    };
}

function questDone(progress) {
    return progress.messages >= QUEST.messages
        && progress.works >= QUEST.works
        && progress.daily >= QUEST.daily;
}

function missing(progress) {
    const list = [];
    if (progress.messages < QUEST.messages) {
        list.push(`сообщения: ${progress.messages}/${QUEST.messages}`);
    }
    if (progress.works < QUEST.works) {
        list.push(`!work: ${progress.works}/${QUEST.works}`);
    }
    if (progress.daily < QUEST.daily) {
        list.push(`!daily: ${progress.daily}/${QUEST.daily}`);
    }
    return list;
}

function bump(userId, field, amount = 1) {
    if (!['messages', 'works', 'daily'].includes(field)) return getProgress(userId);
    const user = ensureUser(userId);
    user[field] = Math.max(0, (Number(user[field]) || 0) + Number(amount || 0));
    store.markDirty();
    return getProgress(userId);
}

function markClaimed(userId) {
    const user = ensureUser(userId);
    if (!user.claimedAt) {
        user.claimedAt = new Date().toISOString();
        store.markDirty();
    }
    return getProgress(userId);
}

function canClaimNw(userId) {
    const progress = getProgress(userId);
    if (!progress.lastNwAt) return { ok: true, msLeft: 0, progress };
    const passed = Date.now() - new Date(progress.lastNwAt).getTime();
    const msLeft = Math.max(0, NW_COOLDOWN_MS - passed);
    return { ok: msLeft === 0, msLeft, progress };
}

function markNwClaim(userId, amount = NW_AMOUNT) {
    const user = ensureUser(userId);
    user.lastNwAt = new Date().toISOString();
    user.nwTotal = (Number(user.nwTotal) || 0) + Number(amount || 0);
    store.markDirty();
    return getProgress(userId);
}

function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const parts = [];
    if (days) parts.push(`${days} д`);
    if (hours) parts.push(`${hours} ч`);
    if (minutes || parts.length === 0) parts.push(`${minutes} мин`);
    return parts.join(' ');
}

module.exports = {
    ROLE_NAME,
    SPECIAL_ROLE_NAME,
    QUEST,
    NW_AMOUNT,
    NW_COOLDOWN_MS,
    getProgress,
    questDone,
    missing,
    bump,
    markClaimed,
    canClaimNw,
    markNwClaim,
    formatDuration,
};
