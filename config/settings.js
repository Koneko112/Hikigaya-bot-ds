/**
 * Единая точка входа для «жёстких» настроек.
 * Значения по умолчанию оставлены прежними, чтобы бот не сломался без .env,
 * но всё можно переопределить переменными окружения.
 */
require('dotenv').config();

function csv(value) {
    return (value || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
}

function int(value, fallback) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

const guildIds = csv(process.env.GUILD_IDS);
const defaultGuildId = process.env.GUILD_ID || guildIds[0] || '1208677626961727528';
const allGuildIds = [...new Set([defaultGuildId, ...guildIds].filter(Boolean))];

const OWNER_IDS = ['629216255873908736'];
// Бывший совладелец: облачные копии data/*.json могут ещё содержать старые права,
// поэтому явно блокируем этот ID на уровне кода.
const BLOCKED_ADMIN_IDS = ['1091889146265604117'];

const settings = {
    // Discord
    token: process.env.TOKEN || process.env.DISCORD_TOKEN || '',
    guildId: defaultGuildId,
    guildIds: allGuildIds,
    defaultGuildId,
    // Владелец бота — только Kadokawa. Другие не должны получать доступ к
    // переключению серверов и настройкам.
    ownerId: OWNER_IDS[0],
    ownerIds: OWNER_IDS,
    adminIds: [...OWNER_IDS],
    prefix: process.env.PREFIX || '!',

    // Роли и каналы
    supportRoleId: process.env.SUPPORT_ROLE_ID || '1490730905050808530',
    friendRoleId: process.env.FRIEND_ROLE_ID || '1208677626961727530',
    subscriberRoleIds: csv(process.env.SUBSCRIBER_ROLE_IDS).length
        ? csv(process.env.SUBSCRIBER_ROLE_IDS)
        : ['1516384875173904434', '1516768526113964212'],
    unverifiedRoleName: process.env.UNVERIFIED_ROLE_NAME || 'Неверифицированный',
    verifyChannelName: process.env.VERIFY_CHANNEL_NAME || '🛡-верификация',
    logChannelId: process.env.LOG_CHANNEL_ID || '',
    voiceLogChannelId: process.env.VOICE_LOG_CHANNEL_ID || '',
    verifyLogChannelId: process.env.VERIFY_LOG_CHANNEL_ID || '1550566205058973901',
    siteLogChannelId: process.env.SITE_LOG_CHANNEL_ID || '',

    // Веб
    port: int(process.env.PORT, 3000),
    sessionSecret: process.env.SESSION_SECRET || '',
    callbackUrl: process.env.CALLBACK_URL || '',
    clientId: process.env.CLIENT_ID || '',
    clientSecret: process.env.CLIENT_SECRET || '',
    trustProxy: process.env.TRUST_PROXY !== 'false',
    isProduction: process.env.NODE_ENV === 'production',

    // Экономика
    maxBet: int(process.env.MAX_BET, 100000),
    transferMin: int(process.env.TRANSFER_MIN, 1),
    transferMax: int(process.env.TRANSFER_MAX, 1000000),

    // Музыка
    maxUploadMb: int(process.env.MAX_UPLOAD_MB, 50),
};

settings.isOwner = (userId) => settings.ownerIds.includes(String(userId));
settings.isAdmin = (userId) => settings.isOwner(userId);
settings.isBlockedFromAdmin = (userId) => BLOCKED_ADMIN_IDS.includes(String(userId));
settings.isAllowedGuild = (guildId) => {
    const id = String(guildId || '');
    if (!id) return false;
    // Если GUILD_IDS не задан явно, разрешаем серверы из кэша бота / OAuth.
    if (!csv(process.env.GUILD_IDS).length) return true;
    return settings.guildIds.includes(id);
};
settings.resolveGuildId = (guildId) => {
    const id = String(guildId || '');
    if (id && settings.guildIds.includes(id)) return id;
    return settings.defaultGuildId;
};

module.exports = settings;
