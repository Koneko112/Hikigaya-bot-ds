const path = require('path');
const { createStore } = require('../utils/jsonStore');

const CONFIG_FILE = path.join(__dirname, '..', 'data', 'config.json');

const defaultConfig = {
    prefix: '!',
    welcomeMessage: 'Добро пожаловать на сервер, {user}!',
    autoRoleId: null,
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
