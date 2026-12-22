// CI guard for the single-writer rule (07 §1.4, FM-14): only bookingRepo writes
// appointments, slot claims, owner holds and closures, and routes never import
// the repository directly. Exits 1 with the offending lines.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const ALLOWED_WRITERS = new Set(['src/repositories/bookingRepo.js', 'src/repositories/models.js']);
const WRITE = /\b(SlotClaim|Appointment|OwnerHold|Closure)\s*\.\s*(create|insert\w*|update\w*|delete\w*|replace\w*|find\w*And(Update|Delete|Replace)|bulkWrite)\b/;
// Window places (clientIds/clientCount) are written only by bookingRepo (07 §3.2). Matched over the
// whole file so a write split across lines is still caught; the operator's line is reported.
const PLACE_WRITE = /\$(addToSet|pull|pullAll|push|inc|set|setOnInsert|addFields|project)\s*:\s*\{[^}]*?\bclient(Ids|Count)\b/g;
// Mongoose's implicit-$set form, e.g. NewClientWindow.updateOne(filter, { clientCount: 0 }):
// any window update call whose arguments (up to the closing `;`) name a place field.
const IMPLICIT_PLACE_WRITE = /\bNewClientWindow\s*\.\s*(update\w*|find\w*AndUpdate|find\w*AndReplace|replace\w*|bulkWrite)\s*\([^;]*?\bclient(Ids|Count)\b/g;
const PIPELINE_PLACE_WRITE = /\bclient(Ids|Count)\b[^\n]*\$(concatArrays|setUnion|filter|size)\b/g;
const REPO_IMPORT = /from\s+['"][^'"]*bookingRepo(\.js)?['"]/;

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : []));

const problems = [];
for (const file of files(join(root, 'src'))) {
  const path = relative(root, file).replaceAll('\\', '/');
  const text = readFileSync(file, 'utf8');
  const lineOf = (index) => text.slice(0, index).split('\n').length;
  text.split('\n').forEach((line, i) => {
    if (!ALLOWED_WRITERS.has(path) && WRITE.test(line)) problems.push(`${path}:${i + 1} writes a booking model outside bookingRepo: ${line.trim()}`);
    if (path.startsWith('src/routes/') && REPO_IMPORT.test(line)) problems.push(`${path}:${i + 1} imports bookingRepo from a route: ${line.trim()}`);
  });
  if (path !== 'src/repositories/bookingRepo.js') {
    for (const re of [PLACE_WRITE, IMPLICIT_PLACE_WRITE, PIPELINE_PLACE_WRITE]) {
      for (const m of text.matchAll(re)) problems.push(`${path}:${lineOf(m.index)} writes window places outside bookingRepo: ${m[0].replace(/\s+/g, ' ').slice(0, 100)}`);
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('write paths ok');
