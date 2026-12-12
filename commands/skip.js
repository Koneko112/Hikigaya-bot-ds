const music = require('../utils/musicManager');
const { createEmbed, COLORS } = require('../utils/embeds');

module.exports = {
    name: 'skip',
    aliases: ['скип', 'пропустить', 'next'],
    description: 'Пропустить текущий трек',
    async execute(message) {
        const queue = music.getQueue(message.guildId);
        if (!queue || !queue.playing) {
            return message.reply('❌ Сейчас ничего не играет.');
        }

        const skipped = music.skip(message.guildId);
        return message.reply({
            embeds: [createEmbed({
                title: 'HIKIGAYA // AUDIO',
                description: `⏭️ Пропущен: **${music.cleanTitle(skipped?.title)}**`,
                color: COLORS.silver,
                section: 'AUDIO',
            })],
        });
    },
};
