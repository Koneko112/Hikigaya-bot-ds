const fs = require('fs');
const path = require('path');
const music = require('../utils/musicManager');
const { createEmbed, COLORS } = require('../utils/embeds');

const TRACKS_FILE = path.join(__dirname, '..', 'data', 'user-tracks.json');

function loadUserTracks(userId) {
    try {
        if (!fs.existsSync(TRACKS_FILE)) return [];
        const data = JSON.parse(fs.readFileSync(TRACKS_FILE, 'utf8'));
        return Array.isArray(data[userId]) ? data[userId] : [];
    } catch (error) {
        console.error('Не удалось прочитать user-tracks.json:', error.message);
        return [];
    }
}

function findUploaded(tracks, query) {
    const needle = query.toLowerCase().trim();
    if (!needle) return tracks[tracks.length - 1] || null;
    return tracks.find((track) => String(track.originalName || track.filename || '').toLowerCase().includes(needle)) || null;
}

module.exports = {
    name: 'play',
    aliases: ['играть', 'плей', 'p', 'play-uploaded'],
    description: 'Играть загруженный трек: !play [название]',
    cooldown: 2,
    async execute(message, args, client) {
        const voiceChannel = message.member?.voice?.channel;
        if (!voiceChannel) {
            return message.reply('❌ Сначала зайди в голосовой канал.');
        }

        const me = message.guild.members.me;
        const permissions = voiceChannel.permissionsFor(me);
        if (me.voice.channelId && me.voice.channelId !== voiceChannel.id) {
            return message.reply('❌ Я уже играю в другом голосовом канале. Сначала останови музыку там.');
        }
        if (permissions && !permissions.has('Connect')) {
            return message.reply('❌ У меня нет права подключаться к этому каналу.');
        }
        if (permissions && !permissions.has('Speak')) {
            return message.reply('❌ У меня нет права говорить в этом канале.');
        }
        if (voiceChannel.full && !voiceChannel.joinable) {
            return message.reply('❌ Голосовой канал заполнен.');
        }

        const attachment = message.attachments?.first?.();
        const query = args.join(' ').trim();
        const requestedBy = message.author.tag || message.author.username;
        const tracks = loadUserTracks(message.author.id);

        let track = null;

        if (attachment) {
            if (attachment.size > 25 * 1024 * 1024) {
                return message.reply('❌ Вложение больше 25 МБ. Загрузи трек через сайт.');
            }
            track = music.attachmentTrack(attachment, requestedBy);
        } else {
            const uploaded = findUploaded(tracks, query);
            if (!uploaded) {
                return message.reply({
                    embeds: [createEmbed({
                        title: 'HIKIGAYA // AUDIO',
                        description: query
                            ? `❌ Среди твоих загрузок нет трека с названием «${query}».`
                            : '❌ У тебя пока нет загруженных треков.',
                        color: COLORS.danger,
                        section: 'AUDIO',
                    })],
                });
            }
            track = music.fileTrack(uploaded, requestedBy);
        }

        const existing = music.getQueue(message.guildId);
        const wasPlaying = Boolean(existing?.playing);

        try {
            const queue = await music.play(message.guild, voiceChannel, message.channel, track);

            if (wasPlaying) {
                return message.reply({
                    embeds: [createEmbed({
                        title: 'HIKIGAYA // QUEUE',
                        description: `➕ **${music.cleanTitle(track.title)}** добавлен в очередь.\nПозиция: **${queue.songs.length}**`,
                        color: COLORS.silver,
                        section: 'AUDIO',
                    })],
                    components: [music.controlsRow()],
                });
            }

            return message.reply({
                embeds: [music.nowPlayingEmbed(queue)],
                components: [music.controlsRow()],
            });
        } catch (error) {
            console.error('❌ Ошибка запуска музыки:', error);
            return message.reply('❌ Не удалось подключиться к голосовому каналу. Проверь права бота.');
        }
    },
};
