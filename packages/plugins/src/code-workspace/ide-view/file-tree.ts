import type { CodeWorkspaceFile } from "../block.js";

export interface Folder {
  path: string;
  folders: Map<string, Folder>;
  files: CodeWorkspaceFile[];
}

export function fileTree(files: CodeWorkspaceFile[], folders: string[]): Folder {
  const root: Folder = { path: "", folders: new Map(), files: [] };
  function folderAt(path: string): Folder {
    let current = root;
    for (const part of path.split("/").filter(Boolean)) {
      const nextPath = current.path ? `${current.path}/${part}` : part;
      let next = current.folders.get(part);
      if (!next) current.folders.set(part, (next = { path: nextPath, folders: new Map(), files: [] }));
      current = next;
    }
    return current;
  }
  for (const path of folders) folderAt(path);
  for (const file of files) folderAt(file.path.split("/").slice(0, -1).join("/")).files.push(file);
  return root;
}

export function folderEntries(folder: Folder, ranks: ReadonlyMap<string, number>): (Folder | CodeWorkspaceFile)[] {
  const entries = [...folder.folders.values(), ...folder.files];
  if (!ranks.size) return entries;
  return entries.sort((a, b) => (ranks.get(a.path) ?? Infinity) - (ranks.get(b.path) ?? Infinity));
}
