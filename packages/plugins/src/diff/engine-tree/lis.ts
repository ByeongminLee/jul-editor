

/** Longest increasing subsequence of `seq` (values assumed distinct, which
 * holds here since they're sibling indices). Returns the *indices into seq*
 * that belong to one such subsequence -- O(n log n) (a DP LCS
 * over ids would be O(n*m), ~25M cells for 5000 root siblings). */
export function computeLIS(seq: number[]): number[] {
  const tails: number[] = [];
  const prev: number[] = new Array(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    const v = seq[i]!;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]!]! < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    if (lo === tails.length) tails.push(i);
    else tails[lo] = i;
  }
  const out: number[] = [];
  let idx = tails.length > 0 ? tails[tails.length - 1]! : -1;
  while (idx !== -1) {
    out.push(idx);
    idx = prev[idx]!;
  }
  return out;
}
