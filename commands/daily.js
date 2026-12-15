const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
const configManager = require('../config/configManager');
const winter = require('../config/winterManager');

function formatMs(ms) {
    const totalMinutes = Math.ceil(ms / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours > 0) return `${hours} ч ${minutes} мин`;
    return `${minutes} мин`;
}

module.exports = {
    name: 'daily',
    aliases: ['дейли', 'бонус'],
    description: 'Забрать ежедневный бонус',
    async execute(message) {
        const userId = message.author.id;
        const config = configManager.getConfig();
        const amount = Number(config.economy?.dailyAmount) || 100;

        const result = economyManager.claimDaily(userId, amount);
        if (result.ok) {
            try { winter.bump(userId, 'daily', 1); } catch (e) { console.error('[winter] daily bump:', e.message); }
        }

        if (!result.ok) {
            const embed = new EmbedBuilder()
                .setColor(0xff6b6b)
                .setTitle('⏳ Бонус уже получен')
                .setDescription(`Возвращайся через **${formatMs(result.msLeft)}**.`);
            return message.reply({ embeds: [embed] });
        }

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('🎁 Ежедневный бонус!')
            .setDescription(`Ты получил **${result.amount}** монет!\nТекущий баланс: **${result.balance}** монет.`)
            .setFooter({ text: 'Следующий бонус через 24 часа · ❄️ Зимний квест: !nw' });

        await message.reply({ embeds: [embed] });
    },
};
