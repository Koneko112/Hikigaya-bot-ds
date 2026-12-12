/**
 * Музыкальный движок HIKIGAYA.
 *
 * Умеет:
 *  - играть загруженные файлы;
 *  - играть прямые ссылки на аудио;
 *  - искать и играть YouTube через yt-dlp (youtube-dl-exec);
 *  - держать очередь, паузу, громкость и нормально переподключаться к голосу.
 */
const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    entersState,
    StreamType,
    NoSubscriberBehavior,
} = require('@discordjs/voice');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { createReadStream, existsSync, statSync } = require('fs');
const youtubeDl = require('youtube-dl-exec');
const { COLORS, BRAND, progressBar, formatDuration } = require('./embeds');

const queues = new Map();
const IDLE_LEAVE_MS = 2 * 60 * 1000;
const YT_TIMEOUT_MS = 45 * 1000;

function getQueue(guildId) {
    return queues.get(guildId) || null;
}

function isYouTubeUrl(value) {
    return /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(value);
}

function isUrl(value) {
    return /^https?:\/\//i.test(value);
}

function cleanTitle(value) {
    return String(value || 'Без названия')
        .replace(/[\r\n]+/g, ' ')
        .slice(0, 120);
}

function killProcess(track) {
    if (track?.process && !track.process.killed) {
        try { track.process.kill('SIGKILL'); } catch {}
    }
    if (track) track.process = null;
}

function ensureQueue(guild, voiceChannel, textChannel) {
    const guildId = guild.id;
    let queue = queues.get(guildId);

    if (queue) {
        const currentChannel = queue.connection?.joinConfig?.channelId;
        if (queue.destroyed || currentChannel !== voiceChannel.id) {
            destroy(guildId);
            queue = null;
        }
    }

    if (queue) {
        queue.textChannel = textChannel || queue.textChannel;
        return queue;
    }

    const connection = joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: true,
        selfMute: false,
        daveEncryption: true,
    });

    const player = createAudioPlayer({
        behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
    });

    queue = {
        guildId,
        connection,
        player,
        songs: [],
        playing: null,
        resource: null,
        volume: 1,
        textChannel: textChannel || null,
        idleTimer: null,
        destroyed: false,
    };
    queues.set(guildId, queue);

    connection.subscribe(player);

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
            await Promise.race([
                entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
                entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
            ]);
        } catch {
            destroy(guildId);
        }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
        const current = queues.get(guildId);
        if (current === queue) {
            current.destroyed = true;
            queues.delete(guildId);
        }
    });

    connection.on('error', (error) => {
        console.error('❌ Ошибка голосового подключения:', error.message);
    });

    player.on(AudioPlayerStatus.Idle, () => advance(guildId));
    player.on('error', (error) => {
        console.error('❌ Ошибка аудиоплеера:', error.message);
        advance(guildId);
    });

    return queue;
}

function scheduleIdleLeave(queue) {
    if (queue.idleTimer) return;
    queue.idleTimer = setTimeout(() => {
        queue.idleTimer = null;
        if (queue.songs.length === 0) destroy(queue.guildId);
    }, IDLE_LEAVE_MS);
    if (typeof queue.idleTimer.unref === 'function') queue.idleTimer.unref();
}

function cancelIdleLeave(queue) {
    if (!queue.idleTimer) return;
    clearTimeout(queue.idleTimer);
    queue.idleTimer = null;
}

function advance(guildId) {
    const queue = queues.get(guildId);
    if (!queue || queue.destroyed) return;

    killProcess(queue.playing);
    queue.playing = null;
    queue.resource = null;

    if (queue.songs.length > 0) queue.songs.shift();

    if (queue.songs.length === 0) {
        scheduleIdleLeave(queue);
        return;
    }

    playNext(guildId);
}

function spawnYoutubeStream(track) {
    const child = youtubeDl.exec(track.webpageUrl || track.source, {
        output: '-',
        format: 'bestaudio/best',
        noPlaylist: true,
        noWarnings: true,
        noCallHome: true,
        noCheckCertificates: true,
        quiet: true,
    }, { stdio: ['ignore', 'pipe', 'ignore'] });

    // tinyspawn — это промис-подобный ChildProcess. Гасим его rejection,
    // иначе при ошибке yt-dlp получим unhandled rejection.
    child.catch(() => {});

    const killer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
    }, YT_TIMEOUT_MS);
    if (typeof killer.unref === 'function') killer.unref();
    child.once('spawn', () => clearTimeout(killer));
    child.once('close', () => clearTimeout(killer));

    track.process = child;
    return child.stdout;
}

async function playNext(guildId) {
    const queue = queues.get(guildId);
    if (!queue || queue.destroyed) return;

    if (queue.songs.length === 0) {
        scheduleIdleLeave(queue);
        return;
    }

    const track = queue.songs[0];
    queue.playing = track;
    cancelIdleLeave(queue);

    try {
        let input = track.source;
        let inputType;

        if (track.type === 'file') {
            if (!existsSync(track.source)) throw new Error(`Файл не найден: ${track.source}`);
            if (statSync(track.source).size === 0) throw new Error('Файл пустой');
            input = createReadStream(track.source);
        } else if (track.type === 'youtube') {
            input = spawnYoutubeStream(track);
            inputType = StreamType.Arbitrary;
        }

        const resource = createAudioResource(input, {
            inlineVolume: true,
            inputType,
            metadata: track,
        });
        if (resource.volume) resource.volume.setVolume(queue.volume);

        queue.resource = resource;
        queue.player.play(resource);
        return track;
    } catch (error) {
        console.error(`❌ Не удалось воспроизвести «${track.title}»:`, error.message);
        killProcess(track);
        queue.songs.shift();
        queue.playing = null;
        return playNext(guildId);
    }
}

/**
 * Добавить трек в очередь и запустить воспроизведение, если очередь пустая.
 */
async function play(guild, voiceChannel, textChannel, track) {
    const queue = ensureQueue(guild, voiceChannel, textChannel);
    cancelIdleLeave(queue);
    queue.songs.push(track);
    if (!queue.playing) await playNext(guild.id);
    return queue;
}

function skip(guildId) {
    const queue = queues.get(guildId);
    if (!queue || queue.playing === null) return null;
    const skipped = queue.playing;
    queue.player.stop();
    return skipped;
}

function stop(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return false;
    queue.songs = [];
    killProcess(queue.playing);
    queue.playing = null;
    queue.resource = null;
    try { queue.player.stop(true); } catch {}
    destroy(guildId);
    return true;
}

function destroy(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return;
    queue.destroyed = true;
    cancelIdleLeave(queue);
    killProcess(queue.playing);
    try { queue.player.stop(true); } catch {}
    try { queue.connection.destroy(); } catch {}
    queues.delete(guildId);
}

function destroyAll() {
    for (const guildId of [...queues.keys()]) destroy(guildId);
}

function pause(guildId) {
    const queue = queues.get(guildId);
    if (!queue || queue.player.state.status !== AudioPlayerStatus.Playing) return false;
    return queue.player.pause();
}

function resume(guildId) {
    const queue = queues.get(guildId);
    if (!queue || queue.player.state.status !== AudioPlayerStatus.Paused) return false;
    return queue.player.unpause();
}

function toggle(guildId) {
    const queue = queues.get(guildId);
    if (!queue) return null;
    if (queue.player.state.status === AudioPlayerStatus.Playing) {
        queue.player.pause();
        return 'paused';
    }
    if (queue.player.state.status === AudioPlayerStatus.Paused) {
        queue.player.unpause();
        return 'playing';
    }
    return null;
}

function setVolume(guildId, volume) {
    const queue = queues.get(guildId);
    if (!queue) return null;
    queue.volume = Math.min(2, Math.max(0.05, Number(volume) || 1));
    if (queue.resource?.volume) queue.resource.volume.setVolume(queue.volume);
    return queue.volume;
}

function nowPlayingEmbed(queue) {
    const track = queue?.playing || queue?.songs?.[0];
    if (!track) return stoppedEmbed();

    const duration = track.duration || 0;
    const played = queue?.resource?.playbackDuration || 0;
    const title = track.webpageUrl
        ? `**[${cleanTitle(track.title)}](${track.webpageUrl})**`
        : `**${cleanTitle(track.title)}**`;
    const line = duration > 0
        ? `${progressBar(played, duration)} \`${formatDuration(played / 1000)} / ${formatDuration(duration)}\``
        : `${progressBar(0, 0)} \`поток\``;

    const embed = new EmbedBuilder()
        .setColor(COLORS.white)
        .setTitle(`${BRAND} // NOW PLAYING`)
        .setDescription(`${title}\n${line}`)
        .addFields(
            { name: 'Запросил', value: track.requestedBy || 'неизвестно', inline: true },
            { name: 'В очереди', value: String(Math.max(0, (queue?.songs?.length || 1) - 1)), inline: true },
            { name: 'Громкость', value: `${Math.round((queue?.volume ?? 1) * 100)}%`, inline: true },
        );
    return embed;
}

function queueEmbed(queue) {
    const songs = queue?.songs || [];
    if (songs.length === 0) return stoppedEmbed('Очередь пуста.');

    const lines = songs.slice(0, 10).map((track, index) => {
        const prefix = index === 0 ? '▶️' : `${index}.`;
        return `${prefix} **${cleanTitle(track.title)}** — ${track.requestedBy || 'неизвестно'}`;
    });
    if (songs.length > 10) lines.push(`…и ещё ${songs.length - 10}`);

    return new EmbedBuilder()
        .setColor(COLORS.silver)
        .setTitle(`${BRAND} // QUEUE`)
        .setDescription(lines.join('\n'))
        .addFields({ name: 'Всего треков', value: String(songs.length), inline: true });
}

function stoppedEmbed(description = 'Воспроизведение остановлено.') {
    return new EmbedBuilder()
        .setColor(COLORS.muted)
        .setTitle(`${BRAND} // AUDIO`)
        .setDescription(description);
}

function controlsRow() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('music_toggle').setLabel('Пауза / Плей').setEmoji('⏯️').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('music_skip').setLabel('Пропустить').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('music_queue').setLabel('Очередь').setEmoji('📜').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('music_stop').setLabel('Стоп').setEmoji('⏹️').setStyle(ButtonStyle.Danger),
    );
}

async function resolveYoutubeInfo(input) {
    const source = isUrl(input) ? input : `ytsearch1:${input}`;
    const request = youtubeDl(source, {
        dumpSingleJson: true,
        skipDownload: true,
        noPlaylist: true,
        noWarnings: true,
        noCallHome: true,
        noCheckCertificates: true,
        format: 'bestaudio/best',
        retries: 2,
        socketTimeout: 15,
    });

    const killer = setTimeout(() => {
        try { request.kill('SIGKILL'); } catch {}
    }, YT_TIMEOUT_MS);
    if (typeof killer.unref === 'function') killer.unref();

    try {
        const info = await request;
        const entry = info?.entries?.[0] || info;
        if (!entry || !entry.webpage_url) throw new Error('Ничего не найдено');

        return {
            source: entry.webpage_url,
            webpageUrl: entry.webpage_url,
            title: cleanTitle(entry.title || entry.fulltitle || 'YouTube'),
            duration: Number(entry.duration) || 0,
            uploader: entry.uploader || entry.channel || null,
            type: 'youtube',
        };
    } finally {
        clearTimeout(killer);
    }
}

async function resolveTrack(input, requestedBy) {
    const value = String(input || '').trim();
    if (!value) throw new Error('Пустой запрос');

    if (isYouTubeUrl(value)) {
        const info = await resolveYoutubeInfo(value);
        return { ...info, requestedBy };
    }

    if (isUrl(value)) {
        let title = 'Прямая ссылка';
        try {
            const parsed = new URL(value);
            title = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || parsed.hostname);
        } catch {}
        return { source: value, title: cleanTitle(title), duration: 0, type: 'url', requestedBy };
    }

    const info = await resolveYoutubeInfo(value);
    return { ...info, requestedBy };
}

function fileTrack(track, requestedBy) {
    return {
        source: track.path,
        title: cleanTitle(track.originalName || track.filename || 'Трек'),
        duration: 0,
        type: 'file',
        requestedBy,
    };
}

module.exports = {
    getQueue,
    play,
    skip,
    stop,
    pause,
    resume,
    toggle,
    setVolume,
    destroy,
    destroyAll,
    nowPlayingEmbed,
    queueEmbed,
    stoppedEmbed,
    controlsRow,
    resolveTrack,
    resolveYoutubeInfo,
    fileTrack,
    isUrl,
    isYouTubeUrl,
    formatDuration,
    cleanTitle,
};
