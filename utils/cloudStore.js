/**
 * Облачное хранилище (Supabase Storage).
 *
 * Зачем: на бесплатном Render файловая система стирается при каждом рестарте.
 * Здесь мы держим JSON-данные и загруженную музыку в бесплатном Supabase,
 * а локальные файлы используем как кэш при старте.
 *
 * Если SUPABASE_URL / SUPABASE_SERVICE_KEY не заданы — модуль тихо отключается,
 * и всё работает как раньше (локальные ./data и ./uploads).
 *
 * Настройка: создай проект на supabase.com, скопируй Project URL и service_role key
 * в переменные окружения. Бакеты создадутся сами при первом запуске.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY || '';
const DATA_BUCKET = process.env.SUPABASE_DATA_BUCKET || 'hikigaya-data';
const MUSIC_BUCKET = process.env.SUPABASE_MUSIC_BUCKET || 'hikigaya-music';

const enabled = Boolean(SUPABASE_URL && SUPABASE_KEY);
let ready = false;

const CACHE_DIR = path.join(os.tmpdir(), 'hikigaya-music');
const CACHE_LIMIT_BYTES = 300 * 1024 * 1024; // 300 МБ на временный кэш музыки

const CONTENT_TYPES = {
    '.mp3': 'audio/mpeg',
    '.flac': 'audio/flac',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.json': 'application/json',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
};

// ============= НИЗКИЙ УРОВЕНЬ: REST-ЗАПРОСЫ =============
function authHeaders(extra = {}) {
    return {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        ...extra,
    };
}

function storageUrl(suffix) {
    return `${SUPABASE_URL}/storage/v1${suffix}`;
}

function encodePath(key) {
    return String(key)
        .split('/')
        .filter((part) => part !== '')
        .map(encodeURIComponent)
        .join('/');
}

function contentTypeFor(name) {
    return CONTENT_TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
}

async function ensureBuckets() {
    const response = await fetch(storageUrl('/bucket'), { headers: authHeaders() });
    if (!response.ok) throw new Error(`не удалось получить список бакетов (${response.status})`);
    const buckets = await response.json();
    const existing = new Set((Array.isArray(buckets) ? buckets : []).map((bucket) => bucket.name));

    for (const name of [DATA_BUCKET, MUSIC_BUCKET]) {
        if (existing.has(name)) continue;
        const created = await fetch(storageUrl('/bucket'), {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ id: name, name, public: false }),
        });
        if (!created.ok) {
            const text = await created.text().catch(() => '');
            throw new Error(`не удалось создать бакет ${name} (${created.status} ${text.slice(0, 120)})`);
        }
        console.log(`[cloud] Создан бакет ${name}`);
    }
}

async function listBucket(bucket, prefix = '') {
    const response = await fetch(storageUrl(`/object/list/${bucket}`), {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefix, limit: 1000, offset: 0 }),
    });
    if (!response.ok) throw new Error(`list ${bucket} (${response.status})`);
    const items = await response.json();
    return Array.isArray(items) ? items : [];
}

/** Рекурсивно собрать ключи JSON-файлов во всех папках бакета. */
async function listJsonKeys(bucket, prefix = '') {
    const items = await listBucket(bucket, prefix);
    const keys = [];
    for (const item of items) {
        const name = item && typeof item.name === 'string' ? item.name : '';
        if (!name) continue;
        if (item.type === 'folder' || (!item.metadata && !name.toLowerCase().endsWith('.json'))) {
            keys.push(...await listJsonKeys(bucket, prefix + name + '/'));
        } else if (name.toLowerCase().endsWith('.json')) {
            keys.push(prefix + name);
        }
    }
    return keys;
}

async function downloadObject(bucket, key) {
    const response = await fetch(storageUrl(`/object/${bucket}/${encodePath(key)}`), {
        headers: authHeaders(),
    });
    if (!response.ok) throw new Error(`download ${key} (${response.status})`);
    return Buffer.from(await response.arrayBuffer());
}

async function uploadObject(bucket, key, data, contentType) {
    const response = await fetch(storageUrl(`/object/${bucket}/${encodePath(key)}`), {
        method: 'POST',
        headers: authHeaders({
            'x-upsert': 'true',
            'Content-Type': contentType || contentTypeFor(key),
            'Cache-Control': 'no-cache',
        }),
        body: data,
    });
    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`upload ${key} (${response.status} ${text.slice(0, 120)})`);
    }
}

async function deleteObject(bucket, key) {
    const response = await fetch(storageUrl(`/object/${bucket}`), {
        method: 'DELETE',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes: [key] }),
    });
    if (!response.ok) throw new Error(`delete ${key} (${response.status})`);
}

// ============= ДАННЫЕ: PULL / PUSH =============
let activeDataDir = path.join(process.cwd(), 'data');

/** Ключ файла в бакете: для data/guilds/<id>/... сохраняем вложенный путь. */
function dataKey(file, dataDir) {
    const base = dataDir || activeDataDir;
    const rel = path.relative(base, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return path.basename(file);
    return rel.split(path.sep).join('/');
}

function listJsonFiles(dir) {
    let result = [];
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return result; }
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) result = result.concat(listJsonFiles(full));
        else if (entry.name.toLowerCase().endsWith('.json')) result.push(full);
    }
    return result;
}

async function pullData(dataDir) {
    const names = await listJsonKeys(DATA_BUCKET);

    let pulled = 0;
    let failed = 0;
    for (const name of names) {
        try {
            const buffer = await downloadObject(DATA_BUCKET, name);
            const target = path.join(dataDir, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, buffer);
            pulled += 1;
        } catch (error) {
            failed += 1;
            console.warn(`[cloud] Не удалось скачать ${name}:`, error.message);
        }
    }
    return { pulled, remoteNames: new Set(names), failed };
}

async function pushMissing(dataDir, remoteNames) {
    let pushed = 0;
    const files = listJsonFiles(dataDir);
    for (const full of files) {
        const key = dataKey(full, dataDir);
        if (remoteNames.has(key)) continue;
        try {
            const buffer = fs.readFileSync(full);
            await uploadObject(DATA_BUCKET, key, buffer, 'application/json');
            pushed += 1;
        } catch (error) {
            console.warn(`[cloud] Не удалось загрузить ${key}:`, error.message);
        }
    }
    return pushed;
}

// Очередь отложенной загрузки изменённых JSON-файлов.
// debounce, чтобы не долбить Supabase на каждый чих, и цепочка на файл,
// чтобы не было гонки «кто последний записал».
const pendingTimers = new Map(); // key -> { timer, file }
const chains = new Map(); // key -> Promise

function schedulePush(file, { immediate = false } = {}) {
    if (!enabled || !ready) return;
    const key = dataKey(file);
    if (path.extname(key).toLowerCase() !== '.json') return;

    const existing = pendingTimers.get(key);
    if (existing) {
        clearTimeout(existing.timer);
        pendingTimers.delete(key);
    }

    if (immediate) {
        enqueuePush(key, file);
        return;
    }

    const timer = setTimeout(() => {
        pendingTimers.delete(key);
        enqueuePush(key, file);
    }, 700);
    if (typeof timer.unref === 'function') timer.unref();
    pendingTimers.set(key, { timer, file });
}

function enqueuePush(key, file) {
    const previous = chains.get(key) || Promise.resolve();
    const next = previous
        .then(async () => {
            const buffer = fs.readFileSync(file);
            await uploadObject(DATA_BUCKET, key, buffer, 'application/json');
        })
        .catch((error) => {
            console.warn(`[cloud] Не удалось выгрузить ${key}:`, error.message);
        });
    chains.set(key, next);
    next.finally(() => {
        if (chains.get(key) === next) chains.delete(key);
    });
}

async function flushPending(timeoutMs = 10_000) {
    if (!enabled) return;
    for (const [key, entry] of [...pendingTimers]) {
        clearTimeout(entry.timer);
        pendingTimers.delete(key);
        enqueuePush(key, entry.file);
    }

    const deadline = Date.now() + timeoutMs;
    while (chains.size > 0 && Date.now() < deadline) {
        await Promise.allSettled([...chains.values()]);
    }
}

// ============= МУЗЫКА =============
function clearMusicCache() {
    try {
        fs.rmSync(CACHE_DIR, { recursive: true, force: true });
    } catch {
        // не критично
    }
}

function cachePathFor(key) {
    return path.join(CACHE_DIR, String(key).replace(/[\\/]+/g, '__'));
}

function trimMusicCache() {
    try {
        const files = fs.readdirSync(CACHE_DIR)
            .map((name) => {
                const full = path.join(CACHE_DIR, name);
                try {
                    const stat = fs.statSync(full);
                    return stat.isFile() ? { full, size: stat.size, mtime: stat.mtimeMs } : null;
                } catch {
                    return null;
                }
            })
            .filter(Boolean)
            .sort((a, b) => a.mtime - b.mtime);

        let total = files.reduce((sum, item) => sum + item.size, 0);
        for (const item of files) {
            if (total <= CACHE_LIMIT_BYTES) break;
            try {
                fs.unlinkSync(item.full);
                total -= item.size;
            } catch {
                // пропускаем
            }
        }
    } catch {
        // кэша ещё нет
    }
}

/** Скачивает трек из облака во временный файл и возвращает локальный путь. */
async function resolveMusicSource(key) {
    const target = cachePathFor(key);
    try {
        const stat = fs.existsSync(target) ? fs.statSync(target) : null;
        if (stat && stat.size > 0) return target;
    } catch {
        // перекачаем
    }

    const buffer = await downloadObject(MUSIC_BUCKET, key);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const tmp = `${target}.${process.pid}.part`;
    fs.writeFileSync(tmp, buffer);
    fs.renameSync(tmp, target);
    trimMusicCache();
    return target;
}

/** Загрузить локальный файл музыки в облако. */
async function uploadMusicFile(localPath, key) {
    const buffer = fs.readFileSync(localPath);
    await uploadObject(MUSIC_BUCKET, key, buffer, contentTypeFor(key));
}

async function deleteMusicFile(key) {
    try {
        await deleteObject(MUSIC_BUCKET, key);
    } catch (error) {
        console.warn(`[cloud] Не удалось удалить трек ${key}:`, error.message);
    }
}

// ============= ФОН САЙТА =============
// Небольшой кэш последних картинок: у одного пользователя может быть
// личный фон, у остальных — общий, и не хочется каждый раз ходить в Supabase.
const siteAssetCache = new Map(); // key -> Buffer
const SITE_ASSET_CACHE_LIMIT = 8;

/** Загрузить картинку фона в облако. Возвращает ключ объекта. */
async function uploadSiteAsset(localPath, key) {
    const buffer = fs.readFileSync(localPath);
    await uploadObject(MUSIC_BUCKET, key, buffer, contentTypeFor(key));
    siteAssetCache.delete(key);
    return key;
}

async function downloadSiteAsset(key) {
    if (siteAssetCache.has(key)) return siteAssetCache.get(key);
    const buffer = await downloadObject(MUSIC_BUCKET, key);

    siteAssetCache.set(key, buffer);
    while (siteAssetCache.size > SITE_ASSET_CACHE_LIMIT) {
        const oldest = siteAssetCache.keys().next().value;
        siteAssetCache.delete(oldest);
    }
    return buffer;
}

async function deleteSiteAsset(key) {
    try {
        await deleteObject(MUSIC_BUCKET, key);
    } catch (error) {
        console.warn(`[cloud] Не удалось удалить фон ${key}:`, error.message);
    }
    siteAssetCache.delete(key);
}

// ============= ИНИЦИАЛИЗАЦИЯ =============
async function init(dataDir) {
    activeDataDir = dataDir || activeDataDir;
    if (!enabled) {
        console.log('☁️ Облако не настроено — данные и музыка хранятся локально.');
        return false;
    }

    console.log(`☁️ Облако Supabase: ${SUPABASE_URL}`);
    await ensureBuckets();

    const { pulled, remoteNames, failed } = await pullData(dataDir);
    const pushed = await pushMissing(dataDir, remoteNames);
    clearMusicCache();

    if (failed > 0) {
        ready = false;
        console.warn(`[cloud] Не скачалось файлов: ${failed}. Выгрузка изменений отключена, чтобы не затереть облако.`);
    } else {
        ready = true;
    }

    console.log(`☁️ Синхронизировано: скачано ${pulled}, загружено новых ${pushed}`);
    return true;
}

module.exports = {
    enabled,
    DATA_BUCKET,
    MUSIC_BUCKET,
    isReady: () => ready,
    init,
    schedulePush,
    flushPending,
    uploadMusicFile,
    deleteMusicFile,
    resolveMusicSource,
    uploadSiteAsset,
    downloadSiteAsset,
    deleteSiteAsset,
    clearMusicCache,
};
