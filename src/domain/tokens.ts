// トークン数の見積もり（APIを呼ばずに、見積もりと事前フィルタの削減率を出すため）。docs/spec/data.md#予算
// 実際より多めに見る: ASCII 以外は1字1トークン、ASCII は3字で1トークン。

export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const c of text) {
    if ((c.codePointAt(0) as number) < 0x80) ascii++;
    else other++;
  }
  return other + Math.ceil(ascii / 3);
}
