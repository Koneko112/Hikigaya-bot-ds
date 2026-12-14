const { createStore } = require('../utils/jsonStore');
const { dataPath } = require('./paths');

const CONFIG_FILE = dataPath('config.json');

const defaultConfig = {
    prefix: '!',
    welcomeMessage: 'Добро пожаловать на сервер, {user}!',
    autoRoleId: null,
    logChannelId: null,
    voiceLogChannelId: null,
    verifyLogChannelId: null,
    siteLogChannelId: null,
    economy: {
        dailyAmount: 100,
        workMin: 10,
        workMax: 50,
    },
};

const store = createStore(CONFIG_FILE, defaultConfig);

function mergeDefaults(data) {
    return {
        ...defaultConfig,
        ...data,
        economy: { ...defaultConfig.economy, ...(data.economy || {}) },
    };
}

function getConfig() {
    return mergeDefaults(store.get());
}

function saveConfig(config) {
    store.set(mergeDefaults(config || {}));
    return getConfig();
}

function updateConfig(updates) {
    const config = getConfig();
    return saveConfig({
        ...config,
        ...updates,
        economy: { ...config.economy, ...(updates.economy || {}) },
    });
}

module.exports = {
    getConfig,
    saveConfig,
    updateConfig,
};
