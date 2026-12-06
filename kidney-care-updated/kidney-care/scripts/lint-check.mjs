import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET_DIRS = ['src', 'public/js', 'scripts', 'tests'];
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(js|mjs)$/.test(entry.name)) files.push(full);
  }
}

for (const d of TARGET_DIRS) {
  const full = path.join(ROOT, d);
  if (fs.existsSync(full)) walk(full);
}

let errors = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file);
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    errors++;
    console.error(`Syntax error in ${rel}:\n${err.stderr?.toString() || err.message}`);
  }

  const content = fs.readFileSync(file, 'utf8');
  if (rel.startsWith(`src${path.sep}routes`) && /INSERT\s+OR\s+REPLACE/i.test(content)) {
    errors++;
    console.error(`Policy error in ${rel}: INSERT OR REPLACE is forbidden (use ON CONFLICT DO UPDATE).`);
  }
  if (!rel.startsWith(`scripts${path.sep}`) && /\beval\s*\(|new\s+Function\s*\(/.test(content)) {
    errors++;
    console.error(`Security error in ${rel}: eval() / new Function() is forbidden.`);
  }
}

if (errors > 0) {
  console.error(`Lint & security check failed with ${errors} error(s).`);
  process.exit(1);
}
console.log(`Lint, syntax & security policy passed across ${files.length} JS/MJS files.`);
