const music = require('../utils/musicManager');

module.exports = {
    name: 'queue',
    aliases: ['очередь', 'q'],
    description: 'Показать очередь треков',
    async execute(message) {
        const queue = music.getQueue(message.guildId);
        if (!queue || queue.songs.length === 0) {
            return message.reply('📭 Очередь пуста.');
        }
        return message.reply({ embeds: [music.queueEmbed(queue)] });
    },
};
