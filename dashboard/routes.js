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
const { dataPath, uploadPath, toStoredPath, resolveUploadPath } = require('../config/paths');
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

function isAdmin(req, res, next) {
    if (!req.isAuthenticated()) return res.redirect('/');

    const userId = req.user.id;
    if (settings.isAdmin(userId)) return next();

    if (hasPermission(userId, 'mute') || hasPermission(userId, 'ban') || hasPermission(userId, 'roles') || hasPermission(userId, 'admin')) {
        return next();
    }

    return res.redirect('/');
}

/**
 * Полный админ: только владельцы из ADMIN_IDS или роль сайта с правом admin.
 * Нужен для денег, конфигурации магазина и выдачи платных ролей.
 */
function isSuperAdmin(req, res, next) {
    if (!req.isAuthenticated()) return res.redirect('/');
    if (settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'admin')) return next();
    return res.status(403).json({ success: false, error: 'Недостаточно прав' });
}

// ============= КЕШ УЧАСТНИКОВ =============
let membersCache = {
    data: null,
    timestamp: 0,
    ttl: 60000
};

async function getCachedMembers(guildId) {
    const now = Date.now();
    if (Array.isArray(membersCache.data) && membersCache.data.length > 0 && (now - membersCache.timestamp) < membersCache.ttl) {
        return membersCache.data;
    }

    try {
        const client = global.discordClient;
        if (!client) return membersCache.data || [];

        let guild = client.guilds.cache.get(guildId);
        if (!guild) guild = await client.guilds.fetch(guildId).catch(() => null);
        if (!guild) return membersCache.data || [];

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
            membersCache.data = members;
            membersCache.timestamp = now;
        }
        return members.length > 0 ? members : (membersCache.data || []);
    } catch (error) {
        console.error('Ошибка загрузки участников:', error);
        return membersCache.data || [];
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
async function getDirectoryMembers() {
    const now = Date.now();
    if (directoryMembersCache.data && (now - directoryMembersCache.timestamp) < directoryMembersCache.ttl) {
        return directoryMembersCache.data;
    }

    const guild = global.discordClient?.guilds.cache.get(settings.guildId);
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

    directoryMembersCache = { data: list, timestamp: now, ttl: directoryMembersCache.ttl };
    return list;
}

/**
 * Сводим вместе всех, кого знает сайт: участников Discord, экономику,
 * профили и роли сайта. Получается один список без дублей.
 */
async function buildMembersDirectory() {
    const rolesData = loadSiteRoles();
    const guildMembers = await getDirectoryMembers();
    const economyUsers = economyManager.getAllUsers();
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
async function buildProfileView(userId, options = {}) {
    const isSelf = Boolean(options.isSelf);
    const previousProfile = siteSettings.getProfile(userId);
    const profile = isSelf ? siteSettings.touchProfile(userId) : previousProfile;
    const overview = await getProfileOverview(userId, settings.guildId);
    const userStats = require('../commands/profile').getUserStats(userId);
    const userInventory = economyManager.getInventory(userId);
    const userData = economyManager.getUserData(userId);

    return {
        profile,
        overview,
        balance: economyManager.getUserBalance(userId) || 0,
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
    const users = economyManager.getAllUsers();
    const totalBalance = users.reduce((sum, entry) => sum + Number(entry.balance || 0), 0);
    const guild = global.discordClient?.guilds.cache.get(settings.guildId);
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
    const config = configManager.getConfig();
    const users = economyManager.getAllUsers();
    const canAdmin = settings.isAdmin(req.user.id)
        || ['mute', 'ban', 'roles', 'admin'].some((permission) => hasPermission(req.user.id, permission));
    const balance = economyManager.getUserBalance(req.user.id) || 0;
    const userStats = require('../commands/profile').getUserStats(req.user.id);
    const totalBalance = users.reduce((sum, entry) => sum + Number(entry.balance || 0), 0);
    const guild = global.discordClient?.guilds.cache.get(settings.guildId);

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
        const view = await buildProfileView(userId, { isSelf: true });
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
        const members = await buildMembersDirectory();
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
        const view = await buildProfileView(userId, { isSelf: false });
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
        const shop = shopManager.getShop();
        const balance = economyManager.getUserBalance(req.user.id);

        const guildId = settings.guildId;
        const guild = global.discordClient?.guilds.cache.get(guildId);
        let userRoles = [];
        if (guild) {
            try {
                const member = await guild.members.fetch(req.user.id);
                userRoles = member.roles.cache.map(r => r.id);
            } catch (e) {}
        }

        const cosmeticPlans = cosmeticRoles.getPlans().map((plan) => {
            const purchase = cosmeticRoles.getActivePurchase(req.user.id, plan.id);
            return { ...plan, purchase };
        });
        const personal = cosmeticRoles.getActivePersonal(req.user.id);

        res.render('shop', {
            user: req.user,
            items: shop.items || [],
            roles: shop.roles || [],
            balance: balance || 0,
            userRoles: userRoles,
            cosmeticPlans,
            personal,
            cosmeticPersonalPrice: cosmeticRoles.PERSONAL_PRICE,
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
    const userRef = referralsManager.getUser(req.user.id);
    const code = referralsManager.ensureCode(req.user.id);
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
    const found = referralsManager.findByCode(req.params.code);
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
    const users = economyManager.getAllUsers();
    const totalBalance = users.reduce((sum, u) => sum + (u.balance || 0), 0);
    res.render('admin/dashboard', { user: req.user, stats: { totalUsers: users.length, totalBalance } });
});

router.get('/admin/users', isAdmin, async (req, res) => {
    const rows = economyManager.getAllUsers();
    const balanceById = new Map(rows.map((u) => [String(u.id), u]));
    const client = global.discordClient;

    let members = [];
    try {
        members = await getCachedMembers(settings.guildId);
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
        const guildId = settings.guildId;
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
    const config = configManager.getConfig();
    res.render('admin/settings', { user: req.user, config });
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
    for (const key of ['logChannelId', 'voiceLogChannelId', 'verifyLogChannelId', 'siteLogChannelId']) {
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

    configManager.updateConfig({
        prefix,
        welcomeMessage,
        ...channelIds,
        economy: { dailyAmount },
    });

    res.redirect('/admin/settings');
});

router.get('/admin/automod', isSuperAdmin, (req, res) => {
    const config = automodManager.getConfig();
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

    automodManager.saveConfig({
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
    const warnings = warningsManager.getAllWarnings();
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

// ============= ФОН САЙТА =============
const IMAGE_TYPES = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
};

function requireUserApi(req, res, next) {
    if (req.isAuthenticated()) return next();
    return res.status(401).json({ success: false, error: 'Войди через Discord' });
}

function requireSuperAdminApi(req, res, next) {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ success: false, error: 'Войди через Discord' });
    }
    if (settings.isAdmin(req.user.id) || hasPermission(req.user.id, 'admin')) return next();
    return res.status(403).json({ success: false, error: 'Недостаточно прав' });
}

const imageStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = uploadPath('site');
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `bg-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    }
});

function imageFileFilter(req, file, cb) {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (/^image\//.test(file.mimetype) && allowed.includes(ext)) {
        cb(null, true);
    } else {
        cb(new Error('Нужна картинка JPG, PNG, WEBP или GIF'), false);
    }
}

const imageUpload = multer({
    storage: imageStorage,
    fileFilter: imageFileFilter,
    limits: { fileSize: 12 * 1024 * 1024 }
});

// Иконка и баннер профиля приходят двумя файлами в одной форме.
const profileUpload = multer({
    storage: imageStorage,
    fileFilter: imageFileFilter,
    limits: { fileSize: 12 * 1024 * 1024 }
});

/** Отдаём браузеру картинку фона: личную, а если её нет — общую. */
router.get('/site/background', async (req, res) => {
    const userId = req.isAuthenticated() ? String(req.user.id) : '';
    const personal = userId ? siteSettings.getUserBackground(userId) : null;
    const candidates = [];
    if (personal) candidates.push({ bg: personal, isPersonal: true });
    candidates.push({ bg: siteSettings.getGlobalBackground(), isPersonal: false });

    for (const { bg, isPersonal } of candidates) {
        if (!bg.fileKey && !bg.filePath) continue;

        if (bg.fileKey && cloud.enabled && cloud.isReady()) {
            try {
                const buffer = await cloud.downloadSiteAsset(bg.fileKey);
                const ext = path.extname(bg.fileKey).toLowerCase();
                res.set('Content-Type', IMAGE_TYPES[ext] || 'application/octet-stream');
                res.set('Cache-Control', isPersonal ? 'private, max-age=3600' : 'public, max-age=86400');
                return res.send(buffer);
            } catch (error) {
                console.error('Не удалось отдать фон из облака:', error.message);
            }
        }

        if (bg.filePath) {
            const local = resolveUploadPath(bg.filePath);
            if (local && fs.existsSync(local)) {
                res.set('Cache-Control', isPersonal ? 'private, max-age=3600' : 'public, max-age=86400');
                return res.sendFile(local);
            }
        }
    }

    return res.status(404).end();
});

function overlayFromRequest(req, previous) {
    const raw = Number(req.body.overlay);
    if (Number.isFinite(raw)) return Math.min(0.92, Math.max(0, raw / 100));
    if (previous && Number.isFinite(Number(previous.overlay))) return Number(previous.overlay);
    return 0.55;
}

function removePreviousAsset(previous) {
    if (!previous) return;

    if (previous.fileKey && cloud.enabled && cloud.isReady()) {
        cloud.deleteSiteAsset(previous.fileKey);
    }

    if (previous.filePath) {
        const local = resolveUploadPath(previous.filePath);
        if (local && fs.existsSync(local)) {
            try { fs.unlinkSync(local); } catch {}
        }
    }
}

async function saveBackground(req, res, scope) {
    const isGlobal = scope.kind === 'global';
    const previous = isGlobal
        ? siteSettings.getGlobalBackground()
        : siteSettings.getUserBackground(scope.id);
    const overlay = overlayFromRequest(req, previous);
    const url = String(req.body.url || '').trim();

    const apply = (patch) => (
        isGlobal ? siteSettings.setGlobalBackground(patch) : siteSettings.setUserBackground(scope.id, patch)
    );

    try {
        if (req.file) {
            const key = `_site/${isGlobal ? 'all' : 'u' + scope.id}-${req.file.filename}`;
            if (cloud.enabled && cloud.isReady()) {
                await cloud.uploadSiteAsset(req.file.path, key);
                try { fs.unlinkSync(req.file.path); } catch {}
                apply({ fileKey: key, filePath: '', url: '', overlay });
            } else {
                apply({ filePath: toStoredPath(req.file.path), fileKey: '', url: '', overlay });
            }

            if (previous && previous.fileKey && previous.fileKey !== key) {
                removePreviousAsset(previous);
            }
            return res.json({ success: true });
        }

        if (url) {
            if (!/^https?:\/\//i.test(url)) {
                return res.status(400).json({ success: false, error: 'Ссылка должна начинаться с http:// или https://' });
            }
            apply({ url, fileKey: '', filePath: '', overlay });
            removePreviousAsset(previous);
            return res.json({ success: true });
        }

        // Ни файла, ни ссылки — меняем затемнение у текущего фона.
        // Личный фон без картинки не создаём, иначе он перекроет общий пустотой.
        const hasPreviousImage = previous && (previous.fileKey || previous.filePath || previous.url);
        if (!isGlobal && !hasPreviousImage) {
            return res.status(400).json({ success: false, error: 'Сначала выбери картинку или укажи ссылку' });
        }

        apply({ overlay });
        return res.json({ success: true });
    } catch (error) {
        console.error('Не удалось сохранить фон сайта:', error);
        return res.status(500).json({ success: false, error: 'Не удалось сохранить фон' });
    }
}

function handleBackgroundUpload(req, res, scopeFactory) {
    imageUpload.single('background')(req, res, async (uploadError) => {
        if (uploadError) {
            return res.status(400).json({ success: false, error: uploadError.message });
        }
        const scope = scopeFactory(req);
        if (!scope) return res.status(401).json({ success: false, error: 'Войди через Discord' });
        return saveBackground(req, res, scope);
    });
}

function removeBackground(res, scope) {
    const isGlobal = scope.kind === 'global';
    const previous = isGlobal
        ? siteSettings.getGlobalBackground()
        : siteSettings.getUserBackground(scope.id);

    if (isGlobal) siteSettings.resetGlobalBackground();
    else siteSettings.resetUserBackground(scope.id);

    removePreviousAsset(previous);
    return res.json({ success: true });
}

// Личный фон — доступен любому вошедшему пользователю.
router.post('/api/site/background', requireUserApi, (req, res) => {
    handleBackgroundUpload(req, res, () => ({ kind: 'user', id: String(req.user.id) }));
});

router.post('/api/site/background/remove', requireUserApi, (req, res) => {
    removeBackground(res, { kind: 'user', id: String(req.user.id) });
});

// Фон по умолчанию для всего сайта — только админ.
router.post('/admin/site/background', requireSuperAdminApi, (req, res) => {
    handleBackgroundUpload(req, res, () => ({ kind: 'global' }));
});

router.post('/admin/site/background/remove', requireSuperAdminApi, (req, res) => {
    removeBackground(res, { kind: 'global' });
});

// ============= ЛИЧНЫЙ ПРОФИЛЬ: ИКОНКА, БАННЕР, АКЦЕНТ =============

/** Отдаём картинку профиля из облака или с диска. */
router.get('/site/profile-image/:userId/:kind', async (req, res) => {
    const userId = String(req.params.userId || '');
    const kind = req.params.kind;
    if (!/^\d{10,25}$/.test(userId) || (kind !== 'icon' && kind !== 'banner')) {
        return res.status(404).end();
    }

    const image = siteSettings.getProfile(userId)[kind];
    if (!image || !siteSettings.hasImage(image)) return res.status(404).end();

    try {
        if (image.fileKey && cloud.enabled && cloud.isReady()) {
            const buffer = await cloud.downloadSiteAsset(image.fileKey);
            const ext = path.extname(image.fileKey).toLowerCase();
            res.set('Content-Type', IMAGE_TYPES[ext] || 'application/octet-stream');
            res.set('Cache-Control', 'public, max-age=86400');
            return res.send(buffer);
        }

        if (image.filePath) {
            const local = resolveUploadPath(image.filePath);
            if (local && fs.existsSync(local)) {
                res.set('Cache-Control', 'public, max-age=86400');
                return res.sendFile(local);
            }
        }
    } catch (error) {
        console.error('Не удалось отдать картинку профиля:', error.message);
    }

    return res.status(404).end();
});

function removeProfileAsset(previous) {
    if (!previous) return;
    if (previous.fileKey && cloud.enabled && cloud.isReady()) {
        cloud.deleteSiteAsset(previous.fileKey);
    }
    if (previous.filePath) {
        const local = resolveUploadPath(previous.filePath);
        if (local && fs.existsSync(local)) {
            try { fs.unlinkSync(local); } catch {}
        }
    }
}

async function storeProfileImage(req, file, userId, kind) {
    const safeName = `${kind}-${file.filename}`;
    const key = `_site/profile/u${userId}-${safeName}`;

    if (cloud.enabled && cloud.isReady()) {
        await cloud.uploadSiteAsset(file.path, key);
        try { fs.unlinkSync(file.path); } catch {}
        return { fileKey: key, filePath: '', url: '' };
    }

    return { fileKey: '', filePath: toStoredPath(file.path), url: '' };
}

function profilePayload(userId) {
    const profile = siteSettings.getProfile(userId);
    return {
        title: profile.title,
        tagline: profile.tagline,
        accent: profile.accent,
        icon: siteSettings.getProfileImageUrl(userId, 'icon'),
        banner: siteSettings.getProfileImageUrl(userId, 'banner'),
    };
}

async function saveProfile(req, res, userId) {
    const targetId = String(userId);
    const current = siteSettings.getProfile(targetId);
    const body = req.body || {};
    const files = req.files || {};
    const patch = {};

    if (body.title !== undefined) patch.title = body.title;
    if (body.tagline !== undefined) patch.tagline = body.tagline;
    if (body.accent !== undefined) patch.accent = body.accent;

    try {
        for (const kind of ['icon', 'banner']) {
            const file = Array.isArray(files[kind]) ? files[kind][0] : null;
            const removeFlag = body[`remove${kind === 'icon' ? 'Icon' : 'Banner'}`];
            const removing = removeFlag === '1' || removeFlag === 'on' || removeFlag === true;
            const url = String(body[`${kind}Url`] || '').trim();

            if (file) {
                patch[kind] = await storeProfileImage(req, file, targetId, kind);
            } else if (url) {
                if (!/^https?:\/\//i.test(url)) {
                    return res.status(400).json({
                        success: false,
                        error: 'Ссылка на картинку должна начинаться с http:// или https://',
                    });
                }
                patch[kind] = { url, fileKey: '', filePath: '' };
            } else if (removing) {
                patch[kind] = { url: '', fileKey: '', filePath: '' };
            }
        }

        const next = siteSettings.setProfile(targetId, patch);

        for (const kind of Object.keys(patch)) {
            if (kind !== 'icon' && kind !== 'banner') continue;
            const before = current[kind];
            const after = next[kind];
            const changed = before.fileKey !== after.fileKey || before.filePath !== after.filePath;
            if (changed) removeProfileAsset(before);
        }

        return res.json({ success: true, profile: profilePayload(targetId) });
    } catch (error) {
        console.error('Не удалось сохранить профиль:', error);
        return res.status(500).json({ success: false, error: 'Не удалось сохранить профиль' });
    }
}

function handleProfileSave(req, res, userId) {
    profileUpload.fields([
        { name: 'icon', maxCount: 1 },
        { name: 'banner', maxCount: 1 },
    ])(req, res, async (uploadError) => {
        if (uploadError) {
            return res.status(400).json({ success: false, error: uploadError.message });
        }
        return saveProfile(req, res, userId);
    });
}

// Свой профиль — любому вошедшему.
router.post('/api/site/profile', requireUserApi, (req, res) => {
    handleProfileSave(req, res, String(req.user.id));
});

// Чужой профиль — только владельцу или роли сайта с правом admin.
router.post('/api/admin/site/profile/:userId', requireSuperAdminApi, (req, res) => {
    const userId = String(req.params.userId || '');
    if (!/^\d{5,25}$/.test(userId)) {
        return res.status(400).json({ success: false, error: 'Некорректный ID пользователя' });
    }
    handleProfileSave(req, res, userId);
});

// Роли сайта участника: чекбоксами из его профиля.
router.post('/api/admin/users/:userId/site-roles', requireSuperAdminApi, (req, res) => {
    const userId = String(req.params.userId || '');
    if (!/^\d{5,25}$/.test(userId)) {
        return res.status(400).json({ success: false, error: 'Некорректный ID пользователя' });
    }

    const data = loadSiteRoles();
    const validIds = new Set(data.roles.map((role) => String(role.id)));
    const raw = Array.isArray(req.body.roleIds) ? req.body.roleIds : String(req.body.roleIds || '').split(',');
    const roleIds = Array.from(new Set(
        raw.map((roleId) => String(roleId).trim()).filter((roleId) => validIds.has(roleId))
    ));

    if (roleIds.length) data.users[userId] = roleIds;
    else delete data.users[userId];
    saveSiteRoles(data);

    return res.json({
        success: true,
        roleIds,
        status: statusForUser(userId, data),
    });
});

// ============= ПОЛУЧЕНИЕ РОЛЕЙ С DISCORD =============
router.get('/api/guild-roles', isAdmin, async (req, res) => {
    try {
        const guildId = settings.guildId;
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
router.post('/api/admin/economy/add', isSuperAdmin, (req, res) => {
    const amount = Number.parseInt(req.body.amount, 10);
    const userId = String(req.body.userId || '').trim();
    const reason = String(req.body.reason || '').trim().slice(0, 200);
    if (!/^\d{5,25}$/.test(userId) || !Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, error: 'Укажите корректный ID и сумму (больше 0)' });
    }
    if (amount > 1000000000) {
        return res.status(400).json({ success: false, error: 'Слишком большая сумма' });
    }
    const before = economyManager.getUserBalance(userId);
    const balance = economyManager.addBalance(userId, amount);
    const entry = { action: 'add', by: req.user?.id, byName: req.user?.username, to: userId, amount, before, after: balance, reason: reason || null };
    console.log('[economy] add', entry);
    pushEconomyAudit(entry);
    res.json({ success: true, balance, before, userId, amount });
});

router.post('/api/admin/economy/remove', isSuperAdmin, (req, res) => {
    const amount = Number.parseInt(req.body.amount, 10);
    const userId = String(req.body.userId || '').trim();
    const reason = String(req.body.reason || '').trim().slice(0, 200);
    if (!/^\d{5,25}$/.test(userId) || !Number.isFinite(amount) || amount <= 0) {
        return res.status(400).json({ success: false, error: 'Укажите корректный ID и сумму (больше 0)' });
    }
    if (amount > 1000000000) {
        return res.status(400).json({ success: false, error: 'Слишком большая сумма' });
    }
    const before = economyManager.getUserBalance(userId);
    const balance = economyManager.addBalance(userId, -amount);
    const entry = { action: 'remove', by: req.user?.id, byName: req.user?.username, to: userId, amount, before, after: balance, reason: reason || null };
    console.log('[economy] remove', entry);
    pushEconomyAudit(entry);
    res.json({ success: true, balance, before, userId, amount });
});

router.get('/api/admin/economy/audit', isSuperAdmin, (req, res) => {
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const data = economyAuditStore.load();
    const entries = Array.isArray(data.entries) ? data.entries.slice(0, limit) : [];
    res.json({ success: true, entries });
});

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

router.post('/api/shop/buy', isAuthenticated, (req, res) => {
    const userId = req.user.id;
    const item = shopManager.getItem(req.body.itemId);
    if (!item) return res.redirect('/shop?error=Товар не найден');

    // Атомарно: либо списали и выдали, либо не хватило денег.
    if (!economyManager.trySpend(userId, item.price)) {
        return res.redirect('/shop?error=Недостаточно средств');
    }

    try {
        economyManager.addToInventory(userId, {
            id: item.id,
            name: item.name,
            price: item.price,
            purchasedAt: new Date().toISOString(),
        });
    } catch (error) {
        economyManager.addBalance(userId, item.price);
        console.error('Не удалось выдать предмет:', error);
        return res.redirect('/shop?error=Ошибка выдачи предмета');
    }

    res.redirect('/shop?success=Покупка успешна');
});

router.post('/api/shop/buy-role', isAuthenticated, async (req, res) => {
    try {
        const { roleId } = req.body;
        const userId = req.user.id;

        const roleData = shopManager.getRole(roleId);
        if (!roleData) {
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Роль не найдена в магазине' });
            return res.redirect('/shop?error=' + encodeURIComponent('Роль не найдена в магазине'));
        }
        
        const guildId = settings.guildId;
        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) {
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Сервер не найден' });
            return res.redirect('/shop?error=' + encodeURIComponent('Сервер не найден'));
        }
        
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) {
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Пользователь не найден' });
            return res.redirect('/shop?error=' + encodeURIComponent('Пользователь не найден'));
        }
        
        const role = await guild.roles.fetch(roleId).catch(() => null);
        if (!role) {
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Роль не найдена на сервере' });
            return res.redirect('/shop?error=' + encodeURIComponent('Роль не найдена на сервере'));
        }
        
        if (member.roles.cache.has(roleId)) {
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'У вас уже есть эта роль!' });
            return res.redirect('/shop?error=' + encodeURIComponent('У вас уже есть эта роль!'));
        }

        // Списываем до выдачи, но при ошибке возвращаем деньги.
        if (!economyManager.trySpend(userId, roleData.price)) {
            if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: `Недостаточно средств! Нужно ${roleData.price} монет` });
            return res.redirect('/shop?error=' + encodeURIComponent('Недостаточно средств! Нужно ' + roleData.price + ' монет'));
        }

        try {
            await member.roles.add(role);
        } catch (error) {
            economyManager.addBalance(userId, roleData.price);
            throw error;
        }

        const wantsJson = (req.headers.accept || '').includes('application/json') || req.xhr;
        if (wantsJson) return res.json({ success: true, message: `Вы купили роль ${role.name} за ${roleData.price} монет!` });
        return res.redirect('/shop?bought=' + encodeURIComponent(role.name));
        
    } catch (error) {
        console.error('Ошибка покупки роли:', error);
        if ((req.headers.accept||'').includes('application/json')) return res.json({ success: false, error: 'Ошибка сервера: ' + error.message });
        return res.redirect('/shop?error=' + encodeURIComponent('Ошибка сервера'));
    }
});

async function ensureManagedRole(guild, { roleId, name, color, reason }) {
    let role = roleId ? guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null) : null;
    if (!role && name) {
        role = guild.roles.cache.find((r) => r.name === name) || null;
    }
    if (role) {
        // Обновляем имя/цвет, если роль уже наша.
        const patch = {};
        if (name && role.name !== name) patch.name = name;
        if (Number.isFinite(color) && role.color !== color) patch.color = color;
        if (Object.keys(patch).length) {
            await role.edit({ ...patch, reason: reason || 'Обновление косметической роли' }).catch(() => {});
        }
        return role;
    }

    return guild.roles.create({
        name,
        color,
        reason: reason || 'Покупка косметической роли',
        mentionable: false,
    });
}

router.post('/api/shop/buy-cosmetic-role', isAuthenticated, async (req, res) => {
    try {
        const userId = String(req.user.id);
        const planId = String(req.body.planId || '').trim();
        const plan = cosmeticRoles.getPlan(planId);
        if (!plan) return res.status(400).json({ success: false, error: 'Тариф не найден' });

        const guild = global.discordClient?.guilds.cache.get(settings.guildId);
        if (!guild) return res.status(500).json({ success: false, error: 'Сервер Discord не найден' });
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return res.status(404).json({ success: false, error: 'Участник не найден на сервере' });

        const active = cosmeticRoles.getActivePurchase(userId, planId);
        const price = plan.price;
        if (!economyManager.trySpend(userId, price)) {
            return res.status(400).json({ success: false, error: `Недостаточно монет. Нужно ${price.toLocaleString('ru-RU')}` });
        }

        let role;
        try {
            role = await ensureManagedRole(guild, {
                roleId: active?.roleId,
                name: plan.emoji + ' ' + plan.name,
                color: plan.color,
                reason: 'Магазин: косметическая роль',
            });
            await member.roles.add(role, 'Магазин: покупка/продление косметической роли');
        } catch (error) {
            economyManager.addBalance(userId, price);
            throw error;
        }

        const base = active ? new Date(active.expiresAt).getTime() : Date.now();
        const expiresAt = new Date(Math.max(base, Date.now()) + cosmeticRoles.MONTH_MS).toISOString();
        cosmeticRoles.setPurchase(userId, {
            planId: plan.id,
            roleId: role.id,
            roleName: role.name,
            price,
            boughtAt: active?.boughtAt || new Date().toISOString(),
            renewedAt: new Date().toISOString(),
            expiresAt,
        });

        return res.json({
            success: true,
            message: active
                ? `Роль "${plan.name}" продлена на 30 дней.`
                : `Роль "${plan.name}" куплена на 30 дней!`,
            expiresAt,
            balance: economyManager.getUserBalance(userId),
        });
    } catch (error) {
        console.error('Ошибка покупки косметической роли:', error);
        return res.status(500).json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});

router.post('/api/shop/buy-personal-role', isAuthenticated, async (req, res) => {
    try {
        const userId = String(req.user.id);
        const name = cosmeticRoles.sanitizeRoleName(req.body.name);
        const color = cosmeticRoles.parseHexColor(req.body.color);
        if (!name || name.length < 2) {
            return res.status(400).json({ success: false, error: 'Название роли: 2–24 символа' });
        }
        if (color === null) {
            return res.status(400).json({ success: false, error: 'Выбери корректный цвет' });
        }

        const guild = global.discordClient?.guilds.cache.get(settings.guildId);
        if (!guild) return res.status(500).json({ success: false, error: 'Сервер Discord не найден' });
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return res.status(404).json({ success: false, error: 'Участник не найден на сервере' });

        const active = cosmeticRoles.getActivePersonal(userId);
        const price = cosmeticRoles.PERSONAL_PRICE;
        if (!economyManager.trySpend(userId, price)) {
            return res.status(400).json({ success: false, error: `Недостаточно монет. Нужно ${price.toLocaleString('ru-RU')}` });
        }

        const roleName = '✦ ' + name;
        let role;
        try {
            role = await ensureManagedRole(guild, {
                roleId: active?.roleId,
                name: roleName,
                color,
                reason: 'Магазин: личная роль',
            });
            await member.roles.add(role, 'Магазин: личная роль');
        } catch (error) {
            economyManager.addBalance(userId, price);
            throw error;
        }

        const base = active ? new Date(active.expiresAt).getTime() : Date.now();
        const expiresAt = new Date(Math.max(base, Date.now()) + cosmeticRoles.PERSONAL_DURATION_MS).toISOString();
        cosmeticRoles.setPersonal(userId, {
            roleId: role.id,
            name: roleName,
            color,
            price,
            boughtAt: active?.boughtAt || new Date().toISOString(),
            renewedAt: new Date().toISOString(),
            expiresAt,
        });

        return res.json({
            success: true,
            message: active ? 'Личная роль продлена на 30 дней.' : 'Личная роль создана и выдана на 30 дней!',
            expiresAt,
            balance: economyManager.getUserBalance(userId),
            role: { id: role.id, name: role.name, color: cosmeticRoles.colorHex(color) },
        });
    } catch (error) {
        console.error('Ошибка покупки личной роли:', error);
        return res.status(500).json({ success: false, error: 'Ошибка сервера: ' + error.message });
    }
});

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

        const guildId = settings.guildId;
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

        shopManager.addRole({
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

        const guildId = settings.guildId;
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

        const guildId = settings.guildId;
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

        const guildId = settings.guildId;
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
    const claimed = referralsManager.claimBonuses(req.user.id, 500);
    if (claimed.count === 0) {
        return res.json({ success: false, error: 'Нет бонусов к получению. Приглашённый должен сначала зайти на сервер.' });
    }

    economyManager.addBalance(req.user.id, claimed.amount);

    res.json({
        success: true,
        message: `Вы получили ${claimed.amount} монет за ${claimed.count} приглашений!`,
    });
});

router.post('/api/referrals/confirm', isAuthenticated, async (req, res) => {
    const { code } = req.body;
    const userId = req.user.id;

    const found = referralsManager.findByCode(code);
    if (!found) {
        return res.json({ success: false, error: 'Неверный код приглашения' });
    }
    if (found.userId === userId) {
        return res.json({ success: false, error: 'Нельзя пригласить самого себя!' });
    }

    const added = referralsManager.addInvite(found.userId, {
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
        const guild = global.discordClient?.guilds.cache.get(settings.guildId);
        const alreadyMember = guild && (guild.members.cache.has(userId) || await guild.members.fetch(userId).catch(() => null));
        if (alreadyMember) referralsManager.confirmJoin(userId, 500);
    } catch (error) {
        console.error('Не удалось отметить реферала как зашедшего:', error.message);
    }

    res.json({ success: true, message: '✅ Приглашение подтверждено!' });
});

router.post('/api/warnings/clear', isAdmin, (req, res) => {
    const userId = String(req.body.userId || '').trim();
    const guildId = String(req.body.guildId || settings.guildId);
    if (!userId) return res.status(400).json({ success: false, error: 'Укажите userId' });

    warningsManager.clearWarnings(guildId, userId);
    res.json({ success: true, message: 'Варны очищены' });
});
// ============= СМЕНА РОЛИ В DISCORD =============
router.post('/api/admin/set-role', isAdmin, async (req, res) => {
    try {
        const { userId, roleId } = req.body;
        const guildId = settings.guildId;
        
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
let usersCache = {
    data: null,
    timestamp: 0,
    ttl: 60000 // 1 минута
};

router.get('/api/users/search', isAdmin, async (req, res) => {
    const query = req.query.q?.toLowerCase() || '';
    
    try {
        const guildId = settings.guildId;
        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) return res.json({ users: [] });
        
        // Используем кеш, чтобы не дёргать Discord каждый раз
        const now = Date.now();
        if (!usersCache.data || (now - usersCache.timestamp) > usersCache.ttl) {
            await guild.members.fetch();
            usersCache.data = guild.members.cache.map(m => ({
                id: m.id,
                username: m.user.username,
                avatar: m.user.displayAvatarURL()
            }));
            usersCache.timestamp = now;
        }
        
        const members = usersCache.data
            .filter(m => m.username.toLowerCase().includes(query) || m.id.includes(query))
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
        const guildId = settings.guildId;
        const guild = global.discordClient?.guilds.cache.get(guildId);
        if (!guild) {
            return res.status(404).send('Сервер не найден');
        }
        
        await guild.members.fetch();
        const members = guild.members.cache.map(m => ({
            id: m.id,
            username: m.user.username,
            avatar: m.user.displayAvatarURL(),
            joinedAt: m.joinedAt
        }));
        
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
    const userPurchase = paidRoles.getPurchase(req.user.id);
    let userPlan = userPurchase ? paidRoles.getPlan(userPurchase.planId) : null;

    // Истёкшую роль не показываем как активную.
    if (userPlan && new Date(userPurchase.expiresAt).getTime() <= Date.now()) {
        userPlan = null;
    }

    res.render('shop/paid-roles', {
        user: req.user,
        plans: paidRoles.getPlans(),
        userPurchase: userPlan ? userPurchase : null,
        userPlan,
    });
});
// ====== ПОКУПКА РОЛИ (ТОЛЬКО ДЛЯ АДМИНОВ) ======
router.post('/api/shop/buy-role-plan', isSuperAdmin, async (req, res) => {
    try {
        const planId = String(req.body.planId || '').trim();
        const userId = String(req.body.userId || '').trim();
        const guildId = settings.guildId;

        if (!userId) {
            return res.json({ success: false, error: 'Укажите ID пользователя' });
        }
        if (!planId) {
            return res.json({ success: false, error: 'Укажите ID плана' });
        }

        const plan = paidRoles.getPlan(planId);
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
        const existing = paidRoles.getActivePurchase(userId);
        if (existing) {
            const existingPlan = paidRoles.getPlan(existing.planId);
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

        paidRoles.setPurchase(userId, {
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
        plans: paidRoles.getPlans(),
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
    const plans = paidRoles.getPlans();
    const purchases = [];

    for (const [userId, purchase] of Object.entries(paidRoles.getData().purchases)) {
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
        const purchase = paidRoles.getPurchase(userId);

        if (!purchase) {
            return res.status(404).send('Покупка не найдена');
        }

        // Снимаем роль с пользователя, но саму роль НЕ удаляем.
        const guild = global.discordClient?.guilds.cache.get(settings.guildId);
        if (guild) {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (member) {
                const role = guild.roles.cache.get(purchase.roleId);
                if (role) await member.roles.remove(role).catch(() => {});
            }
        }

        paidRoles.removePurchase(userId);
        res.redirect('/admin/role-purchases');
    } catch (error) {
        console.error('Ошибка удаления покупки:', error);
        res.status(500).send('Ошибка удаления покупки');
    }
});
// ====== СТРАНИЦА КОМАНДЫ ======
router.get('/team', isAuthenticated, async (req, res) => {
    const teamFile = dataPath('team.json');
    const teamData = readJson(teamFile, { roles: {} });
    if (!teamData.roles || typeof teamData.roles !== 'object') teamData.roles = {};

    const defaultsByKey = {
        developer: { icon:'\u{1F4BB}', name:'\u0420\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A', description:'\u0421\u043E\u0437\u0434\u0430\u0451\u0442 \u0438 \u0440\u0430\u0437\u0432\u0438\u0432\u0430\u0435\u0442 \u0431\u043E\u0442\u0430 \u0438 \u0441\u0430\u0439\u0442.', discordRoleNames:['\u0420\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A','Developer','Dev'] },
        staff_admin: { icon:'\u{1F6E1}\uFE0F', name:'\u0410\u0434\u043C\u0438\u043D \u0441\u0442\u0430\u0444\u0430', description:'\u0423\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442 \u0441\u0442\u0430\u0444\u043E\u043C \u0438 \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438.', discordRoleNames:['\u0410\u0434\u043C\u0438\u043D \u0441\u0442\u0430\u0444\u0430','Staff Admin','Admin Staff'] },
        administrator: { icon:'\u{1F451}', name:'\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440', description:'\u0421\u043B\u0435\u0434\u0438\u0442 \u0437\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u043E\u043C \u0438 \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C.', discordRoleNames:['\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440','Administrator','Admin'] },
        moderator: { icon:'\u{1F528}', name:'\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440', description:'\u0421\u043B\u0435\u0434\u0438\u0442 \u0437\u0430 \u0447\u0430\u0442\u043E\u043C \u0438 \u043F\u043E\u0440\u044F\u0434\u043A\u043E\u043C \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435.', discordRoleNames:['\u041C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440','Moderator','Mod'] },
        support: { icon:'\u{1F4AC}', name:'\u0421\u0430\u043F\u043F\u043E\u0440\u0442', description:'\u041F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C \u0438 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u043D\u0430 \u0432\u043E\u043F\u0440\u043E\u0441\u044B.', discordRoleNames:['\u0421\u0430\u043F\u043F\u043E\u0440\u0442','Support','\u0425\u0435\u043B\u043F\u0435\u0440','Helper'] },
    };

    const ensureRole = (key, defaults) => {
        if (!teamData.roles[key] || typeof teamData.roles[key] !== 'object') teamData.roles[key] = {};
        const r = teamData.roles[key];
        r.icon = defaults.icon;
        r.name = defaults.name;
        r.description = defaults.description;
        const existing = Array.isArray(r.discordRoleNames) ? r.discordRoleNames.filter(Boolean) : [];
        const merged = [...new Set([...existing, ...(defaults.discordRoleNames || [])].map(v => String(v).trim()).filter(Boolean))];
        r.discordRoleNames = merged.length ? merged : (defaults.discordRoleNames || []);
        r.members = Array.isArray(r.members) ? r.members : [];
        return r;
    };

    // \u0424\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F
    const devRole = ensureRole('developer', defaultsByKey.developer);
    devRole.members = [{ id: '629216255873908736', role: '\u0420\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A / \u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446' }];

    const staffRole = ensureRole('staff_admin', defaultsByKey.staff_admin);
    staffRole.members = [{ id: '1091889146265604117', role: '\u0410\u0434\u043C\u0438\u043D \u0441\u0442\u0430\u0444\u0430', name: 'Endymoon1' }];

    const adminRole = ensureRole('administrator', defaultsByKey.administrator);
    adminRole.members = [{ id: '640522169037619220', role: '\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440' }];

    ensureRole('moderator', defaultsByKey.moderator);
    ensureRole('support', defaultsByKey.support);

    const client = global.discordClient;
    let guild = client?.guilds?.cache?.get(settings.guildId) || null;
    if (!guild && client && settings.guildId) {
        guild = await client.guilds.fetch(settings.guildId).catch(() => null);
    }
    if (guild) {
        try { await guild.roles.fetch(); } catch {}
        try { await guild.members.fetch(); } catch {}
    }

    const members = guild ? await getCachedMembers(guild.id).catch(() => []) : [];
    const memberById = new Map(members.map((m) => [String(m.id), m]));

    const order = ['developer', 'staff_admin', 'administrator', 'moderator', 'support']
        .filter((key) => teamData.roles[key]);
    for (const key of Object.keys(teamData.roles)) {
        if (!order.includes(key)) order.push(key);
    }

    const usedIds = new Set();

    for (const key of order) {
        const roleData = teamData.roles[key] || {};
        const fixed = Array.isArray(roleData.members) ? roleData.members : [];
        roleData.members = [];

        // \u0424\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438
        for (const member of fixed) {
            const id = String(member.id || '').trim();
            if (!id) continue;
            usedIds.add(id);
            const gm = memberById.get(id);
            let username = gm?.username || member.name || member.username || '';
            let displayName = gm?.displayName || member.name || member.username || '';
            let avatar = gm?.avatar || '';

            if ((!displayName || !avatar) && client && id) {
                try {
                    const u = await client.users.fetch(id);
                    username = username || u.username || '';
                    displayName = displayName || u.globalName || u.username || '';
                    avatar = avatar || (typeof u.displayAvatarURL === 'function' ? u.displayAvatarURL({ size: 128, extension: 'png' }) : '');
                } catch {}
            }

            roleData.members.push({
                id,
                username: username || id,
                displayName: displayName || ('\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C ' + id.slice(-4)),
                avatar: avatar || 'https://cdn.discordapp.com/embed/avatars/0.png',
                role: member.role || roleData.name || '\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A',
                source: 'manual',
            });
        }

        // \u0410\u0432\u0442\u043E\u043F\u043E\u0434\u0431\u043E\u0440 \u043F\u043E Discord-\u0440\u043E\u043B\u044F\u043C (developer/staff_admin \u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435)
        const allowAuto = !['staff_admin', 'developer'].includes(key);
        const wanted = new Set((roleData.discordRoleNames || []).map((n) => String(n).toLowerCase().trim()).filter(Boolean));
        if (roleData.name) wanted.add(String(roleData.name).toLowerCase().trim());

        const matchesWanted = (roleName) => {
            const name = String(roleName || '').toLowerCase().trim();
            if (!name) return false;
            if (wanted.has(name)) return true;
            for (const w of wanted) {
                if (!w) continue;
                if (name === w) return true;
                if (name.includes(w) || w.includes(name)) return true;
            }
            // \u0434\u043E\u043F. \u044D\u0432\u0440\u0438\u0441\u0442\u0438\u043A\u0438 \u043F\u043E \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u043C \u0441\u043B\u043E\u0432\u0430\u043C
            if (key === 'administrator' && (name.includes('admin') || name.includes('\u0430\u0434\u043C\u0438\u043D'))) return true;
            if (key === 'moderator' && (name.includes('moder') || name.includes('\u043C\u043E\u0434\u0435\u0440'))) return true;
            if (key === 'support' && (name.includes('support') || name.includes('\u0441\u0430\u043F\u043F\u043E\u0440\u0442') || name.includes('\u0445\u0435\u043B\u043F\u0435\u0440') || name.includes('helper'))) return true;
            return false;
        };

        if (allowAuto && wanted.size > 0 && guild) {
            const discordRoles = guild.roles.cache.filter((r) => matchesWanted(r.name));
            for (const role of discordRoles.values()) {
                for (const gm of role.members.values()) {
                    const id = String(gm.id);
                    if (usedIds.has(id) || gm.user?.bot) continue;
                    // \u041D\u0435 \u0434\u0443\u0431\u043B\u0438\u0440\u0443\u0435\u043C \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430/\u0430\u0434\u043C\u0438\u043D\u0430 \u0441\u0442\u0430\u0444\u0430 \u0432 \u0434\u0440\u0443\u0433\u0438\u0445 \u0441\u0435\u043A\u0446\u0438\u044F\u0445, \u0435\u0441\u043B\u0438 \u043E\u043D\u0438 \u0443\u0436\u0435 \u0432\u044B\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u044B \u0432\u044B\u0448\u0435
                    if (id === '629216255873908736' || id === '1091889146265604117') continue;
                    usedIds.add(id);
                    const cached = memberById.get(id);
                    roleData.members.push({
                        id,
                        username: gm.user?.username || cached?.username || id,
                        displayName: gm.displayName || gm.user?.globalName || gm.user?.username || cached?.displayName || ('\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C ' + id.slice(-4)),
                        avatar: typeof gm.user?.displayAvatarURL === 'function'
                            ? gm.user.displayAvatarURL({ size: 128, extension: 'png' })
                            : (cached?.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'),
                        role: role.name,
                        source: 'discord',
                    });
                }
            }
        }

        // \u0423\u043D\u0438\u043A\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u044F \u0438 \u0441\u043E\u0440\u0442\u0438\u0440\u043E\u0432\u043A\u0430
        const seen = new Set();
        roleData.members = roleData.members.filter((m) => {
            const id = String(m.id);
            if (!id || seen.has(id)) return false;
            seen.add(id);
            return true;
        }).sort((a, b) => String(a.displayName || a.username).localeCompare(String(b.displayName || b.username), 'ru'));
    }

    res.render('team', {
        user: req.user,
        team: teamData.roles,
        order,
    });
});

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

router.post('/api/verify-agree', isAuthenticated, async (req, res) => {
    try {
        const userId = req.user.id;
        const username = req.user.username;

        const lastSent = verifyCooldowns.get(userId) || 0;
        if (Date.now() < lastSent) {
            return res.json({ success: true, message: 'Согласие уже принято.' });
        }
        verifyCooldowns.set(userId, Date.now() + 10 * 60 * 1000);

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

        const guild = global.discordClient?.guilds.cache.get(settings.guildId);

        await logVerification(guild, {
            title: '✅ Участник принял правила (сайт)',
            fields: [
                { name: '👤 Ник', value: `${username} (${userId})`, inline: false },
                { name: '🛂 Провёл', value: 'Сам участник — страница верификации', inline: false },
                { name: '🌐 IP', value: ip, inline: true },
                { name: '📅 Дата', value: formattedDate, inline: true },
                { name: 'Источник', value: 'Сайт /verify-page', inline: true },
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
