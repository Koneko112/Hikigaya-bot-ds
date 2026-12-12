const { EmbedBuilder } = require('discord.js');
const settings = require('../config/settings');
const configManager = require('../config/configManager');

function findLogChannel(guild) {
    if (!guild) return null;

    const config = configManager.getConfig();
    const channelId = settings.logChannelId || config.logChannelId;
    if (channelId) {
        const byId = guild.channels.cache.get(channelId);
        if (byId) return byId;
    }

    return guild.channels.cache.find((channel) =>
        ['logs', 'логи', 'mod-logs', 'мод-логи'].includes(channel.name.toLowerCase())) || null;
}

/**
 * Отправить запись о модераторском действии в лог-канал.
 * Ошибки логирования не должны ломать саму команду.
 */
async function logAction(guild, { title, color = 0x7c5cfc, fields = [], footer }) {
    try {
        const channel = findLogChannel(guild);
        if (!channel) return;

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(title)
            .setFields(fields.filter(Boolean))
            .setTimestamp();

        if (footer) embed.setFooter({ text: footer });

        await channel.send({ embeds: [embed] });
    } catch (error) {
        console.error('Не удалось записать действие в лог-канал:', error.message);
    }
}

module.exports = { logAction, findLogChannel };
