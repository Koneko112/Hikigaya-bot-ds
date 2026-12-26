const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return (message && message.guild && economyManager.forGuild) ? economyManager.forGuild(message.guild.id) : economyManager; }
const configManager = require('../config/configManager');
const winterManager = require('../config/winterManager');
function winterFor(message){ return (message && message.guild && winterManager.forGuild) ? winterManager.forGuild(message.guild.id) : winterManager; }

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
        const config = (configManager.forGuild ? configManager.forGuild(message.guild.id) : configManager).getConfig();
        const amount = Number(config.economy?.dailyAmount) || 100;

        const result = eco(message).claimDaily(userId, amount);
        if (result.ok) {
            try { winterFor(message).bump(userId, 'daily', 1); } catch (e) { console.error('[winter] daily bump:', e.message); }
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
