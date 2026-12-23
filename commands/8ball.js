const { EmbedBuilder } = require('discord.js');

const ANSWERS = [
    'Да.', 'Определённо да.', 'Скорее да.', 'Похоже на то.',
    'Спроси позже.', 'Не могу сказать сейчас.', 'Туманно... попробуй ещё раз.',
    'Скорее нет.', 'Нет.', 'Даже не думай.',
    'Знаки говорят — да.', 'Шансы хорошие.', 'Лучше не рассчитывать.',
];

module.exports = {
    name: '8ball',
    aliases: ['шар', 'ball', 'вопрос'],
    description: 'Магический шар: !8ball <вопрос>',
    async execute(message, args) {
        const question = args.join(' ').trim();
        if (!question) {
            return message.reply('❌ Задай вопрос: `!8ball сегодня повезёт?`');
        }

        const answer = ANSWERS[Math.floor(Math.random() * ANSWERS.length)];
        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle('🎱 Магический шар')
            .addFields(
                { name: 'Вопрос', value: question.slice(0, 256) },
                { name: 'Ответ', value: `**${answer}**` },
            );

        await message.reply({ embeds: [embed] });
    },
};
