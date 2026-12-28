// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Json } from "@jul-editor/core";
import type { CodeWorkspaceFile } from "./block.js";
import { CodeWorkspaceIDEView } from "./";

afterEach(cleanup);

it("reorders tree entries with keyboard commands and preserves the order after remount", () => {
  const view = workspace();
  fireEvent.keyDown(view.getByRole("button", { name: "src/B.ts" }), { key: "ArrowUp", altKey: true });
  expect(view.current().treeOrder).toEqual(["src/B.ts", "src/A.ts"]);
  const props = view.current();
  view.unmount();
  const restored = workspace(sampleFiles, undefined, props);
  const buttons = [...restored.container.querySelectorAll('aside button[draggable="true"]')].map((el) => el.getAttribute("aria-label"));
  expect(buttons.indexOf("src/B.ts")).toBeLessThan(buttons.indexOf("src/A.ts"));
});

it("reorders open tabs by dragging and by keyboard without changing the active file", () => {
  const view = workspace();
  fireEvent.click(view.getByRole("button", { name: "src/B.ts" }));
  fireEvent.keyDown(view.getByRole("tab", { name: "src/B.ts" }), { key: "ArrowLeft", altKey: true });
  expect(view.getAllByRole("tab").map((el) => el.getAttribute("aria-label"))).toEqual(["src/B.ts", "src/A.ts"]);
  expect(view.getByRole("tab", { name: "src/B.ts" }).getAttribute("aria-selected")).toBe("true");
  const data = new Map<string, string>();
  const transfer = { setData: (type: string, value: string) => data.set(type, value), getData: (type: string) => data.get(type) ?? "", types: ["application/x-jul-editor-workspace-tab"] };
  fireEvent.dragStart(view.getByRole("tab", { name: "src/A.ts" }), { dataTransfer: transfer });
  fireEvent.drop(view.getByRole("tab", { name: "src/B.ts" }), { dataTransfer: transfer });
  expect(view.getAllByRole("tab").map((el) => el.getAttribute("aria-label"))).toEqual(["src/A.ts", "src/B.ts"]);
});

it("does not save a composing name until confirmation and offers a save button", () => {
  const view = workspace();
  fireEvent.click(view.getByRole("button", { name: "New folder" }));
  const input = view.getByRole("textbox", { name: "New folder name" });
  fireEvent.change(input, { target: { value: "폴더" } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(view.current().folders).toBeUndefined();
  fireEvent.click(view.getByRole("button", { name: "Save name" }));
  expect(view.current().folders).toEqual(["폴더"]);
});

const sampleFiles = [
  { path: "src/A.ts", language: "ts", code: "const a = 1;" },
  { path: "src/B.ts", language: "ts", code: "const b = 2;" },
  { path: "docs/readme.md", language: "markdown", code: "# Docs" },
];

function workspace(initialFiles: CodeWorkspaceFile[] = sampleFiles, theme?: { background?: string }, initialProps: Record<string, Json> = {}) {
  let current: Record<string, Json> = { files: initialFiles as unknown as Json, ...initialProps };
  function Harness() {
    const [props, setProps] = useState(current);
    current = props;
    return <CodeWorkspaceIDEView block={{ id: "w", type: "codeWorkspace", props }} selected updateProps={(patch) => setProps((previous) => ({ ...previous, ...patch } as Record<string, Json>))} theme={theme} />;
  }
  return { ...render(<Harness />), current: () => current };
}

it("allows classes to override workspace defaults including the narrow layout", () => {
  const view = render(<><style>{".custom { font-size: 17px; min-height: 60px; grid-template-columns: 1fr; border-right: 0; }"}</style>
    <CodeWorkspaceIDEView readOnly block={{ id: "w", type: "codeWorkspace", props: { files: sampleFiles } }} />
  </>);
  const root = view.getByRole("region");
  const tree = view.getByRole("complementary");
  expect(getComputedStyle(root).fontSize).toBe("13px");
  root.className = tree.className = "custom";
  expect(getComputedStyle(root).fontSize).toBe("17px");
  expect(getComputedStyle(root).gridTemplateColumns).toBe("1fr");
  expect(getComputedStyle(root).minHeight).toBe("60px");
  expect(getComputedStyle(tree).borderRightWidth).toBe("0px");
  expect(view.container.querySelector("section style")!.textContent).not.toContain("!important");
});

it("opens files in IDE tabs and edits code directly with a preset theme", () => {
  const view = workspace(sampleFiles, { background: "#123456" });
  const root = view.container.querySelector('[data-jul-editor-plugin="code-workspace-ide"]') as HTMLElement;
  expect(root.style.getPropertyValue("--jul-editor-code-bg")).toBe("#123456");
  expect(view.getByRole("tablist", { name: "Open files" })).toBeTruthy();
  expect(view.container.querySelector("[data-jul-editor-code-gutter]")).toBeTruthy();
  expect(view.queryByRole("group", { name: "Code Workspace settings" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "src/B.ts" }));
  expect(view.getByRole("tab", { name: "src/B.ts" }).getAttribute("aria-selected")).toBe("true");
  const code = view.getByRole("textbox", { name: "Code" }) as HTMLTextAreaElement;
  fireEvent.change(code, { target: { value: "const b = 3;" } });
  expect((view.current().files as unknown as CodeWorkspaceFile[])[1]?.code).toBe("const b = 3;");
});

it("Tab in the code textarea indents the code instead of moving focus away", () => {
  const view = workspace();
  fireEvent.click(view.getByRole("button", { name: "src/B.ts" }));
  const code = view.getByRole("textbox", { name: "Code" }) as HTMLTextAreaElement;
  fireEvent.change(code, { target: { value: "ab" } });
  code.focus();
  code.setSelectionRange(1, 1);
  const notCancelled = fireEvent.keyDown(code, { key: "Tab" });
  expect(notCancelled).toBe(false); // default (focus move) prevented
  expect((view.current().files as unknown as CodeWorkspaceFile[])[1]?.code).toBe("a  b");
  const after = view.getByRole("textbox", { name: "Code" }) as HTMLTextAreaElement;
  expect(after.selectionStart).toBe(3);
  fireEvent.keyDown(after, { key: "Tab", shiftKey: true });
  expect((view.current().files as unknown as CodeWorkspaceFile[])[1]?.code).toBe("a  b"); // nothing at line start to remove
});

it("leaves composition confirmation and candidate navigation to the IME", () => {
  const view = workspace();
  const input = view.getByRole("textbox", { name: "Code" }) as HTMLTextAreaElement;
  input.setSelectionRange(2, 2);
  for (const key of ["Home", "End", "Tab", "Enter"]) {
    expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true);
    expect(input.selectionStart).toBe(2);
  }
});

it("Home and End move the caret to the line start and end instead of scrolling the page", () => {
  const view = workspace();
  fireEvent.click(view.getByRole("button", { name: "src/B.ts" }));
  const code = view.getByRole("textbox", { name: "Code" }) as HTMLTextAreaElement;
  fireEvent.change(code, { target: { value: "one\ntwo three\nfour" } });
  code.focus();
  code.setSelectionRange(8, 8); // inside "two three"
  expect(fireEvent.keyDown(code, { key: "Home" })).toBe(false);
  expect([code.selectionStart, code.selectionEnd]).toEqual([4, 4]);
  expect(fireEvent.keyDown(code, { key: "End" })).toBe(false);
  expect([code.selectionStart, code.selectionEnd]).toEqual([13, 13]);
  fireEvent.keyDown(code, { key: "Home", shiftKey: true });
  expect([code.selectionStart, code.selectionEnd]).toEqual([4, 13]);
});

it("creates a folder then a file inline, infers language, and persists a pinned tab", () => {
  const view = workspace();
  fireEvent.click(view.getByRole("button", { name: "New folder" }));
  const folderName = view.getByRole("textbox", { name: "New folder name" });
  fireEvent.change(folderName, { target: { value: "assets" } });
  fireEvent.keyDown(folderName, { key: "Enter" });
  expect(view.current().folders).toEqual(["assets"]);

  fireEvent.click(view.getByRole("button", { name: "New file" }));
  const fileName = view.getByRole("textbox", { name: "New file name" });
  fireEvent.change(fileName, { target: { value: "main.tsx" } });
  fireEvent.keyDown(fileName, { key: "Enter" });
  expect((view.current().files as unknown as CodeWorkspaceFile[]).at(-1)).toMatchObject({ path: "main.tsx", language: "tsx", code: "" });
  expect(view.getByRole("tab", { name: "main.tsx" }).getAttribute("aria-selected")).toBe("true");

  fireEvent.click(view.getByRole("checkbox", { name: "Pin main.tsx" }));
  expect(view.current().pinnedPaths).toEqual(["main.tsx"]);
});

it("returns keyboard focus to the created or renamed tree item", async () => {
  const view = workspace();
  fireEvent.click(view.getByRole("button", { name: "New folder" }));
  const create = view.getByRole("textbox", { name: "New folder name" });
  fireEvent.change(create, { target: { value: "assets" } });
  fireEvent.keyDown(create, { key: "Enter" });
  await waitFor(() => expect(document.activeElement).toBe(view.getByRole("button", { name: "assets" })));

  fireEvent.keyDown(view.getByRole("button", { name: "assets" }), { key: "F2" });
  const rename = view.getByRole("textbox", { name: "Rename assets" });
  fireEvent.change(rename, { target: { value: "images" } });
  fireEvent.keyDown(rename, { key: "Enter" });
  await waitFor(() => expect(document.activeElement).toBe(view.getByRole("button", { name: "images" })));
});

it("returns focus to the prior tree control when creation or rename is canceled", async () => {
  const view = workspace();
  const addFile = view.getByRole("button", { name: "New file" });
  fireEvent.click(addFile);
  fireEvent.keyDown(view.getByRole("textbox", { name: "New file name" }), { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(addFile));

  const folder = view.getByRole("button", { name: "src" });
  fireEvent.keyDown(folder, { key: "F2" });
  fireEvent.keyDown(view.getByRole("textbox", { name: "Rename src" }), { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(view.getByRole("button", { name: "src" })));
});

it("does not create a file over an implied parent folder", () => {
  const view = workspace([], undefined, { folders: ["assets/icons"] });
  fireEvent.click(view.getByRole("button", { name: "New file" }));
  const fileName = view.getByRole("textbox", { name: "New file name" });
  fireEvent.change(fileName, { target: { value: "assets" } });
  fireEvent.keyDown(fileName, { key: "Enter" });
  expect(view.current().files).toEqual([]);
  expect(view.getByRole("alert").textContent).toMatch(/already in use/i);
});

it("renames files and folders, remaps tabs and pins, and drags a file into another folder", () => {
  const view = workspace(sampleFiles, undefined, { pinnedPaths: ["src/A.ts"] });
  fireEvent.doubleClick(view.getByRole("button", { name: "src/A.ts" }));
  const fileName = view.getByRole("textbox", { name: "Rename src/A.ts" });
  fireEvent.change(fileName, { target: { value: "Renamed.py" } });
  fireEvent.keyDown(fileName, { key: "Enter" });
  expect((view.current().files as unknown as CodeWorkspaceFile[])[0]).toMatchObject({ path: "src/Renamed.py", language: "python" });
  expect(view.current().pinnedPaths).toEqual(["src/Renamed.py"]);
  expect(view.getByRole("tab", { name: "src/Renamed.py" }).getAttribute("aria-selected")).toBe("true");

  fireEvent.keyDown(view.getByRole("button", { name: "src" }), { key: "F2" });
  const folderName = view.getByRole("textbox", { name: "Rename src" });
  fireEvent.change(folderName, { target: { value: "lib" } });
  fireEvent.keyDown(folderName, { key: "Enter" });
  expect((view.current().files as unknown as CodeWorkspaceFile[]).map((file) => file.path)).toEqual(["lib/Renamed.py", "lib/B.ts", "docs/readme.md"]);
  expect(view.current().pinnedPaths).toEqual(["lib/Renamed.py"]);

  const data = new Map<string, string>();
  const transfer = { setData: (type: string, value: string) => data.set(type, value), getData: (type: string) => data.get(type) ?? "", effectAllowed: "none", types: ["application/x-jul-editor-workspace-path"] };
  fireEvent.dragStart(view.getByRole("button", { name: "lib/B.ts" }), { dataTransfer: transfer });
  fireEvent.dragOver(view.getByRole("button", { name: "docs" }), { dataTransfer: transfer });
  fireEvent.drop(view.getByRole("button", { name: "docs" }), { dataTransfer: transfer });
  expect((view.current().files as unknown as CodeWorkspaceFile[]).map((file) => file.path)).toEqual(["lib/Renamed.py", "docs/B.ts", "docs/readme.md"]);
});

it("reinfers language when a renamed file changes extension after a folder move", () => {
  const view = workspace([{ path: "src/Button.tsx", language: "typescript", code: "export const Button = 1;" }], undefined, { folders: ["notes"] });
  const data = new Map<string, string>();
  const transfer = { setData: (type: string, value: string) => data.set(type, value), getData: (type: string) => data.get(type) ?? "", effectAllowed: "none", types: ["application/x-jul-editor-workspace-path"] };
  fireEvent.dragStart(view.getByRole("button", { name: "src/Button.tsx" }), { dataTransfer: transfer });
  fireEvent.drop(view.getByRole("button", { name: "notes" }), { dataTransfer: transfer });
  fireEvent.doubleClick(view.getByRole("button", { name: "notes/Button.tsx" }));
  const input = view.getByRole("textbox", { name: "Rename notes/Button.tsx" });
  fireEvent.change(input, { target: { value: "Button.jsx" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect((view.current().files as unknown as CodeWorkspaceFile[])[0]).toMatchObject({ path: "notes/Button.jsx", language: "jsx" });
  expect(view.queryByRole("textbox", { name: "Language" })).toBeNull();
});

it("does not treat dropping on a file row as a move to workspace root", () => {
  const view = workspace();
  const data = new Map<string, string>();
  const transfer = { setData: (type: string, value: string) => data.set(type, value), getData: (type: string) => data.get(type) ?? "", effectAllowed: "none", types: ["application/x-jul-editor-workspace-path"] };
  fireEvent.dragStart(view.getByRole("button", { name: "src/A.ts" }), { dataTransfer: transfer });
  fireEvent.drop(view.getByRole("button", { name: "docs/readme.md" }), { dataTransfer: transfer });
  expect((view.current().files as unknown as CodeWorkspaceFile[]).map((file) => file.path)).toEqual(sampleFiles.map((file) => file.path));
});

it("distinguishes tabs whose files share a basename", () => {
  const files = [
    { path: "src/index.ts", language: "ts", code: "a" },
    { path: "tests/index.ts", language: "ts", code: "b" },
  ];
  const view = workspace(files);
  fireEvent.click(view.getByRole("button", { name: "tests/index.ts" }));
  expect(view.getByRole("tab", { name: "src/index.ts" }).textContent).toBe("index.ts");
  expect(view.getByRole("tab", { name: "tests/index.ts" }).textContent).toBe("index.ts");
});

it("treats legacy data with a line in both lists as added (+/- are exclusive)", () => {
  const view = workspace([{ path: "a.ts", language: "ts", code: "const a = 1;", addedLines: [1], removedLines: [1] }]);
  expect(view.container.querySelector('[data-jul-editor-code-gutter] [data-change="added"]')).toBeTruthy();
  expect(view.container.querySelector('[data-change="modified"]')).toBeNull();
  expect(view.getByRole("button", { name: "Mark line 1 deleted" }).getAttribute("aria-pressed")).toBe("false");
});

it("toggles + and - as a radio: choosing one clears the other", () => {
  const view = workspace([{ path: "a.ts", language: "ts", code: "a\nb" }]);
  const files = () => view.current().files as unknown as CodeWorkspaceFile[];
  fireEvent.click(view.getByRole("button", { name: "Mark line 1 added" }));
  expect(files()[0]?.addedLines).toEqual([1]);
  fireEvent.click(view.getByRole("button", { name: "Mark line 1 deleted" }));
  expect(files()[0]?.addedLines).toEqual([]);
  expect(files()[0]?.removedLines).toEqual([1]);
  fireEvent.click(view.getByRole("button", { name: "Mark line 1 added" }));
  expect(files()[0]?.removedLines).toEqual([]);
  expect(files()[0]?.addedLines).toEqual([1]);
  fireEvent.click(view.getByRole("button", { name: "Mark line 1 added" }));
  expect(files()[0]?.addedLines).toEqual([]);
});

it("shows the view appearance by default and edit controls only when selected", () => {
  const block = { id: "w", type: "codeWorkspace", props: { files: sampleFiles } };
  const view = render(<CodeWorkspaceIDEView block={block} updateProps={() => {}} />);
  expect(view.queryByRole("textbox", { name: "Code" })).toBeNull();
  expect(view.queryByRole("button", { name: "New file" })).toBeNull();
  expect(view.queryByRole("checkbox", { name: "Pin src/A.ts" })).toBeNull();
  expect(view.queryByRole("button", { name: "Mark line 1 added" })).toBeNull();
  view.rerender(<CodeWorkspaceIDEView block={block} selected updateProps={() => {}} />);
  expect(view.getByRole("textbox", { name: "Code" })).toBeTruthy();
});

it("edits added/deleted line ranges and gutter markers with syntax highlighting", async () => {
  const code = Array.from({ length: 12 }, (_, index) => `const x${index} = ${index};`).join("\n");
  const view = workspace([{ path: "a.ts", language: "ts", code }]);
  const added = view.getByRole("textbox", { name: "Added line ranges" });
  fireEvent.change(added, { target: { value: "3-7, 11" } });
  expect((view.current().files as unknown as CodeWorkspaceFile[])[0]?.addedLines).toEqual([3, 4, 5, 6, 7, 11]);
  expect((added as HTMLInputElement).value).toBe("3-7, 11");
  const deleted = view.getByRole("textbox", { name: "Deleted line ranges" });
  fireEvent.change(deleted, { target: { value: "9-3" } });
  expect(view.getByRole("alert").textContent).toMatch(/invalid/i);
  expect((view.current().files as unknown as CodeWorkspaceFile[])[0]?.removedLines).toBeUndefined();
  fireEvent.click(view.getByRole("button", { name: "Mark line 2 added" }));
  expect((view.current().files as unknown as CodeWorkspaceFile[])[0]?.addedLines).toEqual([2, 3, 4, 5, 6, 7, 11]);
  await waitFor(() => expect(view.container.querySelector('[data-jul-editor-token="keyword"]')).toBeTruthy());
});

it("keeps tree and tabs navigable but hides all editing controls in read-only mode", () => {
  const { getByRole, queryByRole, container } = render(<CodeWorkspaceIDEView block={{ id: "w", type: "codeWorkspace", props: { files: sampleFiles } }} readOnly />);
  expect(queryByRole("button", { name: "New folder" })).toBeNull();
  expect(queryByRole("checkbox", { name: "Pin src/A.ts" })).toBeNull();
  expect(queryByRole("textbox", { name: "Added line ranges" })).toBeNull();
  expect(queryByRole("textbox", { name: "Code" })).toBeNull();
  expect(getByRole("code").textContent).toContain("const a = 1;");
  fireEvent.click(getByRole("button", { name: "src/B.ts" }));
  expect(getByRole("tab", { name: "src/B.ts" }).getAttribute("aria-selected")).toBe("true");
  expect(container.querySelector("[data-jul-editor-code-gutter]")).toBeTruthy();
});

it("allows container and code utilities to override inline radius and font defaults", () => {
  const view = render(<CodeWorkspaceIDEView readOnly block={{id: "w", type: "codeWorkspace", props: {files: sampleFiles}}} className={{container: "rounded-xl", code: "font-mono"}} />);
  expect((view.container.querySelector(".rounded-xl") as HTMLElement).style.borderRadius).toBe("");
  expect((view.container.querySelector(".font-mono") as HTMLElement).style.fontFamily).toBe("");
  const editing = render(<CodeWorkspaceIDEView selected block={{id: "edit", type: "codeWorkspace", props: {files: sampleFiles}}} updateProps={() => {}} className={{container: "rounded-xl", code: "font-mono"}} />);
  const textarea = editing.getByRole("textbox", {name: "Code"}) as HTMLTextAreaElement;
  expect(textarea.classList.contains("font-mono")).toBe(true);
  expect(textarea.style.fontFamily).toBe("");
});

it("shows both +/- toggles on every line in edit mode, styling the active one on changed lines", () => {
  const code = ":root {\n  --accent: #f97316;\n  --radius: 8px;\n}";
  const view = render(<CodeWorkspaceIDEView selected block={{ id: "d", type: "codeWorkspace", props: { files: [{ path: "a.css", language: "css", code, addedLines: [2], removedLines: [3] }] } }} updateProps={() => {}} />);
  const marker = (line: number, kind: "added" | "deleted") => view.container.querySelector(`[data-jul-editor-code-line="${line}"] [data-jul-editor-code-marker="${kind}"]`) as HTMLElement;
  for (const l of [1, 2, 3, 4]) for (const kind of ["added", "deleted"] as const) expect(marker(l, kind).style.opacity).toBe("1");
  expect([1, 2, 3, 4].map((l) => [marker(l, "added").getAttribute("aria-pressed"), marker(l, "deleted").getAttribute("aria-pressed")])).toEqual([["false", "false"], ["true", "false"], ["false", "true"], ["false", "false"]]);
  expect(marker(2, "added").style.fontWeight).toBe("700");
  expect(marker(2, "deleted").style.fontWeight).toBe("400");
});

it("renders every code row with its change kind so the whole row, not just the gutter, is tinted", () => {
  const code = ":root {\n  --accent: #f97316;\n  --radius: 8px;\n}";
  const view = render(<CodeWorkspaceIDEView selected block={{ id: "d", type: "codeWorkspace", props: { files: [{ path: "a.css", language: "css", code, addedLines: [2], removedLines: [3] }] } }} updateProps={() => {}} />);
  const rows = [...view.container.querySelectorAll("[data-jul-editor-code-preview] [data-jul-editor-code-row]")];
  expect(rows.map((row) => row.getAttribute("data-change"))).toEqual([null, "added", "deleted", null]);
  // The tint rules target the preview rows (the gutter rule alone was the original bug).
  const css = view.container.querySelector("style")!.textContent!;
  expect(css).toContain('[data-jul-editor-code-preview] [data-change="added"] { background');
  expect(css).toContain('[data-jul-editor-code-preview] [data-change="deleted"] { background');
});

it('keeps Home at the start of a file beginning with a newline', () => {
  const view = workspace([{ path: 'a.ts', language: 'ts', code: '\ntext' }]);
  const code = view.getByRole('textbox', { name: 'Code' }) as HTMLTextAreaElement;
  code.setSelectionRange(0, 0);
  fireEvent.keyDown(code, { key: 'Home' });
  expect(code.selectionStart).toBe(0);
});

it('localizes the create error in Korean', () => {
  const view = render(<CodeWorkspaceIDEView locale="ko" selected block={{ id: 'w', type: 'codeWorkspace', props: { files: [] } }} updateProps={() => {}} />);
  fireEvent.click(view.getByRole('button', { name: '새 파일' }));
  fireEvent.keyDown(view.getByRole('textbox', { name: '새 파일 이름' }), { key: 'Enter' });
  expect(view.getByRole('alert').textContent).toContain('이름');
});

it.each([
  ['en', '', 'Enter a name.'],
  ['en', '../bad', 'Names cannot contain slashes or be . or ..'],
  ['en', '.', 'Names cannot contain slashes or be . or ..'],
  ['en', '..', 'Names cannot contain slashes or be . or ..'],
  ['en', 'src', 'That name is already in use.'],
  ['ko', '', '이름을 입력하세요.'],
  ['ko', '../bad', '슬래시, . 또는 .. 없이 올바른 이름을 입력하세요.'],
  ['ko', 'src', '이미 사용 중인 이름이에요.'],
] as const)('explains the %s create error for %s', (locale, name, message) => {
  const view = render(<CodeWorkspaceIDEView locale={locale} selected block={{ id: 'w', type: 'codeWorkspace', props: { files: [{ path: 'src/a.ts', language: 'ts', code: '' }] } }} updateProps={() => {}} />);
  fireEvent.click(view.getByRole('button', { name: locale === 'ko' ? '새 파일' : 'New file' }));
  const input = view.getByRole('textbox', { name: locale === 'ko' ? '새 파일 이름' : 'New file name' });
  fireEvent.change(input, { target: { value: name } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(view.getByRole('alert').textContent).toBe(message);
});

it('localizes rename and move errors and explains them like create errors', () => {
  const view = render(<CodeWorkspaceIDEView locale="ko" selected block={{ id: 'w', type: 'codeWorkspace', props: { files: [{ path: 'a.ts', language: 'ts', code: '' }, { path: 'b.ts', language: 'ts', code: '' }] } }} updateProps={() => {}} />);
  fireEvent.doubleClick(view.getByRole('button', { name: 'a.ts' }));
  const input = view.getByRole('textbox', { name: 'a.ts 이름 변경' });
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(view.getByRole('alert').textContent).toBe('이름을 입력하세요.');
  fireEvent.change(input, { target: { value: 'b.ts' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(view.getByRole('alert').textContent).toBe('이미 사용 중이거나 옮길 수 없는 경로예요.');
});

it("localizes IDE action labels in Korean", () => {
  const view = render(<CodeWorkspaceIDEView locale="ko" selected block={{ id: "w", type: "codeWorkspace", props: { files: sampleFiles } }} updateProps={() => {}} />);
  expect(view.getByRole("button", { name: "새 파일" })).toBeTruthy();
  expect(view.getByRole("button", { name: "src에 새 폴더" }).getAttribute("title")).toBe("src에 새 폴더");
  expect(view.getByRole("button", { name: "src에 새 파일" }).getAttribute("title")).toBe("src에 새 파일");
  const added = view.getByRole("textbox", { name: "추가된 줄 범위" });
  expect(view.getByRole("textbox", { name: "삭제된 줄 범위" })).toBeTruthy();
  fireEvent.change(added, { target: { value: "invalid" } });
  expect(view.getByRole("alert").textContent).toBe("올바른 줄 범위를 입력하세요.");
  fireEvent.click(view.getByRole("button", { name: "새 폴더" }));
  const folder = view.getByRole("textbox", { name: "새 폴더 이름" });
  fireEvent.keyDown(folder, { key: "Escape" });
  fireEvent.click(view.getByRole("button", { name: "새 파일" }));
  const file = view.getByRole("textbox", { name: "새 파일 이름" });
  fireEvent.keyDown(file, { key: "Escape" });
  expect(view.getByRole("checkbox", { name: "src/A.ts 고정" })).toBeTruthy();
  expect(view.getByRole("button", { name: "1번째 줄 추가로 표시" })).toBeTruthy();
  fireEvent.doubleClick(view.getByRole("button", { name: "src/A.ts" }));
  expect(view.getByRole("textbox", { name: "src/A.ts 이름 변경" })).toBeTruthy();
});
