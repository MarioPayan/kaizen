/**
 * Rule retirement candidates: rules in budgeted files whose origins have gone quiet.
 *
 * A bullet carries its origin as `<!-- origin: <slug> -->` on the same line. A paragraph under a
 * heading can also carry origins on the lines immediately following it. Each comment can list
 * several comma-separated origins, written as slugs, dated file names or ids.
 * An origin is active when some suggestion, in any status, has a date or a dated recurrence within
 * the window (60 days by default) and either has that slug, or has a scope resolving to the rule
 * file and shares at least two content words with the origin slug. A rule whose origins are all
 * inactive is listed as a candidate; a human decides whether to retire it.
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expandPath } from './config.mjs';
import { contentWords } from './dedupe.mjs';
import { scopePath } from './scan.mjs';

const BULLET = /^\s*(?:[-*+]|\d+\.)\s/;
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
const ORIGIN = /<!--\s*origin:\s*(.*?)\s*-->/g;

function real(path) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function markdownFiles(path) {
  try {
    if (statSync(path).isFile()) return [path];
    return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() || entry.name.endsWith('.md') ? markdownFiles(join(path, entry.name)) : [],
    );
  } catch {
    return [];
  }
}

export function originSlug(value) {
  const name = value.split('/').pop().replace(/\.md$/i, '');
  return name.replace(/^\d{4}-\d{2}-\d{2}-/, '');
}

function parseRuleLine(line, continued = false) {
  let text = '';
  let start = 0;
  const origins = [];
  for (const match of line.matchAll(ORIGIN)) {
    text += line.slice(start, match.index);
    start = match.index + match[0].length;
    if (!continued && !text.trim()) continue;
    for (const value of match[1].split(',')) {
      const slug = originSlug(value.trim());
      if (slug) origins.push(slug);
    }
  }
  return { text: (text + line.slice(start)).trim(), origins };
}

/** Tagged bullets and headed paragraphs in file order: `{ line, text, origins }`. */
export function originBullets(text) {
  const rules = [];
  let inSection = false;
  let paragraph = null;

  function finishParagraph() {
    if (paragraph?.origins.length) rules.push(paragraph);
    paragraph = null;
  }

  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (HEADING.test(line)) {
      finishParagraph();
      inSection = true;
    } else if (BULLET.test(line)) {
      finishParagraph();
      const { origins } = parseRuleLine(line);
      if (origins.length) rules.push({ line: index + 1, text: line.trim(), origins });
    } else if (!line.trim()) {
      finishParagraph();
    } else if (inSection) {
      const part = parseRuleLine(line, paragraph !== null);
      if (paragraph) {
        if (part.text) paragraph.text += ` ${part.text}`;
        paragraph.origins.push(...part.origins);
      } else if (part.text) {
        paragraph = { line: index + 1, ...part };
      }
    }
  }
  finishParagraph();
  return rules;
}

export function retirementCandidates({ config, state, now = Date.now(), days = 60 }) {
  const cutoff = new Date(now - days * 86400000).toISOString().slice(0, 10);
  const targets = new Map(state.targets.map((target) => [target.name, target]));
  const recent = state.suggestions
    .filter((item) => [item.date, ...(item.recurrenceDates ?? [])].some((date) => date && date >= cutoff))
    .map((item) => {
      const target = targets.get(item.target);
      const path = target && item.scope ? scopePath(item, target) : '';
      return { item, path: path && existsSync(path) ? real(path) : path, words: contentWords(item.slug) };
    });
  const candidates = [];
  const files = new Set((config.budgets ?? []).flatMap((budget) => markdownFiles(expandPath(budget.path))));
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const realFile = real(file);
    for (const rule of originBullets(text)) {
      const active = rule.origins.some((origin) => {
        const words = contentWords(origin);
        return recent.some(
          ({ item, path, words: itemWords }) =>
            item.slug === origin ||
            (path === realFile && [...words].filter((word) => itemWords.has(word)).length >= 2),
        );
      });
      if (!active) candidates.push({ file, ...rule });
    }
  }
  return candidates;
}
