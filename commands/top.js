const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');

module.exports = {
    name: 'top',
    aliases: ['лидеры', 'топ', 'leaderboard'],
    description: 'Топ-10 богачей сервера',
    async execute(message) {
        const top = economyManager.getLeaderboard(10);

        if (top.length === 0) {
            return message.reply('📊 Пока нет ни одного игрока с балансом. Начни с `!daily`!');
        }

        const medals = ['🥇', '🥈', '🥉'];
        const lines = top.map((entry, index) => {
            const place = medals[index] || `**${index + 1}.**`;
            return `${place} <@${entry.id}> — **${entry.balance}** монет`;
        });

        const embed = new EmbedBuilder()
            .setColor(0xe8e8ef)
            .setTitle('🏆 Топ богачей')
            .setDescription(lines.join('\n'))
            .setFooter({ text: `Всего участников: ${economyManager.getAllUsers().length}` });

        await message.reply({ embeds: [embed] });
    },
};
