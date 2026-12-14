const fs = require('fs');
const music = require('../utils/musicManager');
const { createEmbed, COLORS } = require('../utils/embeds');
const { dataPath } = require('../config/paths');

const TRACKS_FILE = dataPath('user-tracks.json');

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

function selectTracks(tracks, query) {
    if (!tracks.length) return [];
    if (!query) return tracks.slice().reverse();
    const needle = query.toLowerCase().trim();
    return tracks.filter((track) => String(track.originalName || track.filename || '').toLowerCase().includes(needle));
}

module.exports = {
    name: 'play',
    aliases: ['играть', 'плей', 'p', 'play-uploaded'],
    description: 'Играть загруженные треки: !play [название] (без названия — все)',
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

        let playlist = [];

        if (attachment) {
            if (attachment.size > 25 * 1024 * 1024) {
                return message.reply('❌ Вложение больше 25 МБ. Загрузи трек через сайт.');
            }
            playlist = [music.attachmentTrack(attachment, requestedBy)];
        } else {
            const selected = selectTracks(tracks, query);
            if (!selected.length) {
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
            playlist = selected.map((track) => music.fileTrack(track, requestedBy));
        }

        const existing = music.getQueue(message.guildId);
        const wasPlaying = Boolean(existing?.playing);
        const startPosition = existing?.songs?.length || 0;

        try {
            let queue = null;
            for (const track of playlist) {
                queue = await music.play(message.guild, voiceChannel, message.channel, track);
            }

            if (wasPlaying) {
                const added = playlist.length;
                const description = added === 1
                    ? `➕ **${music.cleanTitle(playlist[0].title)}** добавлен в очередь.\nПозиция: **${startPosition + 1}**`
                    : `➕ Добавлено треков: **${added}**\nПозиции: **${startPosition + 1}–${startPosition + added}**`;

                return message.reply({
                    embeds: [createEmbed({
                        title: 'HIKIGAYA // QUEUE',
                        description,
                        color: COLORS.silver,
                        section: 'AUDIO',
                    })],
                    components: [music.controlsRow()],
                });
            }

            const embed = music.nowPlayingEmbed(queue);
            if (playlist.length > 1) {
                embed.setDescription(`${embed.data.description}\nВсего в очереди: **${playlist.length}**`);
            }

            return message.reply({
                embeds: [embed],
                components: [music.controlsRow()],
            });
        } catch (error) {
            console.error('❌ Ошибка запуска музыки:', error);
            return message.reply('❌ Не удалось подключиться к голосовому каналу. Проверь права бота.');
        }
    },
};
