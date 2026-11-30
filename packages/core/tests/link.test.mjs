import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const cli = realpathSync(join(repo, 'scripts', 'cli.mjs'));
const homes = [];

afterEach(() => {
  while (homes.length) rmSync(homes.pop(), { recursive: true, force: true });
});

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'kaizen-link-'));
  homes.push(dir);
  return dir;
}

function link(dir, { script = cli, config = join(dir, 'config.json'), args = [] } = {}) {
  const result = spawnSync('node', [script, 'link', ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: dir, KAIZEN_CONFIG: config },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('kaizen link', () => {
  it('links the CLI and copies the contract with the kaizen command, then changes nothing', () => {
    const dir = home();
    const first = link(dir);
    expect(first.status).toBe(0);
    expect(first.stdout).toContain(`linked ~/.local/bin/kaizen -> ${cli}`);
    expect(first.stdout).toContain('wrote ~/.claude/skills/_lib/skill-reflect.md');
    expect(first.stdout).toContain('no config at ~/config.json yet');
    expect(first.stdout).toContain('~/.local/bin is not on your PATH');
    expect(readlinkSync(join(dir, '.local', 'bin', 'kaizen'))).toBe(cli);
    const contract = readFileSync(join(dir, '.claude', 'skills', '_lib', 'skill-reflect.md'), 'utf8');
    expect(contract).toContain('kaizen capture --write');
    expect(contract).not.toContain('CLAUDE_PLUGIN_ROOT');

    const second = link(dir);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain(`ok ~/.local/bin/kaizen -> ${cli}`);
    expect(second.stdout).toContain('ok ~/.claude/skills/_lib/skill-reflect.md');
    expect(second.stdout).not.toMatch(/linked|wrote|replaced/);
  });

  it('uses the skills dir of the first configured target, or --target, and creates its feedback dir', () => {
    const dir = home();
    const config = join(dir, 'config.json');
    writeFileSync(
      config,
      JSON.stringify({
        version: 1,
        targets: [
          { name: 'user', skills: '~/mine/skills', feedback: '~/mine/feedback' },
          { name: 'work', skills: join(dir, 'work', 'skills') },
        ],
      }),
    );
    const result = link(dir);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('wrote ~/mine/skills/_lib/skill-reflect.md');
    expect(result.stdout).toContain('created ~/mine/feedback');
    expect(existsSync(join(dir, 'mine', 'feedback'))).toBe(true);
    expect(existsSync(join(dir, '.claude', 'skills'))).toBe(false);

    expect(link(dir, { args: ['--target', 'work'] }).stdout).toContain(
      'wrote ~/work/skills/_lib/skill-reflect.md',
    );
    expect(link(dir, { args: ['--target', 'nope'] }).status).toBe(1);
  });

  it('keeps a different link or an edited contract until --force, and says so', () => {
    const dir = home();
    const bin = join(dir, '.local', 'bin', 'kaizen');
    const copy = join(dir, '.claude', 'skills', '_lib', 'skill-reflect.md');
    mkdirSync(join(dir, '.local', 'bin'), { recursive: true });
    symlinkSync('/elsewhere/cli.mjs', bin);
    mkdirSync(join(dir, '.claude', 'skills', '_lib'), { recursive: true });
    writeFileSync(copy, 'my own edits\n');

    const kept = link(dir);
    expect(kept.status).toBe(1);
    expect(kept.stdout).toContain('kept ~/.local/bin/kaizen: it points to /elsewhere/cli.mjs');
    expect(kept.stdout).toContain('kept ~/.claude/skills/_lib/skill-reflect.md: it differs');
    expect(readlinkSync(bin)).toBe('/elsewhere/cli.mjs');
    expect(readFileSync(copy, 'utf8')).toBe('my own edits\n');

    const forced = link(dir, { args: ['--force'] });
    expect(forced.status).toBe(0);
    expect(forced.stdout).toContain('replaced (was /elsewhere/cli.mjs) ~/.local/bin/kaizen');
    expect(forced.stdout).toContain('replaced ~/.claude/skills/_lib/skill-reflect.md');
    expect(readlinkSync(bin)).toBe(cli);
  });

  it('run from a versioned plugin cache, links the marketplace clone that survives updates', () => {
    const dir = home();
    const plugins = join(dir, '.claude', 'plugins');
    for (const root of [
      join(plugins, 'cache', 'kaizen', 'kaizen', '9.9.9'),
      join(plugins, 'marketplaces', 'kaizen'),
    ])
      for (const part of ['scripts', 'skills', join('packages', 'core', 'src')])
        cpSync(join(repo, part), join(root, part), { recursive: true });
    const result = link(dir, {
      script: join(plugins, 'cache', 'kaizen', 'kaizen', '9.9.9', 'scripts', 'cli.mjs'),
    });
    expect(result.status).toBe(0);
    expect(readlinkSync(join(dir, '.local', 'bin', 'kaizen'))).toBe(
      join(plugins, 'marketplaces', 'kaizen', 'scripts', 'cli.mjs'),
    );
  });
});
