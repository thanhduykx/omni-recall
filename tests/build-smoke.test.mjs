// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('omni-recall build outputs exist and contain no personal Windows paths', () => {
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, 'dist-electron/main/index.js')), true);
  assert.equal(fs.existsSync(path.join(root, 'dist-electron/preload/index.js')), true);
  assert.equal(fs.existsSync(path.join(root, 'assets/hooks/zalo-hook.js')), true);
  assert.equal(fs.existsSync(path.join(root, 'assets/hooks/platform-observer.js')), true);

  const personalPathRe = /[A-Za-z]:[\\/]+Users[\\/]+(?!Public[\\/]|Default[\\/]|<)[A-Za-z0-9_.~-]+[\\/]+/i;
  const dirsToScan = ['src', 'assets', 'tests'];
  for (const dir of dirsToScan) {
    const walk = (p) => {
      for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
        const full = path.join(p, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|mjs|html|css|md|json)$/i.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          assert.equal(personalPathRe.test(text), false, `Personal path found in ${full}`);
        }
      }
    };
    walk(path.join(root, dir));
  }
});
