/**
 * Encoding/mojibake guard for source files.
 * Catches common broken-decoding signs: U+FFFD, long question-mark runs,
 * and UTF-8 text mis-decoded as CP866/CP1251 (Cyrillic turned into box-drawing glyphs).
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
// UTF-8 bytes read as CP866/CP1251 and re-encoded as UTF-8 produce these signatures.
const mojibake = /(\u0401\u042F[\u0401\u042F\u2568-\u256F]|\u2568[\u2560-\u256F\u0430-\u044F\u0410-\u042F]|\u0442\u041F[\u2502\u2514]|\u0442\u042D[\u0414\u044F]|\u00E2\u20AC|\u00C3[\u00A9\u00AE])/;

for (const file of files) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (rel === 'package-lock.json') continue;
  const buf = fs.readFileSync(file);
  const text = buf.toString('utf8');

  if (text.indexOf(String.fromCharCode(0xFFFD)) !== -1) {
    problems.push({ file: rel, reason: 'replacement char U+FFFD (broken decode)' });
    continue;
  }
  const mojibakeMatch = text.match(mojibake);
  if (mojibakeMatch) {
    const lineNo = text.slice(0, mojibakeMatch.index).split(/\r?\n/).length;
    problems.push({ file: rel, reason: 'CP866/CP1251 mojibake (line ' + lineNo + ')', snippet: mojibakeMatch[0] });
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
