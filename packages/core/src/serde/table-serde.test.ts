// @vitest-environment jsdom
// table's colspan/rowspan-aware toMarkdown/toHTML/toText/fromHTML.
import { describe, expect, it } from "vitest";
import type { Block, Doc } from "../model/types.js";
import { fromHTML } from "./from-html.js";
import { toHTML } from "./to-html.js";
import { toMarkdown } from "./to-markdown.js";
import { toText } from "./to-text.js";

function cell(id: string, text = "", props: Record<string, number> = {}): Block {
  return { id, type: "tableCell", props, content: text ? [{ type: "text", text }] : [] };
}

/** A 2x2 table with c00 merged as colspan=2 rowspan=2 (covering the whole
 * table) -- row1 has no cells of its own (fully covered). */
function mergedDoc(): Doc {
  return {
    version: 1,
    blocks: [
      {
        id: "t1",
        type: "table",
        props: {},
        children: [
          { id: "r0", type: "tableRow", props: {}, children: [cell("c00", "Merged", { colspan: 2, rowspan: 2 })] },
          { id: "r1", type: "tableRow", props: {}, children: [] },
        ],
      },
    ],
  };
}

/** A 1-row table: a colspan=2 anchor + one plain trailing cell. */
function colspanDoc(): Doc {
  return {
    version: 1,
    blocks: [
      {
        id: "t1",
        type: "table",
        props: {},
        children: [{ id: "r0", type: "tableRow", props: {}, children: [cell("c00", "Wide", { colspan: 2 }), cell("c02", "C02")] }],
      },
    ],
  };
}

describe("table toMarkdown (lossy 'table-span')", () => {
  it("reports 'table-span' and writes the anchor's own content, blank at every covered position", () => {
    const { markdown, lossy } = toMarkdown(mergedDoc());
    expect(lossy).toEqual([{ blockId: "t1", type: "table", reason: "table-span" }]);
    const lines = markdown.split("\n");
    expect(lines[0]).toBe("| Merged |  |");
    expect(lines[2]).toBe("|  |  |"); // row 1: fully covered, both blank
  });

  it("an un-merged table reports no 'table-span' lossy entry", () => {
    const { lossy } = toMarkdown({
      version: 1,
      blocks: [{ id: "t1", type: "table", props: {}, children: [{ id: "r0", type: "tableRow", props: {}, children: [cell("c1", "A")] }] }],
    });
    expect(lossy).toEqual([]);
  });
});

describe("table toHTML (real colspan/rowspan attributes)", () => {
  it("preserves row heights across an HTML round trip", () => {
    const source = mergedDoc();
    source.blocks[0]!.children![1]!.props.height = 84;
    const table = fromHTML(toHTML(source)).doc.blocks[0]!;
    expect(table.children![1]!.props.height).toBe(84);
  });

  it("ignores dimensions that are not positive pixels", () => {
    const html = '<table><colgroup><col style="width:30%"></colgroup><tr style="height:0px"><td>x</td></tr></table>';
    const table = fromHTML(html).doc.blocks[0]!;
    expect(table.children![0]!.children![0]!.props.width).toBeUndefined();
    expect(table.children![0]!.props.height).toBeUndefined();
  });

  it("emits colspan/rowspan only on the anchor, skips covered positions entirely", () => {
    const html = toHTML(mergedDoc());
    expect(html).toContain('colspan="2"');
    expect(html).toContain('rowspan="2"');
    // Exactly one <td>/<th> total (the anchor) -- covered positions get no
    // cell of their own. (Not `<thead>`/`<table>` -- match only a real
    // opening cell tag, immediately followed by a space or '>'.)
    expect((html.match(/<t[dh](?=[ >])/g) ?? []).length).toBe(1);
  });

  it("omits the attribute entirely when span is 1 (the default)", () => {
    const html = toHTML({
      version: 1,
      blocks: [{ id: "t1", type: "table", props: {}, children: [{ id: "r0", type: "tableRow", props: {}, children: [cell("c1", "A")] }] }],
    });
    expect(html).not.toContain("colspan");
    expect(html).not.toContain("rowspan");
  });
});

describe("table toText (lays out the grid)", () => {
  it("tab-joins the grid, blank at covered positions", () => {
    const text = toText(mergedDoc());
    const lines = text.split("\n");
    expect(lines[0]).toBe("Merged\t");
    expect(lines[1]).toBe("\t");
  });
});

describe("table fromHTML (reads colspan/rowspan back, clamped)", () => {
  it("round-trips a colspan attribute into the tableCell's own prop", () => {
    const { doc } = fromHTML(`<table><tr><td colspan="2">Wide</td><td>C02</td></tr></table>`);
    const table = doc.blocks.find((b) => b.type === "table")!;
    const row = table.children![0]!;
    expect(row.children![0]!.props.colspan).toBe(2);
    expect(row.children![1]!.props.colspan).toBeUndefined();
  });

  it("clamps an absurd/negative colspan to a sane range", () => {
    const { doc } = fromHTML(`<table><tr><td colspan="99999">X</td></tr></table>`);
    const cellRec = doc.blocks.find((b) => b.type === "table")!.children![0]!.children![0]!;
    expect(cellRec.props.colspan).toBe(100);

    const { doc: doc2 } = fromHTML(`<table><tr><td colspan="-5">Y</td></tr></table>`);
    const cellRec2 = doc2.blocks.find((b) => b.type === "table")!.children![0]!.children![0]!;
    expect(cellRec2.props.colspan).toBeUndefined(); // clamped to the (omitted) default 1
  });

  it("round-trips toHTML's own colspan/rowspan output", () => {
    const html = toHTML(colspanDoc());
    const { doc } = fromHTML(html);
    const table = doc.blocks.find((b) => b.type === "table")!;
    expect(table.children![0]!.children![0]!.props.colspan).toBe(2);
  });
});

describe("table display flags and cell background", () => {
  function styledDoc(): Doc {
    return {
      version: 1,
      blocks: [
        {
          id: "t1",
          type: "table",
          props: { rowNumbers: true, stickyHeader: true, stickyFirstColumn: true },
          children: [
            { id: "r0", type: "tableRow", props: {}, children: [cell("h0", "Head")] },
            { id: "r1", type: "tableRow", props: {}, children: [{ id: "c1", type: "tableCell", props: { backgroundColor: "yellow" }, content: [{ type: "text", text: "Tinted" }] }] },
          ],
        },
      ],
    };
  }

  it("HTML round trip keeps the flags and the cell background", () => {
    const html = toHTML(styledDoc());
    expect(html).toContain("data-jul-editor-row-numbers");
    expect(html).toContain('data-jul-editor-block-bg="yellow"');
    const table = fromHTML(html).doc.blocks.find((b) => b.type === "table")!;
    expect(table.props).toMatchObject({ rowNumbers: true, stickyHeader: true, stickyFirstColumn: true });
    expect(table.children![1]!.children![0]!.props.backgroundColor).toBe("yellow");
  });

  it("HTML round trip is stable (the table markup survives a second toHTML)", () => {
    const once = toHTML(styledDoc());
    expect(toHTML(fromHTML(once).doc)).toContain(once);
  });

  it("an old table without the flags parses with no flags and no background", () => {
    const table = fromHTML(`<table data-jul-editor-type="table"><tbody><tr><td>A</td></tr></tbody></table>`).doc.blocks[0]!;
    expect(table.props.rowNumbers).toBeUndefined();
    expect(table.children![0]!.children![0]!.props.backgroundColor).toBeUndefined();
  });

  it("drops a background that is not a palette token on HTML paste", () => {
    const table = fromHTML(`<table><tbody><tr><td data-jul-editor-block-bg="url(x)">A</td></tr></tbody></table>`).doc.blocks[0]!;
    expect(table.children![0]!.children![0]!.props.backgroundColor).toBeUndefined();
  });

  it("Markdown keeps the text and reports the number column and background as lossy", () => {
    const { markdown, lossy } = toMarkdown(styledDoc());
    expect(markdown).toContain("Tinted");
    expect(markdown).toContain("Head");
    expect(lossy).toEqual(expect.arrayContaining([
      { blockId: "t1", type: "table", reason: "table-row-numbers" },
      { blockId: "c1", type: "tableCell", reason: "cell-background" },
    ]));
  });
});

describe("column widths in HTML and Markdown", () => {
  function widthDoc(): Doc {
    return {
      version: 1,
      blocks: [
        {
          id: "t1",
          type: "table",
          props: {},
          children: [
            { id: "r0", type: "tableRow", props: {}, children: [{ id: "h0", type: "tableCell", props: { width: 180 }, content: [{ type: "text", text: "Name" }] }, cell("h1", "Qty")] },
            { id: "r1", type: "tableRow", props: {}, children: [cell("b0", "Ann"), cell("b1", "3")] },
          ],
        },
      ],
    };
  }

  it("emits a colgroup with the width of each column that has one, and round-trips it", () => {
    const html = toHTML(widthDoc());
    expect(html).toContain("<colgroup>");
    expect(html).toContain('<col style="width:180px">');
    expect(html).toContain("<col>");
    const table = fromHTML(html).doc.blocks.find((b) => b.type === "table")!;
    expect(table.children![0]!.children![0]!.props.width).toBe(180);
    expect(table.children![0]!.children![1]!.props.width).toBeUndefined();
  });

  it("writes no colgroup when no column has a width (old documents unchanged)", () => {
    const html = toHTML({ version: 1, blocks: [{ id: "t1", type: "table", props: {}, children: [{ id: "r0", type: "tableRow", props: {}, children: [cell("a")] }] }] });
    expect(html).not.toContain("colgroup");
  });

  it("validates widths from pasted HTML: numbers only, clamped to 48..1200, anything else dropped", () => {
    const pasted = (col: string) => fromHTML(`<table><colgroup>${col}</colgroup><tbody><tr><td>A</td></tr></tbody></table>`).doc.blocks[0]!.children![0]!.children![0]!.props.width;
    expect(pasted('<col style="width:9999px">')).toBe(1200);
    expect(pasted('<col style="width:10px">')).toBe(48);
    expect(pasted('<col style="width:120.4px">')).toBe(120);
    expect(pasted('<col width="200">')).toBe(200);
    expect(pasted('<col style="width:expression(alert(1))">')).toBeUndefined();
    expect(pasted('<col style="width:abc">')).toBeUndefined();
    expect(pasted("<col>")).toBeUndefined();
  });

  it("Markdown keeps the text and reports column widths as lossy", () => {
    const { markdown, lossy } = toMarkdown(widthDoc());
    expect(markdown).toContain("Ann");
    expect(lossy).toEqual(expect.arrayContaining([{ blockId: "h0", type: "tableCell", reason: "column-width" }]));
  });
});

describe("column widths under a merged title row", () => {
  // Row 0 is one title cell across three columns; the widths live on row 1.
  function titledDoc(): Doc {
    const withWidth = (id: string, width: number): Block => ({ id, type: "tableCell", props: { width }, content: [{ type: "text", text: id }] });
    return {
      version: 1,
      blocks: [
        {
          id: "t1",
          type: "table",
          props: {},
          children: [
            { id: "r0", type: "tableRow", props: {}, children: [{ id: "title", type: "tableCell", props: { colspan: 3 }, content: [{ type: "text", text: "Title" }] }] },
            { id: "r1", type: "tableRow", props: {}, children: [withWidth("a", 100), withWidth("b", 200), withWidth("c", 300)] },
          ],
        },
      ],
    };
  }

  it("exports the widths from the rows below and imports them back onto the same columns", () => {
    const html = toHTML(titledDoc());
    expect(html).toContain('<col style="width:100px"><col style="width:200px"><col style="width:300px">');
    const table = fromHTML(html).doc.blocks.find((b) => b.type === "table")!;
    const below = table.children![1]!.children!;
    expect(below.map((c) => c.props.width)).toEqual([100, 200, 300]);
  });

  it("an imported width under a merged top row lands on the topmost single-column cell of its column", () => {
    const html = `<table><colgroup><col style="width:150px"><col><col></colgroup><tbody><tr><td colspan="3">Title</td></tr><tr><td>a</td><td>b</td><td>c</td></tr></tbody></table>`;
    const table = fromHTML(html).doc.blocks.find((b) => b.type === "table")!;
    expect(table.children![0]!.children![0]!.props.width).toBeUndefined();
    expect(table.children![1]!.children![0]!.props.width).toBe(150);
  });
});

it("reports a row height that Markdown cannot keep", () => {
  const cell = (id: string): Block => ({ id, type: "tableCell", props: {}, content: [{ type: "text", text: id }] });
  const rows: Block[] = [{ id: "r1", type: "tableRow", props: {}, children: [cell("a")] }, { id: "r2", type: "tableRow", props: { height: 84 }, children: [cell("b")] }];
  const { lossy } = toMarkdown({ version: 1, blocks: [{ id: "t", type: "table", props: {}, children: rows }] });
  expect(lossy).toEqual([expect.objectContaining({ blockId: "r2", reason: "row-height" })]);
});
