const { EmbedBuilder } = require('discord.js');
const ms = require('ms');
const reminders = require('../utils/reminders');

function parseDurationToken(token) {
    if (!token) return null;
    // Поддержка русских коротких суффиксов: 10м, 2ч, 1д, 30с
    const m = String(token).trim().match(/^(\d+)\s*(сек|с|s|sec|мин|м|m|min|час|ч|h|hr|день|дн|д|d)?$/i);
    if (!m) return null;
    const n = Number(m[1]);
    const unit = (m[2] || 'm').toLowerCase();
    if (!Number.isFinite(n) || n <= 0) return null;

    const mult = {
        'сек': 1000, 'с': 1000, 's': 1000, 'sec': 1000,
        'мин': 60000, 'м': 60000, 'm': 60000, 'min': 60000,
        'час': 3600000, 'ч': 3600000, 'h': 3600000, 'hr': 3600000,
        'день': 86400000, 'дн': 86400000, 'д': 86400000, 'd': 86400000,
    }[unit];

    if (!mult) return null;
    return n * mult;
}

function formatWhen(ts) {
    const sec = Math.floor(new Date(ts).getTime() / 1000);
    return `<t:${sec}:F> (<t:${sec}:R>)`;
}

module.exports = {
    name: 'remind',
    aliases: ['reminder', 'напомни', 'напоминание', 'таймер'],
    description: 'Напоминание: !remind 10m текст | !remind list | !remind remove <id>',
    async execute(message, args, client) {
        const sub = String(args[0] || '').toLowerCase();

        if (!sub || sub === 'help') {
            return message.reply(
                '⏰ Использование:\n' +
                '`!remind 10m вынести мусор` — напомнить через 10 минут\n' +
                '`!remind 2h проверить бот` — через 2 часа\n' +
                '`!remind 1d продлить роль` — через день\n' +
                '`!remind list` — список напоминаний\n' +
                '`!remind remove <id>` — удалить'
            );
        }

        if (sub === 'list' || sub === 'ls' || sub === 'список') {
            const items = reminders.listReminders(message.author.id);
            if (!items.length) {
                return message.reply('📭 У тебя нет активных напоминаний.');
            }

            const lines = items.slice(0, 10).map((r, i) => {
                const text = String(r.text || '').slice(0, 60);
                return `**${i + 1}.** \`${r.id}\` — ${formatWhen(r.dueAt)}\n${text || '—'}`;
            });

            const embed = new EmbedBuilder()
                .setColor(0xe8e8f0)
                .setTitle('⏰ Твои напоминания')
                .setDescription(lines.join('\n\n'))
                .setFooter({ text: `Всего: ${items.length}. Удалить: !remind remove <id>` });

            return message.reply({ embeds: [embed] });
        }

        if (sub === 'remove' || sub === 'delete' || sub === 'del' || sub === 'удалить') {
            const id = String(args[1] || '').trim();
            if (!id) return message.reply('❌ Укажи id: `!remind remove <id>` (id есть в `!remind list`).');
            const res = reminders.removeReminder(message.author.id, id);
            if (!res.ok) return message.reply(`❌ ${res.error}`);
            return message.reply(`✅ Напоминание \`${id}\` удалено.`);
        }

        // Создание: !remind 10m текст
        let delayMs = parseDurationToken(args[0]);
        // fallback на ms() для форматов типа 1h30m
        if (!delayMs) delayMs = ms(args[0]);

        if (!Number.isFinite(delayMs) || delayMs <= 0) {
            return message.reply('❌ Не понял время. Пример: `!remind 10m`, `!remind 2h`, `!remind 1d`, `!remind 30s текст`.');
        }

        const text = args.slice(1).join(' ').trim() || 'Напоминание!';
        const dueAt = new Date(Date.now() + delayMs).toISOString();

        const res = reminders.addReminder({
            userId: message.author.id,
            channelId: message.channel.id,
            guildId: message.guild?.id || null,
            text,
            dueAt,
        });

        if (!res.ok) return message.reply(`❌ ${res.error}`);

        // Планируем сразу (в рантайме), плюс хранится в JSON на случай рестарта.
        reminders.schedule(res.item, client);

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('✅ Напоминание создано')
            .addFields(
                { name: 'Когда', value: formatWhen(dueAt), inline: false },
                { name: 'Текст', value: text.slice(0, 1024), inline: false },
                { name: 'ID', value: `\`${res.item.id}\``, inline: true },
            )
            .setFooter({ text: 'Можно посмотреть: !remind list' });

        return message.reply({ embeds: [embed] });
    },
};
