/**
 * Единый визуальный стиль HIKIGAYA.
 * Монохромная «хай-тек» палитра: белый, серебро, графит.
 * Все новые эмбеды собираются через этот модуль, чтобы бот выглядел цельно.
 */
const { EmbedBuilder } = require('discord.js');

const COLORS = {
    base: 0xe8e8f0,
    white: 0xffffff,
    silver: 0xc9c9d4,
    muted: 0x8b8b96,
    success: 0xd8ffe9,
    warning: 0xe6e6ee,
    danger: 0xff6b6b,
};

const BRAND = 'HIKIGAYA';

function brand(embed, section) {
    return embed
        .setColor(embed.data.color ?? COLORS.base)
        .setFooter({ text: section ? `${BRAND} // ${section}` : `${BRAND} // SYSTEM` })
        .setTimestamp();
}

function createEmbed({ title, description, color = COLORS.base, fields = [], thumbnail, image, section } = {}) {
    const embed = new EmbedBuilder().setColor(color);
    if (title) embed.setTitle(title);
    if (description) embed.setDescription(description);
    if (thumbnail) embed.setThumbnail(thumbnail);
    if (image) embed.setImage(image);
    if (fields.length) embed.addFields(fields);
    return brand(embed, section);
}

function progressBar(currentMs, totalSeconds, size = 14) {
    if (!totalSeconds || totalSeconds <= 0) return '▬'.repeat(size);
    const ratio = Math.min(1, Math.max(0, currentMs / (totalSeconds * 1000)));
    const filled = Math.round(ratio * size);
    return `${'█'.repeat(filled)}${'▬'.repeat(Math.max(0, size - filled))}`;
}

function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
    const total = Math.floor(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (value) => String(value).padStart(2, '0');
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

module.exports = { COLORS, BRAND, brand, createEmbed, progressBar, formatDuration };
