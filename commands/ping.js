const { EmbedBuilder } = require('discord.js');

module.exports = {
    name: 'ping',
    aliases: ['пинг'],
    description: 'Проверить задержку бота',
    async execute(message, args, client) {
        const sent = await message.reply('🏓 Измеряю...');
        const roundtrip = sent.createdTimestamp - message.createdTimestamp;
        const ws = Math.round(client.ws.ping);

        const embed = new EmbedBuilder()
            .setColor(0xe8e8f0)
            .setTitle('🏓 Понг!')
            .addFields(
                { name: 'WebSocket', value: `${ws} мс`, inline: true },
                { name: 'Сообщение', value: `${roundtrip} мс`, inline: true },
                { name: 'Аптайм', value: `${Math.floor(client.uptime / 60000)} мин`, inline: true },
                { name: 'Серверов', value: `${client.guilds.cache.size}`, inline: true },
            );

        await sent.edit({ content: '', embeds: [embed] });
    },
};
