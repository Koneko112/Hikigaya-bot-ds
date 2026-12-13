const { AuditLogEvent } = require('discord.js');
const { logAction, wasHandled } = require('../utils/modlog');
const { COLORS } = require('../utils/embeds');

const AUDIT_WINDOW_MS = 20_000;

async function findAuditEntry(guild, memberId) {
    try {
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberUpdate, limit: 10 });
        const now = Date.now();
        return logs.entries.find((entry) => {
            const entryTarget = entry.targetId || (entry.target && entry.target.id);
            if (entryTarget !== memberId || now - entry.createdTimestamp >= AUDIT_WINDOW_MS) return false;
            return (entry.changes || []).some((change) => change.key === 'communicationDisabledUntil');
        }) || null;
    } catch {
        return null;
    }
}

function executorLabel(entry) {
    const executor = entry && entry.executor;
    if (!executor) return 'система (автоматически)';
    return `${executor} \`${executor.tag}\` (${executor.id})`;
}

function untilLabel(timestamp) {
    const seconds = Math.floor(Number(timestamp) / 1000);
    if (!Number.isFinite(seconds)) return '—';
    return `<t:${seconds}:F> (<t:${seconds}:R>)`;
}

module.exports = {
    name: 'guildMemberUpdate',
    async execute(oldMember, newMember) {
        const oldUntil = oldMember.communicationDisabledUntilTimestamp || null;
        const newUntil = newMember.communicationDisabledUntilTimestamp || null;
        if (oldUntil === newUntil) return;

        const guild = newMember.guild;
        if (!guild) return;

        // Мут из !mute уже записан командой — не дублируем.
        if (wasHandled(`mute:${newMember.id}`)) return;

        const entry = await findAuditEntry(guild, newMember.id);
        const reason = (entry && entry.reason) || 'Причина не указана';
        const user = `${newMember} \`${newMember.user.tag}\` (${newMember.id})`;

        // Мут выдан или продлён
        if (newUntil) {
            await logAction(guild, {
                title: oldUntil ? '🔇 Мут изменён' : '🔇 Выдан мут (таймаут)',
                color: COLORS.warning,
                fields: [
                    { name: 'Пользователь', value: user, inline: false },
                    { name: 'Кто выдал', value: executorLabel(entry), inline: false },
                    { name: 'До', value: untilLabel(newUntil), inline: true },
                    { name: 'Причина', value: reason, inline: true },
                ],
            });
            return;
        }

        // Мут снят: вручную или истёк
        const expired = oldUntil && Date.now() >= oldUntil - 2_000;
        await logAction(guild, {
            title: expired ? '🔊 Мут истёк' : '🔊 Мут снят',
            color: COLORS.success,
            fields: [
                { name: 'Пользователь', value: user, inline: false },
                { name: 'Кто снял', value: expired ? 'автоматически (истекло время)' : executorLabel(entry), inline: false },
                { name: 'Причина', value: expired ? '—' : reason, inline: true },
            ],
        });
    },
};
