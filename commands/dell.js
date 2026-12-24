const economyManager = require('../config/economyManager');
const settings = require('../config/settings');
const { PermissionFlagsBits } = require('discord.js');
const { logAction } = require('../utils/modlog');

module.exports = {
    name: 'dell',
    aliases: ['забрать', 'снять'],
    description: 'Забрать монеты: !dell @user <сумма>',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
            return message.reply('❌ Нужны права администратора.');
        }

        const user = message.mentions.users.first();
        const amount = Number.parseInt(args[1], 10);

        if (!user) return message.reply('❌ Упомяни пользователя: `!dell @user 100`');
        if (!Number.isFinite(amount) || amount <= 0) return message.reply('❌ Укажи положительную сумму.');

        const balance = (economyManager.forGuild ? economyManager.forGuild(message.guild.id) : economyManager).addBalance(user.id, -amount);
        await message.reply(`✅ Забрано до **${amount}** монет у ${user}. Его баланс: **${balance}**.`);

        await logAction(message.guild, {
            title: '💸 Списание монет',
            color: 0xff6b6b,
            fields: [
                { name: 'Пользователь', value: `${user.tag} (${user.id})`, inline: true },
                { name: 'Сумма', value: `-${amount}`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
            ],
        });
    },
};
