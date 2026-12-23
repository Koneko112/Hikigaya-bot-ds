const { EmbedBuilder } = require('discord.js');

module.exports = {
  name: 'choose',
  aliases: ['выбор', 'pick', 'рандом'],
  description: 'Выбрать случайный вариант: !choose пицца / суши / бургер',
  async execute(message, args) {
    const raw = args.join(' ').trim();
    if (!raw) {
      return message.reply('❌ Укажи варианты через `/`, `|` или запятую: `!choose пицца / суши / бургер`');
    }

    const options = raw
      .split(/\s*(?:\/|\||,|;)\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (options.length < 2) {
      return message.reply('❌ Нужно минимум 2 варианта. Пример: `!choose чай / кофе / сок`');
    }

    const pick = options[Math.floor(Math.random() * options.length)];
    const embed = new EmbedBuilder()
      .setColor(0xe8e8f0)
      .setTitle('🎯 Случайный выбор')
      .addFields(
        { name: 'Варианты', value: options.slice(0, 20).map((o, i) => `${i + 1}. ${o}`).join('\n').slice(0, 1024) },
        { name: 'Выбор', value: `**${pick}**` },
      );

    await message.reply({ embeds: [embed] });
  },
};
