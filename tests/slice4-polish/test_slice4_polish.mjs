// SLICE4-POLISH compiled suite. After a full pack, run from the sibling engine:
//   node --import tsx ../content/tests/slice4-polish/test_slice4_polish.mjs
// Each part loads its own world, so each runs in its own process.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

for (const file of ['ordan.mjs', 'waterbirth_chain.mjs', 'skill_guides.mjs']) {
  execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(new URL(file, import.meta.url))], { stdio: 'inherit', env: process.env });
}
console.log('RESULT PASS slice4-polish');
