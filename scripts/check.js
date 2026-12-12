/**
 * Простейшая проверка синтаксиса всех JS-файлов проекта.
 * Запуск: npm run check
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const skipDirs = new Set(['node_modules', '.git', 'uploads', 'logs', 'tmp']);

function collect(dir, files = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (skipDirs.has(entry.name)) continue;
            collect(path.join(dir, entry.name), files);
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            files.push(path.join(dir, entry.name));
        }
    }
    return files;
}

const files = collect(root);
let failed = 0;

for (const file of files) {
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (error) {
        failed += 1;
        console.error(`\n❌ Синтаксическая ошибка: ${path.relative(root, file)}`);
        console.error(error.stderr?.toString() || error.message);
    }
}

if (failed === 0) {
    console.log(`✅ Проверено файлов: ${files.length}. Ошибок нет.`);
    process.exit(0);
}

console.error(`\n❌ Ошибок: ${failed} из ${files.length}`);
process.exit(1);
