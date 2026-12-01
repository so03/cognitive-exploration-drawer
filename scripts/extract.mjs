// 仕様（cognitive-exploration-lab/spec/modules/drawers/）の Markdown から catalog.json を作る。
// 仕様が正本。仕様を変えたら `pnpm sync` で作り直してコミットする。
// 項目・事実は増え続ける前提なので、件数は決め打ちしない（形だけを確かめる）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** Markdown の表の行（| a | b |）をセルの配列にする */
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** 文中の Markdown 装飾・出典タグ・README への参照を落とし、読む文にする */
export const clean = (s) =>
  s
    .replace(/[（(]\[README\]\([^)]*\)[^）)]*[）)]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/〔[UDA]〕\s*(DEC-\d+)?/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** drawers.md の一覧表 → [{ id, name, file }] */
export function parseIndex(md) {
  const list = md
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .map(cells)
    .filter((c) => /^DW\d\d$/.test(c[0]))
    .map(([id, name, link = '']) => {
      const file = link.match(/\(([^)]+\.md)\)/)?.[1];
      if (!file) throw new Error(`drawers.md: ${id} の中身のファイルが読めない: ${link}`);
      return { id, name: clean(name), file };
    });
  if (!list.length) throw new Error('drawers.md: ドロワーの表が見つからない');
  const dup = list.find((x, i) => list.findIndex((y) => y.id === x.id) !== i);
  if (dup) throw new Error(`drawers.md: ID が重複: ${dup.id}`);
  return list;
}

/**
 * 事実の行の先頭の事実 ID（`DWnn.mm.kk`、DEC-045）を読み分ける → { id, rest }。
 * ID のない旧形式は id: null。ID らしいのに形が違うもの（`DW01.01.1` など）は止める。
 */
export function splitFactId(s, at = '') {
  const m = s.match(/^`?(DW\d\d\.\d\d\.\d\d)`?(?:\s+|$)(.*)$/);
  if (m) return { id: m[1], rest: m[2] };
  const bad = s.match(/^`(DW[^`]*)`/) ?? s.match(/^(DW\d\d\.[\d.]*)\s/);
  if (bad) throw new Error(`${at}: 事実 ID の形が「DWnn.mm.kk」でない: ${bad[1]}`);
  return { id: null, rest: s };
}

/**
 * 1ドロワーのファイル → { id, name, note, items: [{ id, name, facts: [{ id, text }] }] }
 * `### DWnn.mm 見出し` の下の箇条書きが事実。先頭の `DWnn.mm.kk` は事実 ID として text から分ける（無ければ null）。
 * 入れ子の箇条書きも事実として拾う（親の文と「—」でつなぐ。ID はその行のもの）。
 * 箇条書き以外の行は捨てずに警告し、事実として拾う（字下げした行は直前の事実の続き）。
 * 事実 ID の重複・項目との不一致は止める。ID を使うファイルで ID のない事実は警告する（ID のない旧形式のファイルは黙って読む）。
 */
export function parseDrawer(md, expected, warn = () => {}) {
  const lines = md.split('\n');
  const t = lines.findIndex((l) => /^# /.test(l));
  const m = lines[t]?.match(/^# (DW\d\d)\s+(.+)$/);
  if (!m) throw new Error(`${expected.file}: 先頭の見出し「# DWnn 名前」が見つからない`);
  if (m[1] !== expected.id) throw new Error(`${expected.file}: 見出しの ID ${m[1]} が一覧の ${expected.id} と違う`);
  const name = clean(m[2]);
  if (name !== expected.name) throw new Error(`${expected.file}: 見出しの名前「${name}」が一覧の「${expected.name}」と違う`);

  const intro = [];
  const items = [];
  let cur = null;
  let parents = []; // 入れ子の箇条書き：深さごとの親の文
  let inFence = false;
  const factIds = new Set(); // ドロワー内の事実 ID（項目 ID を含むので、全体でも一意になる）
  const missing = []; // ID のない事実（ID を使うファイルでだけ警告する）
  for (let i = t + 1; i < lines.length; i++) {
    const raw = lines[i];
    const at = `${expected.file}:${i + 1}`;
    if (/^\s*```/.test(raw)) { inFence = !inFence; continue; }
    if (inFence || !raw.trim()) continue;
    const h = raw.match(/^(#{2,})\s+(.*)$/);
    if (h) {
      const im = h[2].match(/^(DW\d\d\.\d\d)\s+(.+)$/);
      if (h[1].length !== 3 || !im) {
        warn(`${at}: 項目の見出し「### DWnn.mm 名前」ではないので、次の項目まで飛ばす: ${raw.trim()}`);
        cur = null;
        continue;
      }
      const [, id, iname] = im;
      if (!id.startsWith(expected.id + '.')) throw new Error(`${at}: 項目 ${id} が ${expected.id} に属さない`);
      if (items.some((x) => x.id === id)) throw new Error(`${at}: 項目 ID が重複: ${id}`);
      cur = { id, name: clean(iname), facts: [] };
      items.push(cur);
      parents = [];
      continue;
    }
    if (!cur) {
      if (!items.length) intro.push(clean(raw));
      continue;
    }
    const b = raw.match(/^(\s*)[-*+]\s+(.*)$/);
    if (b) {
      const depth = Math.floor(b[1].replace(/\t/g, '  ').length / 2);
      parents = parents.slice(0, depth);
      const { id: fid, rest } = splitFactId(b[2].trim(), at);
      const text = clean(rest);
      if (!text) {
        if (fid) throw new Error(`${at}: 事実 ${fid} に文面がない`);
        continue;
      }
      if (fid) {
        if (!fid.startsWith(cur.id + '.')) throw new Error(`${at}: 事実 ${fid} が項目 ${cur.id} に属さない`);
        if (factIds.has(fid)) throw new Error(`${at}: 事実 ID が重複: ${fid}`);
        factIds.add(fid);
      } else missing.push(`${at}: 事実 ID がない: ${text}`);
      const up = parents.filter(Boolean);
      cur.facts.push({ id: fid, text: up.length ? `${up.join(' — ')} — ${text}` : text });
      parents[depth] = text;
      continue;
    }
    warn(`${at}: 箇条書きでない行を事実として拾う: ${raw.trim()}`);
    const text = clean(raw);
    if (/^\s/.test(raw) && cur.facts.length) cur.facts[cur.facts.length - 1].text += ' ' + text;
    else {
      cur.facts.push({ id: null, text });
      missing.push(`${at}: 事実 ID がない: ${text}`);
    }
  }
  if (factIds.size) missing.forEach((w) => warn(w));
  for (const x of items) if (!x.facts.length) warn(`${expected.file}: ${x.id} ${x.name} に事実がない`);
  return { id: expected.id, name, note: intro.join(' '), items };
}

/** README.md から版・定義（引用）・注意（「注意」の節の箇条書き）を拾う。無くても作れる */
export function parseReadme(md) {
  const lines = md.split('\n');
  const title = lines.find((l) => l.startsWith('# ')) ?? '';
  const version = title.match(/v(\d+\.\d+)/)?.[1] ?? null;
  const definition = clean(lines.find((l) => l.startsWith('> '))?.slice(2) ?? '');
  const start = lines.findIndex((l) => /^## (\d+\.\s*)?注意/.test(l));
  const cautions = [];
  if (start >= 0) {
    for (const l of lines.slice(start + 1)) {
      if (/^#{1,2}\s/.test(l)) break;
      if (l.startsWith('- ')) cautions.push(clean(l.slice(2).replace(/[（(]?\[src [^\]]*\][）)]?/g, '').replace(/（[^）]*INV-[^）]*）/g, '')));
    }
  }
  return { version, definition, cautions };
}

export function buildCatalog(dir, warn = () => {}) {
  const read = (f) => readFileSync(resolve(dir, f), 'utf8');
  const index = parseIndex(read('drawers.md'));
  const readme = existsSync(resolve(dir, 'README.md')) ? parseReadme(read('README.md')) : { version: null, definition: '', cautions: [] };
  const drawers = index.map((x) => {
    if (!existsSync(resolve(dir, x.file))) throw new Error(`ファイルが見つからない: ${x.file}`);
    return parseDrawer(read(x.file), x, warn);
  });
  return { version: readme.version, definition: readme.definition, cautions: readme.cautions, drawers };
}

function main() {
  const specDir = resolve(process.argv[2] ?? resolve(here, '../../cognitive-exploration-lab/spec'));
  const dir = resolve(specDir, 'modules/drawers');
  if (!existsSync(resolve(dir, 'drawers.md'))) throw new Error(`仕様が見つからない: ${dir}/drawers.md`);
  const warnings = [];
  const { version, ...rest } = buildCatalog(dir, (w) => warnings.push(w));
  for (const w of warnings) console.warn(`注意: ${w}`);
  let specCommit = null;
  try {
    specCommit = execSync('git rev-parse --short HEAD', { cwd: specDir }).toString().trim();
  } catch {}
  const catalog = { meta: { moduleVersion: version, specCommit }, ...rest };
  const out = resolve(here, '../src/data/catalog.json');
  writeFileSync(out, JSON.stringify(catalog, null, 1) + '\n');
  const items = rest.drawers.flatMap((d) => d.items);
  const facts = items.flatMap((x) => x.facts);
  const withId = facts.filter((f) => f.id).length;
  const ids = withId === facts.length ? '（すべて ID 付き）' : withId ? `（うち ID 付き ${withId}）` : '（事実 ID のない旧形式）';
  console.log(`ドロワー ${rest.drawers.length}・項目 ${items.length}・事実 ${facts.length}${ids} → ${out}（spec ${specCommit}）`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
