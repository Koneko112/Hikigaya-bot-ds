const configManager = require('../config/configManager');
const referralsManager = require('../config/referralsManager');
const verification = require('../config/verification');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

module.exports = {
    name: 'guildMemberAdd',
    async execute(member) {
        if (member.user.bot) return;

        const gid = member.guild?.id;
        const config = (configManager.forGuild ? configManager.forGuild(gid) : configManager).getConfig();

        // ===== ПРИВЕТСТВЕННОЕ СООБЩЕНИЕ =====
        if (config.welcomeMessage) {
            const channel = member.guild.systemChannel;
            if (channel) {
                const message = config.welcomeMessage.replace('{user}', `<@${member.id}>`);
                channel.send(message).catch(() => {});
            }
        }

        // ===== РЕФЕРАЛЬНАЯ СИСТЕМА =====
        try {
            const result = (referralsManager.forGuild ? referralsManager.forGuild(gid) : referralsManager).confirmJoin(member.id, 500);
            if (result) {
                console.log(`✅ Реферал: ${member.user.tag} пришёл по приглашению от ${result.referrerId}`);

                // Деньги начисляются на сайте в разделе «Рефералы» (однократно).
                const referrer = await member.guild.members.fetch(result.referrerId).catch(() => null);
                if (referrer) {
                    referrer.send(`🎉 ${member.user.tag} присоединился по твоему приглашению!\n` +
                        `Забери бонус **${result.bonus}** монет на сайте в разделе «Рефералы».`)
                        .catch(() => {});
                }
            }
        } catch (error) {
            console.error('Ошибка в реферальной системе:', error);
        }

        // ===== ВЕРИФИКАЦИЯ =====
        try {
            const vcfg = verification.verificationConfig(gid);
            const tempRole = await verification.findUnverifiedRole(member.guild, vcfg, { create: true });
            if (tempRole) await member.roles.add(tempRole).catch(() => {});

            const channel = verification.findVerifyChannel(member.guild, vcfg);
            if (!channel) {
                console.log(`[verify] Канал для верификации не найден на сервере ${gid}. Создай текстовый канал «верификация» или укажи verifyChannelId в /admin/settings.`);
                return;
            }

            const canSend = channel.permissionsFor
                && (() => {
                    const perms = channel.permissionsFor(member.guild.members.me);
                    return perms && (perms.has('SendMessages') || perms.has(2048n) || perms.has(2048));
                })();
            if (canSend === false) {
                console.log(`[verify] Нет прав «Отправлять сообщения» в канале ${channel.name} (${channel.id}) на сервере ${gid}. Выдай боту доступ к каналу.`);
                return;
            }

            const supportRole = verification.findSupportRole(member.guild, vcfg);

            const embed = new EmbedBuilder()
                .setColor(0xfdcb6e)
                .setTitle('🆕 Новый участник')
                .setDescription(
                    `**Пользователь:** ${member} (${member.user.tag})\n` +
                    `**ID:** ${member.id}\n` +
                    `**Аккаунт создан:** ${member.user.createdAt.toLocaleDateString('ru-RU')}`,
                )
                .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
                .setFooter({ text: 'Выберите действие для этого пользователя' });

            const rows = [];
            let current = [];
            for (const button of verification.buttonsFromConfig(vcfg)) {
                if (!button.enabled) continue;
                // Стандартные кнопки скрываем, если на этом сервере нет их ролей.
                if (button.action === 'roles' && button.legacy && !verification.rolesById(member.guild, button.roleIds).length) {
                    continue;
                }
                const built = new ButtonBuilder()
                    .setCustomId(`verify_${member.id}_${button.id}`)
                    .setLabel(button.label)
                    .setStyle(ButtonStyle[button.style] || ButtonStyle.Secondary);
                current.push(built);
                if (current.length === 5) {
                    rows.push(new ActionRowBuilder().addComponents(...current));
                    current = [];
                }
            }
            if (current.length) rows.push(new ActionRowBuilder().addComponents(...current));

            await channel.send({
                content: supportRole ? `<@&${supportRole.id}>` : '',
                embeds: [embed],
                components: rows.slice(0, 5),
            });
        } catch (error) {
            console.error('Ошибка в верификации:', error);
        }
    },
};
