const { MessageFlags } = require('discord.js');
const settings = require('../config/settings');
const slash = require('../utils/slashCommands');
const music = require('../utils/musicManager');
const { logVerification } = require('../utils/modlog');

function ephemeralReply(interaction, content) {
    return interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => {});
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

                const supportRole = interaction.guild.roles.cache.get(settings.supportRoleId);
                const isSupport = supportRole && interaction.member.roles.cache.has(supportRole.id);
                if (!isSupport && !settings.isAdmin(interaction.user.id)) {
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

                let roleIds = [];
                let roleNames = [];
                let messageText = '';

                if (action === 'friend') {
                    roleIds = [settings.friendRoleId];
                    roleNames = ['Друг стримера'];
                    messageText = `${member} получил роль **Друг стримера**! 🎉`;
                } else if (action === 'subscriber') {
                    roleIds = settings.subscriberRoleIds;
                    roleNames = ['Подписчик'];
                    messageText = `${member} получил роли подписчика! 📺`;
                } else if (action === 'kick') {
                    await member.kick('Отказ в верификации').catch(() => {});
                    await logVerification(interaction.guild, {
                        title: '⛔ Отказ в верификации',
                        fields: [
                            { name: 'Участник', value: `${member} \`${member.user.tag}\` (${member.id})`, inline: false },
                            { name: 'Кто проверил', value: `${interaction.user} \`${interaction.user.tag}\` (${interaction.user.id})`, inline: false },
                            { name: 'Действие', value: 'Исключён с сервера', inline: true },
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

                const tempRole = interaction.guild.roles.cache.find((role) => role.name === settings.unverifiedRoleName);
                if (tempRole) await member.roles.remove(tempRole).catch(() => {});

                for (const roleId of roleIds) {
                    const role = interaction.guild.roles.cache.get(roleId);
                    if (role) await member.roles.add(role).catch(() => {});
                }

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
                        { name: 'Выдано', value: roleNames.join(', ') || '—', inline: true },
                        { name: 'Источник', value: 'Кнопка в канале верификации', inline: true },
                    ],
                });

                member.send(`✅ Ты получил роль(и): **${roleNames.join(', ')}**! Добро пожаловать! 🎉`)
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
