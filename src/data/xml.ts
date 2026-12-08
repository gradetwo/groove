import { SaxesParser } from "saxes";
export interface XmlElement {
  readonly tagName: string;
  readonly textContent: string;
  readonly children: readonly XmlElement[];
  getAttribute(name: string): string | null;
  querySelector(selector: string): XmlElement | null;
  querySelectorAll(selector: string): XmlElement[];
}
export interface XmlDocument { readonly documentElement: XmlElement; }
const PARENT = Symbol("xmlParent");
interface MutableElement extends XmlElement {
  readonly [PARENT]: MutableElement | null;
  attributes: Record<string, string>;
  kids: MutableElement[];
  text: string;
}
function localName(tag: string): string {
  const colon = tag.indexOf(":");
  return colon === -1 ? tag : tag.slice(colon + 1);
}
function attributesOf(tag: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tag)) {
    out[localName(key)] = String(value);
  }
  return out;
}
function textOf(element: MutableElement): string {
  let text = element.text;
  for (const child of element.kids) text += textOf(child);
  return text;
}
interface SelectorStep { combinator: string; name: string; }
function stepsOf(selector: string): SelectorStep[] {
  const steps: SelectorStep[] = [];
  let combinator = "";
  for (const token of selector.trim().split(/\s+/)) {
    if (token === ">") {
      combinator = ">";
      continue;
    }
    if (token.length === 0) continue;
    steps.push({ combinator: steps.length === 0 ? "" : combinator || " ", name: token });
    combinator = "";
  }
  return steps;
}
function segmentMatches(element: MutableElement, name: string): boolean {
  return name === "*" || element.tagName === name;
}
function parentOf(element: MutableElement): MutableElement | null {
  return element[PARENT];
}
function descendants(element: MutableElement): MutableElement[] {
  const out: MutableElement[] = [];
  const walk = (node: MutableElement) => {
    for (const child of node.kids) {
      out.push(child);
      walk(child);
    }
  };
  walk(element);
  return out;
}
function queryAll(root: MutableElement, selector: string): MutableElement[] {
  const groups = selector .split(",")
    .map((group) => stepsOf(group))
    .filter((steps) => steps.length > 0);
  if (groups.length === 0) return [];
  const found: MutableElement[] = [];
  for (const candidate of descendants(root)) {
    for (const steps of groups) {
      const last = steps[steps.length - 1]!;
      if (!segmentMatches(candidate, last.name)) continue;
      let current: MutableElement | null = parentOf(candidate);
      let matched = true;
      for (let index = steps.length - 2; index >= 0; index -= 1) {
        const step = steps[index]!;
        if (steps[index + 1]!.combinator === ">") {
          if (!current || !segmentMatches(current, step.name)) {
            matched = false;
            break;
          }
          current = parentOf(current);
          continue;
        }
        let ancestor: MutableElement | null = current;
        while (ancestor && !segmentMatches(ancestor, step.name)) ancestor = parentOf(ancestor);
        if (!ancestor) {
          matched = false;
          break;
        }
        current = parentOf(ancestor);
      }
      if (matched) {
        found.push(candidate);
        break;
      }
    }
  }
  return found;
}
export function parseXml(text: string): XmlDocument {
  const parser = new SaxesParser();
  const stack: MutableElement[] = [];
  let root: MutableElement | null = null;
  parser.on("error", (error) => {
    throw new Error(error.message);
  });
  parser.on("opentag", (tag) => {
    const element: MutableElement = {
      [PARENT]: stack.length > 0 ? stack[stack.length - 1]! : null,
      tagName: localName(tag.name),
      attributes: attributesOf(tag.attributes as Record<string, unknown>),
      kids: [],
      text: "",
      get textContent(): string {
        return textOf(element);
      },
      get children(): readonly XmlElement[] {
        return element.kids;
      },
      getAttribute(name: string): string | null {
        return Object.prototype.hasOwnProperty.call(element.attributes, name) ? element.attributes[name]! : null;
      },
      querySelector(selector: string): XmlElement | null {
        return queryAll(element, selector)[0] ?? null;
      },
      querySelectorAll(selector: string): XmlElement[] {
        return queryAll(element, selector);
      },
    };
    if (stack.length > 0) stack[stack.length - 1]!.kids.push(element);
    else if (root === null) root = element;
    stack.push(element);
  });
  parser.on("text", (value) => {
    if (stack.length > 0) stack[stack.length - 1]!.text += value;
  });
  parser.on("cdata", (value) => {
    if (stack.length > 0) stack[stack.length - 1]!.text += value;
  });
  parser.on("closetag", () => {
    stack.pop();
  });
  parser.write(text).close();
  if (!root) throw new Error("the document has no root element");
  return { documentElement: root };
}
