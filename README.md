# ドロワー

会話で認知した項目（相手の出身地・職業など）を深く掘る（深化する）ための事実の引き出し「ドロワー」DW01–DW09 を、閲覧・暗記するための静的サイト。

Cognitive Exploration Lab の仕様（`spec/modules/drawers/`）から生成する。登録・更新・編集はこのサイトでは行わない（一次ソースは lab）。姉妹サイトに [探索マトリクス](https://github.com/so03/cognitive-exploration-matrix)・[レンチ一覧](https://github.com/so03/cognitive-exploration-wrench) がある。

公開先：<https://so03.github.io/cognitive-exploration-drawer/>

## 使い方

- **一覧**：ドロワーのカード（項目数・事実数）→ ドロワーを選ぶと、項目（見出し）と事実の箇条書きが並ぶ。上の目次から項目へ飛べる。URL は `#DW01`（ドロワー）・`#DW01.13`（項目）・`#DW01.13.02`（事実。その事実に印が付く）。事実の末尾の小さな番号が事実へのリンク
- **カード暗記**：見出しを見て事実を思い出し、めくって確かめる。「覚えた」は山から外し、「もう一度」は少し後ろへ戻す。ドロワーで絞り込める（複数選択可、何も選ばなければ全部）。ドロワーのページの「カードで覚える」でそのドロワーだけに絞って始まる
- キー操作：`/` 検索、カード暗記では `Space` めくる・`←` もう一度・`→` 覚えた
- 絞り込み・シャッフル・明暗の設定はこの端末のブラウザに記録される（覚えた枚数は記録しない）

## データ

`src/data/catalog.json` は仕様から生成する。仕様が正本で、このファイルは手で編集しない。

- `drawers.md` の表からドロワー（ID・名前・ファイル）を、各 `dwNN-*.md` の `### DWnn.mm 見出し` とその下の箇条書きから項目と事実を取る
- 事実の先頭の事実 ID（`` - `DW01.01.01` 節分に落花生をまく ``、lab の DEC-045）は文面と分け、`facts: [{ "id": "DW01.01.01", "text": "節分に落花生をまく" }]` として入れる。ID のない旧形式も読み、そのときは `"id": null`
- `README.md` から定義（引用）と「注意」の箇条書きを取る
- 項目・事実は増え続ける前提で、件数は決め打ちしない。次は止める：項目 ID・事実 ID の重複、所属違い（`DW01.02.xx` が `DW01.02` の下にない など）、事実 ID の形の違い（`DW01.01.1` など）、見出しの名前違い。次は警告して続ける：箇条書きでない行、事実のない項目、事実 ID を使うファイルで ID のない事実（ファイル全体が旧形式なら警告しない）

```bash
pnpm sync   # ../cognitive-exploration-lab/spec から作り直す（別の場所なら引数で spec のパスを渡す）
pnpm test   # 抽出の単体テストと catalog.json の形（手元に lab があれば仕様との一致も）を確かめる
DRAWER_SPEC=<spec のパス> pnpm test   # 別の場所の spec（lab のワークツリーなど）との一致を確かめる
```

## 開発

```bash
pnpm install
pnpm dev
pnpm build   # base は /cognitive-exploration-drawer/
```

`main` に push すると GitHub Actions が GitHub Pages に公開する。
