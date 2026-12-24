const { EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');
const automodManager = require('../config/automodManager');
const warningsManager = require('../config/warningsManager');
const automod = require('../utils/automod');
const { COLORS, brand } = require('../utils/embeds');

function ruleStatus(config) {
    const rules = config.rules;
    const on = (value) => (value ? '✅' : '⛔');
    return [
        `${on(rules.badWords.enabled)} запрещённые слова (${rules.badWords.words.length})`,
        `${on(rules.invites.enabled)} инвайты Discord`,
        `${on(rules.links.enabled)} ссылки вне белого списка`,
        `${on(rules.caps.enabled)} капс (от ${rules.caps.minLength} букв, ${rules.caps.percent}%)`,
        `${on(rules.mentions.enabled)} упоминания (макс. ${rules.mentions.max})`,
        `${on(rules.spam.enabled)} спам (${rules.spam.count} за ${rules.spam.seconds} сек.)`,
        `${on(rules.repeats.enabled)} повторы (${rules.repeats.count} за ${rules.repeats.seconds} сек.)`,
    ].join('\n');
}

function ladderStatus(config) {
    return config.ladder
        .map((step) => {
            const action = step.action === 'mute'
                ? `мут ${automod.formatMinutes(step.minutes)}`
                : 'предупреждение';
            return `**${step.strikes}** страйк — ${action}`;
        })
        .join('\n');
}

module.exports = {
    name: 'automod',
    aliases: ['автомод', 'автомодерация'],
    description: 'Автомодерация: !automod status | on | off | reset @user',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id)) {
            return message.reply('❌ Настройки автомодерации доступны только главным админам.');
        }

        const action = (args[0] || 'status').toLowerCase();
        const config = (automodManager.forGuild ? automodManager.forGuild(message.guild.id) : automodManager).getConfig();

        if (['on', 'вкл', 'включить'].includes(action)) {
            (automodManager.forGuild ? automodManager.forGuild(message.guild.id) : automodManager).saveConfig({ ...config, enabled: true });
            return message.reply({
                embeds: [
                    brand(new EmbedBuilder()
                        .setColor(COLORS.success)
                        .setTitle('🤖 Автомодерация включена')
                        .setDescription('Правила применяются к новым сообщениям.'), 'AUTOMOD'),
                ],
            });
        }

        if (['off', 'выкл', 'выключить'].includes(action)) {
            (automodManager.forGuild ? automodManager.forGuild(message.guild.id) : automodManager).saveConfig({ ...config, enabled: false });
            return message.reply({
                embeds: [
                    brand(new EmbedBuilder()
                        .setColor(COLORS.muted)
                        .setTitle('🤖 Автомодерация выключена')
                        .setDescription('Сообщения больше не проверяются.'), 'AUTOMOD'),
                ],
            });
        }

        if (['reset', 'сброс', 'сбросить'].includes(action)) {
            const user = message.mentions.users.first();
            if (!user) {
                return message.reply('❌ Упомяни пользователя: `!automod reset @user`');
            }

            const removed = warningsManager.clearAutomodWarnings(message.guildId, user.id);
            automod.forgetUser(message.guildId, user.id);

            return message.reply({
                embeds: [
                    brand(new EmbedBuilder()
                        .setColor(COLORS.base)
                        .setTitle('🤖 Страйки сброшены')
                        .setDescription(`Пользователь: ${user}\nСнято автоматических страйков: **${removed}**\nРучные варны не тронуты.`), 'AUTOMOD'),
                ],
            });
        }

        if (!['status', 'статус', 'info', 'инфо'].includes(action)) {
            return message.reply('❌ Используй: `!automod status | on | off | reset @user`');
        }

        const embed = new EmbedBuilder()
            .setColor(config.enabled ? COLORS.success : COLORS.muted)
            .setTitle('🤖 Автомодерация')
            .setDescription(config.enabled
                ? 'Включена. За нарушения: удаление сообщения, страйк и наказание по лестнице.'
                : 'Выключена. Сообщения не проверяются.')
            .addFields(
                { name: 'Правила', value: ruleStatus(config), inline: false },
                { name: 'Лестница наказаний', value: ladderStatus(config), inline: false },
                {
                    name: 'Настройки',
                    value: [
                        `Срок страйков: **${config.warnDecayDays || '∞'}** дн.`,
                        `Пауза между наказаниями: **${config.cooldownSeconds}** сек.`,
                        `Уведомление в канал: ${config.notifyChannel ? 'да' : 'нет'}`,
                        `ЛС нарушителю: ${config.dmUser ? 'да' : 'нет'}`,
                        `Исключённых каналов: **${config.ignoredChannelIds.length}**`,
                        `Исключённых ролей: **${config.exemptRoleIds.length}**`,
                    ].join('\n'),
                    inline: false,
                },
            );

        return message.reply({ embeds: [brand(embed, 'AUTOMOD')] });
    },
};
