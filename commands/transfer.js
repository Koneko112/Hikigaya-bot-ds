const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const settings = require('../config/settings');

module.exports = {
    name: 'transfer',
    aliases: ['перевод', 'перевести'],
    description: 'Перевести монеты: !transfer @user <сумма>',
    cooldown: 5,
    async execute(message, args) {
        const target = message.mentions.users.first();
        if (!target) {
            return message.reply('❌ Укажи получателя: `!transfer @user 100`');
        }
        if (target.bot) {
            return message.reply('❌ Ботам переводить монеты нельзя.');
        }
        if (target.id === message.author.id) {
            return message.reply('❌ Нельзя перевести монеты самому себе.');
        }

        const amount = Number.parseInt(args[1], 10);
        if (!Number.isFinite(amount) || amount < settings.transferMin) {
            return message.reply(`❌ Сумма должна быть не меньше **${settings.transferMin}**.`);
        }
        if (amount > settings.transferMax) {
            return message.reply(`❌ Максимум за перевод — **${settings.transferMax}** монет.`);
        }

        const result = eco(message).transfer(message.author.id, target.id, amount);
        if (!result.ok) {
            return message.reply(`❌ ${result.error}`);
        }

        const embed = new EmbedBuilder()
            .setColor(0xc9c9d4)
            .setTitle('💸 Перевод выполнен')
            .setDescription(`${message.author} перевёл **${amount}** монет ${target}`)
            .addFields(
                { name: 'Твой баланс', value: `${result.fromBalance}`, inline: true },
                { name: 'Баланс получателя', value: `${result.toBalance}`, inline: true },
            );

        await message.reply({ embeds: [embed] });
    },
};
