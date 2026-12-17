/* Runs every tests/*.test.cjs in its own process. Usage: node tests/run.cjs */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
let failed = 0;
for (const f of fs.readdirSync(__dirname).filter(f => f.endsWith('.test.cjs')).sort()) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
if (failed) { console.log(failed + ' test file(s) failed'); process.exit(1); }
console.log('all test files passed');
