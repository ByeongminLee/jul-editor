import { describe, expect, it } from "vitest";
import { tsxLexer, typescriptLexer } from "./typescript.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(typescriptLexer, code));

describe("typescriptLexer", () => {
  it("emits TypeScript declaration words as keyword", () => {
    expect(sig("interface A {}")).toContainEqual(["interface", "keyword"]);
    expect(sig("type A = string;")).toContainEqual(["type", "keyword"]);
    expect(sig("enum E {}")).toContainEqual(["enum", "keyword"]);
    expect(sig("class C implements I {}")).toContainEqual(["implements", "keyword"]);
    expect(sig("class C { readonly x = 1; }")).toContainEqual(["readonly", "keyword"]);
  });

  it("emits a primitive type name after a colon as type", () => {
    expect(sig("let x: number = 1")).toEqual([
      ["let", "keyword"],
      ["number", "type"],
      ["1", "number"],
    ]);
  });

  it("emits every built-in type name after a colon as type", () => {
    const t = sig("let a: string; let b: boolean; let c: any; let d: unknown; let e: never; let f: void;");
    for (const name of ["string", "boolean", "any", "unknown", "never", "void"]) {
      expect(t).toContainEqual([name, "type"]);
    }
  });

  it("emits a type argument of a generic as type", () => {
    expect(sig("let xs: Array<string>;")).toContainEqual(["string", "type"]);
  });
});

describe("tsxLexer", () => {
  it("tokenizes a basic JSX tag", () => {
    const t = withoutPunct(tok(tsxLexer, 'const el = <div className="x" />;'));
    expect(t).toContainEqual(["div", "title"]);
    expect(t).toContainEqual(["className", "attr"]);
    expect(t).toContainEqual(['"x"', "string"]);
  });

  it.each([
    "const id = <T,>(v: T) => v;",
    "const id = <T extends X>(v: T) => v;",
    "const id = <T extends { a: 1 }, U = string>(v: T) => v;",
    "const id = <const T,>(v: T) => v;",
  ])("keeps highlighting the lines after the generic arrow %s", (line) => {
    const t = withoutPunct(tok(tsxLexer, `${line}\nconst x = 42;`));
    expect(t.slice(-2)).toEqual([["const", "keyword"], ["42", "number"]]);
  });

  it("still reads an extends attribute as JSX", () => {
    const t = withoutPunct(tok(tsxLexer, 'const el = <div extends="x">const</div>;'));
    expect(t).toContainEqual(["extends", "attr"]);
    expect(t.filter(([text]) => text === "const")).toHaveLength(1);
  });
});
