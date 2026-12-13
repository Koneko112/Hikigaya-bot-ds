const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const ms = require('ms');
const { logAction, markHandled } = require('../utils/modlog');

const MAX_TIMEOUT = 28 * 24 * 60 * 60 * 1000; // лимит Discord — 28 дней

module.exports = {
    name: 'mute',
    aliases: ['мут', 'таймаут'],
    description: 'Замутить пользователя: !mute @user <10m/1h/1d> [причина]',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            return message.reply('❌ У тебя нет права выдавать мут.');
        }

        const user = message.mentions.users.first();
        if (!user) {
            return message.reply('❌ Упомяни пользователя: `!mute @user 10m причина`');
        }

        const member = await message.guild.members.fetch(user.id).catch(() => null);
        if (!member) return message.reply('❌ Пользователь не найден на сервере.');
        if (!member.moderatable) return message.reply('❌ Бот не может замутить этого пользователя (роль выше).');

        const timeArg = args[1];
        const duration = timeArg ? ms(timeArg) : null;
        if (!duration || duration <= 0) {
            return message.reply('❌ Неверный формат времени. Примеры: `10m`, `1h`, `1d`');
        }
        if (duration > MAX_TIMEOUT) {
            return message.reply('❌ Максимальный мут — 28 дней.');
        }

        const reason = args.slice(2).join(' ') || 'Причина не указана';

        try {
            markHandled(`mute:${user.id}`);
            await member.timeout(duration, reason);
        } catch (error) {
            console.error(error);
            return message.reply('❌ Не удалось замутить пользователя.');
        }

        const embed = new EmbedBuilder()
            .setColor(0xe6e6ee)
            .setTitle('🔇 Пользователь замучен')
            .addFields(
                { name: 'Пользователь', value: `${user.tag}`, inline: true },
                { name: 'Длительность', value: timeArg, inline: true },
                { name: 'Причина', value: reason, inline: false },
                { name: 'Модератор', value: `${message.author}`, inline: true },
            );

        await message.reply({ embeds: [embed] });

        user.send(`🔇 Ты получил мут на **${timeArg}** на сервере **${message.guild.name}**.\nПричина: ${reason}`)
            .catch(() => {});

        await logAction(message.guild, {
            title: '🔇 Mute',
            color: 0xe6e6ee,
            fields: [
                { name: 'Пользователь', value: `${user.tag} (${user.id})`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
                { name: 'Длительность', value: timeArg, inline: true },
                { name: 'Причина', value: reason, inline: false },
            ],
        });
    },
};
