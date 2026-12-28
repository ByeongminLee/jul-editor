import { newId } from "../../model/id.js";
import type { Block } from "../../model/types.js";
import { sanitizeUrl } from "../../model/url.js";
import { isElementNode, isTextNode } from "./context.js";
import type { Ctx } from "./context.js";

export function soleImageChild(p: Element): Element | null {
  let found: Element | null = null;
  for (const n of Array.from(p.childNodes)) {
    if (isTextNode(n)) {
      if ((n.textContent ?? "").trim() !== "") return null;
      continue;
    }
    if (!isElementNode(n)) continue; // comment
    if (n.tagName === "IMG") {
      if (found) return null;
      found = n;
      continue;
    }
    return null;
  }
  return found;
}

export function imageBlockFromEl(img: Element, ctx: Ctx): Block {
  const alt = img.getAttribute("alt") ?? "";
  const rawSrc = img.getAttribute("src") ?? "";
  if (/^data:/i.test(rawSrc.trim())) {
    const id = newId();
    ctx.pendingUploads.push({ blockId: id, dataUrl: rawSrc });
    return { id, type: "image", props: { src: "", alt } };
  }
  const safe = sanitizeUrl(rawSrc, "image") ?? "";
  return { id: newId(), type: "image", props: { src: safe, alt } };
}

function languageFromClass(cls: string): string {
  const m = /(?:^|\s)language-([\w-]+)/.exec(cls);
  return m ? m[1]! : "";
}

export function codeBlockFromPre(pre: Element, ctx: Ctx): Block {
  void ctx;
  const codeEl = pre.querySelector("code") ?? pre;
  const lang = languageFromClass(codeEl.getAttribute("class") ?? "") || languageFromClass(pre.getAttribute("class") ?? "");
  const text = codeEl.textContent ?? "";
  return { id: newId(), type: "codeBlock", props: { language: lang }, content: [{ type: "text", text }] };
}
