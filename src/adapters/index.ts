// adapters 層の入口（docs/spec/architecture.md#層と依存の向き）
import type { FetchLike } from "../app/ports/fetch.ts";

export const LAYER = "adapters";

/** 本物の fetch。composition root（server/main.ts・cli/main.ts）から、各アダプタの fetchImpl に渡す（R8） */
export const networkFetch: FetchLike = (url, init) => fetch(url, init);
