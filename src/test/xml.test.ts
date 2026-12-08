import { describe, expect, it } from "vitest";
import { parseXml } from "../data/xml";
const document = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>Rock &amp; Roll</work-title></work>
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
    <score-part id="P2"><part-name>Bass</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><alter>1</alter><octave>4</octave></pitch><duration>2</duration></note>
      <note><rest/><duration>2</duration></note>
    </measure>
  </part>
</score-partwise>`;
describe("the XML reader", () => {
  it("reads a document with a DOCTYPE and expands the predefined entities", () => {
    const root = parseXml(document).documentElement;
    expect(root.tagName).toBe("score-partwise");
    expect(root.getAttribute("version")).toBe("4.0");
    expect(root.querySelector("work-title")?.textContent).toBe("Rock & Roll");
  });
  it("matches the four selector shapes the reader uses, including the direct child", () => {
    const root = parseXml(document).documentElement;
    expect(root.querySelector("work-title")?.textContent).toBe("Rock & Roll");
    expect(root.querySelector("work > work-title")?.textContent).toBe("Rock & Roll");
    expect(root.querySelectorAll("part-list part-name").map((element) => element.textContent)).toEqual(["Piano", "Bass"]);
    expect(root.querySelector("time > beats")?.textContent).toBe("4");
    expect(root.querySelectorAll("beat-type, work-title").map((element) => element.textContent)).toEqual(["Rock & Roll", "4"]);
    expect(root.querySelectorAll("work-title, beat-type").map((element) => element.textContent)).toEqual(["Rock & Roll", "4"]);
    expect(root.querySelector("work > part")).toBeNull();
  });
  it("reads text from the whole subtree, which is what the DOM's own textContent does", () => {
    const attributes = parseXml(document).documentElement.querySelector("attributes")!;
    expect(attributes.textContent).toBe("244");
    expect(attributes.querySelector("divisions")?.textContent).toBe("2");
  });
  it("reads attributes only on the element that carries them", () => {
    const root = parseXml(document).documentElement;
    expect(root.querySelector("score-part")?.getAttribute("id")).toBe("P1");
    expect(root.querySelector("score-part")?.getAttribute("nope")).toBeNull();
  });
  it("keeps self-closing and empty elements distinct from missing ones", () => {
    const rest = parseXml(document).documentElement.querySelector("rest")!;
    expect(rest.tagName).toBe("rest");
    expect(rest.children).toEqual([]);
    expect(rest.textContent).toBe("");
  });
  it("strips a namespace prefix from a tag, because MusicXML files in the wild use one", () => {
    const prefixed = parseXml('<x:score-partwise xmlns:x="urn:test"><x:work><work-title>T</work-title></x:work></x:score-partwise>').documentElement;
    expect(prefixed.tagName).toBe("score-partwise");
    expect(prefixed.querySelector("work-title")?.textContent).toBe("T");
  });
  it("refuses a malformed document with the parser's own position rather than a tree with holes", () => {
    expect(() => parseXml("<score-partwise><unclosed>")).toThrow(/unclosed tag/);
    expect(() => parseXml("")).toThrow(/root element/);
    expect(() => parseXml("not markup at all")).toThrow();
  });
  it("reads CDATA as text and ignores comments and processing instructions", () => {
    const doc = parseXml('<a><!-- a comment --><?target body?><b><![CDATA[1 < 2]]></b></a>').documentElement;
    expect(doc.querySelector("b")?.textContent).toBe("1 < 2");
    expect(doc.children.map((child) => child.tagName)).toEqual(["b"]);
  });
  it("answers a selector the way jsdom's DOM does, so a criterion and the server agree", () => {
    const selectors = ["work-title", "work > work-title", "part-list part-name", "time > beats", "beat-type, work-title", "note rest", "part > measure > attributes > divisions"];
    for (const selector of selectors) {
      const jsdom = new DOMParser().parseFromString(document, "text/xml");
      const mine = parseXml(document).documentElement;
      const theirs = Array.from(jsdom.querySelectorAll(selector)).map((element) => element.textContent);
      const ours = mine.querySelectorAll(selector).map((element) => element.textContent);
      expect(ours, selector).toEqual(theirs);
      expect(mine.querySelector(selector)?.textContent ?? null, selector).toBe(jsdom.querySelector(selector)?.textContent ?? null);
    }
  });
  it("returns an element itself out of a query and does not walk into its own parent", () => {
    const root = parseXml(document).documentElement;
    const part = root.querySelector("part")!;
    expect(part.querySelector("measure")?.getAttribute("number")).toBe("1");
    expect(part.querySelector("score-part")).toBeNull();
  });
});
