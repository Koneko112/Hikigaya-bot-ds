/**
 * Multi-guild wrapper for config/winterManager.js.
 * Backward compatible: default API works with primary guild.
 * Use manager.forGuild(guildId) for a specific guild.
 */
const path = require('path');
const { createStore } = require('../utils/jsonStore');
const { guildDataPath, getPrimaryGuildId } = require('./paths');
const settings = require('./settings');

const SOURCE = "/**\n * Зимний сезонный модуль.\n *\n * Хранит прогресс заданий для роли \"Любитель Ёлки\" и кулдаун !nw.\n * Данные лежат в data/winter.json (через jsonStore, уходит в облако).\n */\nconst { createStore } = require('../utils/jsonStore');\nconst { dataPath } = require('./paths');\n\nconst WINTER_FILE = dataPath('winter.json');\nconst store = createStore(WINTER_FILE, {});\n\nconst ROLE_NAME = 'Любитель Ёлки';\nconst SPECIAL_ROLE_NAME = 'Любит Егермейстер';\n\nconst QUEST = {\n    messages: 30,\n    works: 3,\n    daily: 1,\n};\n\nconst NW_AMOUNT = 100_000;\nconst NW_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;\n\nfunction ensureUser(userId) {\n    const id = String(userId);\n    const data = store.get();\n    if (!data[id] || typeof data[id] !== 'object') {\n        data[id] = {\n            messages: 0,\n            works: 0,\n            daily: 0,\n            claimedAt: null,\n            lastNwAt: null,\n            nwTotal: 0,\n        };\n        store.markDirty();\n    }\n\n    const user = data[id];\n    for (const [key, value] of Object.entries({\n        messages: 0,\n        works: 0,\n        daily: 0,\n        claimedAt: null,\n        lastNwAt: null,\n        nwTotal: 0,\n    })) {\n        if (user[key] === undefined) {\n            user[key] = value;\n            store.markDirty();\n        }\n    }\n    return user;\n}\n\nfunction getProgress(userId) {\n    const user = ensureUser(userId);\n    return {\n        messages: Number(user.messages) || 0,\n        works: Number(user.works) || 0,\n        daily: Number(user.daily) || 0,\n        claimedAt: user.claimedAt || null,\n        lastNwAt: user.lastNwAt || null,\n        nwTotal: Number(user.nwTotal) || 0,\n    };\n}\n\nfunction questDone(progress) {\n    return progress.messages >= QUEST.messages\n        && progress.works >= QUEST.works\n        && progress.daily >= QUEST.daily;\n}\n\nfunction missing(progress) {\n    const list = [];\n    if (progress.messages < QUEST.messages) {\n        list.push(`сообщения: ${progress.messages}/${QUEST.messages}`);\n    }\n    if (progress.works < QUEST.works) {\n        list.push(`!work: ${progress.works}/${QUEST.works}`);\n    }\n    if (progress.daily < QUEST.daily) {\n        list.push(`!daily: ${progress.daily}/${QUEST.daily}`);\n    }\n    return list;\n}\n\nfunction bump(userId, field, amount = 1) {\n    if (!['messages', 'works', 'daily'].includes(field)) return getProgress(userId);\n    const user = ensureUser(userId);\n    user[field] = Math.max(0, (Number(user[field]) || 0) + Number(amount || 0));\n    store.markDirty();\n    return getProgress(userId);\n}\n\nfunction markClaimed(userId) {\n    const user = ensureUser(userId);\n    if (!user.claimedAt) {\n        user.claimedAt = new Date().toISOString();\n        store.markDirty();\n    }\n    return getProgress(userId);\n}\n\nfunction canClaimNw(userId) {\n    const progress = getProgress(userId);\n    if (!progress.lastNwAt) return { ok: true, msLeft: 0, progress };\n    const passed = Date.now() - new Date(progress.lastNwAt).getTime();\n    const msLeft = Math.max(0, NW_COOLDOWN_MS - passed);\n    return { ok: msLeft === 0, msLeft, progress };\n}\n\nfunction markNwClaim(userId, amount = NW_AMOUNT) {\n    const user = ensureUser(userId);\n    user.lastNwAt = new Date().toISOString();\n    user.nwTotal = (Number(user.nwTotal) || 0) + Number(amount || 0);\n    store.markDirty();\n    return getProgress(userId);\n}\n\nfunction formatDuration(ms) {\n    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));\n    const days = Math.floor(totalSeconds / 86400);\n    const hours = Math.floor((totalSeconds % 86400) / 3600);\n    const minutes = Math.floor((totalSeconds % 3600) / 60);\n    const parts = [];\n    if (days) parts.push(`${days} д`);\n    if (hours) parts.push(`${hours} ч`);\n    if (minutes || parts.length === 0) parts.push(`${minutes} мин`);\n    return parts.join(' ');\n}\n\nmodule.exports = {\n    ROLE_NAME,\n    SPECIAL_ROLE_NAME,\n    QUEST,\n    NW_AMOUNT,\n    NW_COOLDOWN_MS,\n    getProgress,\n    questDone,\n    missing,\n    bump,\n    markClaimed,\n    canClaimNw,\n    markNwClaim,\n    formatDuration,\n};\n";
const cache = new Map();

function buildApi(guildId) {
    const gid = String(guildId || settings.defaultGuildId || settings.guildId || getPrimaryGuildId()).trim();
    if (cache.has(gid)) return cache.get(gid);
    const legacy = (gid === getPrimaryGuildId());
    const localRequire = (id) => {
        if (id === '../utils/jsonStore') {
            return {
                createStore: (file, defaults) => createStore(
                    legacy ? file : guildDataPath(gid, path.basename(file)),
                    defaults
                ),
            };
        }
        return require(id);
    };
    const mod = { exports: {} };
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', SOURCE);
    fn(localRequire, mod, mod.exports, __filename, __dirname);
    const api = mod.exports;
    api.guildId = gid;
    cache.set(gid, api);
    return api;
}

const def = buildApi(settings.defaultGuildId || settings.guildId);
def.forGuild = (guildId) => buildApi(guildId);
module.exports = def;
