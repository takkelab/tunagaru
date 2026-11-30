// ブラウザで開いた別のサイトからの要求を断る（127.0.0.1 に bind していても、ブラウザは localhost に要求を送れるため）。
// - Host: 自分の名前（127.0.0.1・localhost とポート）以外は断る（DNS rebinding の対策）
// - Origin: 付いていれば、自分の画面以外は断る（curl など Origin のない要求は通す）
// - 本文のある書き込みは application/json だけ（text/plain やフォームの送信は、ブラウザの事前確認なしに届くため）
import type { MiddlewareHandler } from "hono";
import { errorResponse } from "./http.ts";

export type AccessPolicy = { hosts: readonly string[]; origins: readonly string[] };

/** ステップ7で Vite の開発サーバーを足すときは、その origin を origins に加える */
export function accessPolicyFor(port: number): AccessPolicy {
  return {
    hosts: [`127.0.0.1:${port}`, `localhost:${port}`],
    origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`],
  };
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function hasBody(headers: { header(name: string): string | undefined }): boolean {
  const length = headers.header("content-length");
  return (
    (length !== undefined && length !== "0") || headers.header("transfer-encoding") !== undefined
  );
}

export function guard(policy: AccessPolicy): MiddlewareHandler {
  return async (c, next) => {
    const host = new URL(c.req.url).host;
    if (!policy.hosts.includes(host)) {
      return errorResponse(c, "forbidden", `Host ${host} からの要求は受け付けません`);
    }
    const origin = c.req.header("origin");
    if (origin !== undefined && !policy.origins.includes(origin)) {
      return errorResponse(c, "forbidden", `${origin} からの要求は受け付けません`);
    }
    if (!SAFE_METHODS.has(c.req.method)) {
      // Content-Type があれば JSON に限る。なければ、本文がないときだけ通す（PUT /api/seeds/:id など）
      const type = c.req.header("content-type");
      const ok = type === undefined ? !hasBody(c.req) : /^application\/json(\s*;|$)/i.test(type);
      if (!ok) {
        return errorResponse(
          c,
          "forbidden",
          "本文は Content-Type: application/json で送ってください",
        );
      }
    }
    await next();
  };
}
