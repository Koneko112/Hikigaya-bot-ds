const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return (message && message.guild && economyManager.forGuild) ? economyManager.forGuild(message.guild.id) : economyManager; }
const winterManager = require('../config/winterManager');
function winterFor(message){ return (message && message.guild && winterManager.forGuild) ? winterManager.forGuild(message.guild.id) : winterManager; }

async function ensureRole(guild, name) {
    const existing = guild.roles.cache.find((role) => role.name === name);
    if (existing) return existing;
    return guild.roles.create({
        name,
        color: 0xc9f0ff,
        reason: 'Winter 2026: сезонная роль',
    });
}

module.exports = {
    name: 'nw',
    aliases: ['зима', 'winter', 'елка', 'ёлка'],
    description: 'Зимний квест: получить роль "Любитель Ёлки" и бонус 100к раз в неделю',
    cooldown: 5,
    async execute(message) {
        const userId = message.author.id;
        const progress = winterFor(message).getProgress(userId);
        const done = winterFor(message).questDone(progress);

        const questLines = [
            `${progress.messages >= winterFor(message).QUEST.messages ? '✅' : '⬜'} Сообщения: **${Math.min(progress.messages, winterFor(message).QUEST.messages)}/${winterFor(message).QUEST.messages}**`,
            `${progress.works >= winterFor(message).QUEST.works ? '✅' : '⬜'} Команда !work: **${Math.min(progress.works, winterFor(message).QUEST.works)}/${winterFor(message).QUEST.works}**`,
            `${progress.daily >= winterFor(message).QUEST.daily ? '✅' : '⬜'} Команда !daily: **${Math.min(progress.daily, winterFor(message).QUEST.daily)}/${winterFor(message).QUEST.daily}**`,
        ];

        if (!done) {
            const embed = new EmbedBuilder()
                .setColor(0x9bd1ff)
                .setTitle('❄️ Зимний квест: Любитель Ёлки')
                .setDescription(
                    'Выполни простые задания — и получишь сезонную роль **«Любитель Ёлки»**.\n'
                    + 'С ролью можно забирать **100 000 монет** каждую неделю командой `!nw`.',
                )
                .addFields(
                    { name: 'Задания', value: questLines.join('\n'), inline: false },
                    { name: 'Награда', value: '🎄 Роль **Любитель Ёлки** + `!nw` = **100 000** монет/неделя', inline: false },
                )
                .setFooter({ text: 'HIKIGAYA // WINTER 2026' });

            return message.reply({ embeds: [embed] });
        }

        let role = message.guild.roles.cache.find((item) => item.name === winterFor(message).ROLE_NAME);
        if (!role) {
            try {
                role = await ensureRole(message.guild, winterFor(message).ROLE_NAME);
            } catch (error) {
                return message.reply('❌ Не смог найти/создать роль «Любитель Ёлки». Проверь права бота.');
            }
        }

        const member = message.member || await message.guild.members.fetch(userId).catch(() => null);
        if (!member) return message.reply('❌ Не удалось получить участника сервера.');

        let justClaimed = false;
        if (!member.roles.cache.has(role.id)) {
            try {
                await member.roles.add(role, 'Winter 2026: квест выполнен');
                winterFor(message).markClaimed(userId);
                justClaimed = true;
            } catch (error) {
                return message.reply('❌ Не смог выдать роль. У бота должно быть право «Управление ролями» и роль бота должна быть выше сезонной.');
            }
        }

        const claim = winterFor(message).canClaimNw(userId);
        if (!claim.ok) {
            const embed = new EmbedBuilder()
                .setColor(0xc9c9d4)
                .setTitle('🎄 Любитель Ёлки')
                .setDescription(
                    (justClaimed ? 'Роль выдана! Добро пожаловать в зимний клуб.\n\n' : '')
                    + `Еженедельный бонус уже забран. Следующий раз через **${winterFor(message).formatDuration(claim.msLeft)}**.`,
                )
                .addFields({ name: 'Задания', value: questLines.join('\n'), inline: false })
                .setFooter({ text: 'HIKIGAYA // WINTER 2026' });
            return message.reply({ embeds: [embed] });
        }

        const balance = eco(message).addBalance(userId, winterFor(message).NW_AMOUNT);
        winterFor(message).markNwClaim(userId, winterFor(message).NW_AMOUNT);

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle(justClaimed ? '🎄 Роль получена + бонус!' : '❄️ Еженедельный зимний бонус!')
            .setDescription(
                (justClaimed
                    ? 'Ты выполнил зимние задания и получил роль **«Любитель Ёлки»**!\n\n'
                    : '')
                + `+**${winterFor(message).NW_AMOUNT.toLocaleString('ru-RU')}** монет на баланс.\n`
                + `Текущий баланс: **${Number(balance).toLocaleString('ru-RU')}** монет.`,
            )
            .addFields(
                { name: 'Задания', value: questLines.join('\n'), inline: false },
                { name: 'Следующий бонус', value: 'Через 7 дней. Просто напиши `!nw` снова.', inline: false },
            )
            .setFooter({ text: 'HIKIGAYA // WINTER 2026' });

        return message.reply({ embeds: [embed] });
    },
};
