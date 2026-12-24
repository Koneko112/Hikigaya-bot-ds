/**
 * Multi-guild wrapper for config/shopManager.js.
 * Backward compatible: default API works with primary guild.
 * Use manager.forGuild(guildId) for a specific guild.
 */
const path = require('path');
const { createStore } = require('../utils/jsonStore');
const { guildDataPath, getPrimaryGuildId } = require('./paths');
const settings = require('./settings');

const SOURCE = "const { createStore } = require('../utils/jsonStore');\nconst { dataPath } = require('./paths');\n\nconst SHOP_FILE = dataPath('shop.json');\n\nconst defaultShop = {\n    items: [\n        { id: 1, name: '🎣 Удочка', price: 500, description: 'Позволяет ловить рыбу', emoji: '🎣' },\n        { id: 2, name: '⛏️ Кирка', price: 800, description: 'Добыча руды', emoji: '⛏️' },\n        { id: 3, name: '🐉 Питомец', price: 2000, description: 'Верный спутник', emoji: '🐉' },\n    ],\n    roles: [],\n};\n\nconst store = createStore(SHOP_FILE, defaultShop);\n\nfunction normalize() {\n    const shop = store.get();\n    let changed = false;\n    if (!Array.isArray(shop.items)) {\n        shop.items = [];\n        changed = true;\n    }\n    if (!Array.isArray(shop.roles)) {\n        shop.roles = [];\n        changed = true;\n    }\n    if (changed) store.markDirty();\n    return shop;\n}\n\nfunction getShop() {\n    return normalize();\n}\n\nfunction getItem(itemId) {\n    return normalize().items.find((item) => String(item.id) === String(itemId)) || null;\n}\n\nfunction getRole(roleId) {\n    return normalize().roles.find((role) => String(role.id) === String(roleId)) || null;\n}\n\nfunction addRole(role) {\n    const shop = normalize();\n    if (shop.roles.some((item) => String(item.id) === String(role.id))) return false;\n    shop.roles.push(role);\n    store.markDirty();\n    return true;\n}\n\nfunction updateRole(roleId, updates) {\n    const role = getRole(roleId);\n    if (!role) return null;\n    Object.assign(role, updates);\n    store.markDirty();\n    return role;\n}\n\nfunction removeRole(roleId) {\n    const shop = normalize();\n    const before = shop.roles.length;\n    shop.roles = shop.roles.filter((role) => String(role.id) !== String(roleId));\n    if (shop.roles.length !== before) store.markDirty();\n    return before !== shop.roles.length;\n}\n\nmodule.exports = {\n    getShop,\n    getItem,\n    getRole,\n    addRole,\n    updateRole,\n    removeRole,\n};\n";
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
