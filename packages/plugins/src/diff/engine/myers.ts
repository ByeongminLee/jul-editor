// Myers O(ND) shortest edit script over interned token ids.

/** [op, count]: -1 delete from a, 0 keep, 1 insert from b. */
export type Run = [op: -1 | 0 | 1, count: number];

export interface MyersOptions {
  /** Give up (return null) when the edit count D exceeds this. */
  maxEditLength?: number;
}

const DEFAULT_MAX_EDIT_LENGTH = 4000;

export function myersDiff(a: Int32Array, b: Int32Array, opts: MyersOptions = {}): Run[] | null {
  const max = opts.maxEditLength ?? DEFAULT_MAX_EDIT_LENGTH;
  const n = a.length;
  const m = b.length;
  let head = 0;
  const limit = Math.min(n, m);
  while (head < limit && a[head] === b[head]) head++;
  let endA = n;
  let endB = m;
  while (endA > head && endB > head && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const middle = diffMiddle(a.subarray(head, endA), b.subarray(head, endB), max);
  if (middle === null) return null;
  const runs: Run[] = [];
  pushRun(runs, 0, head);
  for (const [op, count] of middle) pushRun(runs, op, count);
  pushRun(runs, 0, n - endA);
  return runs;
}

function pushRun(runs: Run[], op: -1 | 0 | 1, count: number): void {
  if (count === 0) return;
  const last = runs[runs.length - 1];
  if (last && last[0] === op) last[1] += count;
  else runs.push([op, count]);
}

// Both sides non-empty after prefix/suffix stripping, unless handled here.
function diffMiddle(a: Int32Array, b: Int32Array, max: number): Run[] | null {
  if (a.length === 0 && b.length === 0) return [];
  if (a.length === 0) return b.length <= max ? [[1, b.length]] : null;
  if (b.length === 0) return a.length <= max ? [[-1, a.length]] : null;
  const forward = shortestEdit(a, b, max);
  return forward === null ? null : normalize(forward);
}

// Within each block of changes between two keeps, emit all deletions before insertions.
function normalize(forward: Run[]): Run[] {
  const out: Run[] = [];
  let del = 0;
  let ins = 0;
  const flush = (): void => {
    pushRun(out, -1, del);
    pushRun(out, 1, ins);
    del = 0;
    ins = 0;
  };
  for (const [op, count] of forward) {
    if (op === 0) {
      flush();
      pushRun(out, 0, count);
    } else if (op === -1) {
      del += count;
    } else {
      ins += count;
    }
  }
  flush();
  return out;
}

/**
 * Forward greedy pass. V[k + off] holds the furthest x reached on diagonal k
 * (-1 = unreachable). After step d, a snapshot of diagonals [-d, d] is kept at
 * trace[d*d ..] so the path can be rebuilt backwards.
 */
function shortestEdit(a: Int32Array, b: Int32Array, max: number): Run[] | null {
  const n = a.length;
  const m = b.length;
  const maxD = Math.min(max, n + m);
  const off = maxD + 1;
  const V = new Int32Array(2 * maxD + 3).fill(-1);
  V[off + 1] = 0;
  // Trace holds about D^2 Int32s (D^2 ceiling; 4000 gives ~64 MB, the editor caps D at 1000).
  let trace = new Int32Array(1024);
  let found = -1;

  for (let d = 0; d <= maxD; d++) {
    for (let k = -d; k <= d; k += 2) {
      const down = V[off + k + 1] as number;
      const rightSrc = V[off + k - 1] as number;
      const downOk = down >= 0 && down - k <= m;
      const rightOk = rightSrc >= 0 && rightSrc < n;
      let x: number;
      if (downOk && (!rightOk || down > rightSrc)) x = down;
      else if (rightOk) x = rightSrc + 1;
      else {
        V[off + k] = -1;
        continue;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      V[off + k] = x;
      if (x === n && y === m) found = d;
    }
    const need = (d + 1) * (d + 1);
    if (need > trace.length) {
      const grown = new Int32Array(Math.max(need, trace.length * 2));
      grown.set(trace);
      trace = grown;
    }
    trace.set(V.subarray(off - d, off + d + 1), d * d);
    if (found >= 0) break;
  }
  if (found < 0) return null;

  const get = (dd: number, k: number): number => (k < -dd || k > dd ? -1 : (trace[dd * dd + k + dd] as number));
  const rev: Run[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const k = x - y;
    const down = get(d - 1, k + 1);
    const rightSrc = get(d - 1, k - 1);
    const downOk = down >= 0 && down - k <= m;
    const rightOk = rightSrc >= 0 && rightSrc < n;
    const goDown = downOk && (!rightOk || down > rightSrc);
    const mid = goDown ? down : rightSrc + 1;
    pushRun(rev, 0, x - mid);
    pushRun(rev, goDown ? 1 : -1, 1);
    x = goDown ? mid : mid - 1;
    y = x - (goDown ? k + 1 : k - 1);
  }
  pushRun(rev, 0, x);
  return rev.reverse();
}
