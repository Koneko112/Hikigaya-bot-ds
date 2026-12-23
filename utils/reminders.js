/**
 * Напоминания (!remind).
 * Хранятся в data/reminders.json, переживают рестарт.
 */
const { EmbedBuilder } = require('discord.js');
const { createStore } = require('./jsonStore');
const { dataPath } = require('../config/paths');

const store = createStore(dataPath('reminders.json'), { items: [] }, { debounceMs: 500 });
const timers = new Map();
const MAX_PER_USER = 25;
const MAX_DELAY_MS = 1000 * 60 * 60 * 24 * 30; // 30 дней
const MIN_DELAY_MS = 10 * 1000; // 10 секунд

function normalize() {
    const data = store.get();
    if (!Array.isArray(data.items)) {
        data.items = [];
        store.markDirty();
    }
    return data;
}

function makeId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function schedule(item, client) {
    const id = String(item.id);
    const existing = timers.get(id);
    if (existing) clearTimeout(existing);

    const delay = Math.max(0, new Date(item.dueAt).getTime() - Date.now());
    if (delay > 2_147_483_647) {
        // setTimeout лимит ~24.8 дня — переставим позже.
        const t = setTimeout(() => schedule(item, client), 2_147_483_000);
        if (typeof t.unref === 'function') t.unref();
        timers.set(id, t);
        return;
    }

    const t = setTimeout(() => fire(id, client).catch((e) => console.error('[remind] fire error:', e.message)), delay);
    if (typeof t.unref === 'function') t.unref();
    timers.set(id, t);
}

async function fire(id, client) {
    timers.delete(id);
    const data = normalize();
    const idx = data.items.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) return;

    const item = data.items[idx];
    data.items.splice(idx, 1);
    store.markDirty();

    const embed = new EmbedBuilder()
        .setColor(0xe8e8f0)
        .setTitle('⏰ Напоминание')
        .setDescription(String(item.text || '').slice(0, 2000) || 'Без текста')
        .addFields(
            { name: 'Когда поставил', value: item.createdAt ? `<t:${Math.floor(new Date(item.createdAt).getTime() / 1000)}:R>` : '—', inline: true },
        )
        .setFooter({ text: 'HIKIGAYA // REMINDER' });

    let delivered = false;
    if (item.channelId) {
        try {
            const channel = await client.channels.fetch(item.channelId);
            if (channel && typeof channel.send === 'function') {
                await channel.send({ content: `<@${item.userId}>`, embeds: [embed] });
                delivered = true;
            }
        } catch {}
    }

    if (!delivered) {
        try {
            const user = await client.users.fetch(item.userId);
            await user.send({ embeds: [embed] });
        } catch (e) {
            console.warn('[remind] Не удалось доставить напоминание:', e.message);
        }
    }
}

function addReminder({ userId, channelId, guildId, text, dueAt }) {
    const data = normalize();
    const userIdStr = String(userId);
    const own = data.items.filter((r) => String(r.userId) === userIdStr);
    if (own.length >= MAX_PER_USER) {
        return { ok: false, error: `Слишком много напоминаний (макс. ${MAX_PER_USER}). Удали лишние.` };
    }

    const dueMs = new Date(dueAt).getTime();
    if (!Number.isFinite(dueMs)) return { ok: false, error: 'Некорректное время.' };

    const delay = dueMs - Date.now();
    if (delay < MIN_DELAY_MS) return { ok: false, error: 'Минимум 10 секунд.' };
    if (delay > MAX_DELAY_MS) return { ok: false, error: 'Максимум 30 дней.' };

    const item = {
        id: makeId(),
        userId: userIdStr,
        channelId: channelId ? String(channelId) : null,
        guildId: guildId ? String(guildId) : null,
        text: String(text || '').slice(0, 500),
        dueAt: new Date(dueMs).toISOString(),
        createdAt: new Date().toISOString(),
    };

    data.items.push(item);
    store.markDirty();
    return { ok: true, item };
}

function listReminders(userId) {
    const data = normalize();
    const now = Date.now();
    return data.items
        .filter((r) => String(r.userId) === String(userId))
        .map((r) => ({ ...r }))
        .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
        .filter((r) => new Date(r.dueAt).getTime() > now - 60000);
}

function removeReminder(userId, id) {
    const data = normalize();
    const idx = data.items.findIndex((r) => String(r.id) === String(id) && String(r.userId) === String(userId));
    if (idx === -1) return { ok: false, error: 'Напоминание не найдено.' };
    const [removed] = data.items.splice(idx, 1);
    store.markDirty();
    const t = timers.get(String(removed.id));
    if (t) { clearTimeout(t); timers.delete(String(removed.id)); }
    return { ok: true, item: removed };
}

function init(client) {
    const data = normalize();
    const now = Date.now();
    let active = 0;
    let overdue = 0;

    // Просроченные (бот был оффлайн) — доставим сразу с небольшой задержкой.
    const pending = data.items.slice().sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
    for (const item of pending) {
        const due = new Date(item.dueAt).getTime();
        if (!Number.isFinite(due)) continue;
        if (due <= now) {
            overdue++;
            // сдвигаем в прошлое на чуть-чуть, чтобы fire() отработал быстро
            item._overdue = true;
        }
        schedule(item, client);
        active++;
    }

    console.log(`[remind] Загружено напоминаний: ${active} (просроченных: ${overdue})`);
}

function stopAll() {
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
}

module.exports = { addReminder, listReminders, removeReminder, init, stopAll, schedule, MAX_PER_USER };
