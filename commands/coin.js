const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const settings = require('../config/settings');

const MIN_BET = 10;

module.exports = {
    name: 'coin',
    aliases: ['coinflip', 'монетка', 'орел'],
    description: 'Орёл или решка: !coin <ставка> [орел/решка]',
    cooldown: 3,
    async execute(message, args) {
        const bet = Number.parseInt(args[0], 10);
        if (!Number.isFinite(bet) || bet < MIN_BET) {
            return message.reply(`❌ Использование: \`!coin <ставка> [орел/решка]\`. Минимальная ставка — **${MIN_BET}** монет.`);
        }
        if (bet > settings.maxBet) {
            return message.reply(`❌ Максимальная ставка — **${settings.maxBet}** монет.`);
        }

        const choiceRaw = String(args[1] || 'орел').toLowerCase();
        const choice = ['решка', 'reshka', 'tails', 't'].includes(choiceRaw) ? 'решка' : 'орел';

        if (!eco(message).trySpend(message.author.id, bet)) {
            return message.reply('❌ Недостаточно монет для ставки!');
        }

        const result = Math.random() < 0.5 ? 'орел' : 'решка';
        const win = result === choice;
        const payout = win ? bet * 2 : 0;
        if (payout > 0) eco(message).addBalance(message.author.id, payout);

        const embed = new EmbedBuilder()
            .setColor(win ? 0xd8ffe9 : 0xff6b6b)
            .setTitle('🪙 Монетка')
            .setDescription(`Ты выбрал: **${choice}**\nВыпало: **${result}**\n\n${win ? '✅ Ты выиграл!' : '❌ Ты проиграл!'}`)
            .addFields(
                { name: 'Ставка', value: String(bet), inline: true },
                { name: win ? 'Выигрыш' : 'Потеря', value: win ? `+${bet}` : `-${bet}`, inline: true },
                { name: 'Баланс', value: String(eco(message).getUserBalance(message.author.id)), inline: true },
            );

        await message.reply({ embeds: [embed] });
    },
};
