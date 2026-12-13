/**
 * Мини-хранилище JSON-файлов.
 *
 * Даёт:
 *  - кэш в памяти (файл парсится один раз, а не на каждое сообщение);
 *  - атомарную запись через временный файл + rename (файл не побьётся при падении);
 *  - опциональный debounce для «горячих» файлов (статистика сообщений);
 *  - flushAll() для graceful shutdown.
 */
const fs = require('fs');
const path = require('path');
const cloud = require('./cloudStore');

const registry = new Map();

function clone(value) {
    return JSON.parse(JSON.stringify(value ?? {}));
}

class JsonStore {
    constructor(file, defaults = {}, options = {}) {
        this.file = path.resolve(file);
        this.defaults = defaults;
        this.debounceMs = Number(options.debounceMs) || 0;
        this.data = null;
        this.pending = false;
        this.timer = null;
        this.load();
    }

    defaultData() {
        const value = typeof this.defaults === 'function' ? this.defaults() : this.defaults;
        return clone(value);
    }

    load() {
        try {
            if (!fs.existsSync(this.file)) {
                this.data = this.defaultData();
                this.pending = true;
                this.save();
                return this.data;
            }
            const raw = fs.readFileSync(this.file, 'utf8').trim();
            this.data = raw ? JSON.parse(raw) : this.defaultData();
        } catch (error) {
            console.error(`[jsonStore] Не удалось прочитать ${this.file}:`, error.message);
            this.data = this.defaultData();
        }

        if (!this.data || typeof this.data !== 'object') {
            this.data = this.defaultData();
        }
        return this.data;
    }

    get() {
        if (this.data === null) this.load();
        return this.data;
    }

    markDirty() {
        this.pending = true;
        if (this.debounceMs > 0) this.schedule();
        else this.save();
    }

    schedule() {
        if (this.timer) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            this.save();
        }, this.debounceMs);
        // Не держим процесс живым из-за таймера.
        if (typeof this.timer.unref === 'function') this.timer.unref();
    }

    save() {
        if (!this.pending) return;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        this.pending = false;

        const tmp = `${this.file}.${process.pid}.tmp`;
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            fs.writeFileSync(tmp, JSON.stringify(this.get(), null, 2));
            fs.renameSync(tmp, this.file);
            cloud.schedulePush(this.file);
        } catch (error) {
            this.pending = true;
            console.error(`[jsonStore] Не удалось сохранить ${this.file}:`, error.message);
            // На случай проблем с rename (OneDrive/антивирус) — пробуем прямую запись.
            try {
                fs.writeFileSync(this.file, JSON.stringify(this.get(), null, 2));
                this.pending = false;
                cloud.schedulePush(this.file);
            } catch (fallbackError) {
                console.error(`[jsonStore] Резервная запись тоже не удалась:`, fallbackError.message);
            }
        }
    }

    /** Изменить данные и пометить файл грязным. */
    update(mutator) {
        const result = mutator(this.get());
        this.markDirty();
        return result;
    }

    /** Полностью заменить данные. */
    set(data) {
        this.data = data;
        this.markDirty();
        return this.data;
    }

    flush() {
        if (this.pending) this.save();
    }
}

function createStore(file, defaults = {}, options = {}) {
    const absolute = path.resolve(file);
    if (registry.has(absolute)) return registry.get(absolute);
    const store = new JsonStore(absolute, defaults, options);
    registry.set(absolute, store);
    return store;
}

function flushAll() {
    for (const store of registry.values()) store.flush();
}

module.exports = { createStore, flushAll, JsonStore };
