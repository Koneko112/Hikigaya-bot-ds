const {
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    PermissionFlagsBits,
} = require('discord.js');
const settings = require('../config/settings');
const configManager = require('../config/configManager');
const { COLORS, brand } = require('../utils/embeds');

const PLAYER_CATEGORIES = [
    { title: '💰 Экономика', names: ['баланс', 'daily', 'work', 'transfer', 'top'] },
    { title: '🎮 Развлечения', names: ['slots', 'dice'] },
    { title: '🛒 Магазин', names: ['shop', 'buy', 'role-status'] },
    { title: '👤 Профиль', names: ['profile', 'role-status', 'команда'] },
    { title: '❄️ Зима 2026', names: ['nw'] },
    { title: '🎵 Музыка', names: ['play', 'queue', 'nowplaying', 'skip', 'pause', 'resume', 'volume', 'stop'] },
    { title: 'ℹ️ Информация', names: ['help', 'ping'] },
];

const ADMIN_CATEGORIES = [
    { title: '🛡 Модерация', names: ['warn', 'unwarn', 'mute', 'ban', 'unban', 'automod'] },
    { title: '🛠 Управление', names: ['give', 'dell', 'role'] },
    { title: '📡 Отслеживание', names: ['yt-track', 'tg-track'] },
];

const USAGE = {
    'баланс': '!баланс [@user]',
    daily: '!daily',
    work: '!work',
    transfer: '!transfer @user <сумма>',
    top: '!top',
    slots: '!slots <ставка>',
    dice: '!dice <ставка>',
    shop: '!shop',
    buy: '!buy <id>',
    profile: '!profile [@user]',
    avatar: '!avatar [@user]',
    'role-status': '!role-status',
    nw: '!nw',
    'команда': '!команда',
    play: '!play [название | без названия — все]',
    queue: '!queue',
    nowplaying: '!nowplaying',
    skip: '!skip',
    pause: '!pause',
    resume: '!resume',
    volume: '!volume <1-200>',
    stop: '!stop',
    help: '!help [player|admin]',
    ping: '!ping',
    serverinfo: '!serverinfo',
    userinfo: '!userinfo [@user]',
    status: '!status',
    poll: '!poll \u0412\u043E\u043F\u0440\u043E\u0441 | \u0432\u0430\u0440\u0438\u0430\u043D\u0442 1 | \u0432\u0430\u0440\u0438\u0430\u043D\u0442 2',
    remind: '!remind 10m \u0442\u0435\u043A\u0441\u0442 | list | remove <id>',
    warn: '!warn @user <причина>',
    unwarn: '!unwarn @user',
    mute: '!mute @user <10m/1h/1d> [причина]',
    ban: '!ban @user [причина]',
    unban: '!unban <ID|@user> [причина]',
    automod: '!automod status | on | off | reset @user',
    clear: '!clear <2-100> [@user]',
    give: '!give @user <сумма>',
    dell: '!dell @user <сумма>',
    role: '!role @user @роль add|remove',
    'yt-track': '!yt-track <channel_id> <название>',
    'tg-track': '!tg-track @канал [#канал]',
};

function isAdmin(member, userId) {
    if (settings.isAdmin(userId)) return true;
    return Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));
}

function buildEmbed(view, client, prefix, admin) {
    const isAdminView = view === 'admin';
    const categories = isAdminView ? ADMIN_CATEGORIES : PLAYER_CATEGORIES;

    const embed = new EmbedBuilder()
        .setColor(isAdminView ? COLORS.silver : COLORS.base)
        .setTitle(isAdminView ? 'HIKIGAYA // ADMIN HELP' : 'HIKIGAYA // HELP')
        .setDescription(
            isAdminView
                ? `Ветка администратора. Префикс: \`${prefix}\`\nДля игроков: \`${prefix}help\``
                : `Ветка игрока. Префикс: \`${prefix}\`\nАдминам: \`${prefix}help admin\``,
        );

    for (const category of categories) {
        const lines = [];
        for (const name of category.names) {
            const command = client.commands.get(name);
            if (!command) continue;
            const usage = (USAGE[name] || `${prefix}${name}`).replace(/^!/, prefix);
            lines.push(`\`${usage}\` — ${command.description || 'Без описания'}`);
        }
        if (lines.length) embed.addFields({ name: category.title, value: lines.join('\n') });
    }

    // На всякий случай показываем команды, которые забыли добавить в ветки
    // (только в ветке игрока и только реально нераспределённые).
    const known = new Set([
        ...PLAYER_CATEGORIES.flatMap((category) => category.names),
        ...ADMIN_CATEGORIES.flatMap((category) => category.names),
    ]);
    const leftovers = [...client.commands.values()].filter((command) => !known.has(command.name));
    if (leftovers.length && !isAdminView) {
        embed.addFields({
            name: '📦 Прочее',
            value: leftovers.map((command) => `\`${prefix}${command.name}\``).join(', '),
        });
    }

    if (isAdminView) {
        embed.addFields({
            name: '🖥 Веб-панель',
            value: '`/admin` — пользователи, балансы, роли, логи, настройки',
        });
    }

    return brand(embed, isAdminView ? 'ADMIN HELP' : 'HELP');
}

function buildComponents(view, admin) {
    if (!admin) return [];
    return [
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId('help_view')
                .setPlaceholder('Выбрать ветку помощи')
                .addOptions(
                    {
                        label: 'Для игроков',
                        description: 'Экономика, игры, магазин, музыка',
                        value: 'player',
                        emoji: '🎮',
                        default: view === 'player',
                    },
                    {
                        label: 'Для админов',
                        description: 'Модерация, управление, отслеживание',
                        value: 'admin',
                        emoji: '🛡',
                        default: view === 'admin',
                    },
                ),
        ),
    ];
}

module.exports = {
    name: 'help',
    aliases: ['хелп', 'помощь', 'commands'],
    description: 'Показать команды: !help — игроку, !help admin — админу',
    buildEmbed,
    buildComponents,
    isAdmin,
    getPrefix(guildId) {
        return (configManager.forGuild ? configManager.forGuild(guildId) : configManager).getConfig().prefix || settings.prefix || '!';
    },
    async execute(message, args, client) {
        const prefix = this.getPrefix(message.guild?.id);
        const admin = isAdmin(message.member, message.author.id);

        let view = 'player';
        const requested = (args[0] || '').toLowerCase();
        if (['admin', 'админ', 'admins'].includes(requested)) {
            if (!admin) {
                return message.reply(`❌ Ветка админов доступна только администраторам. Открой \`${prefix}help\`.`);
            }
            view = 'admin';
        } else if (['player', 'игрок', 'user'].includes(requested)) {
            view = 'player';
        } else if (requested) {
            return message.reply(`❌ Неизвестная ветка. Используй \`${prefix}help\` или \`${prefix}help admin\`.`);
        }

        return message.reply({
            embeds: [buildEmbed(view, client, prefix, admin)],
            components: buildComponents(view, admin),
        });
    },
};
