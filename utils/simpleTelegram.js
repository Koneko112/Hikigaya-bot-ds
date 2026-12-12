const Parser = require('rss-parser');
const path = require('path');
const { createStore } = require('./jsonStore');

const parser = new Parser();
const TRACK_FILE = path.join(__dirname, '..', 'data', 'telegram_simple.json');
const store = createStore(TRACK_FILE, { channels: [] });

function loadTracking() {
    const data = store.get();
    if (!Array.isArray(data.channels)) {
        data.channels = [];
        store.markDirty();
    }
    return data;
}

function saveTracking(data) {
    store.set(data);
}

function rssUrl(username) {
    return `https://tg.i-c-a.su/rss/${username}`;
}

async function fetchLatest(username) {
    const feed = await parser.parseURL(rssUrl(username));
    if (!feed.items || feed.items.length === 0) return null;

    const latest = feed.items[0];
    return {
        postId: latest.link.split('/').pop(),
        link: latest.link,
        date: latest.isoDate,
        text: latest.contentSnippet || latest.content || '(Нет текста)',
    };
}

async function addChannel(username, discordChannelId) {
    const data = loadTracking();
    if (data.channels.some((channel) => channel.username === username)) {
        return { ok: false, error: 'Канал уже отслеживается' };
    }

    let latest;
    try {
        latest = await fetchLatest(username);
    } catch {
        return { ok: false, error: 'Не удалось найти канал или RSS недоступен' };
    }

    data.channels.push({
        username,
        discordChannelId,
        rssUrl: rssUrl(username),
        lastPostId: latest ? latest.postId : null,
        addedAt: new Date().toISOString(),
    });
    store.markDirty();
    return { ok: true, latest };
}

function removeChannel(username) {
    const data = loadTracking();
    const before = data.channels.length;
    data.channels = data.channels.filter((channel) => channel.username !== username);
    if (data.channels.length !== before) store.markDirty();
    return before !== data.channels.length;
}

async function checkTelegram(discordClient) {
    const data = loadTracking();

    for (const channel of data.channels) {
        try {
            const latest = await fetchLatest(channel.username);
            if (!latest) continue;

            // Первый запуск: запоминаем последний пост, не пересылая старые.
            if (!channel.lastPostId) {
                channel.lastPostId = latest.postId;
                store.markDirty();
                continue;
            }

            if (channel.lastPostId !== latest.postId) {
                const discordChannel = discordClient.channels.cache.get(channel.discordChannelId);
                if (discordChannel) {
                    const postDate = new Date(latest.date || Date.now()).toLocaleString('ru-RU');
                    const text = latest.text.length > 500 ? `${latest.text.substring(0, 500)}...` : latest.text;

                    await discordChannel.send(
                        `📢 **Новое сообщение в Telegram!**\n` +
                        `📱 Канал: **@${channel.username}**\n` +
                        `🕐 ${postDate}\n\n${text}\n\n🔗 [Читать в Telegram](${latest.link})`,
                    );
                }
                channel.lastPostId = latest.postId;
                store.markDirty();
            }
        } catch (error) {
            console.error(`Ошибка проверки @${channel.username}:`, error.message);
        }
    }
}

module.exports = { checkTelegram, loadTracking, saveTracking, addChannel, removeChannel };
