import { describe, expect, it } from "vitest";
import { EMPTY_JOURNAL, type JournalData, type JournalEntry, addEntry, commandText } from "../journal.js";
import { noteRemark, pickRemark, remarkLine } from "../remarks.js";

const at = (day: number, h: number, m = 0) => new Date(2026, 8, day, h, m);
const task = (j: JournalData, d: Date, issue: "reussie" | "echouee" = "reussie", texte = "analyse ce projet", projet = "/p") =>
  addEntry(j, { type: "tache", texte, issue, projet }, d);
const ctx = (now: Date, over: object = {}) => ({ now, projet: "/p", command: "analyse ce projet", success: true, tachesReussies: 5, ...over });

describe("remark rules", () => {
  it("serie: third day in a row on the same project", () => {
    let j = task(EMPTY_JOURNAL, at(25, 10));
    j = task(j, at(26, 10));
    j = task(j, at(27, 10));
    expect(pickRemark(j, ctx(at(27, 10)), "froid").remark).toEqual({ type: "serie", line: remarkLine("serie", "froid", 3) });
  });

  it("echecs: the same request failed 3 times today", () => {
    let j = EMPTY_JOURNAL;
    for (const h of [9, 10, 11]) j = task(j, at(27, h), "echouee", "Lance les tests.");
    expect(pickRemark(j, ctx(at(27, 11), { command: "lance les tests", success: false }), "froid").remark?.type).toBe("echecs");
  });

  it("nuit: a task between midnight and 5 am", () => {
    const j = task(EMPTY_JOURNAL, at(27, 2, 10));
    const r = pickRemark(j, ctx(at(27, 2, 10)), "froid").remark;
    expect(r).toEqual({ type: "nuit", line: remarkLine("nuit", "froid", 2) });
    expect(r!.line.fr).toContain("2 h du matin");
  });

  it("retour: first task after 2 days or more without one", () => {
    let j = task(EMPTY_JOURNAL, at(22, 10));
    j = task(j, at(25, 10));
    expect(pickRemark(j, ctx(at(25, 10)), "froid").remark).toEqual({ type: "retour", line: remarkLine("retour", "froid", 3) });
  });

  it("cap: 10th, 100th, 1000th successful task", () => {
    const j = task(EMPTY_JOURNAL, at(27, 10));
    expect(pickRemark(j, ctx(at(27, 10), { tachesReussies: 100 }), "froid").remark?.type).toBe("cap");
    expect(pickRemark(j, ctx(at(27, 10), { tachesReussies: 101 }), "froid").remark).toBeNull();
  });

  it("session: tasks for more than 2 hours without a 30-minute pause", () => {
    let j = EMPTY_JOURNAL;
    for (let m = 0; m <= 130; m += 20) j = task(j, new Date(2026, 8, 27, 9, m), "reussie", `t${m}`);
    expect(pickRemark(j, ctx(new Date(2026, 8, 27, 11, 10), { command: "t130" }), "froid").remark?.type).toBe("session");
  });

  it("measures pauses between task start and finish, not the time spent on each task", () => {
    const timedTask = (debut: string, date: string): JournalEntry => ({
      type: "tache", texte: "travail", issue: "reussie", debut, date,
    });
    const j = { ...EMPTY_JOURNAL, entries: [
      timedTask("2026-09-27T08:00:00.000Z", "2026-09-27T09:00:00.000Z"),
      timedTask("2026-09-27T09:05:00.000Z", "2026-09-27T09:50:00.000Z"),
      timedTask("2026-09-27T09:55:00.000Z", "2026-09-27T10:10:00.000Z"),
      timedTask("2026-09-27T10:20:00.000Z", "2026-09-27T10:40:00.000Z"),
    ] };
    expect(pickRemark(j, ctx(new Date("2026-09-27T10:40:00.000Z")), "froid").remark?.type).toBe("session");

    const longBreak = { ...j, entries: [
      timedTask("2026-09-27T08:00:00.000Z", "2026-09-27T09:00:00.000Z"),
      timedTask("2026-09-27T09:35:00.000Z", "2026-09-27T10:35:00.000Z"),
      timedTask("2026-09-27T10:40:00.000Z", "2026-09-27T11:10:00.000Z"),
    ] };
    expect(pickRemark(longBreak, ctx(new Date("2026-09-27T11:10:00.000Z")), "froid").remark).toBeNull();
  });
});

describe("remark limits", () => {
  const night = () => task(EMPTY_JOURNAL, at(27, 2));
  it("at most one per hour", () => {
    const j = noteRemark(night(), "cap", at(27, 1, 30));
    expect(pickRemark(j, ctx(at(27, 2)), "froid").remark).toBeNull();
    expect(pickRemark(j, ctx(at(27, 2, 31)), "froid").remark?.type).toBe("nuit");
  });
  it("never the same type twice a day, and at most 4 a day", () => {
    let j = noteRemark(night(), "nuit", at(27, 0, 10));
    expect(pickRemark(j, ctx(at(27, 2)), "froid").remark).toBeNull();
    j = { ...night(), remarques: { derniere: at(26, 20).toISOString(), jour: "2026-09-27", types: ["serie", "echecs", "retour", "cap"] } };
    expect(pickRemark(j, ctx(at(27, 2)), "froid").remark).toBeNull();
  });
  it("a new day resets the list", () => {
    const j = noteRemark(night(), "nuit", at(26, 1));
    expect(pickRemark(j, ctx(at(27, 2)), "froid").remark?.type).toBe("nuit");
  });
});

describe("variants", () => {
  it("one Japanese + French line per stage", () => {
    for (const t of ["serie", "echecs", "nuit", "retour", "cap", "session"] as const) {
      const lines = (["froid", "attentif", "raphael"] as const).map((s) => remarkLine(t, s, 3));
      expect(new Set(lines.map((l) => l.fr)).size).toBe(3);
      for (const l of lines) expect(l.jp).toMatch(/^[告解]。/);
    }
  });
});

describe("clock", () => {
  it("a last remark dated in the future (wrong clock once) does not silence the Sage forever", () => {
    const j = { ...task(EMPTY_JOURNAL, at(27, 2)), remarques: { derniere: new Date(2099, 0, 1).toISOString(), jour: "2099-01-01", types: [] } };
    expect(pickRemark(j, ctx(at(27, 2)), "froid").remark?.type).toBe("nuit");
  });
});


describe("failure command keys", () => {
  it.each(["analyse " + "ce long projet ".repeat(12)])("counts the stored safe form of %s", (command) => {
    let j = structuredClone(EMPTY_JOURNAL);
    for (const h of [9, 10, 11]) j = task(j, at(27, h), "echouee", commandText(command));
    const r = pickRemark(j, ctx(at(27, 11), { command, success: false }), "froid").remark;
    expect(r?.type).toBe("echecs");
    expect(JSON.stringify([j, r])).not.toContain("hunter2");
  });
});


describe("deferred remarks", () => {
  it.each(["froid", "attentif", "raphael"] as const)("says the actual failure count in %s", (stage) => {
    let j = structuredClone(EMPTY_JOURNAL);
    for (const h of [8, 9, 10, 11, 12]) j = task(j, at(27, h), "echouee");
    const r = pickRemark(j, ctx(at(27, 12), { success: false }), stage).remark;
    expect(r?.line.fr).toContain("5");
    expect(r?.line.jp).toContain("5");
  });

  it("keeps an hourly-blocked failure remark until another task, then consumes it once", () => {
    let j = noteRemark(structuredClone(EMPTY_JOURNAL), "cap", at(27, 10, 30));
    for (const h of [9, 10, 11]) j = task(j, at(27, h), "echouee");
    const deferred = pickRemark(j, ctx(at(27, 11), { success: false }), "froid");
    expect(deferred.remark).toBeNull();
    j = deferred.journal;
    j = JSON.parse(JSON.stringify(j)); // a restart must not lose the pending remark
    const r = pickRemark(j, ctx(at(27, 12), { command: "autre demande" }), "froid").remark;
    expect(r?.type).toBe("echecs");
    j = noteRemark(j, "echecs", at(27, 12));
    expect(pickRemark(j, ctx(at(28, 12), { command: "autre demande" }), "froid").remark).toBeNull();
  });

  it("keeps a milestone blocked by the daily quota until tomorrow", () => {
    let j: JournalData = { ...structuredClone(EMPTY_JOURNAL), remarques: {
      derniere: at(27, 9).toISOString(), jour: "2026-09-27", types: ["serie", "echecs", "nuit", "retour"],
    } };
    const deferred = pickRemark(j, ctx(at(27, 12), { tachesReussies: 100 }), "froid");
    expect(deferred.remark).toBeNull();
    j = deferred.journal;
    const r = pickRemark(j, ctx(at(28, 12), { tachesReussies: 101 }), "froid").remark;
    expect(r?.line.fr).toContain("100");
    j = noteRemark(j, "cap", at(28, 12));
    expect(pickRemark(j, ctx(at(29, 12)), "froid").remark).toBeNull();
  });
});


it("defers a new milestone when that remark type was already used today", () => {
  let j = noteRemark(structuredClone(EMPTY_JOURNAL), "cap", at(27, 9));
  const deferred = pickRemark(j, ctx(at(27, 12), { tachesReussies: 100 }), "froid");
  expect(deferred.remark).toBeNull();
  j = deferred.journal;
  expect(pickRemark(j, ctx(at(28, 12), { tachesReussies: 101 }), "froid").remark?.line.fr).toContain("100");
});

describe("round 1 regressions", () => {
  it("does not replay a night remark blocked at 3 am at 3 pm", () => {
    let j = noteRemark(task(EMPTY_JOURNAL, at(27, 3)), "cap", at(27, 2, 30));
    const deferred = pickRemark(j, ctx(at(27, 3)), "froid");
    expect(deferred.remark).toBeNull();
    j = deferred.journal;
    expect(j.remarques.pending).toEqual([]);
    expect(pickRemark(j, ctx(at(27, 15)), "froid").remark).toBeNull();
  });

  it("drops a failure remark pending for more than 24 hours", () => {
    let j = noteRemark(EMPTY_JOURNAL, "cap", at(27, 10, 30));
    for (const h of [9, 10, 11]) j = task(j, at(27, h), "echouee");
    const deferred = pickRemark(j, ctx(at(27, 11), { success: false }), "froid");
    expect(deferred.remark).toBeNull();
    j = deferred.journal;
    const expired = pickRemark(j, ctx(at(28, 11, 1)), "froid");
    expect(expired.remark).toBeNull();
    expect(expired.journal.remarques.pending).toEqual([]);
  });

  it("never counts different masked commands as repeated failures", () => {
    let j = structuredClone(EMPTY_JOURNAL);
    for (const command of ["mot de passe alpha2", "mot de passe beta2", "mot de passe gamma2"]) {
      j = task(j, at(27, 11), "echouee", commandText(command));
    }
    expect(pickRemark(j, ctx(at(27, 11), { command: "mot de passe gamma2", success: false }), "froid").remark).toBeNull();
  });

  it("does not mutate the supplied journal when deferring a milestone", () => {
    const j = noteRemark(EMPTY_JOURNAL, "nuit", at(27, 10, 30));
    const before = structuredClone(j);
    const result = pickRemark(j, ctx(at(27, 11), { tachesReussies: 100 }), "froid");
    expect(result.journal.remarques.pending).toEqual([{ type: "cap", n: 100, date: at(27, 11).toISOString() }]);
    expect(j).toEqual(before);
  });
});
