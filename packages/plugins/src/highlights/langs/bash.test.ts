import { describe, expect, it } from "vitest";
import { bashLexer } from "./bash.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(bashLexer, code));
const comments = (code: string) =>
  sig(code)
    .filter(([, token]) => token === "comment")
    .map(([text]) => text);

const KEYWORDS = ["if", "then", "else", "fi", "for", "do", "done", "case", "esac", "function", "while"];
const BUILT_INS = ["echo", "cd", "ls", "export", "source"];

describe("bashLexer", () => {
  it("emits each shell keyword as keyword", () => {
    for (const kw of KEYWORDS) {
      expect(sig(kw)).toEqual([[kw, "keyword"]]);
    }
  });

  it("emits single and double quoted strings", () => {
    expect(sig("echo 'a b' \"c\"")).toEqual([
      ["echo", "built_in"],
      ["'a b'", "string"],
      ['"c"', "string"],
    ]);
  });

  it("emits $VAR and ${VAR} as variable", () => {
    expect(sig("echo $HOME ${USER}")).toEqual([
      ["echo", "built_in"],
      ["$HOME", "variable"],
      ["${USER}", "variable"],
    ]);
  });

  it("emits $VAR as variable inside double quotes", () => {
    expect(sig('echo "hi $HOME"')).toContainEqual(["$HOME", "variable"]);
  });

  it("emits # comments only outside strings", () => {
    expect(comments('echo "#no" \'#no\' # real')).toEqual(["# real"]);
  });

  it("does not treat $# as the start of a comment", () => {
    expect(comments("echo $# # tail")).toEqual(["# tail"]);
  });

  it("emits numbers", () => {
    expect(sig("echo 42")).toContainEqual(["42", "number"]);
  });

  it("emits a built-in command at line start as built_in", () => {
    for (const name of BUILT_INS) {
      expect(sig(name)).toEqual([[name, "built_in"]]);
    }
  });
});
