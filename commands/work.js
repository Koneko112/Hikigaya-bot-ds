const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
const configManager = require('../config/configManager');
const winter = require('../config/winterManager');

const WORK_COOLDOWN = 10 * 60 * 1000;

const workMessages = [
    '🧑‍💻 Ты подработал программистом',
    '🍔 Ты пожарил бургеры',
    '🎨 Ты нарисовал картину',
    '🚕 Ты подвёз пассажира',
    '🎤 Ты выступил на сцене',
    '📦 Ты разгрузил коробки',
    '🐕 Ты выгулял собаку соседа',
    '🧹 Ты убрал двор',
];

function formatMs(ms) {
    const minutes = Math.ceil(ms / 60_000);
    return `${minutes} мин`;
}

module.exports = {
    name: 'work',
    aliases: ['работа', 'работать'],
    description: 'Заработать монеты (раз в 10 минут)',
    async execute(message) {
        const config = configManager.getConfig();
        const min = Number(config.economy?.workMin) || 50;
        const max = Number(config.economy?.workMax) || 200;

        const result = economyManager.work(message.author.id, {
            min,
            max,
            cooldownMs: WORK_COOLDOWN,
        });

        if (result.ok) {
            try { winter.bump(message.author.id, 'works', 1); } catch (e) { console.error('[winter] work bump:', e.message); }
        }

        if (!result.ok) {
            return message.reply(`⏳ Ты уже работал! Отдохни ещё **${formatMs(result.msLeft)}**.`);
        }

        const embed = new EmbedBuilder()
            .setColor(0xc9c9d4)
            .setTitle('💼 Работа выполнена')
            .setDescription(`${workMessages[Math.floor(Math.random() * workMessages.length)]}.\n\n` +
                `💰 Заработано: **+${result.amount}** монет\n` +
                `👛 Баланс: **${result.balance}** монет`)
            .setFooter({ text: 'Следующая работа через 10 минут · ❄️ Зимний квест: !nw' });

        await message.reply({ embeds: [embed] });
    },
};
