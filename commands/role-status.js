const { EmbedBuilder } = require('discord.js');
const paidRolesManager = require('../config/paidRolesManager');
const cosmeticRolesManager = require('../config/cosmeticRolesManager');
function paid(message){ return (message && message.guild && paidRolesManager.forGuild) ? paidRolesManager.forGuild(message.guild.id) : paidRolesManager; }
function cosmetics(message){ return (message && message.guild && cosmeticRolesManager.forGuild) ? cosmeticRolesManager.forGuild(message.guild.id) : cosmeticRolesManager; }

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

        const adminPurchase = paid(message).getPurchase(userId);
        if (adminPurchase && new Date(adminPurchase.expiresAt).getTime() > Date.now()) {
            const plan = paid(message).getPlan(adminPurchase.planId);
            const role = message.guild.roles.cache.get(adminPurchase.roleId);
            lines.push(`🛡️ **Админская роль:** ${role?.name || plan?.name || 'Роль'} — до **${fmtDate(adminPurchase.expiresAt)}**`);
        }

        const personal = cosmetics(message).getActivePersonal(userId);
        if (personal) {
            lines.push(`✨ **Личная роль:** ${personal.name} — до **${fmtDate(personal.expiresAt)}**`);
        }

        const cosmetic = cosmetics(message).getUserPurchases(userId)
            .filter((p) => new Date(p.expiresAt).getTime() > Date.now());
        for (const purchase of cosmetic) {
            const plan = cosmetics(message).getPlan(purchase.planId);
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
