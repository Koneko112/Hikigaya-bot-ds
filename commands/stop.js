const music = require('../utils/musicManager');
const { createEmbed, COLORS } = require('../utils/embeds');

module.exports = {
    name: 'stop',
    aliases: ['стоп', 'выйти', 'leave'],
    description: 'Остановить музыку, очистить очередь и выйти из канала',
    async execute(message) {
        const queue = music.getQueue(message.guildId);
        if (!queue) {
            return message.reply('❌ Сейчас ничего не играет.');
        }

        music.stop(message.guildId);
        return message.reply({
            embeds: [createEmbed({
                title: 'HIKIGAYA // AUDIO',
                description: '⏹️ Музыка остановлена, очередь очищена, я вышел из канала.',
                color: COLORS.muted,
                section: 'AUDIO',
            })],
        });
    },
};
