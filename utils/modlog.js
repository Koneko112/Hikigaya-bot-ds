/**
 * Журнал событий сервера.
 *
 * Каналы ищутся в таком порядке:
 *   1. ID из админки (`config.json`);
 *   2. ID из переменных окружения;
 *   3. канал по названию («отчёты», «логи», «голос-логи» и т.п.);
 *   4. для голоса и верификации — общий канал модерации.
 *
 * Ошибки логирования никогда не ломают саму команду.
 */
const { EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');
const configManager = require('../config/configManager');
const { COLORS, BRAND } = require('./embeds');

const TYPES = {
    moderation: {
        env: settings.logChannelId,
        configKey: 'logChannelId',
        names: ['отчёты', 'отчеты', 'логи', 'логи-модерации', 'мод-логи', 'logs', 'mod-logs'],
        section: 'MOD LOG',
    },
    voice: {
        env: settings.voiceLogChannelId,
        configKey: 'voiceLogChannelId',
        names: ['голос-логи', 'войс-логи', 'голосовые-логи', 'voice-logs', 'voice'],
        section: 'VOICE LOG',
    },
    verification: {
        env: settings.verifyLogChannelId,
        configKey: 'verifyLogChannelId',
        names: ['верификация-логи', 'логи-верификации', 'verify-logs'],
        section: 'VERIFY LOG',
    },
    site: {
        env: settings.siteLogChannelId,
        configKey: 'siteLogChannelId',
        names: ['логи-сайта', 'сайт-логи', 'логи-веб', 'веб-логи', 'site-logs'],
        section: 'SITE LOG',
    },
};

// Недавно залогированные действия: чтобы действие из команды и событие Discord
// не задвоили одну и ту же запись.
const handled = new Map();

function markHandled(key, ttlMs = 15_000) {
    if (!key) return;
    handled.set(String(key), Date.now() + ttlMs);
    if (handled.size > 300) {
        const now = Date.now();
        for (const [entry, until] of handled) {
            if (until <= now) handled.delete(entry);
        }
    }
}

function wasHandled(key) {
    const until = handled.get(String(key));
    if (!until) return false;
    if (until <= Date.now()) {
        handled.delete(String(key));
        return false;
    }
    return true;
}

function canSend(channel) {
    return Boolean(channel && typeof channel.send === 'function' && channel.viewable !== false);
}

function sanitizeFields(fields) {
    return (fields || [])
        .filter((field) => field && field.name && field.value)
        .slice(0, 25)
        .map((field) => ({
            name: String(field.name).slice(0, 256),
            value: String(field.value).slice(0, 1024),
            inline: Boolean(field.inline),
        }));
}

function pickChannel(guild, id) {
    if (!id) return null;
    const channel = guild.channels.cache.get(String(id));
    return canSend(channel) ? channel : null;
}

function findChannel(guild, type = 'moderation') {
    if (!guild) return null;

    const rule = TYPES[type] || TYPES.moderation;
    const config = (configManager.forGuild ? configManager.forGuild(guild?.id) : configManager).getConfig();

    const fromConfig = pickChannel(guild, config[rule.configKey]);
    if (fromConfig) return fromConfig;

    const fromEnv = pickChannel(guild, rule.env);
    if (fromEnv) return fromEnv;

    const byName = guild.channels.cache.find((channel) =>
        canSend(channel) && rule.names.includes(channel.name.toLowerCase()));
    if (byName) return byName;

    if (type !== 'moderation') return findChannel(guild, 'moderation');
    return null;
}

/** Старое имя: отправить запись в канал модерации. */
function findLogChannel(guild) {
    return findChannel(guild, 'moderation');
}

async function sendLog(guild, type, payload = {}) {
    try {
        const channel = findChannel(guild, type);
        if (!channel) return false;

        const rule = TYPES[type] || TYPES.moderation;
        const embed = new EmbedBuilder()
            .setColor(payload.color ?? COLORS.base)
            .setTimestamp();

        if (payload.title) embed.setTitle(String(payload.title).slice(0, 256));
        if (payload.description) embed.setDescription(String(payload.description).slice(0, 4000));
        if (payload.thumbnail) embed.setThumbnail(payload.thumbnail);
        const fields = sanitizeFields(payload.fields);
        if (fields.length) embed.setFields(fields);

        embed.setFooter({ text: payload.footer || `${BRAND} // ${rule.section}` });

        await channel.send({ embeds: [embed] });
        return true;
    } catch (error) {
        console.error(`Не удалось записать событие (${type}) в лог-канал:`, error.message);
        return false;
    }
}

/** Запись о модераторском действии (ban, mute, warn и т.д.). */
function logAction(guild, payload) {
    return sendLog(guild, 'moderation', payload);
}

/** Запись о входе/выходе/переходе в голосовых каналах. */
function logVoice(guild, payload) {
    return sendLog(guild, 'voice', payload);
}

/** Запись о верификации: кто, кого и как проверил. */
function logVerification(guild, payload) {
    return sendLog(guild, 'verification', payload);
}

/** Запись о событиях веб-панели: вход, просмотры, действия в админке. */
function logSite(guild, payload) {
    return sendLog(guild, 'site', payload);
}

module.exports = {
    logAction,
    logVoice,
    logVerification,
    logSite,
    sendLog,
    findLogChannel,
    findChannel,
    markHandled,
    wasHandled,
};
