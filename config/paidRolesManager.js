const path = require('path');
const { createStore } = require('../utils/jsonStore');

const PAID_ROLES_FILE = path.join(__dirname, '..', 'data', 'paid-roles.json');

const store = createStore(PAID_ROLES_FILE, { plans: [], purchases: {} });

function normalize() {
    const data = store.get();
    let changed = false;
    if (!Array.isArray(data.plans)) {
        data.plans = [];
        changed = true;
    }
    if (!data.purchases || typeof data.purchases !== 'object') {
        data.purchases = {};
        changed = true;
    }
    if (changed) store.markDirty();
    return data;
}

function getData() {
    return normalize();
}

function getPlans() {
    return normalize().plans;
}

function getPlan(planId) {
    return normalize().plans.find((plan) => String(plan.id) === String(planId)) || null;
}

function getPurchase(userId) {
    return normalize().purchases[String(userId)] || null;
}

function getActivePurchase(userId) {
    const purchase = getPurchase(userId);
    if (!purchase) return null;
    return new Date(purchase.expiresAt).getTime() > Date.now() ? purchase : null;
}

function setPurchase(userId, purchase) {
    normalize().purchases[String(userId)] = purchase;
    store.markDirty();
    return purchase;
}

function removePurchase(userId) {
    const data = normalize();
    if (!data.purchases[String(userId)]) return false;
    delete data.purchases[String(userId)];
    store.markDirty();
    return true;
}

function getExpiredPurchases(now = Date.now()) {
    return Object.entries(normalize().purchases)
        .filter(([, purchase]) => new Date(purchase.expiresAt).getTime() <= now)
        .map(([userId, purchase]) => ({ userId, purchase }));
}

module.exports = {
    getData,
    getPlans,
    getPlan,
    getPurchase,
    getActivePurchase,
    setPurchase,
    removePurchase,
    getExpiredPurchases,
};
