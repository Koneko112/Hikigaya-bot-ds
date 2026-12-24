const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');

module.exports = {
    name: 'баланс',
    aliases: ['balance', 'bal', 'бал'],
    description: 'Показать баланс',
    async execute(message) {
        const target = message.mentions.users.first() || message.author;
        const data = (economyManager.forGuild ? economyManager.forGuild(message.guild.id) : economyManager).getUserData(target.id);

        const embed = new EmbedBuilder()
            .setColor(0xe8e8ef)
            .setTitle(`💰 Баланс — ${target.username}`)
            .setThumbnail(target.displayAvatarURL({ size: 128 }))
            .addFields(
                { name: 'Кошелёк', value: `**${data.balance || 0}** монет`, inline: true },
                { name: 'Всего заработано', value: `**${data.total_earned || 0}**`, inline: true },
                { name: 'Всего потрачено', value: `**${data.total_spent || 0}**`, inline: true },
            )
            .setFooter({ text: 'Заработай ещё: !work и !daily' });

        await message.reply({ embeds: [embed] });
    },
};
