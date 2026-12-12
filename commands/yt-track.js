const { PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const { addChannel } = require('../utils/youtubeRSS');

module.exports = {
    name: 'yt-track',
    aliases: ['ютуб-трек'],
    description: 'Отслеживать YouTube канал: !yt-track <channel_id> <название>',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
            return message.reply('❌ Нужны права администратора.');
        }

        const channelId = args[0];
        const channelName = args.slice(1).join(' ') || channelId;

        if (!channelId) {
            return message.reply(
                '❌ Формат: `!yt-track CHANNEL_ID Название`\n\n' +
                '**Где взять CHANNEL_ID?**\n' +
                '1. Открой канал на YouTube\n' +
                '2. В URL найди `youtube.com/channel/UC...` — это и есть ID\n' +
                'Для ссылок вида `youtube.com/@username` ID можно узнать через сервисы поиска Channel ID.',
            );
        }

        const result = await addChannel({
            channelId,
            channelName,
            discordChannelId: message.channel.id,
        });

        if (!result.ok) {
            return message.reply(`❌ ${result.error}`);
        }

        return message.reply(
            `✅ Теперь отслеживаю YouTube-канал **${channelName}**\n` +
            `🆔 ID: \`${channelId}\`\n` +
            `📢 Новые видео будут появляться в этом канале.\n` +
            `_Старые видео не пересылаются._`,
        );
    },
};
