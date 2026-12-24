const { EmbedBuilder } = require('discord.js');
const shopManager = require('../config/shopManager');
function shopFor(message){ return (message && message.guild && shopManager.forGuild) ? shopManager.forGuild(message.guild.id) : shopManager; }
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const cosmeticRolesManager = require('../config/cosmeticRolesManager');
function cosmetics(message){ const m = (message && message.guild && cosmeticRolesManager.forGuild) ? cosmeticRolesManager.forGuild(message.guild.id) : cosmeticRolesManager; return m; }

function fmt(n) { return Number(n || 0).toLocaleString('ru-RU'); }

module.exports = {
    name: 'shop',
    aliases: ['магазин'],
    description: 'Показать магазин ролей и предметов',
    async execute(message) {
        const shop = shopFor(message).getShop();
        const balance = eco(message).getUserBalance(message.author.id);

        const itemLines = shop.items.length
            ? shop.items.map((item) =>
                `${item.emoji || '🎁'} **${item.name}** — **${fmt(item.price)}** монет\n` +
                `└ ID: \`${item.id}\` • ${item.description || 'Без описания'}`).join('\n\n')
            : 'Пока пусто.';

        const cosmeticLines = cosmetics(message).getPlans().map((plan) => {
            const active = cosmetics(message).getActivePurchase(message.author.id, plan.id);
            const status = active ? ` (у тебя активна до ${new Date(active.expiresAt).toLocaleDateString('ru-RU')})` : '';
            return `${plan.emoji} **${plan.name}** — **${fmt(plan.price)}** / 30 дней\n└ Купить: \`!buy ${plan.id}\`${status}`;
        }).join('\n\n');

        const personal = cosmetics(message).getActivePersonal(message.author.id);
        const personalLine = `✨ **Личная роль** — **${fmt(cosmetics(message).PERSONAL_PRICE)}** / 30 дней\n`
            + `└ Купить/продлить: \`!buy personal #цвет Название\`\n`
            + `└ Пример: \`!buy personal #9bd1ff Котик\``
            + (personal ? `\n└ У тебя активна: **${personal.name}** до ${new Date(personal.expiresAt).toLocaleDateString('ru-RU')}` : '');

        const oldRoleLines = shop.roles.length
            ? shop.roles.map((role) => `🎭 **${role.name}** — **${fmt(role.price)}** монет (разовая)`).join('\n')
            : '';

        const embed = new EmbedBuilder()
            .setColor(0xe8e8ef)
            .setTitle('🛒 Магазин')
            .setDescription(`Твой баланс: **${fmt(balance)}** монет`)
            .addFields(
                { name: '🎭 Магазинные роли (30 дней, можно несколько)', value: cosmeticLines + '\n\n' + personalLine, inline: false },
                { name: '🎁 Предметы', value: itemLines, inline: false },
            )
            .setFooter({ text: 'Покупка: !buy <id> • Личная роль: !buy personal #цвет Название' });

        if (oldRoleLines) {
            embed.addFields({ name: '📦 Другие роли', value: oldRoleLines, inline: false });
        }

        await message.reply({ embeds: [embed] });
    },
};
