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
    description: 'Играть трек, ссылку или YouTube-запрос: !play <запрос|ссылка>',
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
        let resolving = false;

        try {
            if (attachment) {
                if (attachment.size > 25 * 1024 * 1024) {
                    return message.reply('❌ Вложение больше 25 МБ. Загрузи трек через сайт.');
                }
                track = {
                    source: attachment.url,
                    title: music.cleanTitle(attachment.name || 'Вложение'),
                    duration: 0,
                    type: 'url',
                    requestedBy,
                };
            } else if (!query) {
                const uploaded = findUploaded(tracks, '');
                if (!uploaded) {
                    return message.reply('❌ Укажи запрос или ссылку. Пример: `!play never gonna give you up` или `!play https://youtu.be/...`');
                }
                track = music.fileTrack(uploaded, requestedBy);
            } else {
                const uploaded = findUploaded(tracks, query);
                if (uploaded) {
                    track = music.fileTrack(uploaded, requestedBy);
                } else {
                    resolving = true;
                    track = await music.resolveTrack(query, requestedBy);
                }
            }
        } catch (error) {
            console.error('❌ Ошибка поиска трека:', error.message);
            if (resolving) {
                return message.reply({
                    embeds: [createEmbed({
                        title: 'HIKIGAYA // AUDIO',
                        description: [
                            '❌ Не удалось получить трек с YouTube.',
                            'Возможные причины: возрастное ограничение, приватное видео или защита от ботов.',
                            'Попробуй другую ссылку или загрузи файл через сайт в разделе «Моя музыка».',
                        ].join('\n'),
                        color: COLORS.danger,
                        section: 'AUDIO',
                    })],
                });
            }
            return message.reply(`❌ ${error.message}`);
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
