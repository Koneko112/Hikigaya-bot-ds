const music = require('../utils/musicManager');

module.exports = {
    name: 'nowplaying',
    aliases: ['сейчас', 'np', 'now'],
    description: 'Показать, что играет сейчас',
    async execute(message) {
        const queue = music.getQueue(message.guildId);
        if (!queue || !queue.playing) {
            return message.reply('❌ Сейчас ничего не играет.');
        }
        return message.reply({
            embeds: [music.nowPlayingEmbed(queue)],
            components: [music.controlsRow()],
        });
    },
};
