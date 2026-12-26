/**
 * Логи веб-панели в Discord.
 *
 * Пишем:
 *  - вход и выход с сайта;
 *  - просмотр страниц (без спама — одна запись на страницу в 20 минут);
 *  - открытие админки и модерации;
 *  - действия в админке (выдача монет, роли, баны, настройки и т.д.).
 *
 * Все ошибки логирования молча игнорируются: сайт не должен падать из-за Discord.
 */
const settings = require('../config/settings');
const { sendLog } = require('./modlog');
const { COLORS } = require('./embeds');

const PAGE_TTL = 20 * 60 * 1000;
const ADMIN_TTL = 10 * 60 * 1000;
const MUTATION_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

const SKIP_PREFIXES = [
    '/api',
    '/auth/',
    '/logout',
    '/site/',
    '/verify-site/',
    '/uploads/',
    '/styles.css',
    '/favicon.ico',
    '/healthz',
];

const ACTION_LABELS = [
    [/^\/api\/config$/, 'Сохранил настройки сервера'],
    [/^\/api\/automod$/, 'Изменил настройки автомодерации'],
    [/^\/api\/admin\/economy\/add$/, 'Выдал монеты через сайт'],
    [/^\/api\/admin\/economy\/remove$/, 'Снял монеты через сайт'],
    [/^\/api\/admin\/youtube\/add$/, 'Добавил YouTube-канал'],
    [/^\/api\/admin\/youtube\/remove$/, 'Удалил YouTube-канал'],
    [/^\/api\/admin\/roles\/create$/, 'Создал роль сайта'],
    [/^\/api\/admin\/roles\/assign$/, 'Выдал роль сайта'],
    [/^\/api\/admin\/roles\/remove$/, 'Снял роль сайта'],
    [/^\/api\/admin\/roles\/delete$/, 'Удалил роль сайта'],
    [/^\/api\/admin\/create-role$/, 'Создал роль в Discord'],
    [/^\/api\/admin\/mute$/, 'Замутил через сайт'],
    [/^\/api\/admin\/ban$/, 'Забанил через сайт'],
    [/^\/api\/admin\/role$/, 'Изменил роли через сайт'],
    [/^\/api\/admin\/set-role$/, 'Выдал роль через сайт'],
    [/^\/api\/warnings\/clear$/, 'Сбросил предупреждения'],
    [/^\/api\/admin\/remove-role-purchase$/, 'Снял платную роль'],
    [/^\/admin\/site\/background$/, 'Поставил общий фон сайта'],
    [/^\/admin\/site\/background\/remove$/, 'Убрал общий фон сайта'],
    [/^\/api\/admin\/site\/profile\/[^/]+$/, 'Изменил чужой профиль на сайте'],
    [/^\/api\/admin\/users\/[^/]+\/site-roles$/, 'Изменил роли сайта у пользователя'],
    [/^\/api\/site\/profile$/, 'Обновил оформление профиля'],
    [/^\/api\/site\/background$/, 'Поставил личный фон сайта'],
    [/^\/api\/site\/background\/remove$/, 'Убрал личный фон сайта'],
];

const seen = new Map();

function once(key, ttlMs) {
    const now = Date.now();
    const until = seen.get(key);
    if (until && until > now) return false;

    seen.set(key, now + ttlMs);
    if (seen.size > 500) {
        for (const [entry, expires] of seen) {
            if (expires <= now) seen.delete(entry);
        }
    }
    return true;
}

/** Скрываем последнюю часть IP — для лога достаточно, а приватность выше. */
function maskIp(ip) {
    const value = String(ip || '').replace(/^::ffff:/, '');
    if (value.includes('.')) {
        const parts = value.split('.');
        if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.***`;
    }
    if (value.includes(':')) {
        const parts = value.split(':').filter(Boolean);
        return `${parts.slice(0, 3).join(':')}::***`;
    }
    return 'Неизвестно';
}

function guild(req) {
    const activeId = req?.guildId || req?.session?.guildId;
    const client = global.discordClient;
    return (activeId && client?.guilds?.cache?.get(String(activeId)))
        || client?.guilds?.cache?.get(settings.guildId)
        || null;
}

function userLabel(user) {
    if (!user) return 'неизвестно';
    const id = user.id ? String(user.id) : '';
    const name = user.tag || user.username || 'пользователь';
    if (!id) return `\`${name}\``;
    return `<@${id}> \`${name}\` (${id})`;
}

function ipOf(req) {
    return maskIp(req.ip || req.socket?.remoteAddress);
}

function pageOf(req) {
    const page = String(req.originalUrl || req.url || '/');
    return page.length > 180 ? `${page.slice(0, 177)}...` : page;
}

function send(payload, req) {
    try {
        return sendLog(guild(req), 'site', payload);
    } catch (error) {
        console.error('Не удалось записать лог сайта:', error.message);
        return Promise.resolve(false);
    }
}

function logLogin(req) {
    if (!req.user) return;
    send({
        title: '🌐 Вход на сайт',
        color: COLORS.success,
        fields: [
            { name: 'Пользователь', value: userLabel(req.user), inline: false },
            { name: 'Способ', value: 'Discord OAuth', inline: true },
            { name: 'IP', value: ipOf(req), inline: true },
        ],
    }, req);
}

function logLogout(req) {
    if (!req.user) return;
    send({
        title: '👋 Выход с сайта',
        color: COLORS.muted,
        fields: [
            { name: 'Пользователь', value: userLabel(req.user), inline: false },
            { name: 'IP', value: ipOf(req), inline: true },
        ],
    }, req);
}

function adminArea(path) {
    if (path.startsWith('/admin')) return '🛡 админку';
    if (path.startsWith('/moderation') || path.startsWith('/warnings')) return '🛡 модерацию';
    return null;
}

function describeBody(body) {
    if (!body || typeof body !== 'object') return '';

    const keys = [
        'userId', 'targetId', 'amount', 'roleId', 'roleName', 'name',
        'prefix', 'duration', 'days', 'reason', 'permission', 'planId',
        'channelId', 'channelName', 'tagline', 'accent', 'roleIds',
    ];

    const parts = [];
    for (const key of keys) {
        const value = body[key];
        if (value === undefined || value === null || value === '') continue;
        const text = String(value).replace(/\s+/g, ' ').slice(0, 120);
        parts.push(`${key}=${text}`);
    }
    return parts.join(', ');
}

function actionLabel(path) {
    for (const [pattern, label] of ACTION_LABELS) {
        if (pattern.test(path)) return label;
    }
    return null;
}

function trackPageView(req) {
    if (!req.user || req.user.bot) return;
    if (req.method !== 'GET' || !req.accepts('html')) return;
    if (SKIP_PREFIXES.some((prefix) => req.path.startsWith(prefix))) return;

    const scope = String(req.guildId || req.session?.guildId || settings.defaultGuildId);
    const area = adminArea(req.path);
    if (area) {
        if (!once(`admin:${scope}:${req.user.id}:${req.path}`, ADMIN_TTL)) return;
        send({
            title: `${area} на сайте`,
            color: COLORS.silver,
            fields: [
                { name: 'Пользователь', value: userLabel(req.user), inline: false },
                { name: 'Страница', value: `\`${pageOf(req)}\``, inline: true },
                { name: 'IP', value: ipOf(req), inline: true },
            ],
        }, req);
        return;
    }

    if (!once(`visit:${scope}:${req.user.id}:${req.path}`, PAGE_TTL)) return;
    send({
        title: '🌐 Зашёл на сайт',
        color: COLORS.base,
        fields: [
            { name: 'Пользователь', value: userLabel(req.user), inline: false },
            { name: 'Страница', value: `\`${pageOf(req)}\``, inline: true },
            { name: 'IP', value: ipOf(req), inline: true },
        ],
    }, req);
}

function trackAdminAction(req, res) {
    if (!req.user || !MUTATION_METHODS.includes(req.method)) return;

    const label = actionLabel(req.path);
    if (!label) return;

    res.on('finish', () => {
        const ok = res.statusCode < 400;
        const personal = req.path.startsWith('/api/site/');
        const details = describeBody(req.body);
        const fields = [
            { name: 'Кто', value: userLabel(req.user), inline: false },
            { name: 'Действие', value: label, inline: true },
            { name: 'Запрос', value: `\`${req.method} ${req.path}\``, inline: true },
            { name: 'Результат', value: `HTTP ${res.statusCode}`, inline: true },
            { name: 'IP', value: ipOf(req), inline: true },
        ];
        if (details) fields.push({ name: 'Детали', value: details.slice(0, 1024), inline: false });

        const actionArea = personal ? 'на сайте' : 'в админке';
        send({
            title: ok ? `⚙️ Действие ${actionArea}` : `⚠️ Неудачное действие ${actionArea}`,
            color: ok ? COLORS.silver : COLORS.danger,
            fields,
        }, req);
    });
}

/** Единый middleware: просмотры страниц + действия в админке. */
function middleware(req, res, next) {
    try {
        trackPageView(req);
    } catch (error) {
        console.error('Ошибка лога посещения сайта:', error.message);
    }
    try {
        trackAdminAction(req, res);
    } catch (error) {
        console.error('Ошибка лога действий сайта:', error.message);
    }
    next();
}

module.exports = {
    middleware,
    logLogin,
    logLogout,
    maskIp,
    userLabel,
};
