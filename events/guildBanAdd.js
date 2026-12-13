const { AuditLogEvent } = require('discord.js');
const { logAction, markHandled, wasHandled } = require('../utils/modlog');
const { COLORS } = require('../utils/embeds');

const AUDIT_WINDOW_MS = 20_000;

/** Найти запись аудита о только что произошедшем действии. */
async function findAuditEntry(guild, type, targetId) {
    try {
        const logs = await guild.fetchAuditLogs({ type, limit: 8 });
        const now = Date.now();
        return logs.entries.find((entry) => {
            const entryTarget = entry.targetId || (entry.target && entry.target.id);
            return entryTarget === targetId && now - entry.createdTimestamp < AUDIT_WINDOW_MS;
        }) || null;
    } catch {
        return null;
    }
}

function executorLabel(entry) {
    const executor = entry && entry.executor;
    if (!executor) return 'неизвестно (нет доступа к аудиту)';
    return `${executor} \`${executor.tag}\` (${executor.id})`;
}

module.exports = {
    name: 'guildBanAdd',
    async execute(ban) {
        const guild = ban.guild;
        const user = ban.user;
        if (!guild || !user) return;

        const key = `ban:${user.id}`;
        if (wasHandled(key)) return;

        const entry = await findAuditEntry(guild, AuditLogEvent.MemberBanAdd, user.id);

        // Бан из команды !ban уже записан в лог — не дублируем.
        if (entry && entry.executor && entry.executor.id === guild.client.user?.id) {
            markHandled(key);
            return;
        }

        const reason = (entry && entry.reason) || ban.reason || 'Причина не указана';

        await logAction(guild, {
            title: '🔨 Пользователь забанен',
            color: COLORS.danger,
            fields: [
                { name: 'Пользователь', value: `${user} \`${user.tag}\` (${user.id})`, inline: false },
                { name: 'Кто забанил', value: executorLabel(entry), inline: false },
                { name: 'Причина', value: reason, inline: false },
            ],
        });
    },
};
