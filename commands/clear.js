const { PermissionsBitField } = require('discord.js');

module.exports = {
    name: 'clear',
    aliases: ['purge', 'очистить', 'клир'],
    description: 'Удалить сообщения: !clear <2-100> [@user]',
    async execute(message, args) {
        if (!message.guild) return message.reply('❌ Эта команда работает только на сервере.');
        if (!message.member?.permissions?.has(PermissionsBitField.Flags.ManageMessages)) {
            return message.reply('❌ Нужны права: Управление сообщениями.');
        }
        if (!message.guild.members.me?.permissionsIn(message.channel)?.has(PermissionsBitField.Flags.ManageMessages)) {
            return message.reply('❌ У меня нет права "Управление сообщениями" в этом канале.');
        }

        const amount = Number.parseInt(args[0], 10);
        if (!Number.isFinite(amount) || amount < 2 || amount > 100) {
            return message.reply('❌ Укажи количество: `!clear 20` (от 2 до 100). Можно добавить @user, чтобы удалить только его сообщения.');
        }

        const target = message.mentions.users.first();

        // Удаляем команду автора тоже (удобно).
        await message.delete().catch(() => {});

        let deletedCount = 0;
        try {
            if (target) {
                // При фильтрации по пользователю собираем сообщения пачками.
                let remaining = amount;
                let lastId;
                while (remaining > 0) {
                    const fetched = await message.channel.messages.fetch({ limit: 100, before: lastId }).catch(() => null);
                    if (!fetched || fetched.size === 0) break;
                    lastId = fetched.last()?.id;
                    const matched = fetched.filter((m) => m.author.id === target.id && (Date.now() - m.createdTimestamp) < 14 * 24 * 60 * 60 * 1000);
                    const toDelete = Array.from(matched.values()).slice(0, remaining);
                    if (toDelete.length === 0) {
                        // если в пачке не было сообщений нужного юзера — продолжаем искать глубже
                        const oldest = fetched.last();
                        if (!oldest || (Date.now() - oldest.createdTimestamp) >= 14 * 24 * 60 * 60 * 1000) break;
                        continue;
                    }
                    const res = await message.channel.bulkDelete(toDelete, true).catch(() => null);
                    const n = res?.size || 0;
                    deletedCount += n;
                    remaining -= n;
                    if (n === 0) break;
                }
            } else {
                const res = await message.channel.bulkDelete(amount, true);
                deletedCount = res?.size || 0;
            }

            const note = target ? ` от ${target.username}` : '';
            const reply = await message.channel.send(`🧹 Удалено сообщений: **${deletedCount}**${note}.`);
            setTimeout(() => reply.delete().catch(() => {}), 4000);
        } catch (error) {
            console.error('clear error:', error);
            const reply = await message.channel.send('❌ Не удалось удалить сообщения (сообщения старше 14 дней нельзя удалить массово).').catch(() => null);
            if (reply) setTimeout(() => reply.delete().catch(() => {}), 5000);
        }
    },
};
