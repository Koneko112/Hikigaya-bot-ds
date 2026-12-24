const { PermissionFlagsBits } = require('discord.js');
const economyManager = require('../config/economyManager');
const settings = require('../config/settings');
const { logAction } = require('../utils/modlog');

module.exports = {
    name: 'give',
    aliases: ['выдать'],
    description: 'Выдать монеты: !give @user <сумма>',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.Administrator)) {
            return message.reply('❌ Нужны права администратора.');
        }

        const user = message.mentions.users.first();
        const amount = Number.parseInt(args[1], 10);

        if (!user) return message.reply('❌ Упомяни пользователя: `!give @user 100`');
        if (!Number.isFinite(amount) || amount <= 0) return message.reply('❌ Укажи положительную сумму.');

        const balance = (economyManager.forGuild ? economyManager.forGuild(message.guild.id) : economyManager).addBalance(user.id, amount);
        await message.reply(`✅ Выдано **${amount}** монет пользователю ${user}. Его баланс: **${balance}**.`);

        await logAction(message.guild, {
            title: '💰 Выдача монет',
            color: 0xd8ffe9,
            fields: [
                { name: 'Пользователь', value: `${user.tag} (${user.id})`, inline: true },
                { name: 'Сумма', value: `+${amount}`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
            ],
        });
    },
};
