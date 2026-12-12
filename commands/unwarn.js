const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const warningsManager = require('../config/warningsManager');
const { logAction } = require('../utils/modlog');

module.exports = {
    name: 'unwarn',
    aliases: ['анварн', 'снятьварн'],
    description: 'Снять последнее предупреждение: !unwarn @user',
    async execute(message) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            return message.reply('❌ У тебя нет права снимать предупреждения.');
        }

        const user = message.mentions.users.first();
        if (!user) {
            return message.reply('❌ Упомяни пользователя: `!unwarn @user`');
        }

        const removed = warningsManager.removeLastWarning(message.guildId, user.id);
        if (!removed) {
            return message.reply(`✅ У пользователя ${user.tag} нет предупреждений.`);
        }

        const remaining = warningsManager.getUserWarnings(message.guildId, user.id).length;

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('✅ Предупреждение снято')
            .setDescription(`С пользователя ${user} снято последнее предупреждение.`)
            .addFields(
                { name: 'Снятая причина', value: removed.reason, inline: false },
                { name: 'Осталось предупреждений', value: `${remaining}`, inline: true },
                { name: 'Модератор', value: `${message.author}`, inline: true },
            );

        await message.reply({ embeds: [embed] });

        await logAction(message.guild, {
            title: '✅ Unwarn',
            color: 0xd8ffe9,
            fields: [
                { name: 'Пользователь', value: `${user.tag} (${user.id})`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
                { name: 'Осталось', value: `${remaining}`, inline: true },
            ],
        });
    },
};
