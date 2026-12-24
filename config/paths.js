/**
 * Единые пути для данных и загрузок.
 *
 * По умолчанию всё лежит рядом с ботом: ./data и ./uploads.
 * Для постоянного хранения на Render/Railway/VPS подключи диск и задай:
 *   DATA_DIR=/var/data/data
 *   UPLOADS_DIR=/var/data/uploads
 *
 * Если путь недоступен (нет диска, нет прав, free-план Render), бот не падает,
 * а откатывается на локальные папки и пишет предупреждение в лог.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BUNDLED_DATA_DIR = path.join(ROOT, 'data');
const DEFAULT_UPLOADS_DIR = path.join(ROOT, 'uploads');

function ensureWritable(dir, label) {
    try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
        return true;
    } catch (error) {
        console.warn(`⚠️ [paths] ${label} недоступен: ${dir} (${error.code || error.message})`);
        return false;
    }
}

let DATA_DIR = path.resolve(process.env.DATA_DIR || BUNDLED_DATA_DIR);
if (!ensureWritable(DATA_DIR, 'DATA_DIR')) {
    DATA_DIR = BUNDLED_DATA_DIR;
    ensureWritable(DATA_DIR, 'локальная папка data');
    console.warn('⚠️ [paths] Использую локальную папку data. Данные не переживут деплой.');
    console.warn('⚠️ [paths] Для постоянного хранения подключи диск (Render: только платный инстанс) и проверь DATA_DIR.');
}

let UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || DEFAULT_UPLOADS_DIR);
if (!ensureWritable(UPLOADS_DIR, 'UPLOADS_DIR')) {
    UPLOADS_DIR = DEFAULT_UPLOADS_DIR;
    ensureWritable(UPLOADS_DIR, 'локальная папка uploads');
    console.warn('⚠️ [paths] Использую локальную папку uploads. Музыка не переживёт деплой.');
    console.warn('⚠️ [paths] Для постоянного хранения подключи диск (Render: только платный инстанс) и проверь UPLOADS_DIR.');
}

// Если DATA_DIR указывает на смонтированный диск и он пустой —
// засеваем его текущими JSON-файлами из репозитория, чтобы не потерять данные.
if (path.resolve(DATA_DIR) !== path.resolve(BUNDLED_DATA_DIR)) {
    try {
        for (const file of fs.readdirSync(BUNDLED_DATA_DIR)) {
            if (!file.endsWith('.json')) continue;
            const target = path.join(DATA_DIR, file);
            if (fs.existsSync(target)) continue;
            fs.copyFileSync(path.join(BUNDLED_DATA_DIR, file), target);
        }
    } catch (error) {
        console.warn('[paths] Не удалось перенести данные в DATA_DIR:', error.message);
    }
}

function dataPath(...parts) {
    return path.join(DATA_DIR, ...parts);
}

function getPrimaryGuildId() {
    return String(
        process.env.GUILD_ID ||
        (process.env.GUILD_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)[0] ||
        '1208677626961727528'
    ).trim();
}

/**
 * Путь к файлу данных конкретного сервера.
 * Для основного сервера (первый из GUILD_ID / GUILD_IDS) используется legacy-папка data/.
 * Для остальных серверов — data/guilds/<guildId>/... (изолированное хранилище).
 */
function guildDataPath(guildId, ...parts) {
    const id = String(guildId || '').trim();
    const primary = getPrimaryGuildId();
    if (!id || id === primary) {
        return path.join(DATA_DIR, ...parts);
    }
    const dir = path.join(DATA_DIR, 'guilds', id);
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    return path.join(dir, ...parts);
}

function uploadPath(...parts) {
    return path.join(UPLOADS_DIR, ...parts);
}

/** Превращает абсолютный путь файла в путь относительно UPLOADS_DIR (для JSON). */
function toStoredPath(absolutePath) {
    const relative = path.relative(UPLOADS_DIR, absolutePath);
    return relative.split(path.sep).join('/');
}

/** Достаёт файл из UPLOADS_DIR, поддерживая старые абсолютные пути. */
function resolveUploadPath(value, userId) {
    const raw = String(value || '');
    if (!raw) return '';

    if (path.isAbsolute(raw)) {
        if (fs.existsSync(raw)) return raw;
        const fallback = uploadPath(String(userId || ''), path.basename(raw));
        return fs.existsSync(fallback) ? fallback : raw;
    }

    const parts = raw.split(/[\\/]+/).filter(Boolean);
    return uploadPath(...parts);
}

console.log(`📁 Данные: ${DATA_DIR}`);
console.log(`📁 Загрузки: ${UPLOADS_DIR}`);

module.exports = {
    ROOT,
    DATA_DIR,
    UPLOADS_DIR,
    dataPath,
    getPrimaryGuildId,
    guildDataPath,
    uploadPath,
    toStoredPath,
    resolveUploadPath,
};
