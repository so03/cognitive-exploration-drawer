import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import catalog from '../src/data/catalog.json';
import { buildCatalog, clean, parseDrawer, parseIndex, parseReadme, splitFactId } from './extract.mjs';

const INDEX = `# ドロワー一覧 DW01–DW02

| ID | ドロワー | 中身 |
| --- | --- | --- |
| DW01 | 出身地 | [dw01-hometown.md](dw01-hometown.md) |
| DW02 | 住んでいる街 | [dw02-town.md](dw02-town.md) |
`;

const DW01 = `# DW01 出身地

初版は AI の下書き（[README](README.md) §4）。項目は都道府県コード順。

### DW01.01 北海道

- 節分に落花生をまく
- **快速エアポート**

### DW01.02 青森県

- りんご
  - 生産量が日本一
- ねぶた祭
`;

// 事実 ID 付きの形（DEC-045）
const DW01_IDS = `# DW01 出身地

### DW01.01 北海道

- \`DW01.01.01\` 節分に落花生をまく
- \`DW01.01.02\` **快速エアポート**

### DW01.02 青森県

- \`DW01.02.01\` りんご
  - \`DW01.02.03\` 生産量が日本一
- \`DW01.02.02\` ねぶた祭
`;

/** 旧形式（ID なし）の事実 */
const noIds = (...texts: string[]) => texts.map((text) => ({ id: null, text }));

describe('抽出（parseIndex / parseDrawer / parseReadme）', () => {
  it('一覧表からドロワーとファイルを読む（行数は決め打ちしない）', () => {
    expect(parseIndex(INDEX)).toEqual([
      { id: 'DW01', name: '出身地', file: 'dw01-hometown.md' },
      { id: 'DW02', name: '住んでいる街', file: 'dw02-town.md' },
    ]);
    expect(() => parseIndex('# なし\n')).toThrow('表が見つからない');
    expect(() => parseIndex(INDEX + '| DW01 | 重複 | [x.md](x.md) |\n')).toThrow('重複');
  });

  it('見出しの下の箇条書きを事実として読み、装飾と README への参照を落とす', () => {
    const d = parseDrawer(DW01, { id: 'DW01', name: '出身地', file: 'dw01-hometown.md' });
    expect(d.note).toBe('初版は AI の下書き。項目は都道府県コード順。');
    expect(d.items).toEqual([
      { id: 'DW01.01', name: '北海道', facts: noIds('節分に落花生をまく', '快速エアポート') },
      { id: 'DW01.02', name: '青森県', facts: noIds('りんご', 'りんご — 生産量が日本一', 'ねぶた祭') },
    ]);
  });

  it('項目が増えても読める', () => {
    const more = DW01 + Array.from({ length: 60 }, (_, i) => `\n### DW01.${String(i + 3).padStart(2, '0')} 項目${i}\n\n- 事実${i}\n`).join('');
    const d = parseDrawer(more, { id: 'DW01', name: '出身地', file: 'f.md' });
    expect(d.items).toHaveLength(62);
    expect(d.items.at(-1)).toEqual({ id: 'DW01.62', name: '項目59', facts: noIds('事実59') });
  });

  it('形の崩れは止めるか警告する', () => {
    const exp = { id: 'DW01', name: '出身地', file: 'f.md' };
    expect(() => parseDrawer(DW01.replace('# DW01', '# DW02'), exp)).toThrow('一覧の DW01 と違う');
    expect(() => parseDrawer(DW01.replace('# DW01 出身地', '# DW01 故郷'), exp)).toThrow('名前');
    expect(() => parseDrawer(DW01.replace('DW01.02', 'DW02.02'), exp)).toThrow('属さない');
    expect(() => parseDrawer(DW01.replace('DW01.02', 'DW01.01'), exp)).toThrow('重複');
    const warns: string[] = [];
    const d = parseDrawer(DW01 + '\n### DW01.03 岩手県\n\nわんこそば\n\n### DW01.04 宮城県\n', exp, (w: string) => warns.push(w));
    expect(d.items[2].facts).toEqual(noIds('わんこそば'));
    expect(warns.some((w) => w.includes('事実 ID がない'))).toBe(false); // ID のない旧形式は ID の警告を出さない
    expect(warns.some((w) => w.includes('箇条書きでない'))).toBe(true);
    expect(warns.some((w) => w.includes('DW01.04') && w.includes('事実がない'))).toBe(true);
  });

  it('事実の先頭の ID を文面と分けて読む（入れ子の子は自分の ID を持つ）', () => {
    const warns: string[] = [];
    const d = parseDrawer(DW01_IDS, { id: 'DW01', name: '出身地', file: 'f.md' }, (w: string) => warns.push(w));
    expect(d.items).toEqual([
      { id: 'DW01.01', name: '北海道', facts: [{ id: 'DW01.01.01', text: '節分に落花生をまく' }, { id: 'DW01.01.02', text: '快速エアポート' }] },
      {
        id: 'DW01.02',
        name: '青森県',
        facts: [
          { id: 'DW01.02.01', text: 'りんご' },
          { id: 'DW01.02.03', text: 'りんご — 生産量が日本一' },
          { id: 'DW01.02.02', text: 'ねぶた祭' },
        ],
      },
    ]);
    expect(warns).toEqual([]);
    expect(splitFactId('DW01.01.01 裸の ID も読む')).toEqual({ id: 'DW01.01.01', rest: '裸の ID も読む' });
    expect(splitFactId('DW01 の話')).toEqual({ id: null, rest: 'DW01 の話' });
  });

  it('事実 ID の重複・項目との不一致・形の違いは止め、ID の抜けは警告する', () => {
    const exp = { id: 'DW01', name: '出身地', file: 'f.md' };
    expect(() => parseDrawer(DW01_IDS.replace('DW01.01.02', 'DW01.01.01'), exp)).toThrow('事実 ID が重複: DW01.01.01');
    expect(() => parseDrawer(DW01_IDS.replace('DW01.02.02', 'DW01.01.03'), exp)).toThrow('事実 DW01.01.03 が項目 DW01.02 に属さない');
    expect(() => parseDrawer(DW01_IDS.replace('DW01.02.02', 'DW02.02.02'), exp)).toThrow('属さない');
    expect(() => parseDrawer(DW01_IDS.replace('DW01.01.02', 'DW01.01.2'), exp)).toThrow('f.md:6: 事実 ID の形');
    expect(() => parseDrawer(DW01_IDS.replace('`DW01.01.02` **快速エアポート**', '`DW01.01.02`'), exp)).toThrow('文面がない');
    const warns: string[] = [];
    const d = parseDrawer(DW01_IDS + '- ID を付け忘れた事実\n', exp, (w: string) => warns.push(w));
    expect(d.items[1].facts.at(-1)).toEqual({ id: null, text: 'ID を付け忘れた事実' });
    expect(warns).toEqual(['f.md:13: 事実 ID がない: ID を付け忘れた事実']);
  });

  it('README から定義と注意を拾い、出典表記を落とす', () => {
    const r = parseReadme(`# モジュール：ドロワー（Drawers）v0.1\n\n> ドロワーは**引き出し**である。\n\n## 6. 注意\n\n- 傾向である（[INV-M09](x.md) と同じ考え方、DEC-040）。〔D〕\n- 材料を持つ（[src L6]）。〔D〕\n`);
    expect(r).toEqual({ version: '0.1', definition: 'ドロワーは引き出しである。', cautions: ['傾向である。', '材料を持つ。'] });
    expect(clean('a〔U〕DEC-042 [b](c.md)')).toBe('a b');
  });
});

// 生成済みの catalog.json が形を保っていることを確かめる（件数は決め打ちしない）
describe('catalog.json', () => {
  const items = catalog.drawers.flatMap((d) => d.items);

  it('ドロワーは DW01 から連番で、名前を持つ', () => {
    expect(catalog.drawers.length).toBeGreaterThan(0);
    catalog.drawers.forEach((d, i) => {
      expect(d.id).toBe(`DW${String(i + 1).padStart(2, '0')}`);
      expect(d.name.length).toBeGreaterThan(0);
    });
  });

  it('項目 ID は一意で、属するドロワーの ID で始まり、ドロワー内で昇順', () => {
    expect(new Set(items.map((x) => x.id)).size).toBe(items.length);
    for (const d of catalog.drawers) {
      const ids = d.items.map((x) => x.id);
      for (const id of ids) expect(id).toMatch(new RegExp(`^${d.id}\\.\\d\\d$`));
      expect([...ids].sort()).toEqual(ids);
    }
  });

  it('事実は空文字を含まず、Markdown の記法も ID も文面に残っていない', () => {
    for (const x of items) {
      expect(x.name.length).toBeGreaterThan(0);
      for (const f of x.facts) {
        expect(f.text.length).toBeGreaterThan(0);
        expect(f.text).not.toMatch(/\*\*|`|\]\(|〔[UDA]〕|^DW\d\d\.\d\d\.\d\d/);
      }
    }
    expect(items.some((x) => x.facts.length > 0)).toBe(true);
  });

  it('事実 ID（あれば）は一意で、属する項目の ID で始まる', () => {
    const ids = items.flatMap((x) => x.facts.map((f) => f.id).filter((id): id is string => !!id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of items) for (const f of x.facts) if (f.id) expect(f.id).toMatch(new RegExp(`^${x.id.replace('.', '\\.')}\\.\\d\\d$`));
  });

  // 既定は隣の lab。別の場所（lab のワークツリーなど）なら DRAWER_SPEC に spec のパスを渡す
  const specDir = resolve(process.env.DRAWER_SPEC ?? resolve(__dirname, '../../cognitive-exploration-lab/spec'), 'modules/drawers');
  it.skipIf(!existsSync(specDir))('手元の仕様と一致する（ずれていたら pnpm sync）', () => {
    const { version, ...rest } = buildCatalog(specDir);
    expect(version).toBe(catalog.meta.moduleVersion);
    expect(rest).toEqual({ definition: catalog.definition, cautions: catalog.cautions, drawers: catalog.drawers });
  });
});
