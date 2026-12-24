/**
 * Multi-guild wrapper for config/referralsManager.js.
 * Backward compatible: default API works with primary guild.
 * Use manager.forGuild(guildId) for a specific guild.
 */
const path = require('path');
const { createStore } = require('../utils/jsonStore');
const { guildDataPath, getPrimaryGuildId } = require('./paths');
const settings = require('./settings');

const SOURCE = "const { createStore } = require('../utils/jsonStore');\nconst { dataPath } = require('./paths');\n\nconst REFERRALS_FILE = dataPath('referrals.json');\nconst store = createStore(REFERRALS_FILE, {});\n\nfunction getData() {\n    return store.get();\n}\n\nfunction getUser(userId) {\n    const data = store.get();\n    const key = String(userId);\n    if (!data[key] || typeof data[key] !== 'object') {\n        data[key] = { invited: [], bonus: 0 };\n        store.markDirty();\n    }\n    if (!Array.isArray(data[key].invited)) {\n        data[key].invited = [];\n        store.markDirty();\n    }\n    return data[key];\n}\n\nfunction generateCode() {\n    let code;\n    do {\n        code = Math.random().toString(36).substring(2, 8).toUpperCase();\n    } while (Object.values(store.get()).some((entry) => entry && entry.code === code));\n    return code;\n}\n\nfunction ensureCode(userId) {\n    const user = getUser(userId);\n    if (!user.code) {\n        user.code = generateCode();\n        store.markDirty();\n    }\n    return user.code;\n}\n\nfunction findByCode(code) {\n    const normalized = String(code || '').trim().toUpperCase();\n    if (!normalized) return null;\n    for (const [userId, entry] of Object.entries(store.get())) {\n        if (entry && entry.code === normalized) return { userId, entry };\n    }\n    return null;\n}\n\nfunction findReferrerByInvitee(inviteeId) {\n    for (const [userId, entry] of Object.entries(store.get())) {\n        if (!entry || !Array.isArray(entry.invited)) continue;\n        const found = entry.invited.find((invite) => String(invite.id) === String(inviteId));\n        if (found) return { referrerId: userId, invite: found, entry };\n    }\n    return null;\n}\n\nfunction addInvite(referrerId, invitee) {\n    const user = getUser(referrerId);\n    if (user.invited.some((invite) => String(invite.id) === String(invitee.id))) {\n        return false;\n    }\n    user.invited.push(invitee);\n    store.markDirty();\n    return true;\n}\n\n/**\n * Отметить, что приглашённый реально зашёл на сервер.\n * @returns {{referrerId: string, bonus: number}|null}\n */\nfunction confirmJoin(inviteeId, bonus = 500) {\n    const found = findReferrerByInvitee(inviteeId);\n    if (!found) return null;\n\n    const { referrerId, invite, entry } = found;\n    if (invite.joined) return null;\n\n    invite.joined = true;\n    invite.joinedAt = new Date().toISOString();\n    entry.bonus = (entry.bonus || 0) + bonus;\n    store.markDirty();\n\n    return { referrerId, bonus };\n}\n\n/**\n * Забрать все невыплаченные бонусы за приглашения.\n * @returns {{count: number, amount: number}}\n */\nfunction claimBonuses(userId, bonusPerInvite = 500) {\n    const user = getUser(userId);\n    const unclaimed = user.invited.filter((invite) => invite.joined && !invite.claimed);\n    if (unclaimed.length === 0) return { count: 0, amount: 0 };\n\n    unclaimed.forEach((invite) => {\n        invite.claimed = true;\n        invite.claimedAt = new Date().toISOString();\n    });\n\n    const amount = unclaimed.length * bonusPerInvite;\n    // bonus в profiles — это «неполученный» бонус, поэтому после выплаты обнуляем.\n    user.bonus = Math.max(0, (user.bonus || 0) - amount);\n    store.markDirty();\n    return { count: unclaimed.length, amount };\n}\n\nfunction save() {\n    store.markDirty();\n}\n\nmodule.exports = {\n    getData,\n    save,\n    getUser,\n    ensureCode,\n    findByCode,\n    findReferrerByInvitee,\n    addInvite,\n    confirmJoin,\n    claimBonuses,\n};\n";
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
