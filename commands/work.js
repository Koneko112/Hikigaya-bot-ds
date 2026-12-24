const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return (message && message.guild && economyManager.forGuild) ? economyManager.forGuild(message.guild.id) : economyManager; }
const configManager = require('../config/configManager');
const winterManager = require('../config/winterManager');
function winterFor(message){ return (message && message.guild && winterManager.forGuild) ? winterManager.forGuild(message.guild.id) : winterManager; }

const WORK_COOLDOWN = 10 * 60 * 1000;

const workMessages = [
    'ЁЯзСтАНЁЯТ╗ ╨в╤Л ╨┐╨╛╨┤╤А╨░╨▒╨╛╤В╨░╨╗ ╨┐╤А╨╛╨│╤А╨░╨╝╨╝╨╕╤Б╤В╨╛╨╝',
    'ЁЯНФ ╨в╤Л ╨┐╨╛╨╢╨░╤А╨╕╨╗ ╨▒╤Г╤А╨│╨╡╤А╤Л',
    'ЁЯОи ╨в╤Л ╨╜╨░╤А╨╕╤Б╨╛╨▓╨░╨╗ ╨║╨░╤А╤В╨╕╨╜╤Г',
    'ЁЯЪХ ╨в╤Л ╨┐╨╛╨┤╨▓╤С╨╖ ╨┐╨░╤Б╤Б╨░╨╢╨╕╤А╨░',
    'ЁЯОд ╨в╤Л ╨▓╤Л╤Б╤В╤Г╨┐╨╕╨╗ ╨╜╨░ ╤Б╤Ж╨╡╨╜╨╡',
    'ЁЯУж ╨в╤Л ╤А╨░╨╖╨│╤А╤Г╨╖╨╕╨╗ ╨║╨╛╤А╨╛╨▒╨║╨╕',
    'ЁЯРХ ╨в╤Л ╨▓╤Л╨│╤Г╨╗╤П╨╗ ╤Б╨╛╨▒╨░╨║╤Г ╤Б╨╛╤Б╨╡╨┤╨░',
    'ЁЯз╣ ╨в╤Л ╤Г╨▒╤А╨░╨╗ ╨┤╨▓╨╛╤А',
];

function formatMs(ms) {
    const minutes = Math.ceil(ms / 60_000);
    return `${minutes} ╨╝╨╕╨╜`;
}

module.exports = {
    name: 'work',
    aliases: ['╤А╨░╨▒╨╛╤В╨░', '╤А╨░╨▒╨╛╤В╨░╤В╤М'],
    description: '╨Ч╨░╤А╨░╨▒╨╛╤В╨░╤В╤М ╨╝╨╛╨╜╨╡╤В╤Л (╤А╨░╨╖ ╨▓ 10 ╨╝╨╕╨╜╤Г╤В)',
    async execute(message) {
        const config = (configManager.forGuild ? configManager.forGuild(message.guild.id) : configManager).getConfig();
        const min = Number(config.economy?.workMin) || 50;
        const max = Number(config.economy?.workMax) || 200;

        const result = eco(message).work(message.author.id, {
            min,
            max,
            cooldownMs: WORK_COOLDOWN,
        });

        if (result.ok) {
            try { winterFor(message).bump(message.author.id, 'works', 1); } catch (e) { console.error('[winter] work bump:', e.message); }
        }

        if (!result.ok) {
            return message.reply(`тП│ ╨в╤Л ╤Г╨╢╨╡ ╤А╨░╨▒╨╛╤В╨░╨╗! ╨Ю╤В╨┤╨╛╤Е╨╜╨╕ ╨╡╤Й╤С **${formatMs(result.msLeft)}**.`);
        }

        const embed = new EmbedBuilder()
            .setColor(0xc9c9d4)
            .setTitle('ЁЯТ╝ ╨а╨░╨▒╨╛╤В╨░ ╨▓╤Л╨┐╨╛╨╗╨╜╨╡╨╜╨░')
            .setDescription(`${workMessages[Math.floor(Math.random() * workMessages.length)]}.\n\n` +
                `ЁЯТ░ ╨Ч╨░╤А╨░╨▒╨╛╤В╨░╨╜╨╛: **+${result.amount}** ╨╝╨╛╨╜╨╡╤В\n` +
                `ЁЯСЫ ╨С╨░╨╗╨░╨╜╤Б: **${result.balance}** ╨╝╨╛╨╜╨╡╤В`)
            .setFooter({ text: '╨б╨╗╨╡╨┤╤Г╤О╤Й╨░╤П ╤А╨░╨▒╨╛╤В╨░ ╤З╨╡╤А╨╡╨╖ 10 ╨╝╨╕╨╜╤Г╤В ┬╖ тЭДя╕П ╨Ч╨╕╨╝╨╜╨╕╨╣ ╨║╨▓╨╡╤Б╤В: !nw' });

        await message.reply({ embeds: [embed] });
    },
};
