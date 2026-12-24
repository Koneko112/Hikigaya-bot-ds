/**
 * Автомодерация сообщений.
 *
 * Проверяет каждое сообщение по правилам из data/automod.json:
 *  - запрещённые слова;
 *  - инвайты Discord;
 *  - ссылки вне белого списка;
 *  - массовые упоминания;
 *  - капс;
 *  - повторы;
 *  - спам.
 *
 * За нарушение бот удаляет сообщение, выдаёт страйк (варн) и применяет
 * наказание по лестнице: 1 — варн, 2 — мут 10 мин, 3 — час, 4 — сутки,
 * 5 и далее — неделя. Всё настраивается в админке.
 *
 * Ошибки автомодерации никогда не ломают обработку команд.
 */
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('../config/settings');
const automodManager = require('../config/automodManager');
const warningsManager = require('../config/warningsManager');
const { logAction, markHandled } = require('./modlog');
const { COLORS, BRAND } = require('./embeds');

const HISTORY_LIMIT = 5000;
const HISTORY_HORIZON = 120_000;
const NOTICE_TTL = 8_000;

const history = new Map();
const cooldowns = new Map();

const COMMON_TLDS = [
    'com', 'net', 'org', 'ru', 'io', 'gg', 'tv', 'me', 'ua', 'kz', 'by',
    'info', 'xyz', 'site', 'online', 'store', 'pro', 'app', 'dev', 'club',
    'top', 'link', 'click', 'shop', 'tech', 'live', 'fun', 'space', 'website',
    'co', 'uk', 'de', 'fr', 'us', 'ca', 'au', 'su',
];

const LINK_RE = new RegExp(
    `\\b((?:[a-z0-9-]+\\.)+(?:${COMMON_TLDS.join('|')}))(?=$|[^a-z0-9-])(?!\\.[a-z0-9])`,
    'gi',
);
const INVITE_RE = /(?:discord\.gg|discord(?:app)?\.com\/invite|discord\.me)\/[a-z0-9-]+/i;

function normalizeText(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeForCompare(value) {
    return normalizeText(value).replace(/[^\p{L}\p{N}]+/gu, '');
}

function hostOf(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/^www\./, '')
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/:\d+$/, '');
}

function hostAllowed(host, whitelist) {
    return whitelist.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

function formatMinutes(minutes) {
    const value = Number(minutes) || 0;
    if (value >= 1440) {
        const days = Math.round((value / 1440) * 10) / 10;
        return `${days} дн.`;
    }
    if (value >= 60) {
        const hours = Math.round((value / 60) * 10) / 10;
        return `${hours} ч.`;
    }
    return `${value} мин.`;
}

function pruneHistory(key, now) {
    const entry = history.get(key);
    if (!entry) return null;

    entry.spam = entry.spam.filter((time) => now - time <= HISTORY_HORIZON);
    entry.repeats = entry.repeats.filter((item) => now - item.ts <= HISTORY_HORIZON);

    if (!entry.spam.length && !entry.repeats.length) {
        history.delete(key);
        return null;
    }
    return entry;
}

function cleanupMaps(now) {
    if (history.size > HISTORY_LIMIT) {
        for (const [key, entry] of history) {
            if (!entry.spam.length && !entry.repeats.length) history.delete(key);
        }
    }
    if (cooldowns.size > 2000) {
        for (const [key, time] of cooldowns) {
            if (now - time > 60 * 60 * 1000) cooldowns.delete(key);
        }
    }
}

/**
 * Проверка одного сообщения. Возвращает нарушение или null.
 * Историю спама/повторов ведёт сам — вызывать только для сообщений,
 * которые реально нужно проверять.
 */
function detect(message, config) {
    const rules = config.rules;
    const raw = String(message.content || '');
    const normalized = normalizeText(raw);
    const now = Date.now();
    const guildId = message.guildId || message.guild?.id || 'dm';
    const key = `${guildId}:${message.author?.id || 'unknown'}`;

    let entry = pruneHistory(key, now);
    if (!entry) {
        entry = { spam: [], repeats: [] };
        history.set(key, entry);
    }

    entry.spam.push(now);
    entry.repeats.push({ text: normalizeForCompare(raw), ts: now });
    if (entry.spam.length > 200) entry.spam.splice(0, entry.spam.length - 200);
    if (entry.repeats.length > 100) entry.repeats.splice(0, entry.repeats.length - 100);
    cleanupMaps(now);

    if (rules.badWords.enabled && rules.badWords.words.length) {
        for (const word of rules.badWords.words) {
            if (normalized.includes(word)) {
                return { rule: 'badWords', label: `запрещённое слово «${word}»` };
            }
        }
    }

    if (rules.invites.enabled && INVITE_RE.test(raw)) {
        return { rule: 'invites', label: 'реклама Discord-сервера (инвайт)' };
    }

    if (rules.links.enabled) {
        LINK_RE.lastIndex = 0;
        let match;
        while ((match = LINK_RE.exec(raw)) !== null) {
            const host = hostOf(match[1]);
            if (!hostAllowed(host, rules.links.whitelist)) {
                return { rule: 'links', label: `ссылка вне белого списка (${host})` };
            }
        }
    }

    if (rules.mentions.enabled) {
        const mentions = message.mentions;
        const count = (mentions?.users?.size || 0)
            + (mentions?.roles?.size || 0)
            + (mentions?.everyone ? rules.mentions.max + 1 : 0);
        if (count > rules.mentions.max) {
            return { rule: 'mentions', label: `массовые упоминания (${count})` };
        }
    }

    if (rules.caps.enabled && raw) {
        const letters = raw.match(/[a-zа-яё]/gi) || [];
        if (letters.length >= rules.caps.minLength) {
            const upper = letters.filter((letter) => letter !== letter.toLowerCase()).length;
            const percent = Math.round((upper / letters.length) * 100);
            if (percent >= rules.caps.percent) {
                return { rule: 'caps', label: `слишком много капса (${percent}%)` };
            }
        }
    }

    if (rules.repeats.enabled) {
        const text = normalizeForCompare(raw);
        if (text.length >= 3) {
            const same = entry.repeats.filter((item) =>
                item.text === text && now - item.ts <= rules.repeats.seconds * 1000);
            if (same.length >= rules.repeats.count) {
                return { rule: 'repeats', label: `повтор одного сообщения (${same.length} раз)` };
            }
        }
    }

    if (rules.spam.enabled) {
        const recent = entry.spam.filter((time) => now - time <= rules.spam.seconds * 1000);
        if (recent.length >= rules.spam.count) {
            return { rule: 'spam', label: `спам (${recent.length} сообщений за ${rules.spam.seconds} сек.)` };
        }
    }

    return null;
}

function isExempt(message, config) {
    const author = message.author;
    const member = message.member;
    if (!author || author.bot) return true;
    if (settings.isAdmin(author.id)) return true;
    if (!member) return true;

    if (member.permissions?.has?.(PermissionFlagsBits.ManageMessages)) return true;
    if (member.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;

    const roles = member.roles?.cache;
    if (roles && config.exemptRoleIds.some((id) => roles.has(id))) return true;

    const channelId = String(message.channelId || message.channel?.id || '');
    if (channelId && config.ignoredChannelIds.includes(channelId)) return true;

    return false;
}

function punishmentText(punishment, applied) {
    if (punishment.action === 'mute') {
        const base = `мут на ${formatMinutes(punishment.minutes)}`;
        return applied ? base : `${base} (не удалось применить — роль выше)`;
    }
    return 'предупреждение (без мута)';
}

function messageSnippet(raw) {
    const text = String(raw || '').replace(/`/g, 'ˋ').replace(/\s+/g, ' ').trim();
    if (!text) return '—';
    return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}

function buildNotice(message, violation, strikes, text) {
    return new EmbedBuilder()
        .setColor(COLORS.warning)
        .setTitle(strikes === 1 ? '⚠️ Предупреждение автомодерации' : '🤖 Автомодерация')
        .setDescription(`${message.author} — ${violation.label}`)
        .addFields(
            { name: 'Страйк', value: `${strikes}`, inline: true },
            { name: 'Наказание', value: text, inline: true },
        )
        .setFooter({ text: `${BRAND} // AUTOMOD` })
        .setTimestamp();
}

/**
 * Обработать сообщение. Возвращает true, если сообщение было нарушением
 * (и его нужно исключить из дальнейшей обработки команд).
 */
async function handle(message) {
    try {
        const config = (automodManager.forGuild ? automodManager.forGuild(message.guild?.id) : automodManager).getConfig();
        if (!config.enabled) return false;
        if (!message.guild) return false;
        if (isExempt(message, config)) return false;

        const violation = detect(message, config);
        if (!violation) return false;

        const author = message.author;
        const cooldownKey = `${message.guild.id}:${author.id}`;
        const now = Date.now();
        const last = cooldowns.get(cooldownKey) || 0;
        const cooling = config.cooldownSeconds > 0 && now - last < config.cooldownSeconds * 1000;

        // Пока действует пауза — просто чистим сообщение, без новых страйков.
        if (cooling) {
            if (config.deleteMessage && message.deletable !== false) {
                await message.delete().catch(() => {});
            }
            return true;
        }
        cooldowns.set(cooldownKey, now);

        if (config.deleteMessage && message.deletable !== false) {
            await message.delete().catch(() => {});
        }

        const reason = `Автомодерация: ${violation.label}`;
        warningsManager.addWarning(message.guild.id, author.id, 'automod', reason);
        const strikes = warningsManager.countAutomodWarnings(
            message.guild.id,
            author.id,
            config.warnDecayDays,
        );
        const punishment = automodManager.punishmentFor(config, strikes);

        let applied = true;
        if (punishment.action === 'mute') {
            const member = message.member
                || await message.guild.members.fetch(author.id).catch(() => null);
            if (member && member.moderatable !== false) {
                markHandled(`mute:${author.id}`);
                try {
                    await member.timeout(punishment.minutes * 60 * 1000, reason);
                } catch (error) {
                    applied = false;
                    console.error('Автомодерация: не удалось выдать мут:', error.message);
                }
            } else {
                applied = false;
            }
        }

        const text = punishmentText(punishment, applied);

        if (config.notifyChannel) {
            const notice = buildNotice(message, violation, strikes, text);
            message.channel.send({ embeds: [notice] })
                .then((sent) => {
                    if (sent && typeof sent.delete === 'function') {
                        setTimeout(() => sent.delete().catch(() => {}), NOTICE_TTL).unref?.();
                    }
                })
                .catch(() => {});
        }

        if (config.dmUser) {
            author.send({
                embeds: [
                    new EmbedBuilder()
                        .setColor(COLORS.warning)
                        .setTitle('🤖 Автомодерация')
                        .setDescription(`На сервере **${message.guild.name}** сработало правило: **${violation.label}**.`)
                        .addFields(
                            { name: 'Наказание', value: text, inline: true },
                            { name: 'Страйк', value: `${strikes}`, inline: true },
                        )
                        .setFooter({ text: `${BRAND} // AUTOMOD` })
                        .setTimestamp(),
                ],
            }).catch(() => {});
        }

        await logAction(message.guild, {
            title: punishment.action === 'mute'
                ? '🤖 Автомодерация: мут'
                : '🤖 Автомодерация: предупреждение',
            color: COLORS.warning,
            fields: [
                { name: 'Пользователь', value: `${author} \`${author.tag || author.username}\` (${author.id})`, inline: false },
                { name: 'Правило', value: violation.label, inline: true },
                { name: 'Страйк', value: `${strikes}`, inline: true },
                { name: 'Наказание', value: text, inline: true },
                { name: 'Канал', value: `${message.channel}`, inline: true },
                { name: 'Сообщение', value: messageSnippet(message.content), inline: false },
            ],
        });

        return true;
    } catch (error) {
        console.error('Ошибка автомодерации:', error.message);
        return false;
    }
}

/** Сбросить внутреннюю историю по пользователю (используется командой reset). */
function forgetUser(guildId, userId) {
    history.delete(`${guildId}:${userId}`);
}

module.exports = {
    handle,
    detect,
    forgetUser,
    formatMinutes,
    normalizeText,
    normalizeForCompare,
    hostOf,
    hostAllowed,
};
