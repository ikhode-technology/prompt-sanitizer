export type DiffLine = { kind: "ctx" | "add" | "del"; text: string; n?: number };

/** Line-level LCS diff (bounded so huge inputs fall back to a simple pairing). */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.split("\n"), B = b.split("\n");
  if (A.length * B.length > 4_000_000) {
    const out: DiffLine[] = [];
    const max = Math.max(A.length, B.length);
    for (let i = 0; i < max; i++) {
      if (A[i] === B[i]) out.push({ kind: "ctx", text: A[i] ?? "" });
      else {
        if (A[i] !== undefined) out.push({ kind: "del", text: A[i] });
        if (B[i] !== undefined) out.push({ kind: "add", text: B[i] });
      }
    }
    return out;
  }
  const m = A.length, n = B.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < m && j < n) {
    if (A[i] === B[j]) { out.push({ kind: "ctx", text: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ kind: "del", text: A[i++] });
    else out.push({ kind: "add", text: B[j++] });
  }
  while (i < m) out.push({ kind: "del", text: A[i++] });
  while (j < n) out.push({ kind: "add", text: B[j++] });
  return out;
}
