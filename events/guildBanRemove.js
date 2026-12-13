const { AuditLogEvent } = require('discord.js');
const { logAction, wasHandled } = require('../utils/modlog');
const { COLORS } = require('../utils/embeds');

const AUDIT_WINDOW_MS = 20_000;

async function findAuditEntry(guild, targetId) {
    try {
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanRemove, limit: 8 });
        const now = Date.now();
        return logs.entries.find((entry) => {
            const entryTarget = entry.targetId || (entry.target && entry.target.id);
            return entryTarget === targetId && now - entry.createdTimestamp < AUDIT_WINDOW_MS;
        }) || null;
    } catch {
        return null;
    }
}

module.exports = {
    name: 'guildBanRemove',
    async execute(ban) {
        const guild = ban.guild;
        const user = ban.user;
        if (!guild || !user) return;

        // Разбан из команды !unban уже записан в лог — не дублируем.
        if (wasHandled(`unban:${user.id}`)) return;

        const entry = await findAuditEntry(guild, user.id);
        const executor = entry && entry.executor
            ? `${entry.executor} \`${entry.executor.tag}\` (${entry.executor.id})`
            : 'неизвестно (нет доступа к аудиту)';

        await logAction(guild, {
            title: '🔓 Пользователь разбанен',
            color: COLORS.success,
            fields: [
                { name: 'Пользователь', value: `${user} \`${user.tag}\` (${user.id})`, inline: false },
                { name: 'Кто разбанил', value: executor, inline: false },
                { name: 'Причина', value: (entry && entry.reason) || 'Причина не указана', inline: false },
            ],
        });
    },
};
