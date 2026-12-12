const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const warningsManager = require('../config/warningsManager');
const { logAction } = require('../utils/modlog');

const MAX_WARNS = 3;

module.exports = {
    name: 'warn',
    aliases: ['варн', 'предупреждение'],
    description: 'Выдать предупреждение: !warn @user <причина>',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            return message.reply('❌ У тебя нет права выдавать предупреждения.');
        }

        const user = message.mentions.users.first();
        if (!user) {
            return message.reply('❌ Упомяни пользователя: `!warn @user причина`');
        }
        if (user.bot) return message.reply('❌ Ботам предупреждения не нужны.');
        if (user.id === message.author.id) return message.reply('❌ Себе предупреждение выдать нельзя.');

        const reason = args.slice(1).join(' ') || 'Причина не указана';
        const warnCount = warningsManager.addWarning(message.guildId, user.id, message.author.id, reason);

        const embed = new EmbedBuilder()
            .setColor(0xe6e6ee)
            .setTitle('⚠️ Предупреждение')
            .setDescription(`${user} получил предупреждение.`)
            .addFields(
                { name: 'Причина', value: reason, inline: false },
                { name: 'Всего предупреждений', value: `${warnCount}/${MAX_WARNS}`, inline: true },
                { name: 'Модератор', value: `${message.author}`, inline: true },
            );

        await message.reply({ embeds: [embed] });

        user.send(`⚠️ Ты получил предупреждение на сервере **${message.guild.name}**.\nПричина: ${reason}\nПредупреждений: ${warnCount}/${MAX_WARNS}`)
            .catch(() => {});

        if (warnCount >= MAX_WARNS) {
            const member = await message.guild.members.fetch(user.id).catch(() => null);
            if (member?.moderatable) {
                await member.timeout(60 * 60 * 1000, '3 предупреждения').catch(() => {});
                message.channel.send(`⛔ ${user} получил мут на 1 час (3 предупреждения).`).catch(() => {});
            }
        }

        await logAction(message.guild, {
            title: '⚠️ Warn',
            color: 0xe6e6ee,
            fields: [
                { name: 'Пользователь', value: `${user.tag} (${user.id})`, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
                { name: 'Причина', value: reason, inline: false },
                { name: 'Счёт', value: `${warnCount}/${MAX_WARNS}`, inline: true },
            ],
        });
    },
};
