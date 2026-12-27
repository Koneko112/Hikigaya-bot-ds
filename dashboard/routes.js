const express = require('express');
const router = express.Router();
const passport = require('passport');
const economyManager = require('../config/economyManager');
const configManager = require('../config/configManager');
const shopManager = require('../config/shopManager');
const paidRoles = require('../config/paidRolesManager');
const cosmeticRoles = require('../config/cosmeticRolesManager');
const referralsManager = require('../config/referralsManager');
const warningsManager = require('../config/warningsManager');
const automodManager = require('../config/automodManager');
const { loadYoutube, saveYoutube } = require('../utils/youtubeRSS');
const settings = require('../config/settings');
const verification = require('../config/verification');
const { dataPath, guildDataPath, uploadPath, toStoredPath, resolveUploadPath } = require('../config/paths');
const { createStore } = require('../utils/jsonStore');
const cloud = require('../utils/cloudStore');
const siteSettings = require('../config/siteSettings');
const { logVerification } = require('../utils/modlog');
const siteLog = require('../utils/siteLog');
const fs = require('fs');
const path = require('path');

// ============= MUSIC UPLOAD =============
const siteRolesFile = dataPath('site-roles.json');
const siteRolesStore = createStore(siteRolesFile, { roles: [], users: {} });

const economyAuditFile = dataPath('economy-audit.json');
const economyAuditStore = createStore(economyAuditFile, { entries: [] });
function pushEconomyAudit(entry) {
    try {
        const data = economyAuditStore.load();
        if (!Array.isArray(data.entries)) data.entries = [];
        data.entries.unshift({
            id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
            ts: new Date().toISOString(),
            ...entry,
        });
        if (data.entries.length > 500) data.entries.length = 500;
        economyAuditStore.markDirty();
    } catch (e) {
        console.error('[economy-audit] failed to write:', e.message);
    }
}

function loadSiteRoles() {
    const data = siteRolesStore.get();
    let changed = false;
    if (!Array.isArray(data.roles)) {
        data.roles = [];
        changed = true;
    }
    if (!data.users || typeof data.users !== 'object') {
        data.users = {};
        changed = true;
    }
    if (changed) siteRolesStore.markDirty();
    return data;
}

function saveSiteRoles(data) {
    siteRolesStore.set(data);
}

/**
 * Безопасно прочитать JSON-файл. Битый файл не роняет страницу.
 */
function readJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) return fallback;
        const raw = fs.readFileSync(file, 'utf8').trim();
        if (!raw) return fallback;
        return JSON.parse(raw);
    } catch (error) {
        console.error(`Не удалось прочитать ${path.basename(file)}:`, error.message);
        return fallback;
    }
}

/** Атомарная запись JSON (temp + rename). */
function writeJson(file, data) {
    const tmp = `${file}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
        fs.renameSync(tmp, file);
        cloud.schedulePush(file);
    } catch (error) {
        console.error(`Не удалось записать ${path.basename(file)}:`, error.message);
        try {
            fs.writeFileSync(file, JSON.stringify(data, null, 2));
            cloud.schedulePush(file);
        } catch (fallbackError) {
            console.error('Резервная запись тоже не удалась:', fallbackError.message);
        }
    }
}

function hasPermission(userId, permission) {
    if (settings.isBlockedFromAdmin(userId)) return false;
    const data = loadSiteRoles();
    const userRoles = data.users[userId] || [];
    for (const roleId of userRoles) {
        const role = data.roles.find(r => r.id === roleId);
        if (role && role.permissions && role.permissions.includes(permission)) {
            return true;
        }
    }
    return false;
}

// ============= МИДЛВЭРЫ =============
function isAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/');
}

// Доступ в админ-панель: владелец бота или пользователь с правами сайта.
function isAdmin(req, res, next) {
    if (!req.isAuthenticated()) return res.redirect('/');

    const userId = req.user.id;
    if (settings.isOwner(userId)) return next();

    if (hasPermission(userId, 'mute') || hasPermission(userId, 'ban') || hasPermission(userId, 'roles') || hasPermission(userId, 'admin')) {
        return next();
    }

    return res.redirect('/');
}

/**
 * Полный доступ к опасным настройкам (конфиг, автомод, экономика, роли сайта,
 * YouTube, платные роли, магазин): ТОЛЬКО владелец бота.
 * Другой "админ" не может переключать серверы/менять настройки.
 */
function isSuperAdmin(req, res, next) {
    if (!req.isAuthenticated()) return res.redirect('/');
    if (settings.isOwner(req.user.id)) return next();
    return res.status(403).json({ success: false, error: 'Только владелец бота может это делать' });
}

// ============= КЕШ УЧАСТНИКОВ =============
const membersCacheMap = new Map(); // guildId -> {data,timestamp,ttl}

async function getCachedMembers(guildId) {
    const gid = String(guildId || settings.defaultGuildId || settings.guildId);
    const now = Date.now();
    const cached = membersCacheMap.get(gid);
    if (cached && Array.isArray(cached.data) && cached.data.length > 0 && (now - cached.timestamp) < cached.ttl) {
        return cached.data;
    }

    try {
        const client = global.discordClient;
        if (!client) return (cached && cached.data) || [];

        let guild = client.guilds.cache.get(gid);
        if (!guild) guild = await client.guilds.fetch(gid).catch(() => null);
        if (!guild) return (cached && cached.data) || [];

        await guild.members.fetch();
        const members = guild.members.cache
            .filter((m) => !m.user?.bot)
            .map((m) => ({
                id: String(m.id),
                username: m.user?.username || '',
                globalName: m.user?.globalName || '',
                nickname: m.nickname || '',
                displayName: m.displayName || m.nickname || m.user?.globalName || m.user?.username || ('Пользователь ' + String(m.id).slice(-4)),
                avatar: typeof m.user?.displayAvatarURL === 'function'
                    ? m.user.displayAvatarURL({ size: 64, extension: 'png' })
                    : (m.user?.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=64` : 'https://cdn.discordapp.com/embed/avatars/0.png'),
                joinedAt: m.joinedAt,
                roles: m.roles.cache.map((r) => r.name).join(', '),
            }));

        if (members.length > 0) {
            membersCacheMap.set(gid, { data: members, timestamp: now, ttl: cached?.ttl || 60000 });
        }
        return members.length > 0 ? members : (cached?.data || []);
    } catch (error) {
        console.error('Ошибка загрузки участников:', error);
        return cached?.data || [];
    }
}

// ============= MUSIC UPLOAD =============
// ============= ЗАГРУЗКА МУЗЫКИ =============
const multer = require('multer');

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const userDir = uploadPath(req.user.id);
        if (!fs.existsSync(userDir)) {
            fs.mkdirSync(userDir, { recursive: true });
        }
        cb(null, userDir);
    },
    filename: (req, file, cb) => {
        const unique = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, unique + path.extname(file.originalname));
    }
});

const upload = multer({
    storage,
    fileFilter: (req, file, cb) => {
        const allowed = ['.mp3', '.flac', '.wav', '.ogg', '.m4a'];
        const ext = path.extname(file.originalname).toLowerCase();
        if (allowed.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error('Неподдерживаемый формат'), false);
        }
    },
    limits: { fileSize: (settings.maxUploadMb || 50) * 1024 * 1024 }
});

// ============= МАРШРУТЫ =============
// Контекст активного сервера: все менеджеры данных работают с выбранным guildId.
router.use((req, res, next) => {
    const gid = String(req.guildId || settings.defaultGuildId || settings.guildId);
    req.gid = gid;
    req.eco = economyManager.forGuild ? economyManager.forGuild(gid) : economyManager;
    req.cfg = configManager.forGuild ? configManager.forGuild(gid) : configManager;
    req.shop = shopManager.forGuild ? shopManager.forGuild(gid) : shopManager;
    req.paidRoles = paidRoles.forGuild ? paidRoles.forGuild(gid) : paidRoles;
    req.cosmetics = cosmeticRoles.forGuild ? cosmeticRoles.forGuild(gid) : cosmeticRoles;
    req.referrals = referralsManager.forGuild ? referralsManager.forGuild(gid) : referralsManager;
    req.automod = automodManager.forGuild ? automodManager.forGuild(gid) : automodManager;
    next();
});

// Логи сайта: вход, просмотры страниц, открытие админки и действия в ней.
router.use(siteLog.middleware);

async function getUserHighestRole(userId, guildId) {
    try {
        const client = global.discordClient;
        if (!client) return 'Пользователь';
        
        const guild = client.guilds.cache.get(guildId);
        if (!guild) return 'Пользователь';
        
        let member = guild.members.cache.get(userId);
        if (!member) {
            try {
                member = await guild.members.fetch(userId);
            } catch {
                return 'Пользователь';
            }
        }
        
        const highestRole = member.roles.cache
            .filter(r => r.id !== guild.id)
            .sort((a, b) => b.position - a.position)
            .first();
        
        return highestRole ? highestRole.name : 'Пользователь';
    } catch {
        return 'Пользователь';
    }
}

const SITE_PERMISSION_LABELS = {
    admin: 'Администратор',
    roles: 'Управление ролями',
    mute: 'Мут',
    ban: 'Бан',
};

const DISCORD_PERMISSION_LABELS = [
    ['Administrator', 'Администратор Discord'],
    ['ManageGuild', 'Управление сервером'],
    ['ManageMessages', 'Управление сообщениями'],
    ['ModerateMembers', 'Тайм-ауты'],
    ['KickMembers', 'Кик'],
    ['BanMembers', 'Бан'],
];

/**
 * Всё, что нужно профилю про участника: роли Discord, роли сайта,
 * права, статус и даты. Любая ошибка Discord не роняет страницу.
 */
async function getProfileOverview(userId, guildId) {
    const result = {
        member: null,
        roles: [],
        siteRoles: [],
        discordPermissions: [],
        sitePermissions: [],
        status: 'Участник',
        isDeveloper: settings.isAdmin(userId),
        joinedAt: null,
        accountCreatedAt: null,
    };

    const data = loadSiteRoles();
    const assigned = Array.isArray(data.users[userId]) ? data.users[userId] : [];
    result.siteRoles = assigned
        .map((roleId) => data.roles.find((role) => String(role.id) === String(roleId)))
        .filter(Boolean)
        .map((role) => ({
            id: role.id,
            name: role.name,
            permissions: (Array.isArray(role.permissions) ? role.permissions : [])
                .map((permission) => SITE_PERMISSION_LABELS[permission] || permission),
        }));

    result.sitePermissions = Object.keys(SITE_PERMISSION_LABELS)
        .filter((permission) => hasPermission(userId, permission))
        .map((permission) => SITE_PERMISSION_LABELS[permission]);

    if (result.isDeveloper) result.status = 'Владелец';
    else if (hasPermission(userId, 'admin')) result.status = 'Администратор сайта';
    else if (hasPermission(userId, 'mute') || hasPermission(userId, 'ban')) result.status = 'Модератор';

    try {
        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) return result;

        let member = guild.members.cache.get(userId);
        if (!member) member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return result;

        result.member = member;
        result.joinedAt = member.joinedAt ? member.joinedAt.toISOString() : null;
        result.accountCreatedAt = member.user?.createdAt ? member.user.createdAt.toISOString() : null;

        result.roles = member.roles.cache
            .filter((role) => role.id !== guild.id)
            .sort((a, b) => b.position - a.position)
            .map((role) => {
                const color = role.hexColor && role.hexColor !== '#000000' ? role.hexColor : '';
                return {
                    id: role.id,
                    name: role.name,
                    color,
                    position: role.position,
                    hoist: Boolean(role.hoist),
                };
            });

        result.discordPermissions = DISCORD_PERMISSION_LABELS
            .filter(([flag]) => member.permissions.has(flag))
            .map(([, label]) => label);
    } catch (error) {
        console.error('Не удалось прочитать участника для профиля:', error.message);
    }

    return result;
}

// ============= ЛЮДИ: КАТАЛОГ УЧАСТНИКОВ =============

/** Статус участника по ролям сайта и списку владельцев. */
function statusForUser(userId, rolesData) {
    if (settings.isAdmin(userId)) return 'Владелец';
    const assigned = Array.isArray(rolesData.users[userId]) ? rolesData.users[userId] : [];
    const permissions = new Set();
    for (const roleId of assigned) {
        const role = rolesData.roles.find((entry) => String(entry.id) === String(roleId));
        if (!role) continue;
        for (const permission of Array.isArray(role.permissions) ? role.permissions : []) {
            permissions.add(permission);
        }
    }
    if (permissions.has('admin')) return 'Администратор сайта';
    if (permissions.has('mute') || permissions.has('ban')) return 'Модератор';
    return 'Участник';
}

function statusKey(status) {
    if (status === 'Владелец') return 'owner';
    if (status === 'Администратор сайта') return 'admin';
    if (status === 'Модератор') return 'moderator';
    return 'member';
}

function siteRolesOf(userId, rolesData) {
    const assigned = Array.isArray(rolesData.users[userId]) ? rolesData.users[userId] : [];
    return assigned
        .map((roleId) => rolesData.roles.find((entry) => String(entry.id) === String(roleId)))
        .filter(Boolean)
        .map((role) => ({ id: role.id, name: role.name }));
}

function defaultAvatar(userId) {
    const lastDigit = Number(String(userId).slice(-1));
    const index = Number.isFinite(lastDigit) ? Math.abs(lastDigit) % 5 : 0;
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

let directoryMembersCache = { data: null, timestamp: 0, ttl: 60000 };

/** Участники Discord с ролями в виде массива (для каталога). */
async function getDirectoryMembers(guildId) {
    const gid = String(guildId || settings.defaultGuildId || settings.guildId);
    const now = Date.now();
    if (directoryMembersCache.guildId === gid && directoryMembersCache.data && (now - directoryMembersCache.timestamp) < directoryMembersCache.ttl) {
        return directoryMembersCache.data;
    }

    const guild = global.discordClient?.guilds.cache.get(gid) || await global.discordClient?.guilds.fetch(gid).catch(() => null);
    if (!guild) return [];

    try {
        await guild.members.fetch();
    } catch (error) {
        console.error('Не удалось обновить участников для каталога:', error.message);
    }

    const list = guild.members.cache
        .filter((member) => !member.user?.bot)
        .map((member) => ({
            id: member.id,
            username: member.user?.globalName || member.user?.username || `User ${member.id}`,
            handle: member.user?.username || '',
            avatar: member.user?.avatar
                ? `https://cdn.discordapp.com/avatars/${member.id}/${member.user.avatar}.png?size=128`
                : defaultAvatar(member.id),
            joinedAt: member.joinedAt ? member.joinedAt.toISOString() : null,
            presence: member.presence?.status || 'offline',
            roles: member.roles.cache
                .filter((role) => role.id !== guild.id)
                .sort((a, b) => b.position - a.position)
                .map((role) => ({
                    id: role.id,
                    name: role.name,
                    color: role.hexColor && role.hexColor !== '#000000' ? role.hexColor : '',
                })),
        }));

    directoryMembersCache = { guildId: gid, data: list, timestamp: now, ttl: directoryMembersCache.ttl };
    return list;
}

/**
 * Сводим вместе всех, кого знает сайт: участников Discord, экономику,
 * профили и роли сайта. Получается один список без дублей.
 */
async function buildMembersDirectory(guildId) {
    const rolesData = loadSiteRoles();
    const guildMembers = await getDirectoryMembers(guildId);
    const economyUsers = economyManager.forGuild(guildId).getAllUsers();
    const profiles = siteSettings.getSettings().profiles || {};
    const byId = new Map();

    const ensure = (userId) => {
        const id = String(userId);
        if (!byId.has(id)) {
            byId.set(id, {
                id,
                username: `Пользователь ${id.slice(-4)}`,
                handle: '',
                avatar: defaultAvatar(id),
                joinedAt: null,
                presence: 'offline',
                roles: [],
                inGuild: false,
                balance: 0,
                status: 'Участник',
                statusKey: 'member',
                siteRoles: [],
                profile: siteSettings.getProfile(id),
                icon: siteSettings.getProfileImageUrl(id, 'icon'),
                banner: siteSettings.getProfileImageUrl(id, 'banner'),
            });
        }
        return byId.get(id);
    };

    for (const member of guildMembers) {
        const entry = ensure(member.id);
        entry.username = member.username;
        entry.handle = member.handle;
        entry.avatar = member.avatar;
        entry.joinedAt = member.joinedAt;
        entry.presence = member.presence;
        entry.roles = member.roles;
        entry.inGuild = true;
    }

    for (const user of economyUsers) {
        ensure(user.id).balance = Number(user.balance || 0);
    }

    for (const userId of Object.keys(profiles)) ensure(userId);

    for (const userId of Object.keys(rolesData.users || {})) ensure(userId);

    const list = Array.from(byId.values()).map((entry) => {
        entry.status = statusForUser(entry.id, rolesData);
        entry.statusKey = statusKey(entry.status);
        entry.siteRoles = siteRolesOf(entry.id, rolesData);
        entry.lastSeenAt = entry.profile.lastSeenAt;
        entry.custom = Boolean(
            entry.profile.title
            || entry.profile.tagline
            || entry.profile.accent
            || entry.icon
            || entry.banner
        );
        return entry;
    });

    const rank = { owner: 0, admin: 1, moderator: 2, member: 3 };
    list.sort((a, b) => {
        const byRank = (rank[a.statusKey] ?? 9) - (rank[b.statusKey] ?? 9);
        if (byRank !== 0) return byRank;
        return a.username.localeCompare(b.username, 'ru');
    });

    return list;
}

/** Всё, что нужно странице профиля, для любого пользователя. */
async function buildProfileView(req, userId, options = {}) {
    const isSelf = Boolean(options.isSelf);
    const previousProfile = siteSettings.getProfile(userId);
    const profile = isSelf ? siteSettings.touchProfile(userId) : previousProfile;
    const overview = await getProfileOverview(userId, (req.gid || req.guildId || settings.defaultGuildId || settings.guildId));
    const userStats = require('../commands/profile').getUserStats(userId, req.gid);
    const userInventory = req.eco.getInventory(userId);
    const userData = req.eco.getUserData(userId);

    return {
        profile,
        overview,
        balance: req.eco.getUserBalance(userId) || 0,
        totalEarned: userData.total_earned || 0,
        totalSpent: userData.total_spent || 0,
        messages: userStats.messages || 0,
        commands: userStats.commands || 0,
        inventory: userInventory,
        previousVisit: previousProfile.lastSeenAt,
        firstVisit: profile.firstSeenAt,
        lastLogin: profile.lastLoginAt,
    };
}

/** Карточка пользователя для чужого профиля. */
function targetUserFor(userId, overview) {
    const member = overview && overview.member;
    if (member && member.user) {
        return {
            id: String(userId),
            username: member.user.globalName || member.user.username || `User ${userId}`,
            displayName: member.user.globalName || '',
            handle: member.user.username || '',
            avatar: member.user.avatar || null,
            bot: Boolean(member.user.bot),
        };
    }

    return {
        id: String(userId),
        username: `Пользователь ${String(userId).slice(-4)}`,
        displayName: '',
        handle: '',
        avatar: null,
        bot: false,
    };
}

// ============= РЕФЕРАЛЬНАЯ СИСТЕМА =============
// Рефералы живут в referralsManager (кэш + атомарная запись).

// ============= ЗАГРУЗКА МУЗЫКИ =============

router.get('/', (req, res) => {
    const users = req.eco.getAllUsers();
    const totalBalance = users.reduce((sum, entry) => sum + Number(entry.balance || 0), 0);
    const guild = global.discordClient?.guilds.cache.get((req.guildId || settings.defaultGuildId || settings.guildId));
    res.render('index', {
        user: req.user,
        stats: {
            users: users.length,
            totalBalance,
            members: guild ? guild.memberCount : null,
        },
    });
});

function discordAuthConfigured() {
    return Boolean(settings.clientId && settings.clientSecret && settings.callbackUrl);
}

router.get('/auth/discord', (req, res, next) => {
    if (!discordAuthConfigured()) {
        return res.status(503).send('Вход через Discord не настроен: задайте CLIENT_ID, CLIENT_SECRET и CALLBACK_URL.');
    }
    return passport.authenticate('discord')(req, res, next);
});
router.get('/auth/discord/callback',
    (req, res, next) => {
        if (!discordAuthConfigured()) {
            return res.status(503).send('Вход через Discord не настроен.');
        }
        return passport.authenticate('discord', { failureRedirect: '/' })(req, res, next);
    },
    (req, res) => {
        siteLog.logLogin(req);
        if (req.user && req.user.id) {
            siteSettings.touchProfile(req.user.id, { login: true });
        }
        res.redirect('/dashboard');
    }
);

router.get('/logout', (req, res) => {
    siteLog.logLogout(req);
    req.logout(() => res.redirect('/'));
});

router.get('/dashboard', isAuthenticated, (req, res) => {
    const config = req.cfg.getConfig();
    const users = req.eco.getAllUsers();
    const canAdmin = settings.isAdmin(req.user.id)
        || ['mute', 'ban', 'roles', 'admin'].some((permission) => hasPermission(req.user.id, permission));
    const balance = req.eco.getUserBalance(req.user.id) || 0;
    const userStats = require('../commands/profile').getUserStats(req.user.id, req.gid);
    const totalBalance = users.reduce((sum, entry) => sum + Number(entry.balance || 0), 0);
    const guild = global.discordClient?.guilds.cache.get((req.guildId || settings.defaultGuildId || settings.guildId));

    res.render('dashboard', {
        user: req.user,
        config,
        users,
        canAdmin,
        stats: {
            balance,
            messages: userStats.messages || 0,
            commands: userStats.commands || 0,
            users: users.length,
            totalBalance,
            members: guild ? guild.memberCount : null,
        },
    });
});

router.get('/profile', isAuthenticated, async (req, res) => {
    try {
        const userId = String(req.user.id);
        const view = await buildProfileView(req, userId, { isSelf: true });
        const canAdmin = view.overview.isDeveloper
            || ['mute', 'ban', 'roles', 'admin'].some((permission) => hasPermission(userId, permission));
        const rolesData = loadSiteRoles();

        res.render('profile', {
            user: req.user,
            ...view,
            role: view.overview.roles[0]?.name || 'Пользователь',
            profileIcon: siteSettings.getProfileImageUrl(userId, 'icon'),
            profileBanner: siteSettings.getProfileImageUrl(userId, 'banner'),
            canAdmin,
            isSelf: true,
            canManageProfile: true,
            profileTargetId: userId,
            formAction: '/api/site/profile',
            backHref: '/dashboard',
            backLabel: '← Панель управления',
            siteRolesAvailable: rolesData.roles,
            assignedSiteRoleIds: Array.isArray(rolesData.users[userId]) ? rolesData.users[userId] : [],
        });
    } catch (error) {
        console.error('Ошибка профиля:', error);
        res.status(500).send('Ошибка загрузки профиля');
    }
});

// ============= ЛЮДИ: КАТАЛОГ И ЧУЖИЕ ПРОФИЛИ =============

router.get('/members', isAuthenticated, async (req, res) => {
    try {
        const members = await buildMembersDirectory(req.guildId || settings.defaultGuildId || settings.guildId);
        const canManage = settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'admin');
        const stats = {
            total: members.length,
            guild: members.filter((member) => member.inGuild).length,
            staff: members.filter((member) => member.statusKey !== 'member').length,
            custom: members.filter((member) => member.custom).length,
        };

        res.render('members', {
            user: req.user,
            members,
            canManage,
            stats,
            currentUserId: String(req.user.id),
        });
    } catch (error) {
        console.error('Ошибка каталога участников:', error);
        res.status(500).send('Ошибка загрузки участников');
    }
});

router.get('/members/:userId', isAuthenticated, async (req, res) => {
    const userId = String(req.params.userId || '');
    if (!/^\d{5,25}$/.test(userId)) {
        return res.status(404).send('Пользователь не найден');
    }
    if (userId === String(req.user.id)) {
        return res.redirect('/profile');
    }

    try {
        const view = await buildProfileView(req, userId, { isSelf: false });
        const canAdmin = settings.isAdmin(req.user.id)
            || ['mute', 'ban', 'roles', 'admin'].some((permission) => hasPermission(req.user.id, permission));
        const canManageProfile = settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'admin');
        const rolesData = loadSiteRoles();

        res.render('profile', {
            user: targetUserFor(userId, view.overview),
            ...view,
            role: view.overview.roles[0]?.name || 'Пользователь',
            profileIcon: siteSettings.getProfileImageUrl(userId, 'icon'),
            profileBanner: siteSettings.getProfileImageUrl(userId, 'banner'),
            canAdmin,
            isSelf: false,
            canManageProfile,
            profileTargetId: userId,
            formAction: canManageProfile ? `/api/admin/site/profile/${userId}` : '',
            backHref: '/members',
            backLabel: '← Все люди',
            siteRolesAvailable: rolesData.roles,
            assignedSiteRoleIds: Array.isArray(rolesData.users[userId]) ? rolesData.users[userId] : [],
        });
    } catch (error) {
        console.error('Ошибка чужого профиля:', error);
        res.status(500).send('Ошибка загрузки профиля');
    }
});

router.get('/shop', isAuthenticated, async (req, res) => {
    try {
        const shop = req.shop.getShop();
        const balance = req.eco.getUserBalance(req.user.id);

        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        let userRoles = [];
        if (guild) {
            try {
                const member = await guild.members.fetch(req.user.id);
                userRoles = member.roles.cache.map(r => r.id);
            } catch (e) {}
        }

        const cosmeticPlans = req.cosmetics.getPlans().map((plan) => {
            const purchase = req.cosmetics.getActivePurchase(req.user.id, plan.id);
            return { ...plan, purchase };
        });
        const personal = req.cosmetics.getActivePersonal(req.user.id);

        res.render('shop', {
            user: req.user,
            items: shop.items || [],
            roles: shop.roles || [],
            balance: balance || 0,
            userRoles: userRoles,
            cosmeticPlans,
            personal,
            cosmeticPersonalPrice: req.cosmetics.PERSONAL_PRICE,
        });
    } catch (error) {
        console.error('Ошибка загрузки магазина:', error);
        res.status(500).send('Ошибка загрузки магазина');
    }
});

router.get('/youtube', isAuthenticated, (req, res) => {
    const youtubeData = loadYoutube();
    res.render('youtube', { user: req.user, channels: youtubeData.channels });
});

router.get('/referrals', isAuthenticated, (req, res) => {
    const userRef = req.referrals.getUser(req.user.id);
    const code = req.referrals.ensureCode(req.user.id);
    const inviteLink = `${req.protocol}://${req.get('host')}/invite/${code}`;

    res.render('referrals', {
        user: req.user,
        refCode: code,
        inviteLink: inviteLink,
        invited: userRef.invited || [],
        bonus: userRef.bonus || 0,
        reward: userRef.bonus || 0
    });
});

router.get('/invite/:code', (req, res) => {
    const found = req.referrals.findByCode(req.params.code);
    if (!found) {
        return res.status(404).send('Неверный код приглашения');
    }

    req.session.referrerId = found.userId;

    res.render('invite', {
        user: req.user,
        referrerId: found.userId,
        code: found.entry.code
    });
});

// ============= АДМИН-ПАНЕЛЬ =============
router.get('/admin', isAdmin, (req, res) => {
    const users = req.eco.getAllUsers();
    const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);

    let recentEconomy = [];
    try {
        const audit = economyAuditStore.load();
        const allEntries = Array.isArray(audit.entries) ? audit.entries : [];
        recentEconomy = allEntries
            .filter((e) => String(e.guildId || settings.defaultGuildId || settings.guildId) === String(req.gid))
            .slice(0, 5);
    } catch {}

    res.render('admin/dashboard', {
        user: req.user,
        stats: { totalUsers: users.length, totalBalance },
        recentEconomy,
    });
});

router.get('/admin/users', isAdmin, async (req, res) => {
    const rows = req.eco.getAllUsers();
    const balanceById = new Map(rows.map((u) => [String(u.id), u]));
    const client = global.discordClient;

    let members = [];
    try {
        members = await getCachedMembers((req.guildId || settings.defaultGuildId || settings.guildId));
    } catch (e) {
        console.error('admin/users: не удалось загрузить участников:', e.message);
        members = [];
    }

    const seen = new Set();
    const users = [];

    for (const member of members) {
        const id = String(member.user?.id || member.id);
        if (!id) continue;
        seen.add(id);
        const eco = balanceById.get(id) || {};
        const name = member.displayName
            || member.nickname
            || member.user?.globalName
            || member.globalName
            || member.user?.username
            || member.username
            || ('Пользователь ' + id.slice(-4));
        const username = member.user?.username || member.username || '';
        const avatar = (typeof member.user?.displayAvatarURL === 'function'
                ? member.user.displayAvatarURL({ size: 64, extension: 'png' })
                : null)
            || member.avatar
            || (member.user?.avatar ? `https://cdn.discordapp.com/avatars/${id}/${member.user.avatar}.png?size=64` : null)
            || 'https://cdn.discordapp.com/embed/avatars/0.png';
        users.push({
            id,
            balance: Number(eco.balance || 0),
            name,
            username,
            avatar,
            inGuild: true,
        });
    }

    // Пользователи, которых нет на сервере, но есть в экономике.
    const missing = rows.filter((row) => !seen.has(String(row.id)));
    for (const row of missing) {
        const id = String(row.id);
        let name = 'Пользователь ' + id.slice(-4);
        let username = '';
        let avatar = 'https://cdn.discordapp.com/embed/avatars/0.png';

        if (client?.users?.fetch) {
            try {
                const u = await client.users.fetch(id);
                if (u) {
                    name = u.globalName || u.username || name;
                    username = u.username || '';
                    avatar = typeof u.displayAvatarURL === 'function'
                        ? u.displayAvatarURL({ size: 64, extension: 'png' })
                        : avatar;
                }
            } catch (_) {
                // пользователь недоступен
            }
        }

        users.push({
            id,
            balance: Number(row.balance || 0),
            name,
            username,
            avatar,
            inGuild: false,
        });
    }

    users.sort((a, b) => {
        if (a.inGuild !== b.inGuild) return a.inGuild ? -1 : 1;
        const byBalance = (b.balance || 0) - (a.balance || 0);
        if (byBalance !== 0) return byBalance;
        return String(a.name).localeCompare(String(b.name), 'ru');
    });

    res.render('admin/users', { user: req.user, users });
});

router.get('/admin/all-users', isAdmin, async (req, res) => {
    try {
        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const members = await getCachedMembers(guildId);
        res.render('admin/all-users', { user: req.user, members });
    } catch (error) {
        console.error('Ошибка загрузки участников:', error);
        res.status(500).send('Ошибка загрузки участников');
    }
});

router.get('/admin/youtube', isAdmin, (req, res) => {
    const youtubeData = loadYoutube();
    res.render('admin/youtube', { user: req.user, channels: youtubeData.channels });
});

router.get('/admin/settings', isSuperAdmin, (req, res) => {
    const config = req.cfg.getConfig();
    res.render('admin/settings', {
        user: req.user,
        config,
        verifyButtons: verification.buttonsFromConfig(config),
    });
});

router.post('/api/config', isSuperAdmin, (req, res) => {
    const prefix = String(req.body.prefix || '').trim();
    const welcomeMessage = String(req.body.welcomeMessage || '').trim();
    const dailyAmount = Number.parseInt(req.body.dailyAmount, 10);

    if (!prefix || prefix.length > 5) {
        return res.status(400).send('Префикс должен быть от 1 до 5 символов');
    }
    if (welcomeMessage.length > 500) {
        return res.status(400).send('Приветственное сообщение слишком длинное');
    }
    if (!Number.isFinite(dailyAmount) || dailyAmount < 0 || dailyAmount > 1000000) {
        return res.status(400).send('Некорректная сумма ежедневного бонуса');
    }

    const channelIds = {};
    for (const key of ['logChannelId', 'voiceLogChannelId', 'verifyLogChannelId', 'siteLogChannelId', 'verifyChannelId']) {
        const raw = String(req.body[key] || '').trim();
        if (!raw) {
            channelIds[key] = null;
            continue;
        }

        const match = raw.match(/^<#(\d{17,20})>$/) || raw.match(/^(\d{17,20})$/);
        if (!match) {
            return res.status(400).send('ID канала должен состоять из 17–20 цифр');
        }
        channelIds[key] = match[1];
    }

    const roleIds = {};
    for (const key of ['supportRoleId', 'friendRoleId']) {
        const raw = String(req.body[key] || '').trim();
        if (!raw) {
            roleIds[key] = null;
            continue;
        }
        const match = raw.match(/^<@&(\d{17,20})>$/) || raw.match(/^(\d{17,20})$/);
        if (!match) {
            return res.status(400).send('ID роли должен состоять из 17–20 цифр');
        }
        roleIds[key] = match[1];
    }

    const subscriberRoleIds = String(req.body.subscriberRoleIds || '')
        .split(',')
        .map((s) => s.trim().match(/^<@&(\d{17,20})>$/)?.[1] || s.trim().match(/^(\d{17,20})$/)?.[1] || (s.trim() ? '' : null))
        .filter(Boolean);
    if (String(req.body.subscriberRoleIds || '').trim() && !subscriberRoleIds.length) {
        return res.status(400).send('ID ролей подписчика должны состоять из 17–20 цифр');
    }

    const unverifiedRoleName = String(req.body.unverifiedRoleName || '').trim();
    if (unverifiedRoleName.length > 64) {
        return res.status(400).send('Название роли слишком длинное');
    }

    // Кнопки верификации приходят из админки JSON-строкой; пустое значение — сброс к стандартным.
    let verifyButtons = undefined;
    if (Object.prototype.hasOwnProperty.call(req.body, 'verifyButtons')) {
        const raw = String(req.body.verifyButtons || '').trim();
        if (!raw) {
            verifyButtons = null;
        } else {
            let parsed;
            try {
                parsed = JSON.parse(raw);
            } catch {
                return res.status(400).send('Некорректный JSON кнопок верификации');
            }
            if (!Array.isArray(parsed)) {
                return res.status(400).send('Кнопки верификации должны быть списком');
            }
            verifyButtons = verification.normalizeButtons(parsed);
        }
    }

    req.cfg.updateConfig({
        prefix,
        welcomeMessage,
        ...channelIds,
        ...roleIds,
        subscriberRoleIds,
        unverifiedRoleName: unverifiedRoleName || null,
        ...(verifyButtons !== undefined ? { verifyButtons } : {}),
        economy: { dailyAmount },
    });

    res.redirect('/admin/settings');
});

router.get('/admin/automod', isSuperAdmin, (req, res) => {
    const config = req.automod.getConfig();
    const minutes = {};
    for (const step of config.ladder) minutes[step.strikes] = step.minutes;

    res.render('admin/automod', {
        user: req.user,
        config,
        minutes,
        saved: req.query.saved === '1',
    });
});

router.post('/api/automod', isSuperAdmin, (req, res) => {
    const body = req.body || {};
    const text = (value) => String(value || '').trim();
    const bool = (value) => value === 'on' || value === 'true' || value === '1';
    const int = (value, min, max, fallback) => {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isFinite(parsed)) return fallback;
        return Math.min(max, Math.max(min, parsed));
    };
    const ids = (value) => text(value).split(/[\s,;]+/).filter(Boolean);
    const lines = (value) => text(value).split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean);

    const ladder = [2, 3, 4, 5].map((strikes) => ({
        strikes,
        action: 'mute',
        minutes: int(body[`mute${strikes}`], 1, 40320, [10, 60, 1440, 10080][strikes - 2]),
    }));

    req.automod.saveConfig({
        enabled: bool(body.enabled),
        notifyChannel: bool(body.notifyChannel),
        dmUser: bool(body.dmUser),
        deleteMessage: bool(body.deleteMessage),
        cooldownSeconds: int(body.cooldownSeconds, 0, 300, 12),
        warnDecayDays: int(body.warnDecayDays, 0, 365, 30),
        ignoredChannelIds: ids(body.ignoredChannelIds),
        exemptRoleIds: ids(body.exemptRoleIds),
        rules: {
            badWords: {
                enabled: bool(body.badWordsEnabled),
                words: lines(body.badWords),
            },
            invites: { enabled: bool(body.invitesEnabled) },
            links: {
                enabled: bool(body.linksEnabled),
                whitelist: lines(body.linksWhitelist),
            },
            caps: {
                enabled: bool(body.capsEnabled),
                minLength: int(body.capsMinLength, 4, 100, 15),
                percent: int(body.capsPercent, 50, 100, 70),
            },
            mentions: {
                enabled: bool(body.mentionsEnabled),
                max: int(body.mentionsMax, 2, 20, 5),
            },
            spam: {
                enabled: bool(body.spamEnabled),
                count: int(body.spamCount, 2, 20, 6),
                seconds: int(body.spamSeconds, 2, 60, 8),
            },
            repeats: {
                enabled: bool(body.repeatsEnabled),
                count: int(body.repeatsCount, 2, 10, 4),
                seconds: int(body.repeatsSeconds, 2, 120, 20),
            },
        },
        ladder,
    });

    res.redirect('/admin/automod?saved=1');
});

router.get('/admin/moderation', isAdmin, (req, res) => {
    res.render('admin/moderation', { user: req.user });
});

router.get('/admin/roles', isAdmin, (req, res) => {
    const data = loadSiteRoles();
    res.render('admin/roles', {
        user: req.user,
        roles: data.roles,
        users: data.users
    });
});

router.get('/admin/create-role', isAdmin, (req, res) => {
    res.render('admin/create-role', { user: req.user });
});

router.get('/admin/logs', isAdmin, (req, res) => {
    const logsFile = dataPath('logs.json');
    const logs = readJson(logsFile, []);
    res.render('admin/logs', { user: req.user, logs });
});

router.get('/warnings', isAdmin, (req, res) => {
    const all = warningsManager.getAllWarnings();
    const guilds = all && all.guilds ? all.guilds : {};
    const warnings = { guilds: { [req.gid]: guilds[req.gid] || { users: {} } } };
    res.render('warnings', { user: req.user, warnings });
});

// ============= ЗАГРУЗКА МУЗЫКИ =============
router.get('/upload-music', isAuthenticated, (req, res) => {
    res.render('upload-music', { user: req.user });
});

router.post('/api/upload-music', isAuthenticated, upload.single('audio'), async (req, res) => {
    if (!req.file) {
        return res.json({ success: false, error: 'Файл не загружен' });
    }

    const track = {
        id: Date.now(),
        userId: req.user.id,
        filename: req.file.filename,
        originalName: req.file.originalname,
        size: req.file.size,
        uploadedAt: new Date().toISOString()
    };

    if (cloud.enabled && cloud.isReady()) {
        const key = `${req.user.id}/${req.file.filename}`;
        try {
            await cloud.uploadMusicFile(req.file.path, key);
            track.cloudPath = key;
            // Локальную копию убираем: на Render она всё равно эфемерная.
            try { fs.unlinkSync(req.file.path); } catch {}
        } catch (error) {
            console.error('Не удалось загрузить трек в облако:', error.message);
            track.path = toStoredPath(req.file.path);
        }
    } else {
        track.path = toStoredPath(req.file.path);
    }

    const userTracksFile = dataPath('user-tracks.json');
    const data = readJson(userTracksFile, {});
    if (!data[req.user.id]) data[req.user.id] = [];
    data[req.user.id].push(track);
    writeJson(userTracksFile, data);

    res.json({ success: true, message: `Файл "${req.file.originalname}" загружен!` });
});

router.get('/api/my-tracks', isAuthenticated, (req, res) => {
    const userTracksFile = dataPath('user-tracks.json');
    const data = readJson(userTracksFile, {});
    const tracks = data[req.user.id] || [];
    res.json({ tracks });
});

// ====== САЙТ: ФОН, ПРОФИЛЬ, РОЛИ ======
require('./siteRoutes')({
    router, multer, fs, path, cloud, settings, siteSettings, hasPermission,
    uploadPath, resolveUploadPath, toStoredPath,
    loadSiteRoles, saveSiteRoles, statusForUser,
});

// ============= ПОЛУЧЕНИЕ РОЛЕЙ С DISCORD =============
router.get('/api/guild-roles', isAdmin, async (req, res) => {
    try {
        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        const roles = guild.roles.cache
            .filter(role => role.id !== guild.id)
            .map(role => ({
                id: role.id,
                name: role.name,
                color: role.color ? `#${role.color.toString(16).padStart(6, '0')}` : '#99aab5',
                position: role.position
            }))
            .sort((a, b) => b.position - a.position);

        res.json({ success: true, roles });
    } catch (error) {
        console.error('Ошибка получения ролей:', error);
        res.json({ success: false, error: 'Ошибка получения ролей' });
    }
});

// ============= API ЭНДПОИНТЫ =============
// ====== ЭКОНОМИКА / АУДИТ ======
require('./economyRoutes')({ router, isSuperAdmin, economyManager, pushEconomyAudit, economyAuditStore, settings });

router.post('/api/admin/youtube/add', isSuperAdmin, (req, res) => {
    const { channelId, channelName } = req.body;
    if (!channelId || !channelName) return res.status(400).json({ error: 'Укажите ID и название' });

    const youtubeData = loadYoutube();
    if (youtubeData.channels.find(c => c.channelId === channelId)) {
        return res.status(400).json({ error: 'Канал уже отслеживается' });
    }
    youtubeData.channels.push({ channelId, channelName, discordChannelId: null, lastVideoId: null, addedAt: new Date().toISOString() });
    saveYoutube(youtubeData);
    res.redirect('/admin/youtube');
});

router.post('/api/admin/youtube/remove', isSuperAdmin, (req, res) => {
    const { channelId } = req.body;
    const youtubeData = loadYoutube();
    youtubeData.channels = youtubeData.channels.filter(c => c.channelId !== channelId);
    saveYoutube(youtubeData);
    res.redirect('/admin/youtube');
});

// ====== МАГАЗИН ======
require('./shopRoutes')({ router, isAuthenticated, shopManager, economyManager, cosmeticRoles, settings });

router.post('/api/admin/roles/create', isSuperAdmin, (req, res) => {
    const { name, permissions } = req.body;
    if (!name) return res.json({ success: false, error: 'Укажите название роли' });
    
    const data = loadSiteRoles();
    const id = name.toLowerCase().replace(/\s/g, '-');
    
    if (data.roles.find(r => r.id === id)) {
        return res.json({ success: false, error: 'Роль с таким ID уже существует' });
    }
    
    const perms = permissions ? permissions.split(',').map(p => p.trim()) : [];
    data.roles.push({ id, name, permissions: perms });
    saveSiteRoles(data);
    res.json({ success: true, message: `Роль "${name}" создана!` });
});

router.post('/api/admin/roles/assign', isSuperAdmin, (req, res) => {
    const { userId, roleId } = req.body;
    if (!userId || !roleId) return res.json({ success: false, error: 'Укажите пользователя и роль' });
    
    const data = loadSiteRoles();
    if (!data.roles.find(r => r.id === roleId)) {
        return res.json({ success: false, error: 'Роль не найдена' });
    }
    
    if (!data.users[userId]) data.users[userId] = [];
    if (data.users[userId].includes(roleId)) {
        return res.json({ success: false, error: 'У пользователя уже есть эта роль' });
    }
    
    data.users[userId].push(roleId);
    saveSiteRoles(data);
    res.json({ success: true, message: `Роль назначена!` });
});

router.post('/api/admin/roles/remove', isSuperAdmin, (req, res) => {
    const { userId, roleId } = req.body;
    if (!userId || !roleId) return res.json({ success: false, error: 'Укажите пользователя и роль' });
    
    const data = loadSiteRoles();
    if (data.users[userId]) {
        data.users[userId] = data.users[userId].filter(r => r !== roleId);
        if (data.users[userId].length === 0) delete data.users[userId];
        saveSiteRoles(data);
    }
    res.json({ success: true, message: `Роль убрана!` });
});

router.post('/api/admin/roles/delete', isSuperAdmin, (req, res) => {
    const { roleId } = req.body;
    if (!roleId) return res.json({ success: false, error: 'Укажите ID роли' });
    
    const data = loadSiteRoles();
    data.roles = data.roles.filter(r => r.id !== roleId);
    for (const userId in data.users) {
        data.users[userId] = data.users[userId].filter(r => r !== roleId);
        if (data.users[userId].length === 0) delete data.users[userId];
    }
    saveSiteRoles(data);
    res.json({ success: true, message: `Роль удалена!` });
});

router.post('/api/admin/create-role', isSuperAdmin, async (req, res) => {
    try {
        const { name, color } = req.body;
        
        if (!name) {
            return res.json({ success: false, error: 'Укажите название роли' });
        }

        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        const role = await guild.roles.create({
            name: name,
            color: color || '#99aab5',
            reason: 'Создана через сайт',
            permissions: []
        });

        req.shop.addRole({
            id: role.id,
            name: role.name,
            price: 500,
            color: color || '#99aab5',
        });

        res.json({
            success: true,
            message: `Роль "${role.name}" создана и добавлена в магазин за 500 монет!`,
            roleId: role.id
        });

    } catch (error) {
        console.error('❌ Ошибка создания роли:', error);
        res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});

router.post('/api/admin/mute', async (req, res) => {
    if (!req.isAuthenticated()) {
        return res.json({ success: false, error: 'Не авторизован' });
    }
    
    if (!settings.isAdmin(req.user.id) && !hasPermission(req.user.id, 'mute')) {
        return res.json({ success: false, error: 'У вас нет права на мут' });
    }
    
    try {
        const { userId, duration, reason } = req.body;
        
        if (!userId || !duration) {
            return res.json({ success: false, error: 'Укажите ID пользователя и длительность' });
        }

        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        let member;
        try {
            member = await guild.members.fetch(userId);
        } catch {
            return res.json({ success: false, error: 'Пользователь не найден' });
        }

        if (!member.moderatable) {
            return res.json({ success: false, error: 'Бот не может замутить этого пользователя' });
        }

        const ms = require('ms');
        const durationMs = ms(duration);
        if (!durationMs) {
            return res.json({ success: false, error: 'Неверный формат времени' });
        }

        await member.timeout(durationMs, reason || 'Мут через сайт');
        res.json({ success: true, message: `Пользователь замучен на ${duration}` });

    } catch (error) {
        console.error('❌ Ошибка мута:', error);
        res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});

router.post('/api/admin/ban', async (req, res) => {
    if (!req.isAuthenticated()) {
        return res.json({ success: false, error: 'Не авторизован' });
    }
    
    if (!settings.isAdmin(req.user.id) && !hasPermission(req.user.id, 'ban')) {
        return res.json({ success: false, error: 'У вас нет права на бан' });
    }
    
    try {
        const { userId, reason } = req.body;
        
        if (!userId) {
            return res.json({ success: false, error: 'Укажите ID пользователя' });
        }

        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        let member;
        try {
            member = await guild.members.fetch(userId);
        } catch {
            return res.json({ success: false, error: 'Пользователь не найден' });
        }

        if (!member.bannable) {
            return res.json({ success: false, error: 'Бот не может забанить этого пользователя' });
        }

        await member.ban({ reason: reason || 'Бан через сайт' });
        res.json({ success: true, message: 'Пользователь забанен' });

    } catch (error) {
        console.error('❌ Ошибка бана:', error);
        res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});

router.post('/api/admin/role', async (req, res) => {
    if (!req.isAuthenticated()) {
        return res.json({ success: false, error: 'Не авторизован' });
    }
    
    if (!settings.isAdmin(req.user.id) && !hasPermission(req.user.id, 'roles')) {
        return res.json({ success: false, error: 'У вас нет права на выдачу ролей' });
    }
    
    try {
        const { userId, roleId, action } = req.body;
        
        if (!userId || !roleId) {
            return res.json({ success: false, error: 'Укажите ID пользователя и роль' });
        }

        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        let member;
        try {
            member = await guild.members.fetch(userId);
        } catch {
            return res.json({ success: false, error: 'Пользователь не найден' });
        }

        const role = await guild.roles.fetch(roleId);
        if (!role) {
            return res.json({ success: false, error: 'Роль не найдена' });
        }

        if (action === 'add') {
            await member.roles.add(role);
            res.json({ success: true, message: `Роль ${role.name} выдана` });
        } else {
            await member.roles.remove(role);
            res.json({ success: true, message: `Роль ${role.name} убрана` });
        }

    } catch (error) {
        console.error('❌ Ошибка выдачи роли:', error);
        res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});

router.post('/api/referrals/claim', isAuthenticated, (req, res) => {
    // Бонус начисляется только за приглашённых, которые реально зашли на сервер.
    const claimed = req.referrals.claimBonuses(req.user.id, 500);
    if (claimed.count === 0) {
        return res.json({ success: false, error: 'Нет бонусов к получению. Приглашённый должен сначала зайти на сервер.' });
    }

    req.eco.addBalance(req.user.id, claimed.amount);

    res.json({
        success: true,
        message: `Вы получили ${claimed.amount} монет за ${claimed.count} приглашений!`,
    });
});

router.post('/api/referrals/confirm', isAuthenticated, async (req, res) => {
    const { code } = req.body;
    const userId = req.user.id;

    const found = req.referrals.findByCode(code);
    if (!found) {
        return res.json({ success: false, error: 'Неверный код приглашения' });
    }
    if (found.userId === userId) {
        return res.json({ success: false, error: 'Нельзя пригласить самого себя!' });
    }

    const added = req.referrals.addInvite(found.userId, {
        id: userId,
        username: req.user.username,
        claimed: false,
        joined: false,
        invitedAt: new Date().toISOString(),
    });

    if (!added) {
        return res.json({ success: false, error: 'Вы уже были приглашены этим пользователем' });
    }

    // Если приглашённый уже на сервере, guildMemberAdd повторно не сработает —
    // отмечаем вход сразу, чтобы бонус можно было забрать.
    try {
        const guild = global.discordClient?.guilds.cache.get((req.guildId || settings.defaultGuildId || settings.guildId));
        const alreadyMember = guild && (guild.members.cache.has(userId) || await guild.members.fetch(userId).catch(() => null));
        if (alreadyMember) req.referrals.confirmJoin(userId, 500);
    } catch (error) {
        console.error('Не удалось отметить реферала как зашедшего:', error.message);
    }

    res.json({ success: true, message: '✅ Приглашение подтверждено!' });
});

router.post('/api/warnings/clear', isAdmin, (req, res) => {
    const userId = String(req.body.userId || '').trim();
    const guildId = String(req.body.guildId || (req.guildId || settings.defaultGuildId || settings.guildId));
    if (!userId) return res.status(400).json({ success: false, error: 'Укажите userId' });

    warningsManager.clearWarnings(guildId, userId);
    res.json({ success: true, message: 'Варны очищены' });
});
// ============= СМЕНА РОЛИ В DISCORD =============
router.post('/api/admin/set-role', isAdmin, async (req, res) => {
    try {
        const { userId, roleId } = req.body;
        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        
        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) {
            return res.json({ success: false, error: 'Пользователь не найден' });
        }

        // УДАЛЯЕМ ТОЛЬКО ВЫБРАННУЮ РОЛЬ, ЕСЛИ ОНА ЕСТЬ
        if (roleId === 'none') {
            // Если выбрано "Без роли" — убираем все роли, кроме @everyone
            const rolesToRemove = member.roles.cache.filter(r => r.id !== guildId);
            await member.roles.remove(rolesToRemove);
            return res.json({ success: true, message: 'Все роли убраны!' });
        }

        const role = await guild.roles.fetch(roleId);
        if (!role) {
            return res.json({ success: false, error: 'Роль не найдена' });
        }

        // ПРОВЕРЯЕМ, ЕСТЬ ЛИ РОЛЬ
        if (member.roles.cache.has(roleId)) {
            // Если есть — убираем
            await member.roles.remove(role);
            return res.json({ success: true, message: `Роль "${role.name}" убрана!` });
        } else {
            // Если нет — добавляем
            await member.roles.add(role);
            return res.json({ success: true, message: `Роль "${role.name}" выдана!` });
        }

    } catch (error) {
        console.error('Ошибка смены роли:', error);
        res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});
// ============= ПОИСК ПОЛЬЗОВАТЕЛЕЙ (с кешем) =============
const usersCacheByGuild = new Map(); // guildId -> { data, timestamp, ttl }
const USERS_CACHE_TTL = 60000; // 1 минута

router.get('/api/users/search', isAdmin, async (req, res) => {
    const query = req.query.q?.toLowerCase() || '';

    try {
        const guildId = String(req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) return res.json({ users: [] });

        // Кеш раздельный для каждого сервера, чтобы поиск не смешивал участников.
        const now = Date.now();
        let cache = usersCacheByGuild.get(guildId);
        if (!cache || (now - cache.timestamp) > USERS_CACHE_TTL) {
            await guild.members.fetch();
            cache = {
                data: guild.members.cache.map((m) => ({
                    id: m.id,
                    username: m.user.username,
                    globalName: m.user.globalName || m.displayName || m.user.username,
                    avatar: m.user.displayAvatarURL({ size: 64, extension: 'png' }),
                })),
                timestamp: now,
            };
            usersCacheByGuild.set(guildId, cache);
        }

        const members = cache.data
            .filter((m) => String(m.username).toLowerCase().includes(query)
                || String(m.globalName).toLowerCase().includes(query)
                || String(m.id).includes(query))
            .slice(0, 20);

        res.json({ users: members });
    } catch (error) {
        console.error('Ошибка поиска:', error);
        res.json({ users: [] });
    }
});
// ============= СТРАНИЦА МОДЕРАЦИИ (для модераторов) =============
router.get('/moderation', async (req, res) => {
    if (!req.isAuthenticated()) {
        return res.redirect('/');
    }
    
    // Проверяем, есть ли право на мут или бан
    if (!settings.isAdmin(req.user.id) && !hasPermission(req.user.id, 'mute') && !hasPermission(req.user.id, 'ban')) {
        return res.redirect('/');
    }

    try {
        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);
        const guild = global.discordClient?.guilds.cache.get(guildId);
        let members = [];
        if (guild) {
            try { await guild.members.fetch(); } catch (_) {}
            members = guild.members.cache.map((m) => ({
                id: m.id,
                username: m.user?.globalName || m.user?.username || m.displayName || `User ${m.id}`,
                avatar: m.user?.displayAvatarURL({ size: 64, extension: 'png' }) || 'https://cdn.discordapp.com/embed/avatars/0.png',
                joinedAt: m.joinedAt,
            }));
        }
        if (!members.length) {
            members = (await getCachedMembers(guildId).catch(() => [])).map((m) => ({
                id: m.id,
                username: m.name || m.username || m.displayName || `User ${m.id}`,
                avatar: m.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png',
                joinedAt: null,
            }));
        }
        
        res.render('moderation', { 
            user: req.user, 
            members: members,
            canMute: settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'mute'),
            canBan: settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'ban')
        });
    } catch (error) {
        console.error('Ошибка загрузки участников:', error);
        res.status(500).send('Ошибка загрузки участников');
    }
});
// ====== СТРАНИЦА МАГАЗИНА ПЛАТНЫХ РОЛЕЙ (ДЛЯ ВСЕХ ПОЛЬЗОВАТЕЛЕЙ) ======
router.get('/shop/paid-roles', isAuthenticated, (req, res) => {
    const userPurchase = req.paidRoles.getPurchase(req.user.id);
    let userPlan = userPurchase ? req.paidRoles.getPlan(userPurchase.planId) : null;

    // Истёкшую роль не показываем как активную.
    if (userPlan && new Date(userPurchase.expiresAt).getTime() <= Date.now()) {
        userPlan = null;
    }

    res.render('shop/paid-roles', {
        user: req.user,
        plans: req.paidRoles.getPlans(),
        userPurchase: userPlan ? userPurchase : null,
        userPlan,
    });
});
// ====== ПОКУПКА РОЛИ (ТОЛЬКО ДЛЯ АДМИНОВ) ======
router.post('/api/shop/buy-role-plan', isSuperAdmin, async (req, res) => {
    try {
        const planId = String(req.body.planId || '').trim();
        const userId = String(req.body.userId || '').trim();
        const guildId = (req.guildId || settings.defaultGuildId || settings.guildId);

        if (!userId) {
            return res.json({ success: false, error: 'Укажите ID пользователя' });
        }
        if (!planId) {
            return res.json({ success: false, error: 'Укажите ID плана' });
        }

        const plan = req.paidRoles.getPlan(planId);
        if (!plan) {
            return res.json({ success: false, error: 'План не найден' });
        }

        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) {
            return res.json({ success: false, error: 'Сервер не найден' });
        }

        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) {
            return res.json({ success: false, error: 'Пользователь не найден на сервере' });
        }

        // Проверяем, есть ли уже активная роль
        const existing = req.paidRoles.getActivePurchase(userId);
        if (existing) {
            const existingPlan = req.paidRoles.getPlan(existing.planId);
            return res.json({
                success: false,
                error: `У пользователя уже есть активная роль "${existingPlan ? existingPlan.name : existing.planId}" до ${new Date(existing.expiresAt).toLocaleDateString('ru-RU')}`,
            });
        }

        // ===== ИЩЕМ СУЩЕСТВУЮЩУЮ РОЛЬ =====
        let role = guild.roles.cache.find((r) => r.name === `💎 ${plan.name}`);

        // Если роль не найдена — создаём
        if (!role) {
            const roleColor = plan.color || '#00ff88';
            role = await guild.roles.create({
                name: `💎 ${plan.name}`,
                color: Number.parseInt(roleColor.replace('#', ''), 16),
                position: plan.position || 5,
                permissions: plan.permissions || [],
                reason: `Создание роли для плана ${plan.name}`,
            });
        }

        await member.roles.add(role);

        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + (Number(plan.duration) || 30));

        req.paidRoles.setPurchase(userId, {
            planId: plan.id,
            roleId: role.id,
            expiresAt: expiresAt.toISOString(),
            issuedBy: req.user.id,
            issuedAt: new Date().toISOString(),
        });

        return res.json({
            success: true,
            message: `Роль "${plan.name}" выдана пользователю ${member.user.username} на ${plan.duration} дней!`,
        });
    } catch (error) {
        console.error('Ошибка выдачи роли:', error);
        return res.json({ success: false, error: 'Ошибка сервера' });
    }
});
// ====== СТРАНИЦА ВЫДАЧИ РОЛИ (ДЛЯ АДМИНОВ) ======
router.get('/admin/give-role', isSuperAdmin, (req, res) => {
    res.render('admin/give-role', {
        user: req.user,
        plans: req.paidRoles.getPlans(),
    });
});
// ====== ПОЛУЧИТЬ КОНТАКТЫ АДМИНОВ ======
router.get('/api/admins', isAuthenticated, (req, res) => {
    const adminsFile = dataPath('admins.json');
    const data = readJson(adminsFile, { admins: [] });
    res.json({ admins: Array.isArray(data.admins) ? data.admins : [] });
});
// ====== СПИСОК ПОКУПОК РОЛЕЙ (ДЛЯ АДМИНОВ) ======
router.get('/admin/role-purchases', isSuperAdmin, (req, res) => {
    const plans = req.paidRoles.getPlans();
    const purchases = [];

    for (const [userId, purchase] of Object.entries(req.paidRoles.getData().purchases)) {
        const plan = plans.find((p) => p.id === purchase.planId);
        if (!plan) continue;

        const now = new Date();
        const expiresAt = new Date(purchase.expiresAt);
        const daysLeft = Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24));

        purchases.push({
            userId,
            roleName: plan.name,
            roleId: purchase.roleId,
            expiresAt: purchase.expiresAt,
            issuedBy: purchase.issuedBy || 'Неизвестно',
            issuedAt: purchase.issuedAt || null,
            isActive: expiresAt > now,
            daysLeft: daysLeft > 0 ? daysLeft : 0,
            duration: plan.duration,
        });
    }

    purchases.sort((a, b) => {
        if (a.isActive && !b.isActive) return -1;
        if (!a.isActive && b.isActive) return 1;
        return 0;
    });

    res.render('admin/role-purchases', {
        user: req.user,
        purchases,
        totalActive: purchases.filter((p) => p.isActive).length,
        totalExpired: purchases.filter((p) => !p.isActive).length,
    });
});
// ====== УДАЛЕНИЕ ПОКУПКИ РОЛИ (ДЛЯ АДМИНОВ) ======
router.post('/api/admin/remove-role-purchase', isSuperAdmin, async (req, res) => {
    try {
        const userId = String(req.body.userId || '').trim();
        const purchase = req.paidRoles.getPurchase(userId);

        if (!purchase) {
            return res.status(404).send('Покупка не найдена');
        }

        // Снимаем роль с пользователя, но саму роль НЕ удаляем.
        const guild = global.discordClient?.guilds.cache.get((req.guildId || settings.defaultGuildId || settings.guildId));
        if (guild) {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (member) {
                const role = guild.roles.cache.get(purchase.roleId);
                if (role) await member.roles.remove(role).catch(() => {});
            }
        }

        req.paidRoles.removePurchase(userId);
        res.redirect('/admin/role-purchases');
    } catch (error) {
        console.error('Ошибка удаления покупки:', error);
        res.status(500).send('Ошибка удаления покупки');
    }
});
// ====== СТРАНИЦА КОМАНДЫ ======
require('./teamPage')({ router, guildDataPath, readJson, writeJson, settings, getCachedMembers, isSuperAdmin });

router.get('/verify-page', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'verify-site', 'index.html'));
});

router.get('/verify-site/style.css', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'verify-site', 'style.css'));
});

router.get('/verify-site/script.js', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'verify-site', 'script.js'));
});

router.get('/api/me', isAuthenticated, (req, res) => {
    res.json({ user: req.user });
});

// Не даём спамить лог верификации: одна отправка на пользователя раз в 10 минут.
const verifyCooldowns = new Map();

const maskIp = siteLog.maskIp;

setInterval(() => {
    const now = Date.now();
    for (const [key, until] of verifyCooldowns) {
        if (until <= now) verifyCooldowns.delete(key);
    }
}, 60_000).unref();

router.post('/api/verify-agree', (req, res, next) => {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ success: false, error: 'Сначала войди через Discord' });
    }
    next();
}, async (req, res) => {
    try {
        const userId = req.user.id;
        const username = req.user.username;
        const gid = String(req.gid || req.guildId || settings.defaultGuildId || settings.guildId);
        const cooldownKey = `${gid}:${userId}`;

        const lastSent = verifyCooldowns.get(cooldownKey) || 0;
        if (Date.now() < lastSent) {
            return res.json({ success: true, message: 'Согласие уже принято.' });
        }
        verifyCooldowns.set(cooldownKey, Date.now() + 10 * 60 * 1000);

        const ip = maskIp(req.ip || req.socket?.remoteAddress);

        // Московское время
        const now = new Date();
        const moscowTime = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Moscow' }));
        const formattedDate = moscowTime.toLocaleString('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });

        const guild = global.discordClient?.guilds.cache.get((req.guildId || settings.defaultGuildId || settings.guildId));

        await logVerification(guild, {
            title: '✅ Участник принял правила (сайт)',
            fields: [
                { name: '👤 Ник', value: `${username} (${userId})`, inline: false },
                { name: '🛂 Провёл', value: 'Сам участник — страница верификации', inline: false },
                { name: '🌐 IP', value: ip, inline: true },
                { name: '📅 Дата', value: formattedDate, inline: true },
                { name: 'Источник', value: 'Сайт /verify-page', inline: true },
                { name: 'Сервер', value: `\`${gid}\``, inline: true },
            ],
        });

        res.json({ success: true, message: 'Добро пожаловать на сервер!' });
    } catch (error) {
        console.error('Ошибка верификации:', error);
        res.json({ success: false, error: 'Не удалось пройти верификацию' });
    }
});
module.exports = router;
module.exports.hasPermission = hasPermission;
