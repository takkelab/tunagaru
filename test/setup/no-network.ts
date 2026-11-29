// pnpm test の setup。テストの中で本物の fetch が呼ばれたら失敗させる（docs/spec/testing.md#方針）。
// 外部APIは cassette の再生用 fetch（tools/cassette）を adapters に渡して使う。
export const NETWORK_BLOCKED =
  "テストの中で fetch が呼ばれました。pnpm test はネットワークなしで通る必要があります。cassette の再生用 fetch を渡してください（docs/spec/testing.md#録画再生cassette）。";

globalThis.fetch = (input: string | URL | Request) =>
  Promise.reject(
    new Error(
      `${NETWORK_BLOCKED} 呼ばれたURL: ${String(input instanceof Request ? input.url : input)}`,
    ),
  );
