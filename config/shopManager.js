const path = require('path');
const { createStore } = require('../utils/jsonStore');

const SHOP_FILE = path.join(__dirname, '..', 'data', 'shop.json');

const defaultShop = {
    items: [
        { id: 1, name: '🎣 Удочка', price: 500, description: 'Позволяет ловить рыбу', emoji: '🎣' },
        { id: 2, name: '⛏️ Кирка', price: 800, description: 'Добыча руды', emoji: '⛏️' },
        { id: 3, name: '🐉 Питомец', price: 2000, description: 'Верный спутник', emoji: '🐉' },
    ],
    roles: [],
};

const store = createStore(SHOP_FILE, defaultShop);

function normalize() {
    const shop = store.get();
    let changed = false;
    if (!Array.isArray(shop.items)) {
        shop.items = [];
        changed = true;
    }
    if (!Array.isArray(shop.roles)) {
        shop.roles = [];
        changed = true;
    }
    if (changed) store.markDirty();
    return shop;
}

function getShop() {
    return normalize();
}

function getItem(itemId) {
    return normalize().items.find((item) => String(item.id) === String(itemId)) || null;
}

function getRole(roleId) {
    return normalize().roles.find((role) => String(role.id) === String(roleId)) || null;
}

function addRole(role) {
    const shop = normalize();
    if (shop.roles.some((item) => String(item.id) === String(role.id))) return false;
    shop.roles.push(role);
    store.markDirty();
    return true;
}

function updateRole(roleId, updates) {
    const role = getRole(roleId);
    if (!role) return null;
    Object.assign(role, updates);
    store.markDirty();
    return role;
}

function removeRole(roleId) {
    const shop = normalize();
    const before = shop.roles.length;
    shop.roles = shop.roles.filter((role) => String(role.id) !== String(roleId));
    if (shop.roles.length !== before) store.markDirty();
    return before !== shop.roles.length;
}

module.exports = {
    getShop,
    getItem,
    getRole,
    addRole,
    updateRole,
    removeRole,
};
