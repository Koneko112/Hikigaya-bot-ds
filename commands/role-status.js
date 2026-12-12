const { EmbedBuilder } = require('discord.js');
const paidRoles = require('../config/paidRolesManager');

module.exports = {
    name: 'role-status',
    aliases: ['статусроли'],
    description: 'Показать статус твоей платной роли',
    async execute(message) {
        const purchase = paidRoles.getPurchase(message.author.id);
        if (!purchase) {
            return message.reply('❌ У тебя нет платной роли.');
        }

        const plan = paidRoles.getPlan(purchase.planId);
        if (!plan) {
            return message.reply('❌ План больше не существует.');
        }

        const role = message.guild.roles.cache.get(purchase.roleId);
        const expiresAt = new Date(purchase.expiresAt);
        const now = new Date();

        if (expiresAt < now) {
            return message.reply(`⏰ Роль "${role ? role.name : plan.name}" истекла.`);
        }

        const daysLeft = Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24));

        const embed = new EmbedBuilder()
            .setTitle('🎭 Статус роли')
            .setColor(role?.color || 0xe8e8f0)
            .addFields(
                { name: 'Роль', value: role?.name || plan.name, inline: true },
                { name: 'Осталось', value: `${daysLeft} дн.`, inline: true },
                { name: 'Права', value: (plan.permissions || []).join(', ') || 'Нет', inline: false },
            )
            .setFooter({ text: `Истекает: ${expiresAt.toLocaleDateString('ru-RU')}` });

        await message.reply({ embeds: [embed] });
    },
};
