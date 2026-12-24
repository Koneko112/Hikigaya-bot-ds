const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const settings = require('../config/settings');

const definitions = [
    {
        name: 'help',
        description: 'Показать команды (ветка игрока или админа)',
        command: 'help',
        options: [{
            type: 'string',
            name: 'view',
            description: 'Какая ветка помощи нужна',
            required: false,
            choices: [
                { name: 'Игрок', value: 'player' },
                { name: 'Админ', value: 'admin' },
            ],
        }],
    },
    {
        name: 'automod',
        description: 'Автомодерация: статус, включить, выключить, сбросить страйки',
        command: 'automod',
        userOption: true,
        options: [{
            type: 'string',
            name: 'action',
            description: 'Что сделать',
            required: false,
            choices: [
                { name: 'Статус', value: 'status' },
                { name: 'Включить', value: 'on' },
                { name: 'Выключить', value: 'off' },
                { name: 'Сбросить страйки', value: 'reset' },
            ],
        }],
    },
    { name: 'balance', description: 'Показать баланс', command: 'баланс', userOption: true },
    { name: 'daily', description: 'Забрать ежедневный бонус', command: 'daily' },
    { name: 'work', description: 'Заработать монеты', command: 'work' },
    { name: 'top', description: 'Топ богачей сервера', command: 'top' },
    { name: 'profile', description: 'Профиль участника', command: 'profile', userOption: true },
    { name: 'shop', description: 'Показать магазин', command: 'shop' },
    { name: 'ping', description: 'Проверить задержку бота', command: 'ping' },
    {
        name: 'play',
        description: 'Играть загруженные треки (без названия — все по очереди)',
        command: 'play',
        defer: true,
        options: [
            {
                type: 'string',
                name: 'query',
                description: 'Название трека из твоих загрузок (необязательно)',
                required: false,
            },
            {
                type: 'attachment',
                name: 'file',
                description: 'Аудиофайл',
                required: false,
            },
        ],
    },
    { name: 'skip', description: 'Пропустить текущий трек', command: 'skip' },
    { name: 'stop', description: 'Остановить музыку и выйти из канала', command: 'stop' },
    { name: 'queue', description: 'Показать очередь треков', command: 'queue' },
    { name: 'nowplaying', description: 'Показать текущий трек', command: 'nowplaying' },
    { name: 'pause', description: 'Поставить музыку на паузу', command: 'pause' },
    { name: 'resume', description: 'Продолжить воспроизведение', command: 'resume' },
    {
        name: 'volume',
        description: 'Громкость музыки (1-200)',
        command: 'volume',
        options: [{
            type: 'integer',
            name: 'level',
            description: 'Громкость в процентах',
            required: false,
            minValue: 1,
            maxValue: 200,
        }],
    },
];

function addOption(builder, option) {
    if (option.type === 'string') {
        return builder.addStringOption((item) => {
            item.setName(option.name).setDescription(option.description).setRequired(Boolean(option.required));
            if (option.choices) item.addChoices(...option.choices);
            return item;
        });
    }
    if (option.type === 'integer') {
        return builder.addIntegerOption((item) => {
            item.setName(option.name).setDescription(option.description).setRequired(Boolean(option.required));
            if (option.minValue !== undefined) item.setMinValue(option.minValue);
            if (option.maxValue !== undefined) item.setMaxValue(option.maxValue);
            return item;
        });
    }
    if (option.type === 'attachment') {
        return builder.addAttachmentOption((item) => item
            .setName(option.name)
            .setDescription(option.description)
            .setRequired(Boolean(option.required)));
    }
    return builder;
}

function buildBuilders() {
    return definitions.map((definition) => {
        const builder = new SlashCommandBuilder()
            .setName(definition.name)
            .setDescription(definition.description);

        if (definition.userOption) {
            builder.addUserOption((option) => option
                .setName('user')
                .setDescription('Пользователь (по умолчанию — ты)')
                .setRequired(false));
        }

        for (const option of definition.options || []) addOption(builder, option);
        return builder;
    });
}

async function register(client) {
    if (!client.application) return;

    const body = buildBuilders().map((builder) => builder.toJSON());
    const guilds = Array.from(client.guilds.cache.values());

    if (guilds.length) {
        for (const guild of guilds) {
            await guild.commands.set(body);
        }
        console.log(`🧩 Слеш-команды зарегистрированы на ${guilds.length} серверах (${body.length})`);
    } else {
        await client.application.commands.set(body);
        console.log(`🧩 Слэш-команды зарегистрированы глобально (${body.length})`);
    }
}

function buildFakeMessage(interaction) {
    const optionUser = interaction.options.getUser('user');
    const attachment = interaction.options.getAttachment('file');
    const args = [];

    for (const option of interaction.options.data) {
        if (option.type === 6) continue; // user
        if (option.type === 11) continue; // attachment
        if (option.value !== undefined && option.value !== null) args.push(String(option.value));
    }

    return {
        author: interaction.user,
        member: interaction.member,
        guild: interaction.guild,
        guildId: interaction.guildId,
        channel: interaction.channel,
        client: interaction.client,
        id: interaction.id,
        createdTimestamp: interaction.createdTimestamp,
        content: '',
        args,
        attachments: {
            first: () => attachment || null,
            size: attachment ? 1 : 0,
        },
        mentions: {
            users: { first: () => optionUser || null },
            roles: { first: () => null },
            channels: { first: () => null },
            has: () => false,
            everyone: false,
        },
        reply: (payload) => (interaction.deferred || interaction.replied
            ? interaction.editReply(payload)
            : interaction.reply(payload)),
        send: (payload) => interaction.channel.send(payload),
    };
}

async function handle(interaction, client) {
    const definition = definitions.find((entry) => entry.name === interaction.commandName);
    const command = definition ? client.commands.get(definition.command) : null;

    if (!command) {
        return interaction.reply({ content: '❌ Команда недоступна', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    try {
        if (definition.defer && !interaction.deferred && !interaction.replied) {
            await interaction.deferReply();
        }
        const fakeMessage = buildFakeMessage(interaction);
        await command.execute(fakeMessage, fakeMessage.args, client);
    } catch (error) {
        console.error(`❌ Ошибка в слеш-команде /${interaction.commandName}:`, error);
        const payload = { content: '❌ Произошла ошибка. Попробуй позже.', flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) interaction.followUp(payload).catch(() => {});
        else interaction.reply(payload).catch(() => {});
    }
}

module.exports = { register, handle, definitions };
