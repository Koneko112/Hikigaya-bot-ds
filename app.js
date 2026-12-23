/**
 * Основная логика бота: Discord-клиент, Express-панель, команды и события.
 * Запускается из bot.js после синхронизации облачного хранилища.
 */
require('dotenv').config();

const express = require('express');
const session = require('express-session');
const JsonSessionStore = require('./utils/sessionStore');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Client, GatewayIntentBits, Collection } = require('discord.js');
const passport = require('passport');
const DiscordStrategy = require('passport-discord').Strategy;
const ffmpeg = require('ffmpeg-static');

const settings = require('./config/settings');
const siteSettings = require('./config/siteSettings');
const { buildSiteChrome } = require('./utils/siteChrome');
const { flushAll } = require('./utils/jsonStore');
const paidRoles = require('./config/paidRolesManager');
const cosmeticRoles = require('./config/cosmeticRolesManager');
const reminders = require('./utils/reminders');

if (ffmpeg) process.env.FFMPEG_PATH = ffmpeg;
console.log('📦 FFmpeg path:', ffmpeg || 'не найден');
console.log('✅ Плеер инициализирован');

// ====== ОБРАБОТКА ОШИБОК ПРОЦЕССА ======
process.on('unhandledRejection', (reason) => {
    console.error('❌ Необработанный Promise rejection:', reason);
});
process.on('uncaughtException', (error) => {
    console.error('❌ Необработанное исключение:', error);
});

// ====== ИНИЦИАЛИЗАЦИЯ БОТА ======
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildModeration,
    ],
});
global.discordClient = client;

client.commands = new Collection();
client.aliases = new Collection();

// ====== ЗАГРУЗКА КОМАНД ======
const commandsDir = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsDir).filter((name) => name.endsWith('.js'))) {
    try {
        const command = require(path.join(commandsDir, file));
        if (!command || !command.name || typeof command.execute !== 'function') {
            console.warn(`⚠️ Команда ${file} пропущена: нет name/execute`);
            continue;
        }
        client.commands.set(command.name, command);
        for (const alias of command.aliases || []) {
            client.aliases.set(alias, command.name);
        }
    } catch (error) {
        console.error(`❌ Не удалось загрузить команду ${file}:`, error);
    }
}

// ====== ЗАГРУЗКА СОБЫТИЙ ======
const eventsDir = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsDir).filter((name) => name.endsWith('.js'))) {
    try {
        const event = require(path.join(eventsDir, file));
        if (!event || !event.name || typeof event.execute !== 'function') {
            console.warn(`⚠️ Событие ${file} пропущено: нет name/execute`);
            continue;
        }
        const handler = (...args) => {
            Promise.resolve(event.execute(...args, client)).catch((error) => {
                console.error(`❌ Ошибка в событии ${event.name}:`, error);
            });
        };
        if (event.once) client.once(event.name, handler);
        else client.on(event.name, handler);
    } catch (error) {
        console.error(`❌ Не удалось загрузить событие ${file}:`, error);
    }
}

// ====== ВЕБ-СЕРВЕР ======
const app = express();
if (settings.trustProxy) app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'dashboard', 'views'));
app.set('query parser', 'simple');
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));

// Базовые security-заголовки без лишних зависимостей.
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
});

// CSRF-защита: для изменяющих запросов Origin должен совпадать с хостом.
app.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();

    const source = req.get('origin') || req.get('referer');
    if (!source) return next(); // обычные form-submit без Referer

    try {
        const sourceHost = new URL(source).host;
        if (sourceHost !== req.get('host')) {
            return res.status(403).json({ success: false, error: 'Запрос с чужого домена отклонён' });
        }
    } catch {
        return res.status(403).json({ success: false, error: 'Некорректный Origin' });
    }
    return next();
});

// Простой rate limit для API: 120 запросов в минуту с одного IP.
const rateBuckets = new Map();
app.use('/api', (req, res, next) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(key) || { count: 0, resetAt: now + 60_000 };

    if (now > bucket.resetAt) {
        bucket.count = 0;
        bucket.resetAt = now + 60_000;
    }
    bucket.count += 1;
    rateBuckets.set(key, bucket);

    if (bucket.count > 120) {
        res.setHeader('Retry-After', Math.ceil((bucket.resetAt - now) / 1000));
        return res.status(429).json({ success: false, error: 'Слишком много запросов, попробуй позже' });
    }
    return next();
});

// Периодическая чистка rate-limit бакетов.
setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of rateBuckets) {
        if (now > bucket.resetAt) rateBuckets.delete(key);
    }
}, 60_000).unref();

// ====== СЕССИЯ ======
let sessionSecret = settings.sessionSecret;
if (!sessionSecret) {
    sessionSecret = crypto.randomBytes(32).toString('hex');
    console.warn('⚠️ SESSION_SECRET не задан — сгенерирован временный. Сессии сбросятся при рестарте.');
}

const sessionStore = new JsonSessionStore({
    ttlMs: 1000 * 60 * 60 * 24 * 7,
});
sessionStore.cleanup();

app.use(session({
    store: sessionStore,
    name: process.env.SESSION_COOKIE_NAME || 'hikigaya.sid',
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    proxy: settings.trustProxy,
    cookie: {
        httpOnly: true,
        secure: settings.trustProxy ? 'auto' : false,
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60 * 24 * 7,
    },
}));

// ====== PASSPORT ======
app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((obj, done) => done(null, obj));

if (settings.clientId && settings.clientSecret && settings.callbackUrl) {
    passport.use(new DiscordStrategy({
        clientID: settings.clientId,
        clientSecret: settings.clientSecret,
        callbackURL: settings.callbackUrl,
        scope: ['identify', 'guilds'],
    }, (accessToken, refreshToken, profile, done) => {
        process.nextTick(() => done(null, profile));
    }));
} else {
    console.warn('⚠️ CLIENT_ID / CLIENT_SECRET / CALLBACK_URL не заданы — вход через Discord недоступен.');
}

// ====== ОБЩИЕ ДАННЫЕ ДЛЯ ШАБЛОНОВ ======
// Админ — это либо владелец из ADMIN_IDS, либо обладатель права "admin"
// в ролях сайта. Права лежат в dashboard/routes.js, поэтому берём лениво.
function isPanelAdmin(userId) {
    if (!userId) return false;
    if (settings.isAdmin(userId)) return true;
    try {
        return require('./dashboard/routes').hasPermission(userId, 'admin');
    } catch {
        return false;
    }
}

app.use((req, res, next) => {
    res.locals.navUser = req.user || null;
    res.locals.currentPath = req.path || '';
    res.locals.canAdmin = isPanelAdmin(req.user && req.user.id);
    res.locals.navIconUrl = req.user
        ? siteSettings.getProfileImageUrl(req.user.id, 'icon')
        : '';
    next();
});

// ====== ОФОРМЛЕНИЕ САЙТА (фон + админ-кнопка) ======
// Вставляем общий блок в конец каждой HTML-страницы, чтобы не править все EJS.
app.use((req, res, next) => {
    const originalSend = res.send.bind(res);
    res.send = (body) => {
        try {
            if (typeof body === 'string' && body.includes('</body>')) {
                const userId = req.user && req.user.id ? String(req.user.id) : '';
                const isAdmin = isPanelAdmin(userId);
                const chrome = buildSiteChrome({
                    isAdmin,
                    user: userId || null,
                    background: siteSettings.getEffectiveBackground(userId),
                    personal: userId ? siteSettings.getUserBackground(userId) : null,
                    profile: userId ? siteSettings.getProfile(userId) : null,
                });
                if (chrome) body = body.replace('</body>', `${chrome}\n</body>`);
            }
        } catch (error) {
            console.error('Не удалось внедрить оформление сайта:', error.message);
        }
        return originalSend(body);
    };
    next();
});

// ====== HEALTHCHECK ======
app.get('/healthz', (req, res) => {
    res.json({
        ok: true,
        ready: Boolean(client.isReady && client.isReady()),
        guilds: client.guilds.cache.size,
        uptime: Math.round(process.uptime()),
    });
});

// ====== МАРШРУТЫ ======
const routes = require('./dashboard/routes');
app.use('/', routes);

// 404 для остальных /api-запросов
app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: 'Эндпоинт не найден' });
});

// ====== ЗАПУСК ======
const PORT = settings.port;

const { checkYouTubeRSS } = require('./utils/youtubeRSS');
const { checkTelegram } = require('./utils/simpleTelegram');

function getLocalIP() {
    const os = require('os');
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) return iface.address;
        }
    }
    return '127.0.0.1';
}

const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`🌐 Панель запущена → http://localhost:${PORT}`);
    console.log(`📱 Локальная сеть → http://${getLocalIP()}:${PORT}`);
});

// ===== АВТОМАТИЧЕСКОЕ СНЯТИЕ ПЛАТНЫХ РОЛЕЙ =====
setInterval(async () => {
    const expired = paidRoles.getExpiredPurchases();
    if (expired.length === 0) return;

    const guild = client.guilds.cache.get(settings.guildId);
    if (!guild) return;

    for (const { userId, purchase } of expired) {
        try {
            const member = await guild.members.fetch(userId).catch(() => null);
            const role = guild.roles.cache.get(purchase.roleId)
                || await guild.roles.fetch(purchase.roleId).catch(() => null);

            // Снимаем роль только у конкретного участника.
            // Саму роль не удаляем — она может быть нужна другим.
            if (member && role) {
                await member.roles.remove(role, 'Срок платной роли истёк').catch(() => {});
            }
            paidRoles.removePurchase(userId);
            console.log(`🔴 Истекла платная роль у ${userId} (${role ? role.name : purchase.roleId})`);
        } catch (error) {
            console.error(`Ошибка снятия платной роли у ${userId}:`, error.message);
        }
    }
}, 60_000).unref();

// ===== АВТОСНЯТИЕ КОСМЕТИЧЕСКИХ/ЛИЧНЫХ РОЛЕЙ =====
setInterval(async () => {
    const expired = cosmeticRoles.getExpired();
    if (expired.length === 0) return;

    const guild = client.guilds.cache.get(settings.guildId);
    if (!guild) return;

    for (const item of expired) {
        try {
            const member = await guild.members.fetch(item.userId).catch(() => null);
            const role = item.purchase?.roleId
                ? (guild.roles.cache.get(item.purchase.roleId) || await guild.roles.fetch(item.purchase.roleId).catch(() => null))
                : null;

            if (member && role) {
                await member.roles.remove(role, 'Срок косметической роли истёк').catch(() => {});
            }

            // Личную роль удаляем с сервера, если она больше никому не нужна.
            if (item.kind === 'personal' && role) {
                await role.delete('Срок личной роли истёк').catch(() => {});
            }

            if (item.kind === 'personal') cosmeticRoles.removePersonal(item.userId);
            else cosmeticRoles.removePurchase(item.userId, item.purchase.planId);
            console.log(`🔴 Истекла косметическая роль у ${item.userId} (${role ? role.name : item.purchase?.roleId || 'personal'})`);
        } catch (error) {
            console.error(`Ошибка снятия косметической роли у ${item.userId}:`, error.message);
        }
    }
}, 60_000).unref();

// ====== ЗАПУСК DISCORD ======
if (!settings.token) {
    console.error('❌ TOKEN не задан в .env — бот не сможет подключиться к Discord. Веб-панель продолжит работать.');
} else {
    client.login(settings.token).catch((error) => {
        console.error('❌ Не удалось войти в Discord:', error.message);
    });
    console.log('📡 Отправлен запрос на вход в Discord...');
}

let readyLogged = false;
function onReady() {
    if (readyLogged) return;
    readyLogged = true;

    console.log(`✅ Бот запущен как ${client.user.tag}`);
    console.log(`📊 Серверов: ${client.guilds.cache.size}`);

    // Регистрируем слеш-команды (если поддерживаются).
    try {
        require('./utils/slashCommands').register(client).catch((error) => {
            console.error('Не удалось зарегистрировать слеш-команды:', error.message);
        });
    } catch (error) {
        console.error('Не удалось зарегистрировать слеш-команды:', error.message);
    }

    // Напоминания (!remind) — поднимаем из data/reminders.json после рестарта.
    try {
        reminders.init(client);
    } catch (error) {
        console.error('Не удалось инициализировать напоминания:', error.message);
    }

    // YouTube отслеживание (каждые 5 минут)
    setInterval(() => {
        checkYouTubeRSS(client).catch((error) => console.error('YouTube:', error.message));
    }, 300_000).unref();

    // Telegram отслеживание (каждую минуту)
    setInterval(() => {
        checkTelegram(client).catch((error) => console.error('Telegram:', error.message));
    }, 60_000).unref();
}

// discord.js 14.26+ использует clientReady вместо устаревшего ready.
client.once('clientReady', onReady);

client.on('error', (error) => console.error('❌ Ошибка клиента Discord:', error));

// ====== GRACEFUL SHUTDOWN ======
let shuttingDown = false;
async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n🛑 Получен ${signal}, завершаю работу...`);

    try {
        reminders.stopAll();
        flushAll();
        // Успеваем дописать изменения в облако до выхода.
        await require('./utils/cloudStore').flushPending(8000);
        require('./utils/musicManager').destroyAll();
        client.destroy();
        server.close(() => process.exit(0));
    } catch (error) {
        console.error('Ошибка при остановке:', error);
    }

    setTimeout(() => process.exit(0), 9000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
