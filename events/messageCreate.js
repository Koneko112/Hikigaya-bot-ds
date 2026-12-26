const configManager = require('../config/configManager');
const economyManager = require('../config/economyManager');
const contestManager = require('../config/contestManager');
const settings = require('../config/settings');
const profileCommand = require('../commands/profile');
const automod = require('../utils/automod');

const cooldowns = new Map();

function getPrefix(guildId) {
    const config = (configManager.forGuild ? configManager.forGuild(guildId) : configManager).getConfig();
    return config.prefix || settings.prefix || '!';
}

function checkCooldown(userId, commandName, seconds) {
    if (!seconds || seconds <= 0) return 0;

    const key = `${userId}:${commandName}`;
    const now = Date.now();
    const until = cooldowns.get(key) || 0;

    if (now < until) return until - now;

    cooldowns.set(key, now + seconds * 1000);
    if (cooldowns.size > 5000) {
        for (const [entry, time] of cooldowns) {
            if (time < now) cooldowns.delete(entry);
        }
    }
    return 0;
}

module.exports = {
    name: 'messageCreate',
    async execute(message, client) {
        if (!message.guild) return; // личка не поддерживается
        if (message.author.bot) return;

        // Счётчик сообщений (запись батчится, чтобы не писать файл на каждое сообщение).
        try {
            profileCommand.updateMessageCount(message.author.id, message.guild.id);
        } catch (error) {
            console.error('Ошибка обновления статистики:', error.message);
        }

        // Зимний квест: считаем сообщения (только не-команды).
        try {
            const winterManager = require('../config/winterManager');
            const winter = winterManager.forGuild ? winterManager.forGuild(message.guild.id) : winterManager;
            if (!message.content.startsWith(getPrefix(message.guild.id))) winter.bump(message.author.id, 'messages', 1);
        } catch (error) {
            console.error('[winter] message bump:', error.message);
        }

        // Автомодерация: спам, капс, ссылки, инвайты и т.д.
        // Если сообщение нарушило правило — оно уже удалено и наказание выдано.
        try {
            if (await automod.handle(message)) return;
        } catch (error) {
            console.error('Ошибка автомодерации:', error.message);
        }

        // Конкурс: код из видео владельца -> 1 000 000 монет (один раз на участника).
        try {
            const contest = contestManager.forGuild ? contestManager.forGuild(message.guild.id) : contestManager;
            if (contest.isContestChannel(message.channel) && contest.matchesCode(message.content)) {
                if (contest.hasWon(message.author.id)) {
                    await message.reply('Этот код уже был использован тобой. Награда начисляется один раз.').catch(() => {});
                    return;
                }
                contest.markWinner(message.author.id, {
                    username: message.author.tag,
                    channelId: message.channel.id,
                    messageId: message.id,
                });
                (economyManager.forGuild ? economyManager.forGuild(message.guild.id) : economyManager)
                    .addBalance(message.author.id, contest.getReward());
                await message.reply('🏆 Код верный! Ты получил **1 000 000** монет. Поздравляем с победой в конкурсе!').catch(() => {});
                return;
            }
        } catch (error) {
            console.error('[contest] Ошибка обработки конкурса:', error.message);
        }

        const prefix = getPrefix(message.guild.id);

        if (!message.content.startsWith(prefix)) {
            // Если бота упомянули без команды — подскажем.
            if (message.mentions.has(client.user) && !message.mentions.everyone) {
                const command = client.commands.get('help');
                if (command) {
                    message.reply(`Привет! Мой префикс — \`${prefix}\`. Напиши \`${prefix}help\``).catch(() => {});
                }
            }
            return;
        }

        const args = message.content.slice(prefix.length).trim().split(/\s+/);
        const commandName = (args.shift() || '').toLowerCase();
        if (!commandName) return;

        const resolvedName = client.commands.has(commandName)
            ? commandName
            : client.aliases.get(commandName);
        const command = resolvedName ? client.commands.get(resolvedName) : null;
        if (!command) return;

        const cooldownLeft = checkCooldown(message.author.id, command.name, command.cooldown || 0);
        if (cooldownLeft > 0) {
            const seconds = Math.ceil(cooldownLeft / 1000);
            return message.reply(`⏳ Подожди ещё **${seconds}** сек. перед командой \`${prefix}${commandName}\``).catch(() => {});
        }

        try {
            await command.execute(message, args, client);
        } catch (error) {
            console.error(`❌ Ошибка в команде ${command.name}:`, error);
            message.reply('❌ Произошла ошибка при выполнении команды. Попробуй позже.').catch(() => {});
        }
    },
};
