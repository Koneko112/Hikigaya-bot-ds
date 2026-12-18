/**
 * Encoding/mojibake guard for source files.
 * Catches common broken-decoding signs: U+FFFD and long question-mark runs.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const skipDirs = new Set(['node_modules', '.git', 'uploads', 'logs', 'tmp', '.next', 'dist']);
const textExt = new Set(['.js', '.json', '.ejs', '.md', '.css', '.html', '.yml', '.yaml', '.txt']);

function collect(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      collect(path.join(dir, entry.name), files);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (textExt.has(ext)) files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

const files = collect(root);
const problems = [];
const badRun = '?'.repeat(5);

for (const file of files) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (rel === 'package-lock.json') continue;
  const buf = fs.readFileSync(file);
  const text = buf.toString('utf8');

  if (text.indexOf(String.fromCharCode(0xFFFD)) !== -1) {
    problems.push({ file: rel, reason: 'replacement char U+FFFD (broken decode)' });
    continue;
  }
  const idx = text.indexOf(badRun);
  if (idx !== -1) {
    const linesArr = text.split(/\r?\n/);
    let lineNo = 0;
    let snippet = '';
    for (let i = 0; i < linesArr.length; i++) {
      if (linesArr[i].includes(badRun)) { lineNo = i + 1; snippet = linesArr[i].trim().slice(0, 140); break; }
    }
    problems.push({ file: rel, reason: 'suspicious question-mark run (line ' + lineNo + ')', snippet });
  }
}

if (!problems.length) {
  console.log('OK. Checked files: ' + files.length + '. No encoding issues.');
  process.exit(0);
}

console.error('Encoding issues found (' + problems.length + '):');
for (const p of problems) {
  console.error('- ' + p.file + ': ' + p.reason);
  if (p.snippet) console.error('  > ' + p.snippet);
}
process.exit(1);
