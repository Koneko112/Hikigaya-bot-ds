const { EmbedBuilder } = require('discord.js');
const economyManager = require('../config/economyManager');
function eco(message){ return (message && message.guild && economyManager.forGuild) ? economyManager.forGuild(message.guild.id) : economyManager; }
const configManager = require('../config/configManager');
const winterManager = require('../config/winterManager');
function winterFor(message){ return (message && message.guild && winterManager.forGuild) ? winterManager.forGuild(message.guild.id) : winterManager; }

function formatMs(ms) {
    const totalMinutes = Math.ceil(ms / 60_000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours > 0) return `${hours} ╤З ${minutes} ╨╝╨╕╨╜`;
    return `${minutes} ╨╝╨╕╨╜`;
}

module.exports = {
    name: 'daily',
    aliases: ['╨┤╨╡╨╣╨╗╨╕', '╨▒╨╛╨╜╤Г╤Б'],
    description: '╨Ч╨░╨▒╤А╨░╤В╤М ╨╡╨╢╨╡╨┤╨╜╨╡╨▓╨╜╤Л╨╣ ╨▒╨╛╨╜╤Г╤Б',
    async execute(message) {
        const userId = message.author.id;
        const config = (configManager.forGuild ? configManager.forGuild(message.guild.id) : configManager).getConfig();
        const amount = Number(config.economy?.dailyAmount) || 100;

        const result = eco(message).claimDaily(userId, amount);
        if (result.ok) {
            try { winterFor(message).bump(userId, 'daily', 1); } catch (e) { console.error('[winter] daily bump:', e.message); }
        }

        if (!result.ok) {
            const embed = new EmbedBuilder()
                .setColor(0xff6b6b)
                .setTitle('тП│ ╨С╨╛╨╜╤Г╤Б ╤Г╨╢╨╡ ╨┐╨╛╨╗╤Г╤З╨╡╨╜')
                .setDescription(`╨Т╨╛╨╖╨▓╤А╨░╤Й╨░╨╣╤Б╤П ╤З╨╡╤А╨╡╨╖ **${formatMs(result.msLeft)}**.`);
            return message.reply({ embeds: [embed] });
        }

        const embed = new EmbedBuilder()
            .setColor(0xd8ffe9)
            .setTitle('ЁЯОБ ╨Х╨╢╨╡╨┤╨╜╨╡╨▓╨╜╤Л╨╣ ╨▒╨╛╨╜╤Г╤Б!')
            .setDescription(`╨в╤Л ╨┐╨╛╨╗╤Г╤З╨╕╨╗ **${result.amount}** ╨╝╨╛╨╜╨╡╤В!\n╨в╨╡╨║╤Г╤Й╨╕╨╣ ╨▒╨░╨╗╨░╨╜╤Б: **${result.balance}** ╨╝╨╛╨╜╨╡╤В.`)
            .setFooter({ text: '╨б╨╗╨╡╨┤╤Г╤О╤Й╨╕╨╣ ╨▒╨╛╨╜╤Г╤Б ╤З╨╡╤А╨╡╨╖ 24 ╤З╨░╤Б╨░ ┬╖ тЭДя╕П ╨Ч╨╕╨╝╨╜╨╕╨╣ ╨║╨▓╨╡╤Б╤В: !nw' });

        await message.reply({ embeds: [embed] });
    },
};
