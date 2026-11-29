// ID のポート（docs/spec/testing.md#方針）。本番は ULID、テストは連番で固定する
import type { IdKind } from "../../domain/ids.ts";

export interface IdGenerator {
  /** 「接頭辞_ULID」の形の新しい ID（例: ent_01J…） */
  newId(kind: IdKind): string;
}
