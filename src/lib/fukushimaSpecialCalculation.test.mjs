import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundled = await build({ entryPoints: [fileURLToPath(new URL('./specialCalculation.ts', import.meta.url))], bundle: true, platform: 'node', format: 'esm', write: false });
const { calculateSpecial, fukushimaAllocationTemplate } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);

function readingsInput(template, usages) {
  const inputs = {};
  template.fields.filter(field => field.source === 'reading').forEach((field, index) => {
    inputs[`${field.key}_previous`] = '1000';
    inputs[`${field.key}_current`] = String(1000 + usages[index] / field.multiplier);
  });
  return inputs;
}

test('福島の電気テンプレートは検針表の9項目をホテル側使用量に集計する', () => {
  const template = fukushimaAllocationTemplate('electric');
  const result = calculateSpecial(template, readingsInput(template, [38594, 21271, 10085, 18059, 777, 1133, 674, 475.5, 287]), {});
  assert.equal(result.usage, 91356);
});

test('福島の水道テンプレートは検針表の6項目を小数を保って集計する', () => {
  const template = fukushimaAllocationTemplate('water');
  const result = calculateSpecial(template, readingsInput(template, [0, 0, 711.03, 72.934, 0, 2222.99]), {});
  assert.ok(Math.abs(result.usage - 3006.954) < 1e-8);
});
