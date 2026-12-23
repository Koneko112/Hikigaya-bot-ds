const { EmbedBuilder, ChannelType } = require('discord.js');

module.exports = {
    name: 'serverinfo',
    aliases: ['server', 'сервер', 'инфо'],
    description: 'Информация о сервере',
    async execute(message) {
        const guild = message.guild;
        if (!guild) return message.reply('❌ Эта команда работает только на сервере.');

        const owner = await guild.fetchOwner().catch(() => null);
        const channels = guild.channels.cache;
        const text = channels.filter((c) => c.type === ChannelType.GuildText).size;
        const voice = channels.filter((c) => c.type === ChannelType.GuildVoice).size;
        const roles = guild.roles.cache.size;
        const emojis = guild.emojis.cache.size;
        const boosts = guild.premiumSubscriptionCount || 0;
        const created = guild.createdAt ? `<t:${Math.floor(guild.createdAt.getTime() / 1000)}:D>` : '—';

        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle(`📊 ${guild.name}`)
            .setThumbnail(guild.iconURL({ size: 256 }))
            .addFields(
                { name: 'Владелец', value: owner ? `${owner.user.tag}` : '—', inline: true },
                { name: 'Создан', value: created, inline: true },
                { name: 'Участников', value: String(guild.memberCount || 0), inline: true },
                { name: 'Каналы', value: `💬 ${text} · 🔊 ${voice}`, inline: true },
                { name: 'Роли', value: String(roles), inline: true },
                { name: 'Эмодзи / Бусты', value: `${emojis} / ${boosts}`, inline: true },
            )
            .setFooter({ text: `ID: ${guild.id}` });

        if (guild.bannerURL()) embed.setImage(guild.bannerURL({ size: 1024 }));

        await message.reply({ embeds: [embed] });
    },
};
