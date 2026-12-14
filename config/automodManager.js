/**
 * Настройки автомодерации.
 *
 * Хранятся в data/automod.json и синхронизируются в облако вместе с остальными данными.
 * Все значения нормализуются: мусор из формы или старого файла не ломает бота.
 */
const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const AUTOMOD_FILE = dataPath('automod.json');

const DEFAULT_CONFIG = {
    enabled: true,
    notifyChannel: true,
    dmUser: true,
    deleteMessage: true,
    // Пауза между автоматическими наказаниями: защита от «каскада» за один спам-залп.
    cooldownSeconds: 12,
    warnDecayDays: 30,
    ignoredChannelIds: [],
    exemptRoleIds: [],
    rules: {
        badWords: {
            enabled: true,
            words: [
                'блядь', 'блят', 'хуй', 'пизд', 'ебат', 'ебал', 'ебан', 'ёбан',
                'сука', 'мудак', 'долбоеб', 'пидор', 'шлюха', 'нахуй',
            ],
        },
        invites: { enabled: true },
        links: {
            enabled: true,
            whitelist: [
                'youtube.com', 'youtu.be', 'twitch.tv', 'tenor.com', 'giphy.com',
                'imgur.com', 'discord.com', 'discordapp.com', 'github.com',
            ],
        },
        caps: { enabled: true, minLength: 15, percent: 70 },
        mentions: { enabled: true, max: 5 },
        spam: { enabled: true, count: 6, seconds: 8 },
        repeats: { enabled: true, count: 4, seconds: 20 },
    },
    // Лестница наказаний: страйк → действие. Последняя ступень повторяется для всех, кто выше.
    ladder: [
        { strikes: 1, action: 'warn', minutes: 0 },
        { strikes: 2, action: 'mute', minutes: 10 },
        { strikes: 3, action: 'mute', minutes: 60 },
        { strikes: 4, action: 'mute', minutes: 1440 },
        { strikes: 5, action: 'mute', minutes: 10080 },
    ],
};

const store = createStore(AUTOMOD_FILE, DEFAULT_CONFIG);

function clampInt(value, min, max, fallback) {
    const number = Number.parseInt(value, 10);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
}

function stringList(value, limit = 300) {
    const source = Array.isArray(value) ? value : String(value || '').split(/[\n,;]+/);
    const result = [];
    for (const item of source) {
        const text = String(item || '').trim();
        if (!text) continue;
        if (!result.includes(text)) result.push(text);
        if (result.length >= limit) break;
    }
    return result;
}

function idList(value) {
    return stringList(value)
        .map((item) => {
            const mention = item.match(/^<[#@][&!]?(\d{17,20})>$/) || item.match(/^(\d{17,20})$/);
            return mention ? mention[1] : null;
        })
        .filter(Boolean);
}

function normalizeWords(value) {
    return stringList(value)
        .map((word) => word.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' '))
        .filter(Boolean)
        .slice(0, 200);
}

function normalizeHost(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/\/.*$/, '')
        .replace(/:\d+$/, '');
}

function normalizeLadder(value) {
    const source = Array.isArray(value) && value.length ? value : DEFAULT_CONFIG.ladder;
    const seen = new Set();
    const result = [];

    for (const item of source) {
        if (!item || typeof item !== 'object') continue;
        const strikes = clampInt(item.strikes, 1, 100, 0);
        if (!strikes || seen.has(strikes)) continue;

        const action = item.action === 'mute' ? 'mute' : 'warn';
        const minutes = action === 'mute' ? clampInt(item.minutes, 1, 40320, 10) : 0;
        result.push({ strikes, action, minutes });
        seen.add(strikes);
    }

    result.sort((a, b) => a.strikes - b.strikes);
    if (!result.length || result[0].strikes !== 1) {
        result.unshift({ strikes: 1, action: 'warn', minutes: 0 });
    }
    return result;
}

function normalize(input) {
    const data = input && typeof input === 'object' ? input : {};
    const sourceRules = data.rules && typeof data.rules === 'object' ? data.rules : {};
    const defaults = DEFAULT_CONFIG.rules;
    const rule = (name) => (sourceRules[name] && typeof sourceRules[name] === 'object' ? sourceRules[name] : {});
    const enabledByDefault = (name) => (Object.prototype.hasOwnProperty.call(sourceRules, name)
        ? sourceRules[name].enabled !== false
        : defaults[name].enabled);

    const badWords = rule('badWords');
    const links = rule('links');
    const caps = rule('caps');
    const mentions = rule('mentions');
    const spam = rule('spam');
    const repeats = rule('repeats');

    return {
        enabled: data.enabled !== false,
        notifyChannel: data.notifyChannel !== false,
        dmUser: data.dmUser !== false,
        deleteMessage: data.deleteMessage !== false,
        cooldownSeconds: clampInt(data.cooldownSeconds, 0, 300, DEFAULT_CONFIG.cooldownSeconds),
        warnDecayDays: clampInt(data.warnDecayDays, 0, 365, DEFAULT_CONFIG.warnDecayDays),
        ignoredChannelIds: idList(data.ignoredChannelIds),
        exemptRoleIds: idList(data.exemptRoleIds),
        rules: {
            badWords: {
                enabled: Object.prototype.hasOwnProperty.call(sourceRules, 'badWords')
                    ? badWords.enabled !== false
                    : defaults.badWords.enabled,
                words: Object.prototype.hasOwnProperty.call(badWords, 'words')
                    ? normalizeWords(badWords.words)
                    : normalizeWords(defaults.badWords.words),
            },
            invites: { enabled: enabledByDefault('invites') },
            links: {
                enabled: enabledByDefault('links'),
                whitelist: stringList(
                    Object.prototype.hasOwnProperty.call(links, 'whitelist') ? links.whitelist : defaults.links.whitelist,
                ).map(normalizeHost).filter(Boolean),
            },
            caps: {
                enabled: enabledByDefault('caps'),
                minLength: clampInt(caps.minLength, 4, 100, defaults.caps.minLength),
                percent: clampInt(caps.percent, 50, 100, defaults.caps.percent),
            },
            mentions: {
                enabled: enabledByDefault('mentions'),
                max: clampInt(mentions.max, 2, 20, defaults.mentions.max),
            },
            spam: {
                enabled: enabledByDefault('spam'),
                count: clampInt(spam.count, 2, 20, defaults.spam.count),
                seconds: clampInt(spam.seconds, 2, 60, defaults.spam.seconds),
            },
            repeats: {
                enabled: enabledByDefault('repeats'),
                count: clampInt(repeats.count, 2, 10, defaults.repeats.count),
                seconds: clampInt(repeats.seconds, 2, 120, defaults.repeats.seconds),
            },
        },
        ladder: normalizeLadder(data.ladder),
    };
}

function getConfig() {
    return normalize(store.get());
}

function saveConfig(input) {
    const next = normalize(input);
    store.set(next);
    return next;
}

/** Какое наказание положено за указанное число страйков. */
function punishmentFor(config, strikes) {
    const ladder = (config && config.ladder) || DEFAULT_CONFIG.ladder;
    let chosen = ladder[0];
    for (const step of ladder) {
        if (strikes >= step.strikes) chosen = step;
    }
    return chosen;
}

module.exports = {
    AUTOMOD_FILE,
    DEFAULT_CONFIG,
    getConfig,
    saveConfig,
    normalize,
    normalizeLadder,
    punishmentFor,
    clampInt,
    stringList,
};
