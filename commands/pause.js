const music = require('../utils/musicManager');

module.exports = {
    name: 'pause',
    aliases: ['пауза'],
    description: 'Поставить музыку на паузу',
    async execute(message) {
        const paused = music.pause(message.guildId);
        if (!paused) {
            return message.reply('❌ Сейчас нечего ставить на паузу.');
        }
        return message.reply('⏸️ Пауза. Напиши `!resume`, чтобы продолжить.');
    },
};
