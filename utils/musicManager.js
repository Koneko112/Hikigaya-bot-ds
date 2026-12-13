/**
 * Музыкальный движок HIKIGAYA.
 *
 * Умеет:
 *  - играть загруженные файлы;
 *  - играть вложения из Discord;
 *  - держать очередь, паузу, громкость и нормально переподключаться к голосу.
 */
const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus,
    VoiceConnectionStatus,
    entersState,
    NoSubscriberBehavior,
} = require('@discordjs/voice');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { createReadStream, existsSync, statSync } = require('fs');
const { COLORS, BRAND, progressBar, formatDuration } = require('./embeds');
const { resolveUploadPath } = require('../config/paths');
const cloud = require('./cloudStore');

const queues = new Map();
const IDLE_LEAVE_MS = 2 * 60 * 1000;

function getQueue(guildId) {
    return queues.get(guildId) || null;
}

function cleanTitle(value) {
    return String(value || 'Без названия')
        .replace(/[\r\n]+/g, ' ')
        .slice(0, 120);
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

    queue.playing = null;
    queue.resource = null;

    if (queue.songs.length > 0) queue.songs.shift();

    if (queue.songs.length === 0) {
        scheduleIdleLeave(queue);
        return;
    }

    playNext(guildId);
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
        }

        if (track.type === 'cloud') {
            if (!track.cloudPath) throw new Error('Нет пути к облачному треку');
            input = createReadStream(await cloud.resolveMusicSource(track.cloudPath));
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
    const title = `**${cleanTitle(track.title)}**`;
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

function fileTrack(track, requestedBy) {
    if (track.cloudPath) {
        return {
            source: null,
            cloudPath: track.cloudPath,
            title: cleanTitle(track.originalName || track.filename || 'Трек'),
            duration: 0,
            type: 'cloud',
            requestedBy,
        };
    }
    return {
        source: resolveUploadPath(track.path, track.userId),
        title: cleanTitle(track.originalName || track.filename || 'Трек'),
        duration: 0,
        type: 'file',
        requestedBy,
    };
}

function attachmentTrack(attachment, requestedBy) {
    return {
        source: attachment.url,
        title: cleanTitle(attachment.name || 'Вложение'),
        duration: 0,
        type: 'url',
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
    fileTrack,
    attachmentTrack,
    formatDuration,
    cleanTitle,
};
