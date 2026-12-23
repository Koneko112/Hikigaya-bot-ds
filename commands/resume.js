const music = require('../utils/musicManager');

module.exports = {
    name: 'resume',
    aliases: ['продолжить', 'continue', 'unpause'],
    description: 'Продолжить воспроизведение после паузы',
    async execute(message) {
        const resumed = music.resume(message.guildId);
        if (!resumed) {
            return message.reply('❌ Сейчас нечего продолжать.');
        }
        return message.reply('▶️ Продолжаю воспроизведение.');
    },
};
