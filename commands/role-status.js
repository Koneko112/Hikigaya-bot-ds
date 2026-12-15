const { EmbedBuilder } = require('discord.js');
const paidRoles = require('../config/paidRolesManager');
const cosmeticRoles = require('../config/cosmeticRolesManager');

function fmtDate(value) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU');
}

module.exports = {
    name: 'role-status',
    aliases: ['статусроли', 'roles'],
    description: 'Показать статус твоих платных/магазинных ролей',
    async execute(message) {
        const userId = message.author.id;
        const lines = [];

        const adminPurchase = paidRoles.getPurchase(userId);
        if (adminPurchase && new Date(adminPurchase.expiresAt).getTime() > Date.now()) {
            const plan = paidRoles.getPlan(adminPurchase.planId);
            const role = message.guild.roles.cache.get(adminPurchase.roleId);
            lines.push(`🛡️ **Админская роль:** ${role?.name || plan?.name || 'Роль'} — до **${fmtDate(adminPurchase.expiresAt)}**`);
        }

        const personal = cosmeticRoles.getActivePersonal(userId);
        if (personal) {
            lines.push(`✨ **Личная роль:** ${personal.name} — до **${fmtDate(personal.expiresAt)}**`);
        }

        const cosmetic = cosmeticRoles.getUserPurchases(userId)
            .filter((p) => new Date(p.expiresAt).getTime() > Date.now());
        for (const purchase of cosmetic) {
            const plan = cosmeticRoles.getPlan(purchase.planId);
            lines.push(`${plan?.emoji || '🎭'} **${plan?.name || purchase.roleName || purchase.planId}** — до **${fmtDate(purchase.expiresAt)}**`);
        }

        if (!lines.length) {
            return message.reply('У тебя нет активных покупных ролей. Посмотреть магазин: `!shop`');
        }

        const embed = new EmbedBuilder()
            .setColor(0xe8e8ef)
            .setTitle('🎭 Твои роли')
            .setDescription(lines.join('\n'))
            .setFooter({ text: 'Продлить/купить можно через !shop и !buy' });

        await message.reply({ embeds: [embed] });
    },
};
