/**
 * Multi-guild wrapper for config/paidRolesManager.js.
 * Backward compatible: default API works with primary guild.
 * Use manager.forGuild(guildId) for a specific guild.
 */
const path = require('path');
const { createStore } = require('../utils/jsonStore');
const { guildDataPath, getPrimaryGuildId } = require('./paths');
const settings = require('./settings');

const SOURCE = "const { createStore } = require('../utils/jsonStore');\nconst { dataPath } = require('./paths');\n\nconst PAID_ROLES_FILE = dataPath('paid-roles.json');\n\nconst store = createStore(PAID_ROLES_FILE, { plans: [], purchases: {} });\n\nfunction normalize() {\n    const data = store.get();\n    let changed = false;\n    if (!Array.isArray(data.plans)) {\n        data.plans = [];\n        changed = true;\n    }\n    if (!data.purchases || typeof data.purchases !== 'object') {\n        data.purchases = {};\n        changed = true;\n    }\n    if (changed) store.markDirty();\n    return data;\n}\n\nfunction getData() {\n    return normalize();\n}\n\nfunction getPlans() {\n    return normalize().plans;\n}\n\nfunction getPlan(planId) {\n    return normalize().plans.find((plan) => String(plan.id) === String(planId)) || null;\n}\n\nfunction getPurchase(userId) {\n    return normalize().purchases[String(userId)] || null;\n}\n\nfunction getActivePurchase(userId) {\n    const purchase = getPurchase(userId);\n    if (!purchase) return null;\n    return new Date(purchase.expiresAt).getTime() > Date.now() ? purchase : null;\n}\n\nfunction setPurchase(userId, purchase) {\n    normalize().purchases[String(userId)] = purchase;\n    store.markDirty();\n    return purchase;\n}\n\nfunction removePurchase(userId) {\n    const data = normalize();\n    if (!data.purchases[String(userId)]) return false;\n    delete data.purchases[String(userId)];\n    store.markDirty();\n    return true;\n}\n\nfunction getExpiredPurchases(now = Date.now()) {\n    return Object.entries(normalize().purchases)\n        .filter(([, purchase]) => new Date(purchase.expiresAt).getTime() <= now)\n        .map(([userId, purchase]) => ({ userId, purchase }));\n}\n\nmodule.exports = {\n    getData,\n    getPlans,\n    getPlan,\n    getPurchase,\n    getActivePurchase,\n    setPurchase,\n    removePurchase,\n    getExpiredPurchases,\n};\n";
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
