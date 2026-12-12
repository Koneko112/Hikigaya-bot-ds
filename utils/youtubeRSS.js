const Parser = require('rss-parser');
const path = require('path');
const { createStore } = require('./jsonStore');

const parser = new Parser();
const YOUTUBE_FILE = path.join(__dirname, '..', 'data', 'youtube.json');
const store = createStore(YOUTUBE_FILE, { channels: [] });

function loadYoutube() {
    const data = store.get();
    if (!Array.isArray(data.channels)) {
        data.channels = [];
        store.markDirty();
    }
    return data;
}

function saveYoutube(data) {
    store.set(data);
}

function rssUrl(channelId) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
}

async function fetchLatest(channelId) {
    const feed = await parser.parseURL(rssUrl(channelId));
    if (!feed.items || feed.items.length === 0) return null;

    const latest = feed.items[0];
    return {
        videoId: latest.id.split(':').pop(),
        title: latest.title,
        link: latest.link || `https://www.youtube.com/watch?v=${latest.id.split(':').pop()}`,
    };
}

async function addChannel({ channelId, channelName, discordChannelId }) {
    const data = loadYoutube();
    if (data.channels.some((channel) => channel.channelId === channelId)) {
        return { ok: false, error: 'Канал уже отслеживается' };
    }

    let latest;
    try {
        latest = await fetchLatest(channelId);
    } catch {
        return { ok: false, error: 'Не удалось найти канал по этому ID' };
    }

    data.channels.push({
        channelId,
        channelName,
        discordChannelId,
        lastVideoId: latest ? latest.videoId : null,
        lastCheck: Date.now(),
        addedAt: new Date().toISOString(),
    });
    store.markDirty();
    return { ok: true, latest };
}

function removeChannel(channelId) {
    const data = loadYoutube();
    const before = data.channels.length;
    data.channels = data.channels.filter((channel) => channel.channelId !== channelId);
    if (data.channels.length !== before) store.markDirty();
    return before !== data.channels.length;
}

async function checkYouTubeRSS(client) {
    const data = loadYoutube();

    for (const channel of data.channels) {
        try {
            const latest = await fetchLatest(channel.channelId);
            if (!latest) continue;

            // Первый запуск: запоминаем текущее видео, но не спамим старым.
            if (!channel.lastVideoId) {
                channel.lastVideoId = latest.videoId;
                channel.lastCheck = Date.now();
                store.markDirty();
                continue;
            }

            if (channel.lastVideoId !== latest.videoId) {
                const discordChannel = client.channels.cache.get(channel.discordChannelId);
                if (discordChannel) {
                    await discordChannel.send(
                        `📺 **НОВОЕ ВИДЕО!**\n**${channel.channelName}**\n📹 ${latest.title}\n🔗 ${latest.link}`,
                    );
                }
                channel.lastVideoId = latest.videoId;
                channel.lastCheck = Date.now();
                store.markDirty();
            }
        } catch (error) {
            console.error(`Ошибка RSS ${channel.channelName}:`, error.message);
        }
    }
}

module.exports = { checkYouTubeRSS, loadYoutube, saveYoutube, addChannel, removeChannel };
