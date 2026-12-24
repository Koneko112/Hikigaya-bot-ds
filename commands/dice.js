const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const settings = require('../config/settings');

const MIN_BET = 5;

module.exports = {
    name: 'dice',
    aliases: ['кости', 'кубик'],
    description: 'Игра в кости: !dice <ставка>',
    cooldown: 3,
    async execute(message, args) {
        const bet = Number.parseInt(args[0], 10);

        if (!Number.isFinite(bet) || bet < MIN_BET) {
            return message.reply(`❌ Минимальная ставка — **${MIN_BET}** монет.`);
        }
        if (bet > settings.maxBet) {
            return message.reply(`❌ Максимальная ставка — **${settings.maxBet}** монет.`);
        }

        if (!eco(message).trySpend(message.author.id, bet)) {
            return message.reply('❌ Недостаточно монет для ставки!');
        }

        const playerRoll = Math.floor(Math.random() * 6) + 1;
        const botRoll = Math.floor(Math.random() * 6) + 1;

        let payout = 0;
        let resultText = '';

        if (playerRoll > botRoll) {
            payout = bet * 2; // ставка + выигрыш
            resultText = '✅ Ты выиграл!';
        } else if (playerRoll < botRoll) {
            resultText = '❌ Ты проиграл!';
        } else {
            payout = bet; // возврат ставки
            resultText = '🤝 Ничья — ставка возвращена.';
        }

        if (payout > 0) eco(message).addBalance(message.author.id, payout);

        const embed = new EmbedBuilder()
            .setColor(payout > bet ? 0xd8ffe9 : payout === bet ? 0xe8e8ef : 0xff6b6b)
            .setTitle('🎲 Игра в кости')
            .setDescription(`Твой бросок: **${playerRoll}**\nБросок бота: **${botRoll}**\n\n${resultText}`)
            .addFields(
                { name: 'Ставка', value: `${bet}`, inline: true },
                { name: 'Баланс', value: `${eco(message).getUserBalance(message.author.id)}`, inline: true },
            );

        await message.reply({ embeds: [embed] });
    },
};
