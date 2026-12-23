const { EmbedBuilder } = require('discord.js');

const NUMBER_EMOJIS = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];

module.exports = {
  name: 'poll',
  aliases: ['опрос', 'голосование'],
  description: 'Опрос: !poll Вопрос | вариант 1 | вариант 2',
  async execute(message, args) {
    const raw = args.join(' ').trim();
    if (!raw) {
      return message.reply('❌ Использование: `!poll Вопрос | вариант 1 | вариант 2` (до 10 вариантов). Или просто `!poll Вопрос` для 👍/👎.');
    }

    const parts = raw.split('|').map((s) => s.trim()).filter(Boolean);
    const question = parts.shift();
    const options = parts.slice(0, 10);

    if (!question) {
      return message.reply('❌ Укажи вопрос для опроса.');
    }

    if (options.length === 1) {
      return message.reply('❌ Нужен либо только вопрос (👍/👎), либо вопрос и минимум 2 варианта.');
    }

    const embed = new EmbedBuilder()
      .setColor(0xe8e8f0)
      .setTitle('📊 Опрос')
      .setDescription(question.slice(0, 256))
      .setFooter({ text: `Опрос от ${message.author.username}` })
      .setTimestamp();

    if (options.length > 1) {
      embed.addFields({
        name: 'Варианты',
        value: options.map((o, i) => `${NUMBER_EMOJIS[i]} ${o}`).join('\n').slice(0, 1024),
      });
    } else {
      embed.addFields({ name: 'Как голосовать', value: '👍 — да\n👎 — нет' });
    }

    const pollMsg = await message.channel.send({ embeds: [embed] });

    try {
      if (options.length > 1) {
        for (let i = 0; i < options.length; i++) {
          await pollMsg.react(NUMBER_EMOJIS[i]);
        }
      } else {
        await pollMsg.react('👍');
        await pollMsg.react('👎');
      }
    } catch (e) {
      // нет прав на реакции — не критично
    }

    // Удаляем команду автора, чтобы чат был чище.
    message.delete().catch(() => {});
  },
};
