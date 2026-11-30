# API

サーバーは Hono を使い、`127.0.0.1:8787` にのみbindする（外部には公開しない）。
リクエストとレスポンスの Zod スキーマは `src/shared/contract/` に置き、server・web・cli で共有する。

## 共通

- 形式はJSON、文字コードはUTF-8。
- IDは `ent_…`（entity）、`wrk_…`（work）、`edg_…`（edge）、`evi_…`（evidence）、`job_…`（job）とする。
- 一覧はカーソル方式のページングにする（`?limit=&cursor=`）。レスポンスに `nextCursor` を含める。
- 統合済み（`redirect_to` がある）の entity を指定した場合は、統合先の内容を返し、`redirectedFrom` を含める。
- エラーは次の形で返す。

  ```json
  { "error": { "code": "budget_exceeded", "message": "今月の残額は12円です（見積もり30円）" } }
  ```

| code                   | HTTP | 発生する場面                                          |
| ---------------------- | ---- | ----------------------------------------------------- |
| `validation`           | 400  | 入力がスキーマに合わない                              |
| `forbidden`            | 403  | 別のサイトからの要求（下の「別のサイトからの要求」）  |
| `not_found`            | 404  | IDが存在しない                                        |
| `conflict`             | 409  | 自分自身への統合、統合済みの人物の再統合など          |
| `budget_exceeded`      | 402  | 見積もりが予算の残りを超える                          |
| `upstream_unavailable` | 502  | Wikidata・記事のサイト・Anthropicなどの外部が失敗した |
| `internal`             | 500  | 想定外の失敗（サーバーの不具合）                      |

- 外部が失敗しても、ローカルDBだけで返せる一覧は返す。重なりの「入口の候補」と名寄せ待ちの候補は空にし、名寄せ待ちには `candidatesError` で理由を出す。
- 応答の形の正は `src/shared/contract/` で、ここの表は要約。

### 別のサイトからの要求

`127.0.0.1` にだけ bind していても、ブラウザで開いた別のサイトからは `localhost` に要求を送れる（設定の上限を上げて調査を走らせ、課金させることもできてしまう）。そのため `src/server/guard.ts` で、すべての要求を次のように確かめ、合わなければ `forbidden` にする。

- `Host` が `127.0.0.1:8787` か `localhost:8787` であること（DNS rebinding の対策。読み出しも対象）
- `Origin` が付いていれば、自分の画面の origin であること（curl など `Origin` のない要求は通す）。ステップ7で Vite の開発サーバーの origin を足す
- GET 以外で本文があるなら、`Content-Type: application/json` であること（`text/plain` やフォームの送信は、ブラウザの事前確認なしに届くため）

## エンドポイント

| メソッドとパス                           | 説明                                                     | 主な入力                                                                                            | 主な出力                                                                                       |
| ---------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/health`                        | 生存確認                                                 | なし                                                                                                | `{ "ok": true }`                                                                               |
| `GET /api/search`                        | 主体の検索                                               | `q`                                                                                                 | `{ local: Entity[], wikidata: Candidate[] }`                                                   |
| `POST /api/entities`                     | 候補から主体を作る（既存のものがあればそれを返す）       | `{ wikidataQid }` または `{ displayName, kind }`                                                    | `Entity`                                                                                       |
| `GET /api/entities/:id`                  | 主体の詳細                                               | なし                                                                                                | `Entity`（別名、所属、メンバー、起点かどうか、外部リンク）                                     |
| `GET /api/seeds`                         | 起点の一覧                                               | なし                                                                                                | `{ seeds: { entity, likeCount, sourceCount, investigating }[] }`                               |
| `PUT /api/seeds/:entityId`               | 起点に追加する                                           | なし                                                                                                | `Entity`                                                                                       |
| `DELETE /api/seeds/:entityId`            | 起点から外す（線と根拠は残す）                           | なし                                                                                                | `Entity`                                                                                       |
| `GET /api/overlaps`                      | 重なりの一覧（並び順は [data](data.md#重なり) のとおり） | `limit`（既定20、最大50）, `cursor`, `includePastLike?`                                             | `{ overlaps: OverlapCard[], nextCursor, totalCount }`                                          |
| `GET /api/entities/:id/shelf`            | 起点の棚                                                 | `limit`, `cursor`, `includePastLike?`                                                               | `{ items: ShelfItem[], sources: SourceSummary[], nextCursor }`                                 |
| `GET /api/edges/:id`                     | 線と根拠（前後の文脈つき）                               | なし                                                                                                | `EdgeDetail`                                                                                   |
| `PATCH /api/edges/:id`                   | 確認・却下                                               | `{ status: "approved" \| "rejected", reason? }`                                                     | `EdgeDetail`                                                                                   |
| `PATCH /api/evidence/:id`                | 根拠の作品を確定する                                     | `{ workId }` または `{ wikidataQid }`                                                               | `EdgeDetail`                                                                                   |
| `GET /api/works/:id`                     | 作品の詳細                                               | なし                                                                                                | `Work`（作り手と役割、挙げた起点、外部リンク、気になるかどうか）                               |
| `PUT /api/works/:id/mark`                | 「気になる」を付ける・外す                               | `{ curious: boolean }`                                                                              | `Work`                                                                                         |
| `GET /api/works/curious`                 | 気になる作品の一覧                                       | `limit`, `cursor`                                                                                   | `{ works: Work[], nextCursor }`                                                                |
| `POST /api/investigations`               | 調査ジョブを作る                                         | `{ entityId, sources: Source[] }`                                                                   | 202 `{ jobId, estimateJpy, remainingJpy }`                                                     |
| `GET /api/investigations/:id`            | ジョブの状態                                             | なし                                                                                                | `{ state, stage, droppedQuotes, newEdges, newOverlaps, estimateJpy, costJpy, error }`          |
| `GET /api/queues/resolution`             | 名寄せ待ちの一覧                                         | `limit`, `cursor`                                                                                   | `{ items: { edge, rawName, quote, candidates, candidatesError }[], nextCursor }`               |
| `POST /api/edges/:id/resolve`            | 名寄せ待ちの相手を確定する                               | `{ entityId, addAlias? }`、`{ createLocal: { displayName, kind } }`、`{ discard: true }` のいずれか | `EdgeDetail`                                                                                   |
| `POST /api/entities/:id/aliases`         | 別名を追加する（名寄せ待ちのうち一致するものを確定する） | `{ name, lang }`                                                                                    | `{ entity: Entity, resolvedEdges: number }`                                                    |
| `POST /api/entities/:id/merge`           | `:id` を `into` に統合する（ステップ10）                 | `{ into }`                                                                                          | 統合先の `Entity`                                                                              |
| `GET /api/budget`                        | 当月の予算                                               | なし                                                                                                | `{ month, limitJpy, settledJpy, reservedJpy, remainingJpy, rate, avgPerJobJpy, cacheHitRate }` |
| `GET /api/settings`、`PUT /api/settings` | 設定（PUT は変える項目だけでよい）                       | `{ model, jpyPerUsd, monthlyLimitJpy, showPastLike, bookLink, musicLink, filmLink }`                | 同じ                                                                                           |

`OverlapCard` は次の形。

```text
{ creator: Entity, seedCount, approvedSeedCount, evidenceCount,
  rows: [{ seed: Entity, edgeId, status, works: { workId?, title }[], snippet, sourceUrl, sourceTitle,
           startSec?, caution, evidenceCount }],     // caution は「要注意」（あいまい一致・第三者の記述）
  entryWorks: { wikidataQid, title }[] }   // 作品が1つも挙がっていないときの「入口の候補」（Wikidata の P800。ローカルの作品にはしない）
```

- `POST /api/edges/:id/resolve` で `{ discard: true }` のときは、`{ discarded: true, edgeId }` を返す。相手に本人自身を選ぶと `conflict`。
- `PATCH /api/evidence/:id` の `{ wikidataQid }` は、線の相手がその作品の作り手（映画は監督）のときだけ選べる。そうでなければ `conflict`。
- 調査のモデルは、`PUT /api/settings` の `model` を使う（ジョブごとには選ばない。ジョブにモデルを記録していないため）。
- `POST /api/investigations` は、受け付ける前に本文を用意して見積もる。見積もりが残りを超えれば `budget_exceeded`、出典の本文を1つも取れなければ `upstream_unavailable` で、どちらもジョブは作らない。
- `stage` は実行中だけ `fetch`（本文の取得）・`extract`（抽出）・`resolve`（照合のあとの名寄せと保存）のどれか。`droppedQuotes`・`newEdges`・`newOverlaps` は、終わるまで null。

`Source` は次のいずれか。

```text
{ kind: "url", url }
| { kind: "paste", text, label?, url? }
| { kind: "transcript", videoUrl, text }      // 動画の文字起こし（data: 文字起こし）。ステップ12
| { kind: "search", maxQueries }              // ステップ8
| { kind: "wikipedia", lang: "ja" | "en" }    // ステップ9
```

試作品（ステップ6）で受け付けるのは `url` と `paste` だけ。ほかは `validation` になる。

調査は非同期で行う。webは `GET /api/investigations/:id` を1秒間隔でポーリングする（SSEは使わない。単純さを優先する）。

## CLI

CLI（`src/cli/`）は、server と同じ `src/app/` のユースケースを直接呼ぶ。HTTPは経由しない。

| コマンド                                                         | 説明                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------- |
| `pnpm cli search <q>`                                            | 検索する                                                      |
| `pnpm cli seed <name or QID>`                                    | 起点に追加する                                                |
| `pnpm cli investigate <name or QID> --source <kind> [--dry-run]` | 調査する。`--dry-run` ではLLMを呼ばずに見積もりだけを表示する |
| `pnpm cli extract --source <kind> <url or file> --dry-run`       | 抽出器の単体での確認（見積もりだけ）                          |
| `pnpm cli overlaps [--past-like]`                                | 重なりの一覧を表示する                                        |
| `pnpm cli budget`                                                | 当月の使用額と残額を表示する                                  |

- `investigate` の出典は `--source url <URL>` か `--source paste <file> [--label <名前>]` で、繰り返して複数を渡せる。`--dry-run` では、人物の候補の選択と見積もりまでを行い、LLMを呼ばず、DBにも書かない。起点でない人物を調査すると、起点に追加する。
- 名前で人物が1人に決まらなければ、候補とQIDを表示して止まる。QIDで指定し直す。
- LLMを呼ぶのは `investigate` だけ（予算の確認と実費の記録があるため）。`extract` は見積もりだけを行う。

## 契約とスキーマのずれ検知

[ADR 0018](../decisions/0018-schema-generation-and-snapshots.md)

- `pnpm gen:schema` を実行すると、`src/shared/contract/` の Zod スキーマから `schema/*.json`（JSON Schema）を生成する。生成物はコミットする。
- `pnpm check` では `tools/schema --check` を実行する。生成結果とコミット済みファイルに差分があれば失敗し、`pnpm gen:schema` を実行するように表示する。
- LLMの構造化出力のスキーマ（[data: 引用照合](data.md#引用照合)）も同じ仕組みで管理する。スキーマを変えた差分がPRに必ず現れるようにするため。
- server の契約テスト: 全エンドポイントについて、正常系とエラー系のレスポンスが contract のスキーマに合うことを確かめる（[testing](testing.md)）。
