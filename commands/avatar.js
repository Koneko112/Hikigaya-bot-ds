const { EmbedBuilder } = require('discord.js');

module.exports = {
    name: 'avatar',
    aliases: ['аватар', 'ava'],
    description: 'Показать аватар пользователя',
    async execute(message) {
        const target = message.mentions.users.first() || message.author;
        const url = target.displayAvatarURL({ size: 1024, extension: 'png' });

        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle(`🖼️ Аватар — ${target.username}`)
            .setImage(url)
            .setDescription(`[Открыть оригинал](${url})`);

        await message.reply({ embeds: [embed] });
    },
};
