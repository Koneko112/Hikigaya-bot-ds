const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const settings = require('../config/settings');

const SYMBOLS = ['🍒', '🍋', '🍊', '🍇', '⭐', '💎'];
const PAYOUTS = { '💎': 10, '⭐': 5 };
const MIN_BET = 10;

module.exports = {
    name: 'slots',
    aliases: ['слоты'],
    description: 'Слот-машина: !slots <ставка>',
    cooldown: 3,
    async execute(message, args) {
        const bet = Number.parseInt(args[0], 10);

        if (!Number.isFinite(bet) || bet < MIN_BET) {
            return message.reply(`❌ Минимальная ставка — **${MIN_BET}** монет.`);
        }
        if (bet > settings.maxBet) {
            return message.reply(`❌ Максимальная ставка — **${settings.maxBet}** монет.`);
        }

        // Ставка списывается сразу — выплата идёт уже как выигрыш.
        if (!eco(message).trySpend(message.author.id, bet)) {
            return message.reply('❌ Недостаточно монет для ставки!');
        }

        const slots = [0, 0, 0].map(() => SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]);

        let multiplier = 0;
        if (slots[0] === slots[1] && slots[1] === slots[2]) {
            multiplier = PAYOUTS[slots[0]] || 3;
        } else if (slots[0] === slots[1] || slots[1] === slots[2] || slots[0] === slots[2]) {
            multiplier = 1.5;
        }

        const winnings = Math.floor(bet * multiplier);
        if (winnings > 0) eco(message).addBalance(message.author.id, winnings);

        const balance = eco(message).getUserBalance(message.author.id);
        const embed = new EmbedBuilder()
            .setColor(winnings > 0 ? 0xd8ffe9 : 0xff6b6b)
            .setTitle('🎰 Слот-машина')
            .setDescription(`**${slots.join(' | ')}**`)
            .addFields(
                { name: 'Ставка', value: `${bet} монет`, inline: true },
                { name: winnings > 0 ? 'Выигрыш' : 'Итог', value: winnings > 0 ? `+${winnings} (x${multiplier})` : `-${bet}`, inline: true },
                { name: 'Баланс', value: `${balance}`, inline: true },
            );

        await message.reply({ embeds: [embed] });
    },
};
