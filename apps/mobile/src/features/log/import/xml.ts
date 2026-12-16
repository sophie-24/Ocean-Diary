/**
 * A small, dependency-free XML reader, enough for dive-log exports (UDDF, Subsurface).
 * It builds a plain tree; it does not validate, resolve DTDs or keep namespaces
 * (a `ns:tag` prefix is dropped and names are lower-cased).
 */

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e] ?? m;
  });
}

const localName = (n: string) => {
  const i = n.indexOf(":");
  return (i >= 0 ? n.slice(i + 1) : n).toLowerCase();
};

const ATTR_RE = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  let i = 0;
  const n = src.length;
  if (src.charCodeAt(0) === 0xfeff) i = 1; // BOM
  while (i < n) {
    const lt = src.indexOf("<", i);
    const top = stack[stack.length - 1];
    if (lt < 0) {
      top.text += decodeEntities(src.slice(i));
      break;
    }
    if (lt > i) top.text += decodeEntities(src.slice(i, lt));
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      top.text += src.slice(lt + 9, end < 0 ? n : end);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      i = end < 0 ? n : end + 2;
    } else if (src.startsWith("<!", lt)) {
      // DOCTYPE (possibly with an internal subset in [...])
      let j = lt + 2;
      let depth = 0;
      while (j < n) {
        const c = src[j];
        if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
        j++;
      }
      i = j + 1;
    } else if (src[lt + 1] === "/") {
      const end = src.indexOf(">", lt);
      const name = localName(src.slice(lt + 2, end < 0 ? n : end).trim());
      // Pop to the matching open tag; tolerate stray closing tags.
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      i = end < 0 ? n : end + 1;
    } else {
      // Find the end of the tag, skipping '>' inside quoted attribute values.
      let j = lt + 1;
      let q: string | null = null;
      while (j < n) {
        const c = src[j];
        if (q) {
          if (c === q) q = null;
        } else if (c === '"' || c === "'") q = c;
        else if (c === ">") break;
        j++;
      }
      let body = src.slice(lt + 1, j);
      const selfClose = body.endsWith("/");
      if (selfClose) body = body.slice(0, -1);
      const sp = body.search(/\s/);
      const rawName = sp < 0 ? body : body.slice(0, sp);
      const node: XmlNode = { name: localName(rawName), attrs: {}, children: [], text: "" };
      if (sp >= 0) {
        const rest = body.slice(sp);
        ATTR_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = ATTR_RE.exec(rest))) node.attrs[localName(m[1])] = decodeEntities(m[3] ?? m[4] ?? "");
      }
      top.children.push(node);
      if (!selfClose) stack.push(node);
      i = j + 1;
    }
  }
  return root;
}

/** First direct child with this name. */
export const child = (node: XmlNode | undefined, name: string) => node?.children.find((c) => c.name === name);
/** All direct children with this name. */
export const kids = (node: XmlNode | undefined, name: string) => node?.children.filter((c) => c.name === name) ?? [];
/** Follow a path of direct children: path(dive, "informationafterdive", "greatestdepth"). */
export const path = (node: XmlNode | undefined, ...names: string[]) => names.reduce<XmlNode | undefined>((n, nm) => child(n, nm), node);
/** Every descendant with this name, depth first. */
export function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (c.name === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}
/** Trimmed text of a node (own text plus nested text, for <notes><para>…</para></notes>). */
export function textOf(node: XmlNode | undefined): string {
  if (!node) return "";
  const parts = [node.text, ...node.children.map(textOf)].map((s) => s.trim()).filter(Boolean);
  return parts.join("\n").trim();
}
export function numOf(node: XmlNode | undefined): number | undefined {
  const t = textOf(node);
  if (!t) return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
}
