// Maps token strings to integer ids so the diff loop compares numbers only.

export class TokenInterner {
  private readonly ids = new Map<string, number>();

  idOf(token: string): number {
    let id = this.ids.get(token);
    if (id === undefined) {
      id = this.ids.size;
      this.ids.set(token, id);
    }
    return id;
  }
}

/** Interns every token; pass a shared interner to give two sides one id space. */
export function internAll(tokens: readonly string[], interner: TokenInterner = new TokenInterner()): Int32Array {
  const ids = new Int32Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) ids[i] = interner.idOf(tokens[i] as string);
  return ids;
}
