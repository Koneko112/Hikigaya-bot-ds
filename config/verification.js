/**
 * Guild-scoped verification settings.
 *
 * У каждого сервера свои роли и каналы верификации. Настройки читаются из
 * config.json выбранного сервера (через configManager.forGuild), а если их
 * нет — определяются по названию канала/роли прямо в Discord.
 */
const configManager = require('./configManager');
const settings = require('./settings');

function norm(value) {
    return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function verificationConfig(guildId) {
    const gid = String(guildId || settings.defaultGuildId);
    const isPrimary = gid === String(settings.defaultGuildId);
    const config = (configManager.forGuild
        ? configManager.forGuild(gid)
        : configManager).getConfig();
    return {
        guildId: gid,
        verifyChannelId: config.verifyChannelId || '',
        verifyChannelName: config.verifyChannelName || (isPrimary ? settings.verifyChannelName : '') || '',
        unverifiedRoleName: config.unverifiedRoleName || (isPrimary ? settings.unverifiedRoleName : '') || 'Неверифицированный',
        supportRoleId: config.supportRoleId || (isPrimary ? settings.supportRoleId : '') || '',
        // FRIEND_ROLE_ID из .env на основном сервере указывает на общую роль
        // «alerts», поэтому не используем его как роль «Друг стримера».
        friendRoleId: config.friendRoleId || '',
        friendRoleIdExplicit: Boolean(config.friendRoleId),
        subscriberRoleIds: Array.isArray(config.subscriberRoleIds)
            ? config.subscriberRoleIds
            : (isPrimary && Array.isArray(settings.subscriberRoleIds) ? settings.subscriberRoleIds : []),
    };
}

function textChannels(guild) {
    const cache = guild?.channels?.cache;
    if (!cache) return [];
    return Array.from(cache.values()).filter((c) => c.type === 0 || c.type === undefined);
}

function canSend(guild, channel) {
    const me = guild?.members?.me || guild?.client?.user;
    if (!me || typeof channel?.permissionsFor !== 'function') return null;
    const perms = channel.permissionsFor(me);
    if (!perms || typeof perms.has !== 'function') return null;
    return Boolean(perms.has('SendMessages') || perms.has(2048n) || perms.has(2048));
}

function findVerifyChannel(guild, cfg = verificationConfig(guild?.id)) {
    if (!guild) return null;
    const channels = textChannels(guild);

    if (cfg.verifyChannelId) {
        const exactId = channels.find((c) => String(c.id) === String(cfg.verifyChannelId));
        if (exactId) return exactId;
    }

    const wanted = norm(cfg.verifyChannelName);
    if (wanted) {
        const exact = channels.find((c) => norm(c.name) === wanted);
        if (exact) return exact;
    }

    // Серверы часто называют канал «🎁│верификация», «✨│🌠верификация» и т.п.
    // Сначала берём канал, куда бот реально может отправлять сообщения.
    const candidates = channels
        .filter((c) => {
            const n = norm(c.name);
            return n === 'верификация'
                || ((n.includes('верифик') || n.includes('верефик')) && !n.includes('логи'));
        })
        .sort((a, b) => {
            const sendA = canSend(guild, a);
            const sendB = canSend(guild, b);
            if (sendA !== sendB && sendA !== null && sendB !== null) return sendA ? -1 : 1;
            return norm(a.name).length - norm(b.name).length
                || String(a.id).localeCompare(String(b.id));
        });
    return candidates[0] || null;
}

function roleList(guild) {
    const cache = guild?.roles?.cache;
    return cache ? Array.from(cache.values()) : [];
}

async function findUnverifiedRole(guild, cfg = verificationConfig(guild?.id), { create = false } = {}) {
    if (!guild) return null;
    const cache = guild.roles?.cache;
    if (!cache) return null;
    const roles = roleList(guild);

    const exact = roles.find((r) => r.name === cfg.unverifiedRoleName);
    if (exact) return exact;

    const fuzzy = roles.find((r) => norm(r.name).includes('неверифицирован'));
    if (fuzzy) return fuzzy;

    if (create && typeof guild.roles.create === 'function') {
        return guild.roles.create({
            name: cfg.unverifiedRoleName,
            color: '#ff0000',
            permissions: [],
            reason: 'Автоматическая роль для верификации',
        });
    }
    return null;
}

function findSupportRole(guild, cfg = verificationConfig(guild?.id)) {
    if (!guild) return null;
    const cache = guild.roles?.cache;
    if (!cache) return null;

    if (cfg.supportRoleId) {
        const byId = cache.get(String(cfg.supportRoleId));
        if (byId) return byId;
    }
    return roleList(guild).find((r) => {
        const n = norm(r.name);
        return n === 'саппорт' || n === 'support' || n.includes('саппорт');
    }) || null;
}

function isVerifier(guild, member, userId, cfg = verificationConfig(guild?.id)) {
    if (!guild || !userId) return false;
    if (settings.isAdmin(userId) || String(guild.ownerId) === String(userId)) return true;
    const support = findSupportRole(guild, cfg);
    return Boolean(support && member?.roles?.cache?.has(support.id));
}

function pickRoles(guild, ids = [], names = []) {
    if (!guild?.roles?.cache) return [];
    const found = [];
    const seen = new Set();
    for (const id of ids || []) {
        const role = guild.roles.cache.get(String(id));
        if (role && !seen.has(role.id)) {
            seen.add(role.id);
            found.push(role);
        }
    }
    if (found.length) return found;

    for (const name of names || []) {
        const target = norm(name);
        const role = roleList(guild).find((r) => norm(r.name) === target);
        if (role && !seen.has(role.id)) {
            seen.add(role.id);
            found.push(role);
        }
    }
    return found;
}

function rolesForAction(guild, action, cfg = verificationConfig(guild?.id)) {
    if (action === 'friend') {
        // Старый FRIEND_ROLE_ID на основном сервере указывает на роль «alerts»
        // (общая авто-роль), поэтому выдаём только роль «Друг стримера».
        const configured = cfg.friendRoleId ? guild.roles?.cache?.get(String(cfg.friendRoleId)) : null;
        if (configured && (cfg.friendRoleIdExplicit || /друг|friend/i.test(configured.name))) return [configured];
        return pickRoles(guild, [], ['Друг стримера']);
    }
    if (action === 'subscriber') {
        return pickRoles(guild, cfg.subscriberRoleIds, ['доступ к стримам', 'Подписчик', 'YouTube']);
    }
    return [];
}

module.exports = {
    norm,
    verificationConfig,
    findVerifyChannel,
    findUnverifiedRole,
    findSupportRole,
    isVerifier,
    rolesForAction,
};
