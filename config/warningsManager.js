const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const WARNINGS_FILE = dataPath('warnings.json');
const store = createStore(WARNINGS_FILE, { guilds: {} });

function normalize() {
    const data = store.get();
    let changed = false;

    if (!data.guilds || typeof data.guilds !== 'object') {
        data.guilds = {};
        changed = true;
    }

    for (const guild of Object.values(data.guilds)) {
        if (!guild.users || typeof guild.users !== 'object') {
            guild.users = {};
            changed = true;
        }
    }

    if (changed) store.markDirty();
    return data;
}

function getUserWarnings(guildId, userId) {
    const data = normalize();
    const guild = data.guilds[String(guildId)];
    if (!guild || !guild.users) return [];
    return guild.users[String(userId)] || [];
}

/** Предупреждения за последние N дней. При days = 0 — все предупреждения. */
function getRecentWarnings(guildId, userId, days) {
    const warnings = getUserWarnings(guildId, userId);
    const span = Number(days);
    if (!Number.isFinite(span) || span <= 0) return warnings;

    const cutoff = Date.now() - span * 24 * 60 * 60 * 1000;
    return warnings.filter((warning) => Number(warning.timestamp || 0) >= cutoff);
}

function countRecentWarnings(guildId, userId, days) {
    return getRecentWarnings(guildId, userId, days).length;
}

/** Предупреждения, выданные автомодерацией (moderator = 'automod'). */
function getAutomodWarnings(guildId, userId, days) {
    return getRecentWarnings(guildId, userId, days)
        .filter((warning) => String(warning.moderator) === 'automod');
}

function countAutomodWarnings(guildId, userId, days) {
    return getAutomodWarnings(guildId, userId, days).length;
}

/** Сбросить только автоматические страйки, ручные варны остаются. */
function clearAutomodWarnings(guildId, userId) {
    const warnings = ensureGuildUser(guildId, userId);
    const kept = warnings.filter((warning) => String(warning.moderator) !== 'automod');
    const removed = warnings.length - kept.length;
    if (!removed) return 0;

    warnings.length = 0;
    warnings.push(...kept);
    store.markDirty();
    return removed;
}

function ensureGuildUser(guildId, userId) {
    const data = normalize();
    const guildKey = String(guildId);
    const userKey = String(userId);

    if (!data.guilds[guildKey]) data.guilds[guildKey] = { users: {} };
    if (!data.guilds[guildKey].users) data.guilds[guildKey].users = {};
    if (!Array.isArray(data.guilds[guildKey].users[userKey])) {
        data.guilds[guildKey].users[userKey] = [];
    }

    return data.guilds[guildKey].users[userKey];
}

function addWarning(guildId, userId, moderatorId, reason) {
    const warnings = ensureGuildUser(guildId, userId);
    warnings.push({
        id: `warn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        moderator: String(moderatorId),
        reason: String(reason || 'Причина не указана'),
        timestamp: Date.now(),
    });
    store.markDirty();
    return warnings.length;
}

/** Убрать последнее предупреждение. Возвращает удалённую запись или null. */
function removeLastWarning(guildId, userId) {
    const warnings = ensureGuildUser(guildId, userId);
    if (warnings.length === 0) return null;
    const removed = warnings.pop();
    store.markDirty();
    return removed;
}

function clearWarnings(guildId, userId) {
    const data = normalize();
    const guild = data.guilds[String(guildId)];
    if (guild && guild.users && guild.users[String(userId)]) {
        delete guild.users[String(userId)];
        store.markDirty();
    }
}

function clearAllWarningsInGuild(guildId, userId) {
    clearWarnings(guildId, userId);
}

function getAllWarnings() {
    return normalize();
}

module.exports = {
    getUserWarnings,
    getRecentWarnings,
    countRecentWarnings,
    getAutomodWarnings,
    countAutomodWarnings,
    clearAutomodWarnings,
    addWarning,
    removeLastWarning,
    clearWarnings,
    clearAllWarningsInGuild,
    getAllWarnings,
};
