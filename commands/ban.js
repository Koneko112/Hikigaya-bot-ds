const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const { logAction, markHandled } = require('../utils/modlog');

module.exports = {
    name: 'ban',
    aliases: ['бан', 'забанить'],
    description: 'Забанить пользователя: !ban @user [причина]',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.BanMembers)) {
            return message.reply('❌ У тебя нет права банить.');
        }

        const user = message.mentions.users.first();
        if (!user) {
            return message.reply('❌ Упомяни пользователя: `!ban @user причина`');
        }

        const member = await message.guild.members.fetch(user.id).catch(() => null);
        if (member && !member.bannable) {
            return message.reply('❌ Бот не может забанить этого пользователя (роль выше).');
        }

        const reason = args.slice(1).join(' ') || 'Причина не указана';

        try {
            markHandled(`ban:${user.id}`);
            await message.guild.members.ban(user.id, { reason, deleteMessageSeconds: 0 });
        } catch (error) {
            console.error(error);
            return message.reply('❌ Не удалось забанить пользователя.');
        }

        const embed = new EmbedBuilder()
            .setColor(0xff6b6b)
            .setTitle('🔨 Пользователь забанен')
            .addFields(
                { name: 'Пользователь', value: `${user.tag}`, inline: true },
                { name: 'Модератор', value: `${message.author}`, inline: true },
                { name: 'Причина', value: reason, inline: false },
            );

        await message.reply({ embeds: [embed] });

        await logAction(message.guild, {
            title: '🔨 Ban',
            color: 0xff6b6b,
            fields: [
                { name: 'Пользователь', value: `${user.tag} (${user.id})`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
                { name: 'Причина', value: reason, inline: false },
            ],
        });
    },
};
