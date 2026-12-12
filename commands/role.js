const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const { logAction } = require('../utils/modlog');

module.exports = {
    name: 'role',
    aliases: ['роль'],
    description: 'Выдать/убрать роль: !role @user @роль add|remove',
    async execute(message, args) {
        if (!settings.isAdmin(message.author.id) && !message.member.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return message.reply('❌ Нужно право «Управлять ролями».');
        }

        const targetUser = message.mentions.users.first();
        if (!targetUser) return message.reply('❌ Формат: `!role @user @роль add|remove`');

        const role = message.mentions.roles.first();
        if (!role) return message.reply('❌ Упомяни роль.');

        const action = (args[2] || '').toLowerCase();
        if (!['add', 'remove'].includes(action)) return message.reply('❌ Действие: `add` или `remove`.');

        const targetMember = await message.guild.members.fetch(targetUser.id).catch(() => null);
        if (!targetMember) return message.reply('❌ Пользователь не найден на сервере.');

        if (targetUser.id !== message.author.id &&
            targetMember.roles.highest.position >= message.member.roles.highest.position) {
            return message.reply('❌ Нельзя управлять ролью пользователя с равной или высшей ролью.');
        }

        if (role.position >= message.guild.members.me.roles.highest.position) {
            return message.reply('❌ Моя роль ниже этой роли — я не смогу её выдать.');
        }

        try {
            if (action === 'add') await targetMember.roles.add(role, `Модератор ${message.author.tag}`);
            else await targetMember.roles.remove(role, `Модератор ${message.author.tag}`);
        } catch (error) {
            console.error(error);
            return message.reply('❌ Не удалось изменить роль.');
        }

        const embed = new EmbedBuilder()
            .setColor(action === 'add' ? 0xd8ffe9 : 0xff6b6b)
            .setDescription(action === 'add'
                ? `✅ Роль ${role} выдана ${targetUser}`
                : `✅ Роль ${role} убрана у ${targetUser}`);
        await message.reply({ embeds: [embed] });

        await logAction(message.guild, {
            title: action === 'add' ? '🎭 Роль выдана' : '🎭 Роль убрана',
            color: action === 'add' ? 0xd8ffe9 : 0xff6b6b,
            fields: [
                { name: 'Пользователь', value: `${targetUser.tag} (${targetUser.id})`, inline: true },
                { name: 'Роль', value: role.name, inline: true },
                { name: 'Модератор', value: `${message.author.tag}`, inline: true },
            ],
        });
    },
};
