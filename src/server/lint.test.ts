import { describe, expect, it } from "vitest";
import { originalText } from "./gbp";
import { lintReply } from "./lint";

const base = { reviewer: "Maria Rossi", recent: [] as string[] };

describe("lintReply", () => {
  it("passes a short, specific reply", () => {
    expect(lintReply({ ...base, reply: "Glad the new hinges fit. Come back when the cabinet doors are done." })).toEqual([]);
  });

  it("catches stock phrases whatever the case or punctuation", () => {
    expect(lintReply({ ...base, reply: "We're THRILLED to hear it!" })[0]).toMatch(/automated/);
  });

  it("catches the reviewer's first name, accented or not", () => {
    expect(lintReply({ ...base, reviewer: "José Núñez", reply: "Thanks Jose, see you soon." }).join()).toMatch(/name/);
  });

  it("ignores short name parts that are ordinary words", () => {
    expect(lintReply({ ...base, reviewer: "Al B", reply: "All good, see you next time." })).toEqual([]);
  });

  it("catches a near copy of a recent reply", () => {
    const recent = ["Thanks for coming in, the team enjoyed sorting out your order."];
    expect(lintReply({ ...base, recent, reply: "Thanks for coming in, the team enjoyed sorting your order out!" }).join()).toMatch(/already posted/);
  });

  it("refuses an empty reply and one over Google's limit", () => {
    expect(lintReply({ ...base, reply: "  " })).toEqual(["The reply is empty."]);
    expect(lintReply({ ...base, reply: "é".repeat(2100) }).join()).toMatch(/4096/);
  });
});

describe("originalText", () => {
  it("keeps the original when the translation comes first", () => {
    expect(originalText("(Translated by Google) Kind people. Thanks.\n\n(Original)\nGentili. Grazie")).toBe("Gentili. Grazie");
  });
  it("keeps the original when it comes first", () => {
    expect(originalText("(Original)\nGentili. Grazie\n\n(Translated by Google)\nKind people. Thanks.")).toBe("Gentili. Grazie");
  });
  it("leaves an untranslated review alone", () => {
    expect(originalText("  Great shop  ")).toBe("Great shop");
    expect(originalText(null)).toBe("");
  });
});
