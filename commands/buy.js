const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
const shopManager = require('../config/shopManager');

module.exports = {
    name: 'buy',
    aliases: ['купить'],
    description: 'Купить предмет из магазина: !buy <id>',
    async execute(message, args) {
        const itemId = Number.parseInt(args[0], 10);
        if (!Number.isFinite(itemId)) {
            return message.reply('❌ Укажи ID товара: `!buy <id>`');
        }

        const item = shopManager.getItem(itemId);
        if (!item) {
            return message.reply('❌ Такого товара нет в магазине. Посмотри `!shop`');
        }

        // Проверка и списание — одна атомарная операция.
        if (!economyManager.trySpend(message.author.id, item.price)) {
            return message.reply(`❌ Недостаточно монет! Нужно **${item.price}**.`);
        }

        try {
            economyManager.addToInventory(message.author.id, {
                id: item.id,
                name: item.name,
                price: item.price,
                purchasedAt: new Date().toISOString(),
            });
        } catch (error) {
            economyManager.addBalance(message.author.id, item.price);
            throw error;
        }

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('🛒 Покупка успешна')
            .setDescription(`Ты купил **${item.name}** за **${item.price}** монет!`)
            .addFields({ name: 'Баланс', value: `${economyManager.getUserBalance(message.author.id)} монет` });

        await message.reply({ embeds: [embed] });
    },
};
