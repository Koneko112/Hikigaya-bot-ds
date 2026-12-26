const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return message && message.guild ? economyManager.forGuild(message.guild.id) : economyManager; }
const shopManager = require('../config/shopManager');
const { createStore } = require('../utils/jsonStore');
const { dataPath, guildDataPath, getPrimaryGuildId } = require('../config/paths');

// Статистика сообщений/команд хранится отдельно для каждого сервера.
const statsStores = new Map();

function statsStore(guildId) {
    const gid = String(guildId || getPrimaryGuildId());
    if (!statsStores.has(gid)) {
        const file = gid === getPrimaryGuildId()
            ? dataPath('messageStats.json')
            : guildDataPath(gid, 'messageStats.json');
        // 2 секунды debounce: не пишем файл на каждое сообщение в чате.
        statsStores.set(gid, createStore(file, {}, { debounceMs: 2000 }));
    }
    return statsStores.get(gid);
}

function getUserStats(userId, guildId) {
    const store = statsStore(guildId);
    const stats = store.get();
    if (!stats[userId]) {
        stats[userId] = { messages: 0, voiceMinutes: 0, commands: 0 };
        store.markDirty();
    }
    return stats[userId];
}

function updateMessageCount(userId, guildId) {
    const store = statsStore(guildId);
    const userStats = getUserStats(userId, guildId);
    userStats.messages += 1;
    store.markDirty();
}

function buildProgressBar(percent) {
    const filled = Math.min(10, Math.max(0, Math.floor(percent / 10)));
    return '█'.repeat(filled) + '░'.repeat(10 - filled);
}

module.exports = {
    name: 'profile',
    aliases: ['профиль', 'карточка'],
    description: 'Показать профиль участника',
    async execute(message) {
        let targetUser = message.author;
        let targetMember = message.member;

        const mention = message.mentions.users.first();
        if (mention) {
            targetUser = mention;
            targetMember = message.guild.members.cache.get(targetUser.id)
                || await message.guild.members.fetch(targetUser.id).catch(() => null);
        }

        const userId = targetUser.id;
        const userData = eco(message).getUserData(userId);
        const userStats = getUserStats(userId, message.guild?.id);
        const inventory = eco(message).getInventory(userId);

        // Группируем одинаковые предметы.
        const counts = new Map();
        for (const item of inventory) {
            const key = String(item.id);
            if (!counts.has(key)) counts.set(key, { item, count: 0 });
            counts.get(key).count += 1;
        }

        const inventoryLines = counts.size
            ? [...counts.values()].map(({ item, count }) => {
                const shopItem = (shopManager.forGuild ? shopManager.forGuild(message.guild.id) : shopManager).getItem(item.id);
                const name = shopItem?.name || item.name || `Товар #${item.id}`;
                const emoji = shopItem?.emoji || '📦';
                return `${emoji} **${name}** x${count}`;
            }).join('\n')
            : 'Пусто — загляни в `!shop`';

        const level = Math.floor(userStats.messages / 100);
        const progress = userStats.messages % 100;
        const joinedAt = targetMember?.joinedAt || targetUser.createdAt;

        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle(`👤 ${targetUser.username}`)
            .setThumbnail(targetUser.displayAvatarURL({ size: 256 }))
            .addFields(
                {
                    name: '💰 Экономика',
                    value: [
                        `Кошелёк: **${userData.balance || 0}**`,
                        `Заработано: **${userData.total_earned || 0}**`,
                        `Потрачено: **${userData.total_spent || 0}**`,
                    ].join('\n'),
                    inline: true,
                },
                {
                    name: '📊 Статистика',
                    value: [
                        `Сообщений: **${userStats.messages}**`,
                        `Команд: **${userStats.commands || 0}**`,
                        `Уровень: **${level}**`,
                    ].join('\n'),
                    inline: true,
                },
                {
                    name: `📈 Прогресс уровня [${buildProgressBar(progress)}] ${progress}%`,
                    value: `До следующего уровня: **${100 - progress}** сообщений`,
                    inline: false,
                },
                {
                    name: '📅 Даты',
                    value: `На сервере с: **${new Date(joinedAt).toLocaleDateString('ru-RU')}**\n` +
                        `Аккаунт создан: **${new Date(targetUser.createdAt).toLocaleDateString('ru-RU')}**`,
                    inline: false,
                },
                { name: '🎒 Инвентарь', value: inventoryLines, inline: false },
            )
            .setFooter({ text: 'Заработать монеты: !work и !daily' });

        await message.reply({ embeds: [embed] });

        // Счётчик команд — для автора, а не для цели.
        const authorStats = getUserStats(message.author.id, message.guild?.id);
        authorStats.commands = (authorStats.commands || 0) + 1;
        statsStore(message.guild?.id).markDirty();
    },
};

module.exports.updateMessageCount = updateMessageCount;
module.exports.getUserStats = getUserStats;
