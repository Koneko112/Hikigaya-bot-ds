const { PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const { addChannel } = require('../utils/simpleTelegram');

module.exports = {
    name: 'tg-track',
    aliases: ['телеграм-трек'],
    description: 'Отслеживать Telegram канал: !tg-track @канал [#канал]',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
            return message.reply('❌ Нужны права администратора.');
        }

        const username = (args[0] || '').replace('@', '').trim();
        if (!username) {
            return message.reply('❌ Формат: `!tg-track @канал #канал-для-постов`');
        }

        const discordChannel = message.mentions.channels.first() || message.channel;
        const result = await addChannel(username, discordChannel.id);

        if (!result.ok) {
            return message.reply(`❌ ${result.error}`);
        }

        return message.reply(
            `✅ Теперь отслеживаю Telegram-канал **@${username}**\n` +
            `📢 Посты будут появляться в ${discordChannel}.\n` +
            `_Старые посты не пересылаются._`,
        );
    },
};
