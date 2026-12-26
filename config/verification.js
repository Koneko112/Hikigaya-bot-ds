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
        verifyButtons: Array.isArray(config.verifyButtons) ? config.verifyButtons : null,
    };
}

const BUTTON_STYLES = new Set(['Primary', 'Secondary', 'Success', 'Danger']);
const MAX_BUTTONS = 10;

function parseRoleIds(value) {
    const list = Array.isArray(value) ? value : String(value || '').split(/[\s,;]+/);
    const ids = [];
    const seen = new Set();
    for (const item of list) {
        const raw = String(item || '').trim();
        const match = raw.match(/^<@&(\d{17,20})>$/) || raw.match(/^(\d{17,20})$/);
        if (match && !seen.has(match[1])) {
            seen.add(match[1]);
            ids.push(match[1]);
        }
    }
    return ids;
}

/** Приводит список кнопок из конфига к безопасному виду. */
function normalizeButtons(raw) {
    if (!Array.isArray(raw)) return [];
    const result = [];
    const seen = new Set();
    for (const item of raw.slice(0, MAX_BUTTONS)) {
        if (!item || typeof item !== 'object') continue;
        let id = String(item.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
        if (!id || seen.has(id)) {
            let n = result.length + 1;
            while (seen.has(`btn${n}`)) n += 1;
            id = `btn${n}`;
        }
        seen.add(id);
        const style = BUTTON_STYLES.has(item.style) ? item.style : 'Secondary';
        const action = item.action === 'kick' ? 'kick' : 'roles';
        const label = String(item.label || 'Кнопка').trim().slice(0, 80) || 'Кнопка';
        result.push({
            id,
            label,
            style,
            action,
            roleIds: action === 'roles' ? parseRoleIds(item.roleIds) : [],
            enabled: item.enabled !== false,
        });
    }
    return result;
}

/**
 * Кнопки верификации для сервера.
 * Если verifyButtons задан в админке — используем его; иначе собираем
 * стандартные кнопки из friendRoleId / subscriberRoleIds / kicked.
 */
function buttonsFromConfig(cfg = verificationConfig()) {
    if (Array.isArray(cfg.verifyButtons) && cfg.verifyButtons.length) {
        return normalizeButtons(cfg.verifyButtons);
    }
    const buttons = [];
    if (cfg.friendRoleId) {
        buttons.push({
            id: 'friend',
            label: '🎮 Друг стримера',
            style: 'Success',
            action: 'roles',
            roleIds: parseRoleIds([cfg.friendRoleId]),
            enabled: true,
            legacy: true,
        });
    }
    const subs = parseRoleIds(cfg.subscriberRoleIds);
    if (subs.length) {
        buttons.push({
            id: 'subscriber',
            label: '📺 Подписчик',
            style: 'Primary',
            action: 'roles',
            roleIds: subs,
            enabled: true,
            legacy: true,
        });
    }
    buttons.push({
        id: 'kick',
        label: '❌ Отказать',
        style: 'Danger',
        action: 'kick',
        roleIds: [],
        enabled: true,
        legacy: true,
    });
    return buttons;
}

function rolesById(guild, ids = []) {
    if (!guild?.roles?.cache) return [];
    const found = [];
    const seen = new Set();
    for (const id of parseRoleIds(ids)) {
        const role = guild.roles.cache.get(id);
        if (role && !seen.has(role.id)) {
            seen.add(role.id);
            found.push(role);
        }
    }
    return found;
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
    normalizeButtons,
    buttonsFromConfig,
    rolesById,
};
