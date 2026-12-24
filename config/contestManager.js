/**
 * Multi-guild wrapper for config/contestManager.js.
 * Backward compatible: default API works with primary guild.
 * Use manager.forGuild(guildId) for a specific guild.
 */
const path = require('path');
const { createStore } = require('../utils/jsonStore');
const { guildDataPath, getPrimaryGuildId } = require('./paths');
const settings = require('./settings');

const SOURCE = "/**\n * Конкурс: код из видео владельца -> 1 000 000 монет.\n * Победитель пишет код в канал конкурса. Начисляем один раз на пользователя.\n */\nconst { createStore } = require('../utils/jsonStore');\nconst { dataPath } = require('./paths');\n\nconst store = createStore(dataPath('contest.json'), {\n  code: 'ACJ3-VY4Q-7472',\n  reward: 1000000,\n  winners: {},\n  channelId: '1582245839248560300',\n});\n\nfunction normalizeCode(value) {\n  return String(value || '').trim().toUpperCase().replace(/\\s+/g, '');\n}\n\nfunction getConfig() {\n  const data = store.get();\n  if (!data || typeof data !== 'object') {\n    store.set({ code: 'ACJ3-VY4Q-7472', reward: 1000000, winners: {}, channelId: '' });\n  }\n  const current = store.get();\n  if (!current.winners || typeof current.winners !== 'object') {\n    current.winners = {};\n    store.markDirty();\n  }\n  return current;\n}\n\nfunction getChannelId() {\n  return String(getConfig().channelId || '').trim();\n}\n\nfunction setChannelId(channelId) {\n  const data = getConfig();\n  data.channelId = String(channelId || '').trim();\n  store.markDirty();\n  return data.channelId;\n}\n\nfunction isContestChannel(channel) {\n  if (!channel) return false;\n  const configured = getChannelId();\n  if (configured) return String(channel.id) === configured;\n  const name = String(channel.name || '').toLowerCase();\n  return name.includes('конкурс');\n}\n\nfunction hasWon(userId) {\n  const data = getConfig();\n  return Boolean(data.winners[String(userId)]);\n}\n\nfunction getWinner(userId) {\n  const data = getConfig();\n  return data.winners[String(userId)] || null;\n}\n\nfunction markWinner(userId, payload = {}) {\n  const data = getConfig();\n  const id = String(userId);\n  if (data.winners[id]) return data.winners[id];\n  data.winners[id] = {\n    userId: id,\n    at: new Date().toISOString(),\n    reward: Number(data.reward) || 1000000,\n    ...payload,\n  };\n  store.markDirty();\n  return data.winners[id];\n}\n\nfunction matchesCode(content) {\n  const data = getConfig();\n  return normalizeCode(content) === normalizeCode(data.code);\n}\n\nfunction getReward() {\n  return Number(getConfig().reward) || 1000000;\n}\n\nfunction getCode() {\n  return String(getConfig().code || '');\n}\n\nmodule.exports = {\n  getConfig,\n  getChannelId,\n  setChannelId,\n  isContestChannel,\n  hasWon,\n  getWinner,\n  markWinner,\n  matchesCode,\n  getReward,\n  getCode,\n  normalizeCode,\n};\n";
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
