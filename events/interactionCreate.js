const { MessageFlags } = require('discord.js');
const verification = require('../config/verification');
const slash = require('../utils/slashCommands');
const music = require('../utils/musicManager');
const { logVerification } = require('../utils/modlog');

function ephemeralReply(interaction, content) {
    return interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
}

function hasGuildPermission(guild, permission, bit) {
    const perms = guild?.members?.me?.permissions;
    if (!perms || typeof perms.has !== 'function') return null;
    return Boolean(perms.has(permission) || perms.has(bit));
}

module.exports = {
    name: 'interactionCreate',
    async execute(interaction, client) {
        try {
            if (interaction.isChatInputCommand()) {
                return await slash.handle(interaction, client);
            }

            // ===== ПЕРЕКЛЮЧАТЕЛЬ ВЕТОК ПОМОЩИ =====
            if (interaction.isStringSelectMenu() && interaction.customId === 'help_view') {
                const help = client.commands.get('help');
                if (!help) {
                    return ephemeralReply(interaction, '❌ Команда помощи недоступна.');
                }

                const admin = help.isAdmin(interaction.member, interaction.user.id);
                const view = admin && interaction.values[0] === 'admin' ? 'admin' : 'player';
                const prefix = help.getPrefix(interaction.guild?.id);

                return interaction.update({
                    embeds: [help.buildEmbed(view, client, prefix, admin)],
                    components: help.buildComponents(view, admin),
                }).catch(() => {});
            }

            if (!interaction.isButton()) return;

            // ===== УПРАВЛЕНИЕ МУЗЫКОЙ =====
            if (interaction.customId.startsWith('music_')) {
                const queue = music.getQueue(interaction.guildId);
                if (!queue) {
                    return ephemeralReply(interaction, '❌ Сейчас ничего не играет.');
                }

                const botChannel = interaction.guild.members.me?.voice?.channelId;
                if (!interaction.member?.voice?.channelId || interaction.member.voice.channelId !== botChannel) {
                    return ephemeralReply(interaction, '❌ Зайди в тот же голосовой канал, где играет бот.');
                }

                if (interaction.customId === 'music_queue') {
                    return interaction.reply({
                        embeds: [music.queueEmbed(queue)],
                        flags: MessageFlags.Ephemeral,
                    }).catch(() => {});
                }

                if (interaction.customId === 'music_toggle') {
                    const state = music.toggle(interaction.guildId);
                    if (!state) return ephemeralReply(interaction, '❌ Нечего ставить на паузу.');
                    return interaction.update({
                        embeds: [music.nowPlayingEmbed(queue)],
                        components: [music.controlsRow()],
                    }).catch(() => {});
                }

                if (interaction.customId === 'music_skip') {
                    const skipped = music.skip(interaction.guildId);
                    if (!skipped) return ephemeralReply(interaction, '❌ Сейчас ничего не играет.');
                    return ephemeralReply(interaction, `⏭️ Пропущен: ${music.cleanTitle(skipped.title)}`);
                }

                if (interaction.customId === 'music_stop') {
                    music.stop(interaction.guildId);
                    return interaction.update({
                        embeds: [music.stoppedEmbed('⏹️ Музыка остановлена, я вышел из канала.')],
                        components: [],
                    }).catch(() => {});
                }

                return;
            }

            // ===== ВЕРИФИКАЦИЯ =====
            if (interaction.customId.startsWith('verify_')) {
                if (!interaction.member) return;

                const vcfg = verification.verificationConfig(interaction.guild.id);
                if (!verification.isVerifier(interaction.guild, interaction.member, interaction.user.id, vcfg)) {
                    return ephemeralReply(interaction, '❌ Только саппорт может верифицировать пользователей!');
                }

                const [, userId, action] = interaction.customId.split('_');
                if (!userId || !action) {
                    return ephemeralReply(interaction, '❌ Некорректная кнопка верификации');
                }

                const member = await interaction.guild.members.fetch(userId).catch(() => null);
                if (!member) {
                    return ephemeralReply(interaction, '❌ Пользователь не найден на сервере');
                }

                const button = verification.buttonsFromConfig(vcfg).find((b) => b.id === action && b.enabled);
                const effectiveAction = button
                    ? button.action
                    : (action === 'friend' || action === 'subscriber' ? 'roles' : (action === 'kick' ? 'kick' : null));
                if (!effectiveAction) {
                    return ephemeralReply(interaction, '❌ Эта кнопка больше не настроена. Обнови сообщение верификации или проверь /admin/settings.');
                }

                let rolesToGrant = [];
                let messageText = '';

                if (effectiveAction === 'roles') {
                    rolesToGrant = button
                        ? verification.rolesById(interaction.guild, button.roleIds)
                        : verification.rolesForAction(interaction.guild, action, vcfg);
                    if (!rolesToGrant.length) {
                        return ephemeralReply(interaction, '❌ Роли для этой кнопки не найдены на этом сервере. Настрой их в /admin/settings.');
                    }
                } else if (effectiveAction === 'kick') {
                    if (hasGuildPermission(interaction.guild, 'KickMembers', 2n) === false) {
                        return ephemeralReply(interaction, '❌ У бота нет прав «Исключать участников». Выдай их в настройках роли бота на этом сервере.');
                    }
                    const kicked = await member.kick('Отказ в верификации').then(() => true, () => false);
                    if (!kicked) {
                        return ephemeralReply(interaction, '❌ Не удалось исключить участника. Проверь права бота и позицию его роли.');
                    }
                    await logVerification(interaction.guild, {
                        title: '⛔ Отказ в верификации',
                        fields: [
                            { name: 'Участник', value: `${member} \`${member.user.tag}\` (${member.id})`, inline: false },
                            { name: 'Кто проверил', value: `${interaction.user} \`${interaction.user.tag}\` (${interaction.user.id})`, inline: false },
                            { name: 'Действие', value: 'Исключён с сервера', inline: true },
                            { name: 'Кнопка', value: button?.label || action, inline: true },
                            { name: 'Источник', value: 'Кнопка в канале верификации', inline: true },
                        ],
                    });
                    return interaction.update({
                        content: `❌ Пользователь ${member.user.tag} был исключён`,
                        components: [],
                        embeds: [],
                    }).catch(() => {});
                } else {
                    return ephemeralReply(interaction, '❌ Неизвестное действие');
                }

                if (hasGuildPermission(interaction.guild, 'ManageRoles', 1n << 28n) === false) {
                    return ephemeralReply(interaction, '❌ У бота нет прав «Управлять ролями». Выдай их в настройках роли бота на этом сервере и поставь её выше выдаваемых ролей.');
                }

                const tempRole = verification.findUnverifiedRole(interaction.guild, vcfg);
                if (tempRole && tempRole.id !== interaction.guild.id) {
                    await member.roles.remove(tempRole).catch(() => {});
                }

                const granted = [];
                for (const role of rolesToGrant) {
                    const ok = await member.roles.add(role).then(() => true, (error) => {
                        console.error(`[verify] Не удалось выдать роль ${role.name}: ${error.message}`);
                        return false;
                    });
                    if (ok) granted.push(role);
                }
                if (!granted.length) {
                    return ephemeralReply(interaction, '❌ Не удалось выдать роли. Проверь права бота «Управлять ролями» и позицию его роли выше выдаваемых.');
                }
                rolesToGrant = granted;
                const names = rolesToGrant.map((r) => r.name).join(', ');
                messageText = `${member} получил роль(и) **${names}**! 🎉`;

                await interaction.update({
                    content: `✅ ${messageText}`,
                    components: [],
                    embeds: [],
                }).catch(() => {});

                await logVerification(interaction.guild, {
                    title: '✅ Участник верифицирован',
                    fields: [
                        { name: 'Участник', value: `${member} \`${member.user.tag}\` (${member.id})`, inline: false },
                        { name: 'Кто провёл', value: `${interaction.user} \`${interaction.user.tag}\` (${interaction.user.id})`, inline: false },
                        { name: 'Выдано', value: rolesToGrant.map((r) => r.name).join(', ') || '—', inline: true },
                        { name: 'Источник', value: 'Кнопка в канале верификации', inline: true },
                    ],
                });

                member.send(`✅ Ты получил роль(и): **${rolesToGrant.map((r) => r.name).join(', ')}**! Добро пожаловать! 🎉`)
                    .catch(() => console.log(`Не удалось отправить сообщение ${member.user.tag}`));

                return;
            }

            // Сюда можно добавлять обработку других кнопок.
        } catch (error) {
            console.error('❌ Ошибка в interactionCreate:', error);
            if (interaction.isRepliable() && !interaction.replied) {
                ephemeralReply(interaction, '❌ Произошла ошибка. Попробуй позже.');
            }
        }
    },
};
