/**
 * Единые пути для данных и загрузок.
 *
 * По умолчанию всё лежит рядом с ботом: ./data и ./uploads.
 * Для постоянного хранения на Render/Railway/VPS подключи диск и задай:
 *   DATA_DIR=/var/data/data
 *   UPLOADS_DIR=/var/data/uploads
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BUNDLED_DATA_DIR = path.join(ROOT, 'data');
const DATA_DIR = path.resolve(process.env.DATA_DIR || BUNDLED_DATA_DIR);
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(ROOT, 'uploads'));

function ensureDir(dir) {
    fs.mkdirSync(dir, { recursive: true });
}

ensureDir(DATA_DIR);
ensureDir(UPLOADS_DIR);

// Если DATA_DIR указывает на смонтированный диск и он пустой —
// засеваем его текущими JSON-файлами из репозитория, чтобы не потерять данные.
if (DATA_DIR !== path.resolve(BUNDLED_DATA_DIR)) {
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
    uploadPath,
    toStoredPath,
    resolveUploadPath,
};
