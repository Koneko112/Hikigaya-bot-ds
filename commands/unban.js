const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const { logAction, markHandled } = require('../utils/modlog');

module.exports = {
    name: 'unban',
    aliases: ['разбан', 'разбанить'],
    description: 'Разбанить пользователя: !unban <ID|@user> [причина]',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.BanMembers)) {
            return message.reply('❌ У тебя нет права разбанивать.');
        }

        const raw = String(args[0] || '').trim();
        if (!raw) {
            return message.reply('❌ Укажи ID или упомяни пользователя: `!unban 123456789012345678 причина`');
        }

        const match = raw.match(/^(?:<@!?)?(\d{17,20})>?$/);
        if (!match) {
            return message.reply('❌ Нужен ID пользователя или упоминание.');
        }
        const userId = match[1];

        const bans = await message.guild.bans.fetch().catch(() => null);
        const banEntry = bans?.get(userId);
        if (!banEntry) {
            return message.reply('❌ Этот пользователь не забанен на сервере.');
        }

        const reason = args.slice(1).join(' ') || 'Причина не указана';

        try {
            markHandled(`unban:${userId}`);
            await message.guild.members.unban(userId, reason);
        } catch (error) {
            console.error(error);
            return message.reply('❌ Не удалось разбанить пользователя.');
        }

        const target = banEntry.user;

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('🔓 Пользователь разбанен')
            .addFields(
                { name: 'Пользователь', value: `${target.tag}`, inline: true },
                { name: 'Модератор', value: `${message.author}`, inline: true },
                { name: 'Причина', value: reason, inline: false },
            );

        await message.reply({ embeds: [embed] });

        await logAction(message.guild, {
            title: '🔓 Unban',
            color: 0xd8ffe9,
            fields: [
                { name: 'Пользователь', value: `${target.tag} (${target.id})`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
                { name: 'Причина', value: reason, inline: false },
            ],
        });
    },
};
