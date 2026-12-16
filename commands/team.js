const { EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');

function mentionList(ids) {
    return ids.map((id) => `<@${id}>`).join(', ') || 'Не назначены';
}

module.exports = {
    name: 'команда',
    aliases: ['team'],
    description: '👥 Показать структуру команды сервера',
    async execute(message) {
        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle('👥 Команда сервера')
            .setDescription('Люди, которые делают этот сервер лучше')
            .addFields(
                {
                    name: '⚜️ Администраторы',
                    value: `Управление командой, развитие и продвижение.\n${mentionList(settings.adminIds)}`,
                    inline: false
                },
                {
                    name: '💻 Разработчик',
                    value: 'Создатели бота, техническая поддержка.',
                    inline: false
                },
                {
                    name: '⚔️ Куратор',
                    value: 'Руководят и развивают свои ветки. Определить зоны ответственности можно по ролям.',
                    inline: false
                },
                {
                    name: '🔨 Модератор',
                    value: 'Следят за порядком на сервере.',
                    inline: false
                },
                {
                    name: '??? ???????????',
                    value: '?????? ??????? ???????',
                    inline: false
                },
                {
                    name: '🍁 Саппорт',
                    value: 'Помощь участникам.',
                    inline: false
                }
            )
            .setFooter({ text: 'Нарушение правил? Обратись к модераторам!' })
            .setTimestamp();

        await message.reply({ embeds: [embed] });
    }
};
