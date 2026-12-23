const { EmbedBuilder } = require('discord.js');

module.exports = {
    name: 'userinfo',
    aliases: ['user', 'кто', 'юзер'],
    description: 'Информация о пользователе',
    async execute(message) {
        const targetUser = message.mentions.users.first() || message.author;
        const member = message.guild
            ? (message.mentions.members?.first() || await message.guild.members.fetch(targetUser.id).catch(() => null))
            : null;

        const created = `<t:${Math.floor(targetUser.createdTimestamp / 1000)}:D> (<t:${Math.floor(targetUser.createdTimestamp / 1000)}:R>)`;
        const joined = member?.joinedAt
            ? `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:D> (<t:${Math.floor(member.joinedAt.getTime() / 1000)}:R>)`
            : '—';

        const roles = member
            ? member.roles.cache
                .filter((r) => r.id !== message.guild.id)
                .sort((a, b) => b.position - a.position)
                .map((r) => `<@&${r.id}>`)
                .slice(0, 12)
            : [];

        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle(`👤 ${member?.displayName || targetUser.globalName || targetUser.username}`)
            .setThumbnail(targetUser.displayAvatarURL({ size: 256 }))
            .addFields(
                { name: 'Тег', value: targetUser.tag || targetUser.username, inline: true },
                { name: 'ID', value: targetUser.id, inline: true },
                { name: 'Бот', value: targetUser.bot ? 'Да' : 'Нет', inline: true },
                { name: 'Аккаунт создан', value: created, inline: false },
                { name: 'На сервере с', value: joined, inline: false },
            );

        if (roles.length) {
            embed.addFields({ name: `Роли (${member.roles.cache.size - 1})`, value: roles.join(', ') + (member.roles.cache.size - 1 > roles.length ? ' …' : ''), inline: false });
        }

        await message.reply({ embeds: [embed] });
    },
};
