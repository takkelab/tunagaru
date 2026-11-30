# src/app

ユースケースとポート（インターフェース）を置く層（[architecture](../../docs/spec/architecture.md#層と依存の向き)）。

- 外部とのやり取りは、`src/app/ports/` にインターフェースを定義してから使う。実装は adapters に置く。
- テストでは、ポートのフェイク（`src/app/__tests__/` のメモリ上のrepo、決まった値を返すLLM）を使う。repo のポートを変えたら、フェイクと SQLite の実装の両方を直す。
- LLM や有料APIを呼ぶユースケースは、呼ぶ前に予算を確かめ、呼んだらすぐに実費を記録する（[data: 予算](../../docs/spec/data.md#予算)）。
