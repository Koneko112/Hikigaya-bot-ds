/**
 * Конкурс: код из видео владельца -> 1 000 000 монет.
 * Победитель пишет код в канал конкурса. Начисляем один раз на пользователя.
 */
const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const store = createStore(dataPath('contest.json'), {
  code: 'ACJ3-VY4Q-7472',
  reward: 1000000,
  winners: {},
  channelId: '1582245839248560300',
});

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function getConfig() {
  const data = store.get();
  if (!data || typeof data !== 'object') {
    store.set({ code: 'ACJ3-VY4Q-7472', reward: 1000000, winners: {}, channelId: '' });
  }
  const current = store.get();
  if (!current.winners || typeof current.winners !== 'object') {
    current.winners = {};
    store.markDirty();
  }
  return current;
}

function getChannelId() {
  return String(getConfig().channelId || '').trim();
}

function setChannelId(channelId) {
  const data = getConfig();
  data.channelId = String(channelId || '').trim();
  store.markDirty();
  return data.channelId;
}

function isContestChannel(channel) {
  if (!channel) return false;
  const configured = getChannelId();
  if (configured) return String(channel.id) === configured;
  const name = String(channel.name || '').toLowerCase();
  return name.includes('конкурс');
}

function hasWon(userId) {
  const data = getConfig();
  return Boolean(data.winners[String(userId)]);
}

function getWinner(userId) {
  const data = getConfig();
  return data.winners[String(userId)] || null;
}

function markWinner(userId, payload = {}) {
  const data = getConfig();
  const id = String(userId);
  if (data.winners[id]) return data.winners[id];
  data.winners[id] = {
    userId: id,
    at: new Date().toISOString(),
    reward: Number(data.reward) || 1000000,
    ...payload,
  };
  store.markDirty();
  return data.winners[id];
}

function matchesCode(content) {
  const data = getConfig();
  return normalizeCode(content) === normalizeCode(data.code);
}

function getReward() {
  return Number(getConfig().reward) || 1000000;
}

function getCode() {
  return String(getConfig().code || '');
}

module.exports = {
  getConfig,
  getChannelId,
  setChannelId,
  isContestChannel,
  hasWon,
  getWinner,
  markWinner,
  matchesCode,
  getReward,
  getCode,
  normalizeCode,
};
