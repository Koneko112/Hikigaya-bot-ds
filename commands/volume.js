const music = require('../utils/musicManager');

module.exports = {
    name: 'volume',
    aliases: ['громкость', 'vol'],
    description: 'Громкость бота: !volume <0-200>',
    async execute(message, args) {
        const queue = music.getQueue(message.guildId);
        if (!queue) {
            return message.reply('❌ Сейчас ничего не играет.');
        }

        if (!args[0]) {
            return message.reply(`🔊 Текущая громкость: **${Math.round(queue.volume * 100)}%**`);
        }

        const value = Number.parseInt(args[0], 10);
        if (!Number.isFinite(value) || value < 1 || value > 200) {
            return message.reply('❌ Укажи громкость от 1 до 200. Например: `!volume 80`');
        }

        const volume = music.setVolume(message.guildId, value / 100);
        return message.reply(`🔊 Громкость: **${Math.round(volume * 100)}%**`);
    },
};
