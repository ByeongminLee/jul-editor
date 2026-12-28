import { describe, expect, it } from "vitest";
import { TokenInterner, internAll } from "./intern.js";

describe("TokenInterner", () => {
  it("returns the same id for the same token", () => {
    const interner = new TokenInterner();
    expect(interner.idOf("word")).toBe(interner.idOf("word"));
  });
  it("returns different ids for different tokens", () => {
    const interner = new TokenInterner();
    expect(interner.idOf("a")).not.toBe(interner.idOf("b"));
    expect(interner.idOf("한")).not.toBe(interner.idOf("글"));
  });
  it("returns integer ids and gives every distinct token its own id", () => {
    const interner = new TokenInterner();
    const ids = Array.from({ length: 100 }, (_, i) => interner.idOf(`t${i}`));
    for (const id of ids) expect(Number.isInteger(id)).toBe(true);
    expect(new Set(ids).size).toBe(100);
  });
  it("keeps the id stable after other tokens are interned", () => {
    const interner = new TokenInterner();
    const first = interner.idOf("keep");
    for (let i = 0; i < 50; i++) interner.idOf(`other${i}`);
    expect(interner.idOf("keep")).toBe(first);
  });
});

describe("internAll", () => {
  it("returns an Int32Array with one id per token", () => {
    const ids = internAll(["x", "y", "x", "한"]);
    expect(ids).toBeInstanceOf(Int32Array);
    expect(ids).toHaveLength(4);
  });
  it("gives equal ids to equal tokens and distinct ids to distinct tokens", () => {
    const ids = internAll(["x", "y", "x", "한"]);
    expect(ids[0]).toBe(ids[2]);
    expect(ids[0]).not.toBe(ids[1]);
    expect(ids[1]).not.toBe(ids[3]);
    expect(ids[0]).not.toBe(ids[3]);
  });
  it("returns an empty array for no tokens", () => {
    expect(internAll([])).toHaveLength(0);
  });
});
