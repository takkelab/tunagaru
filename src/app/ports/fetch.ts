// 外部APIのクライアントが受け取る fetch の型。テストでは cassette の再生用 fetch を渡す（docs/spec/testing.md#録画再生cassette）
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
