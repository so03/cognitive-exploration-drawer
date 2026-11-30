import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import catalog from '../src/data/catalog.json';
import { buildCatalog, clean, parseDrawer, parseIndex, parseReadme } from './extract.mjs';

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
      { id: 'DW01.01', name: '北海道', facts: ['節分に落花生をまく', '快速エアポート'] },
      { id: 'DW01.02', name: '青森県', facts: ['りんご', 'りんご — 生産量が日本一', 'ねぶた祭'] },
    ]);
  });

  it('項目が増えても読める', () => {
    const more = DW01 + Array.from({ length: 60 }, (_, i) => `\n### DW01.${String(i + 3).padStart(2, '0')} 項目${i}\n\n- 事実${i}\n`).join('');
    const d = parseDrawer(more, { id: 'DW01', name: '出身地', file: 'f.md' });
    expect(d.items).toHaveLength(62);
    expect(d.items.at(-1)).toEqual({ id: 'DW01.62', name: '項目59', facts: ['事実59'] });
  });

  it('形の崩れは止めるか警告する', () => {
    const exp = { id: 'DW01', name: '出身地', file: 'f.md' };
    expect(() => parseDrawer(DW01.replace('# DW01', '# DW02'), exp)).toThrow('一覧の DW01 と違う');
    expect(() => parseDrawer(DW01.replace('# DW01 出身地', '# DW01 故郷'), exp)).toThrow('名前');
    expect(() => parseDrawer(DW01.replace('DW01.02', 'DW02.02'), exp)).toThrow('属さない');
    expect(() => parseDrawer(DW01.replace('DW01.02', 'DW01.01'), exp)).toThrow('重複');
    const warns: string[] = [];
    const d = parseDrawer(DW01 + '\n### DW01.03 岩手県\n\nわんこそば\n\n### DW01.04 宮城県\n', exp, (w: string) => warns.push(w));
    expect(d.items[2].facts).toEqual(['わんこそば']);
    expect(warns.some((w) => w.includes('箇条書きでない'))).toBe(true);
    expect(warns.some((w) => w.includes('DW01.04') && w.includes('事実がない'))).toBe(true);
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

  it('事実は空文字を含まず、Markdown の記法が残っていない', () => {
    for (const x of items) {
      expect(x.name.length).toBeGreaterThan(0);
      for (const f of x.facts) {
        expect(f.length).toBeGreaterThan(0);
        expect(f).not.toMatch(/\*\*|`|\]\(|〔[UDA]〕/);
      }
    }
    expect(items.some((x) => x.facts.length > 0)).toBe(true);
  });

  const specDir = resolve(__dirname, '../../cognitive-exploration-lab/spec/modules/drawers');
  it.skipIf(!existsSync(specDir))('手元の仕様と一致する（ずれていたら pnpm sync）', () => {
    const { version, ...rest } = buildCatalog(specDir);
    expect(version).toBe(catalog.meta.moduleVersion);
    expect(rest).toEqual({ definition: catalog.definition, cautions: catalog.cautions, drawers: catalog.drawers });
  });
});
