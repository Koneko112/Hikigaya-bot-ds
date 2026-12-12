const { EmbedBuilder } = require('discord.js');
const shopManager = require('../config/shopManager');
const economyManager = require('../config/economyManager');

module.exports = {
    name: 'shop',
    aliases: ['магазин'],
    description: 'Показать магазин сервера',
    async execute(message) {
        const shop = shopManager.getShop();
        const balance = economyManager.getUserBalance(message.author.id);

        const itemLines = shop.items.length
            ? shop.items.map((item) =>
                `${item.emoji || '📦'} **${item.name}** — **${item.price}** монет\n` +
                `└ ID: \`${item.id}\` • ${item.description || 'Без описания'}`).join('\n\n')
            : 'Пока пусто';

        const roleLines = shop.roles.length
            ? shop.roles.map((role) => `🎭 **${role.name}** — **${role.price}** монет`).join('\n')
            : 'Пока пусто';

        const embed = new EmbedBuilder()
            .setColor(0xe8e8ef)
            .setTitle('🛒 Магазин')
            .setDescription(`Твой баланс: **${balance}** монет`)
            .addFields(
                { name: '📦 Предметы', value: itemLines, inline: false },
                { name: '🎭 Роли', value: roleLines, inline: false },
            )
            .setFooter({ text: 'Купить предмет: !buy <id> • Роли покупаются на сайте' });

        await message.reply({ embeds: [embed] });
    },
};
