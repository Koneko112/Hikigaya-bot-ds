const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
const winter = require('../config/winterManager');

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
        const progress = winter.getProgress(userId);
        const done = winter.questDone(progress);

        const questLines = [
            `${progress.messages >= winter.QUEST.messages ? '✅' : '⬜'} Сообщения: **${Math.min(progress.messages, winter.QUEST.messages)}/${winter.QUEST.messages}**`,
            `${progress.works >= winter.QUEST.works ? '✅' : '⬜'} Команда !work: **${Math.min(progress.works, winter.QUEST.works)}/${winter.QUEST.works}**`,
            `${progress.daily >= winter.QUEST.daily ? '✅' : '⬜'} Команда !daily: **${Math.min(progress.daily, winter.QUEST.daily)}/${winter.QUEST.daily}**`,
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

        let role = message.guild.roles.cache.find((item) => item.name === winter.ROLE_NAME);
        if (!role) {
            try {
                role = await ensureRole(message.guild, winter.ROLE_NAME);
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
                winter.markClaimed(userId);
                justClaimed = true;
            } catch (error) {
                return message.reply('❌ Не смог выдать роль. У бота должно быть право «Управление ролями» и роль бота должна быть выше сезонной.');
            }
        }

        const claim = winter.canClaimNw(userId);
        if (!claim.ok) {
            const embed = new EmbedBuilder()
                .setColor(0xc9c9d4)
                .setTitle('🎄 Любитель Ёлки')
                .setDescription(
                    (justClaimed ? 'Роль выдана! Добро пожаловать в зимний клуб.\n\n' : '')
                    + `Еженедельный бонус уже забран. Следующий раз через **${winter.formatDuration(claim.msLeft)}**.`,
                )
                .addFields({ name: 'Задания', value: questLines.join('\n'), inline: false })
                .setFooter({ text: 'HIKIGAYA // WINTER 2026' });
            return message.reply({ embeds: [embed] });
        }

        const balance = economyManager.addBalance(userId, winter.NW_AMOUNT);
        winter.markNwClaim(userId, winter.NW_AMOUNT);

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle(justClaimed ? '🎄 Роль получена + бонус!' : '❄️ Еженедельный зимний бонус!')
            .setDescription(
                (justClaimed
                    ? 'Ты выполнил зимние задания и получил роль **«Любитель Ёлки»**!\n\n'
                    : '')
                + `+**${winter.NW_AMOUNT.toLocaleString('ru-RU')}** монет на баланс.\n`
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
