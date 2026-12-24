/**
 * Multi-guild wrapper for config/configManager.js.
 * Backward compatible: default API works with primary guild.
 * Use manager.forGuild(guildId) for a specific guild.
 */
const path = require('path');
const { createStore } = require('../utils/jsonStore');
const { guildDataPath, getPrimaryGuildId } = require('./paths');
const settings = require('./settings');

const SOURCE = "const { createStore } = require('../utils/jsonStore');\nconst { dataPath } = require('./paths');\n\nconst CONFIG_FILE = dataPath('config.json');\n\nconst defaultConfig = {\n    prefix: '!',\n    welcomeMessage: 'Добро пожаловать на сервер, {user}!',\n    autoRoleId: null,\n    logChannelId: null,\n    voiceLogChannelId: null,\n    verifyLogChannelId: null,\n    siteLogChannelId: null,\n    economy: {\n        dailyAmount: 100,\n        workMin: 10,\n        workMax: 50,\n    },\n};\n\nconst store = createStore(CONFIG_FILE, defaultConfig);\n\nfunction mergeDefaults(data) {\n    return {\n        ...defaultConfig,\n        ...data,\n        economy: { ...defaultConfig.economy, ...(data.economy || {}) },\n    };\n}\n\nfunction getConfig() {\n    return mergeDefaults(store.get());\n}\n\nfunction saveConfig(config) {\n    store.set(mergeDefaults(config || {}));\n    return getConfig();\n}\n\nfunction updateConfig(updates) {\n    const config = getConfig();\n    return saveConfig({\n        ...config,\n        ...updates,\n        economy: { ...config.economy, ...(updates.economy || {}) },\n    });\n}\n\nmodule.exports = {\n    getConfig,\n    saveConfig,\n    updateConfig,\n};\n";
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
