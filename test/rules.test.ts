import { describe, expect, it } from "vitest";
import { clampRev, mayWriteToCircle, sealFor, submissionId, wins, type Rec } from "../shared/protocol.ts";

const sub = (author: string): Rec => ({
  id: submissionId("c1", author), kind: "sub", parent: "c1", rev: 5,
  data: { author, name: author, at: 1, seconds: 60, sheets: [{ secret: true }] },
});

describe("merging", () => {
  it("keeps the newest write and ignores replays", () => {
    expect(wins(5, undefined)).toBe(true);
    expect(wins(6, 5)).toBe(true);
    expect(wins(5, 5)).toBe(false);
    expect(wins(4, 5)).toBe(false);
  });
  it("stops a fast clock from winning forever", () => expect(clampRev(9e15, 1000)).toBe(61_000));
});

describe("sealed solutions", () => {
  it("hides the work but shows who finished", () => {
    const r = sealFor(sub("ana"), "ben", () => false);
    expect(r.data).toEqual({ author: "ana", name: "ana", at: 1, sealed: true });
    expect(JSON.stringify(r)).not.toContain("secret");
  });
  it("opens for the author and for anyone who has handed in", () => {
    expect(sealFor(sub("ana"), "ana", () => false).data.sheets).toBeTruthy();
    expect(sealFor(sub("ana"), "ben", (c) => c === "c1").data.sheets).toBeTruthy();
  });
});

describe("circle writes", () => {
  const ben = { id: "ben", isOwner: false };
  const no = () => false, yes = () => true;
  it("accepts one hand-in per person, and never a change to it", () => {
    expect(mayWriteToCircle(sub("ben"), undefined, ben, no)).toBe(true);
    expect(mayWriteToCircle(sub("ben"), sub("ben"), ben, yes)).toBe(false);
    expect(mayWriteToCircle({ ...sub("ben"), del: 1 }, sub("ben"), ben, yes)).toBe(false);
  });
  it("refuses writing as someone else, or under a made-up id", () => {
    expect(mayWriteToCircle(sub("ana"), undefined, ben, no)).toBe(false);
    expect(mayWriteToCircle({ ...sub("ben"), id: "other" }, undefined, ben, no)).toBe(false);
  });
  it("keeps comments closed until you hand in", () => {
    const c: Rec = { id: "x", kind: "comment", parent: "c1", rev: 1, data: { author: "ben", text: "hi" } };
    expect(mayWriteToCircle(c, undefined, ben, no)).toBe(false);
    expect(mayWriteToCircle(c, undefined, ben, yes)).toBe(true);
  });
  it("lets only the author or circle owner delete a challenge", () => {
    const c: Rec = { id: "c1", kind: "challenge", parent: "", rev: 1, data: { author: "ana" } };
    const gone: Rec = { ...c, del: 1, data: {} };
    expect(mayWriteToCircle(gone, c, ben, no)).toBe(false);
    expect(mayWriteToCircle(gone, c, { id: "ben", isOwner: true }, no)).toBe(true);
  });
});
