const { logVoice } = require('../utils/modlog');

function userField(member) {
    return `${member} \`${member.user.tag}\` (${member.id})`;
}

module.exports = {
    name: 'voiceStateUpdate',
    async execute(oldState, newState) {
        const guild = newState.guild || oldState.guild;
        const member = newState.member || oldState.member;
        if (!guild || !member || member.user.bot) return;

        const oldChannel = oldState.channel;
        const newChannel = newState.channel;
        const user = userField(member);

        // Зашёл в голосовой канал
        if (!oldChannel && newChannel) {
            return logVoice(guild, {
                title: '🔊 Вошёл в голосовой канал',
                fields: [
                    { name: 'Пользователь', value: user, inline: true },
                    { name: 'Канал', value: `${newChannel}`, inline: true },
                ],
            });
        }

        // Вышел из голосового канала
        if (oldChannel && !newChannel) {
            return logVoice(guild, {
                title: '🔈 Вышел из голосового канала',
                fields: [
                    { name: 'Пользователь', value: user, inline: true },
                    { name: 'Канал', value: `${oldChannel}`, inline: true },
                ],
            });
        }

        // Перешёл в другой канал
        if (oldChannel && newChannel && oldChannel.id !== newChannel.id) {
            return logVoice(guild, {
                title: '↔️ Перешёл в другой голосовой канал',
                fields: [
                    { name: 'Пользователь', value: user, inline: false },
                    { name: 'Откуда', value: `${oldChannel}`, inline: true },
                    { name: 'Куда', value: `${newChannel}`, inline: true },
                ],
            });
        }

        // Серверный мут (выдаётся модератором через Discord)
        if (oldState.serverMute !== newState.serverMute) {
            return logVoice(guild, {
                title: newState.serverMute ? '🎙 Выдан серверный мут' : '🎙 Снят серверный мут',
                fields: [
                    { name: 'Пользователь', value: user, inline: true },
                    { name: 'Канал', value: newChannel ? `${newChannel}` : '—', inline: true },
                ],
            });
        }

        // Серверная глушь
        if (oldState.serverDeaf !== newState.serverDeaf) {
            return logVoice(guild, {
                title: newState.serverDeaf ? '🎧 Выдана серверная глушь' : '🎧 Снята серверная глушь',
                fields: [
                    { name: 'Пользователь', value: user, inline: true },
                    { name: 'Канал', value: newChannel ? `${newChannel}` : '—', inline: true },
                ],
            });
        }
    },
};
