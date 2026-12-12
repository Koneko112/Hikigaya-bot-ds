/**
 * Экономика бота.
 *
 * Все операции чтения/записи идут через один кэш + атомарную запись.
 * Ключевые операции (списание, перевод, daily, work) выполняются синхронно,
 * поэтому «проверил баланс → списал» не может прерваться другой операцией.
 */
const fs = require('fs');
const path = require('path');
const { createStore } = require('../utils/jsonStore');

const ECONOMY_FILE = path.join(__dirname, '..', 'data', 'economy.json');
const LEGACY_INVENTORY_FILE = path.join(__dirname, '..', 'data', 'inventory.json');

const store = createStore(ECONOMY_FILE, {});

function createUser() {
    return {
        balance: 0,
        lastDaily: null,
        lastWork: null,
        inventory: [],
        total_earned: 0,
        total_spent: 0,
        bank: 0,
    };
}

function ensureUser(userId) {
    const id = String(userId);
    const data = store.get();
    let changed = false;

    if (!data[id] || typeof data[id] !== 'object') {
        data[id] = createUser();
        changed = true;
    }

    const template = createUser();
    for (const [key, value] of Object.entries(template)) {
        if (data[id][key] === undefined) {
            data[id][key] = value;
            changed = true;
        }
    }

    if (!Array.isArray(data[id].inventory)) {
        data[id].inventory = [];
        changed = true;
    }

    if (changed) store.markDirty();
    return data[id];
}

/**
 * Одноразовая миграция старого data/inventory.json в экономику.
 * Старый файл не удаляем — пусть останется как резервная копия.
 */
(function migrateLegacyInventory() {
    try {
        if (!fs.existsSync(LEGACY_INVENTORY_FILE)) return;
        const legacy = JSON.parse(fs.readFileSync(LEGACY_INVENTORY_FILE, 'utf8'));
        if (!legacy || typeof legacy !== 'object') return;

        let migrated = 0;
        for (const [userId, items] of Object.entries(legacy)) {
            if (!Array.isArray(items) || items.length === 0) continue;
            const user = ensureUser(userId);
            if (user.inventory.length > 0) continue;
            user.inventory = items.map((item) => ({
                id: item.id,
                name: item.name || `Товар #${item.id}`,
                price: item.price || 0,
                purchasedAt: item.purchasedAt || Date.now(),
                legacy: true,
            }));
            migrated += items.length;
        }
        if (migrated > 0) {
            store.markDirty();
            console.log(`💰 Перенесено предметов из inventory.json: ${migrated}`);
        }
    } catch (error) {
        console.error('Не удалось мигрировать inventory.json:', error.message);
    }
})();

function getUserData(userId) {
    return ensureUser(userId);
}

function getUserBalance(userId) {
    return ensureUser(userId).balance || 0;
}

function sanitizeAmount(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value)) return 0;
    return Math.trunc(value);
}

/** Добавить/списать монеты. Баланс не уходит в минус. */
function addBalance(userId, amount) {
    const delta = sanitizeAmount(amount);
    const user = ensureUser(userId);

    if (delta === 0) return user.balance;

    if (delta > 0) {
        user.balance += delta;
        user.total_earned = (user.total_earned || 0) + delta;
    } else {
        const spent = Math.min(user.balance, Math.abs(delta));
        user.balance -= spent;
        user.total_spent = (user.total_spent || 0) + spent;
    }

    store.markDirty();
    return user.balance;
}

/**
 * Атомарно списать деньги, если их хватает.
 * @returns {boolean} true — списано, false — недостаточно средств.
 */
function trySpend(userId, amount) {
    const cost = sanitizeAmount(amount);
    if (cost <= 0) return false;

    const user = ensureUser(userId);
    if (user.balance < cost) return false;

    user.balance -= cost;
    user.total_spent = (user.total_spent || 0) + cost;
    store.markDirty();
    return true;
}

/** Атомарный перевод между пользователями. */
function transfer(fromUserId, toUserId, amount) {
    const value = sanitizeAmount(amount);
    if (value <= 0) return { ok: false, error: 'Сумма должна быть больше нуля' };
    if (String(fromUserId) === String(toUserId)) {
        return { ok: false, error: 'Нельзя перевести монеты самому себе' };
    }

    const from = ensureUser(fromUserId);
    if (from.balance < value) {
        return { ok: false, error: `Недостаточно средств. У тебя ${from.balance} монет` };
    }

    const to = ensureUser(toUserId);
    from.balance -= value;
    from.total_spent = (from.total_spent || 0) + value;
    from.total_sent = (from.total_sent || 0) + value;

    to.balance += value;
    to.total_earned = (to.total_earned || 0) + value;
    to.total_received = (to.total_received || 0) + value;

    store.markDirty();
    return { ok: true, fromBalance: from.balance, toBalance: to.balance };
}

function setLastDaily(userId, date) {
    const user = ensureUser(userId);
    user.lastDaily = date;
    store.markDirty();
}

function canTakeDaily(userId) {
    const user = ensureUser(userId);
    if (!user.lastDaily) return true;
    const diff = Date.now() - new Date(user.lastDaily).getTime();
    return !Number.isFinite(diff) ? true : diff >= 24 * 60 * 60 * 1000;
}

function dailyCooldownLeft(userId) {
    const user = ensureUser(userId);
    if (!user.lastDaily) return 0;
    const passed = Date.now() - new Date(user.lastDaily).getTime();
    return Math.max(0, 24 * 60 * 60 * 1000 - passed);
}

/** Атомарно забрать daily. */
function claimDaily(userId, amount) {
    if (!canTakeDaily(userId)) {
        return { ok: false, msLeft: dailyCooldownLeft(userId) };
    }
    const value = Math.max(0, sanitizeAmount(amount));
    const user = ensureUser(userId);
    user.balance += value;
    user.total_earned = (user.total_earned || 0) + value;
    user.lastDaily = new Date().toISOString();
    store.markDirty();
    return { ok: true, amount: value, balance: user.balance };
}

function getInventory(userId) {
    return ensureUser(userId).inventory || [];
}

function addToInventory(userId, item) {
    const user = ensureUser(userId);
    user.inventory.push(item);
    store.markDirty();
    return user.inventory;
}

function getWorkCooldownLeft(userId, cooldownMs) {
    const user = ensureUser(userId);
    if (!user.lastWork) return 0;
    const passed = Date.now() - new Date(user.lastWork).getTime();
    return Math.max(0, cooldownMs - passed);
}

/**
 * Атомарная работа: проверка кулдауна + начисление.
 * @returns {{ok: boolean, amount?: number, balance?: number, msLeft?: number}}
 */
function work(userId, { min = 50, max = 200, cooldownMs = 10 * 60 * 1000 } = {}) {
    const cooldownLeft = getWorkCooldownLeft(userId, cooldownMs);
    if (cooldownLeft > 0) return { ok: false, msLeft: cooldownLeft };

    const low = Math.max(1, sanitizeAmount(min) || 1);
    const high = Math.max(low, sanitizeAmount(max) || low);
    const amount = Math.floor(Math.random() * (high - low + 1)) + low;

    const user = ensureUser(userId);
    user.balance += amount;
    user.total_earned = (user.total_earned || 0) + amount;
    user.lastWork = new Date().toISOString();
    store.markDirty();

    return { ok: true, amount, balance: user.balance };
}

function getAllUsers() {
    return Object.entries(store.get()).map(([id, data]) => ({
        id,
        balance: data.balance || 0,
        lastDaily: data.lastDaily || null,
        lastWork: data.lastWork || null,
        inventory: data.inventory || [],
    }));
}

function getLeaderboard(limit = 10) {
    return Object.entries(store.get())
        .map(([id, data]) => ({
            id,
            balance: data.balance || 0,
            total_earned: data.total_earned || 0,
        }))
        .sort((a, b) => b.balance - a.balance)
        .slice(0, Math.max(1, limit));
}

module.exports = {
    getUserData,
    getUserBalance,
    addBalance,
    trySpend,
    transfer,
    setLastDaily,
    canTakeDaily,
    dailyCooldownLeft,
    claimDaily,
    getInventory,
    addToInventory,
    getAllUsers,
    getWorkCooldownLeft,
    work,
    getLeaderboard,
};
