const path = require('path');
const { createStore } = require('../utils/jsonStore');

const REFERRALS_FILE = path.join(__dirname, '..', 'data', 'referrals.json');
const store = createStore(REFERRALS_FILE, {});

function getData() {
    return store.get();
}

function getUser(userId) {
    const data = store.get();
    const key = String(userId);
    if (!data[key] || typeof data[key] !== 'object') {
        data[key] = { invited: [], bonus: 0 };
        store.markDirty();
    }
    if (!Array.isArray(data[key].invited)) {
        data[key].invited = [];
        store.markDirty();
    }
    return data[key];
}

function generateCode() {
    let code;
    do {
        code = Math.random().toString(36).substring(2, 8).toUpperCase();
    } while (Object.values(store.get()).some((entry) => entry && entry.code === code));
    return code;
}

function ensureCode(userId) {
    const user = getUser(userId);
    if (!user.code) {
        user.code = generateCode();
        store.markDirty();
    }
    return user.code;
}

function findByCode(code) {
    const normalized = String(code || '').trim().toUpperCase();
    if (!normalized) return null;
    for (const [userId, entry] of Object.entries(store.get())) {
        if (entry && entry.code === normalized) return { userId, entry };
    }
    return null;
}

function findReferrerByInvitee(inviteeId) {
    for (const [userId, entry] of Object.entries(store.get())) {
        if (!entry || !Array.isArray(entry.invited)) continue;
        const found = entry.invited.find((invite) => String(invite.id) === String(inviteId));
        if (found) return { referrerId: userId, invite: found, entry };
    }
    return null;
}

function addInvite(referrerId, invitee) {
    const user = getUser(referrerId);
    if (user.invited.some((invite) => String(invite.id) === String(invitee.id))) {
        return false;
    }
    user.invited.push(invitee);
    store.markDirty();
    return true;
}

/**
 * Отметить, что приглашённый реально зашёл на сервер.
 * @returns {{referrerId: string, bonus: number}|null}
 */
function confirmJoin(inviteeId, bonus = 500) {
    const found = findReferrerByInvitee(inviteeId);
    if (!found) return null;

    const { referrerId, invite, entry } = found;
    if (invite.joined) return null;

    invite.joined = true;
    invite.joinedAt = new Date().toISOString();
    entry.bonus = (entry.bonus || 0) + bonus;
    store.markDirty();

    return { referrerId, bonus };
}

/**
 * Забрать все невыплаченные бонусы за приглашения.
 * @returns {{count: number, amount: number}}
 */
function claimBonuses(userId, bonusPerInvite = 500) {
    const user = getUser(userId);
    const unclaimed = user.invited.filter((invite) => invite.joined && !invite.claimed);
    if (unclaimed.length === 0) return { count: 0, amount: 0 };

    unclaimed.forEach((invite) => {
        invite.claimed = true;
        invite.claimedAt = new Date().toISOString();
    });

    const amount = unclaimed.length * bonusPerInvite;
    // bonus в profiles — это «неполученный» бонус, поэтому после выплаты обнуляем.
    user.bonus = Math.max(0, (user.bonus || 0) - amount);
    store.markDirty();
    return { count: unclaimed.length, amount };
}

function save() {
    store.markDirty();
}

module.exports = {
    getData,
    save,
    getUser,
    ensureCode,
    findByCode,
    findReferrerByInvitee,
    addInvite,
    confirmJoin,
    claimBonuses,
};
