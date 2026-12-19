import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { originBullets } from '../src/index.mjs';

// Run the same cases with node --test and the workspace's Vitest suite.
const { describe, it } = process.env.VITEST ? await import('vitest') : await import('node:test');

describe('originBullets', () => {
  it('keeps bullet text intact and ignores unheaded prose', () => {
    const bullet = '* Keep this rule. <!-- origin: session/2026-08-01-one.md, two -->';
    const text = ['Intro <!-- origin: ignored -->', '### Rules', `  ${bullet}`, '<!-- origin: detached -->'];
    assert.deepEqual(originBullets(text.join('\n')), [{ line: 3, text: bullet, origins: ['one', 'two'] }]);
  });

  it('groups inline origins on a headed paragraph and strips the comments', () => {
    const text = [
      '### Verify the result',
      '',
      'Check the output. <!-- origin: session/2026-08-01-one.md --> <!-- origin: two, three -->',
    ].join('\n');
    assert.deepEqual(originBullets(text), [
      { line: 3, text: 'Check the output.', origins: ['one', 'two', 'three'] },
    ]);
  });

  it('attaches consecutive origin lines to the start of a wrapped paragraph', () => {
    const text = [
      '#### Verify the result',
      'Check the output',
      'before reporting success.',
      '<!-- origin: one, two -->',
      '<!-- origin: 2026-08-02-three -->',
    ].join('\r\n');
    assert.deepEqual(originBullets(text), [
      { line: 2, text: 'Check the output before reporting success.', origins: ['one', 'two', 'three'] },
    ]);
  });

  it('never carries origins or text across blank lines, headings or bullets', () => {
    const text = [
      '### First',
      'Unmarked paragraph.',
      '   ',
      '<!-- origin: detached -->',
      'Another paragraph.',
      '#### Second',
      '<!-- origin: orphan -->',
      'Keep this. <!-- origin: inline -->',
      '<!-- origin: following -->',
      '- Separate rule. <!-- origin: bullet -->',
    ].join('\n');
    assert.deepEqual(originBullets(text), [
      { line: 8, text: 'Keep this.', origins: ['inline', 'following'] },
      { line: 10, text: '- Separate rule. <!-- origin: bullet -->', origins: ['bullet'] },
    ]);
  });

  it('ignores origins before the first word of a new paragraph', () => {
    const text = [
      '### Rules',
      'First rule. <!-- origin: one -->',
      '',
      '<!-- origin: orphan --> Second rule. <!-- origin: two -->',
    ].join('\n');
    assert.deepEqual(originBullets(text), [
      { line: 2, text: 'First rule.', origins: ['one'] },
      { line: 4, text: 'Second rule.', origins: ['two'] },
    ]);
  });

  it('finds all 26 origin ids across the 22 tagged guardrails', () => {
    const text = readFileSync(new URL('./fixtures/guardrails.md', import.meta.url), 'utf8');
    const rules = originBullets(text);
    const ids = rules.flatMap((rule) => rule.origins);
    assert.equal(rules.length, 22);
    assert.equal(ids.length, 26);
    assert.equal(new Set(ids).size, 26);
  });
});
