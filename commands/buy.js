const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const shopManager = require('../config/shopManager');
function shopFor(message){ return (message && message.guild && shopManager.forGuild) ? shopManager.forGuild(message.guild.id) : shopManager; }
const cosmeticRolesManager = require('../config/cosmeticRolesManager');
function cosmetics(message){ const m = (message && message.guild && cosmeticRolesManager.forGuild) ? cosmeticRolesManager.forGuild(message.guild.id) : cosmeticRolesManager; return m; }
const settings = require('../config/settings');

function fmt(n) { return Number(n || 0).toLocaleString('ru-RU'); }

async function ensureManagedRole(guild, { roleId, name, color, reason }) {
    let role = roleId ? guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null) : null;
    if (!role && name) role = guild.roles.cache.find((r) => r.name === name) || null;
    if (role) {
        const patch = {};
        if (name && role.name !== name) patch.name = name;
        if (Number.isFinite(color) && role.color !== color) patch.color = color;
        if (Object.keys(patch).length) await role.edit({ ...patch, reason: reason || 'Обновление роли магазина' }).catch(() => {});
        return role;
    }
    return guild.roles.create({ name, color, reason: reason || 'Покупка роли в магазине', mentionable: false });
}

async function buyCosmeticPlan(message, plan) {
    const userId = message.author.id;
    const active = cosmetics(message).getActivePurchase(userId, plan.id);
    const price = plan.price;
    if (!eco(message).trySpend(userId, price)) {
        return message.reply(`❌ Недостаточно монет. Нужно **${fmt(price)}**, у тебя **${fmt(eco(message).getUserBalance(userId))}**.`);
    }

    let role;
    try {
        role = await ensureManagedRole(message.guild, {
            roleId: active?.roleId,
            name: plan.emoji + ' ' + plan.name,
            color: plan.color,
            reason: 'Магазин: косметическая роль',
        });
        const member = message.member || await message.guild.members.fetch(userId);
        await member.roles.add(role, 'Магазин: покупка/продление косметической роли');
    } catch (error) {
        eco(message).addBalance(userId, price);
        throw error;
    }

    const base = active ? new Date(active.expiresAt).getTime() : Date.now();
    const expiresAt = new Date(Math.max(base, Date.now()) + cosmetics(message).MONTH_MS).toISOString();
    cosmetics(message).setPurchase(userId, {
        planId: plan.id,
        roleId: role.id,
        roleName: role.name,
        price,
        boughtAt: active?.boughtAt || new Date().toISOString(),
        renewedAt: new Date().toISOString(),
        expiresAt,
    });

    const embed = new EmbedBuilder()
        .setColor(plan.color)
        .setTitle(active ? '🔁 Роль продлена' : '✅ Роль куплена')
        .setDescription(`${plan.emoji} **${plan.name}** ${active ? 'продлена' : 'выдана'} на 30 дней.`)
        .addFields(
            { name: 'Цена', value: `${fmt(price)} монет`, inline: true },
            { name: 'Действует до', value: new Date(expiresAt).toLocaleDateString('ru-RU'), inline: true },
            { name: 'Баланс', value: `${fmt(eco(message).getUserBalance(userId))} монет`, inline: true },
        );
    return message.reply({ embeds: [embed] });
}

async function buyPersonal(message, args) {
    const userId = message.author.id;
    const colorArg = args.find((a) => /^#?[0-9a-fA-F]{6}$/.test(a));
    const color = cosmetics(message).parseHexColor(colorArg || '#9bd1ff');
    if (color === null) {
        return message.reply('❌ Укажи цвет в формате HEX. Пример: `!buy personal #9bd1ff Котик`');
    }
    const name = cosmetics(message).sanitizeRoleName(args.filter((a) => a !== colorArg && a.toLowerCase() !== 'personal' && a !== 'личная').join(' '));
    if (!name || name.length < 2) {
        return message.reply('❌ Укажи название роли. Пример: `!buy personal #9bd1ff Котик`');
    }

    const active = cosmetics(message).getActivePersonal(userId);
    const price = cosmetics(message).PERSONAL_PRICE;
    if (!eco(message).trySpend(userId, price)) {
        return message.reply(`❌ Недостаточно монет. Нужно **${fmt(price)}**, у тебя **${fmt(eco(message).getUserBalance(userId))}**.`);
    }

    const roleName = '✦ ' + name;
    let role;
    try {
        role = await ensureManagedRole(message.guild, {
            roleId: active?.roleId,
            name: roleName,
            color,
            reason: 'Магазин: личная роль',
        });
        const member = message.member || await message.guild.members.fetch(userId);
        await member.roles.add(role, 'Магазин: личная роль');
    } catch (error) {
        eco(message).addBalance(userId, price);
        throw error;
    }

    const base = active ? new Date(active.expiresAt).getTime() : Date.now();
    const expiresAt = new Date(Math.max(base, Date.now()) + cosmetics(message).PERSONAL_DURATION_MS).toISOString();
    cosmetics(message).setPersonal(userId, {
        roleId: role.id,
        name: roleName,
        color,
        price,
        boughtAt: active?.boughtAt || new Date().toISOString(),
        renewedAt: new Date().toISOString(),
        expiresAt,
    });

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(active ? '🔁 Личная роль продлена' : '✨ Личная роль создана')
        .setDescription(`Роль **${roleName}** ${active ? 'продлена/обновлена' : 'создана и выдана'} на 30 дней.`)
        .addFields(
            { name: 'Цвет', value: cosmetics(message).colorHex(color), inline: true },
            { name: 'Действует до', value: new Date(expiresAt).toLocaleDateString('ru-RU'), inline: true },
            { name: 'Баланс', value: `${fmt(eco(message).getUserBalance(userId))} монет`, inline: true },
        );
    return message.reply({ embeds: [embed] });
}

module.exports = {
    name: 'buy',
    aliases: ['купить'],
    description: 'Купить роль/предмет: !buy <id|plan> или !buy personal #цвет Название',
    async execute(message, args) {
        if (!args[0]) {
            return message.reply('Использование: `!buy <id>`, `!buy night`, `!buy personal #9bd1ff Котик`');
        }

        const first = String(args[0]).toLowerCase();

        if (first === 'personal' || first === 'личная' || first === 'custom') {
            return buyPersonal(message, args);
        }

        const plan = cosmetics(message).getPlan(first);
        if (plan) {
            return buyCosmeticPlan(message, plan);
        }

        const itemId = Number.parseInt(args[0], 10);
        if (!Number.isFinite(itemId)) {
            return message.reply('❌ Укажи ID предмета, ID плана (`night`, `vip`...) или `personal`. Смотри `!shop`.');
        }

        const item = shopFor(message).getItem(itemId);
        if (!item) {
            return message.reply('❌ Такой товар не найден. Смотри `!shop`.');
        }

        if (!eco(message).trySpend(message.author.id, item.price)) {
            return message.reply(`❌ Недостаточно монет! Нужно **${fmt(item.price)}**.`);
        }

        try {
            eco(message).addToInventory(message.author.id, {
                id: item.id,
                name: item.name,
                price: item.price,
                purchasedAt: new Date().toISOString(),
            });
        } catch (error) {
            eco(message).addBalance(message.author.id, item.price);
            throw error;
        }

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('🛒 Покупка выполнена')
            .setDescription(`Ты купил **${item.name}** за **${fmt(item.price)}** монет!`)
            .addFields({ name: 'Баланс', value: `${fmt(eco(message).getUserBalance(message.author.id))} монет` });

        await message.reply({ embeds: [embed] });
    },
};
