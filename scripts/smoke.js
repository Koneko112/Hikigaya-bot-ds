/**
 * Smoke check: require modules that are safe to import without starting bot/server.
 * Does NOT touch app.js/bot.js (they start processes).
 */
const path = require('path');
const root = path.resolve(__dirname, '..');

const modules = [
  'config/settings.js',
  'config/paths.js',
  'utils/jsonStore.js',
  'config/economyManager.js',
  'config/cosmeticRolesManager.js',
  'config/paidRolesManager.js',
  'dashboard/routes.js',
];

let failed = 0;
for (const mod of modules) {
  try {
    require(path.join(root, mod));
    console.log('OK', mod);
  } catch (error) {
    failed += 1;
    console.error('FAIL', mod);
    console.error(error && error.stack ? error.stack : error);
  }
}

if (failed) {
  console.error('Smoke check failed: ' + failed);
  process.exit(1);
}
console.log('Smoke check passed: ' + modules.length + ' modules');
