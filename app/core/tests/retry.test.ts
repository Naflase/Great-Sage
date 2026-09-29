import { describe, expect, it } from "vitest";
import { outcomeLine } from "../lines.js";
import { PREPARED_PHRASES } from "../phrases.js";
import { MAX_ATTEMPTS, isNetworkFailure, networkRetryPrompt, retryLine, retryPrompt, retryReason } from "../retry.js";

const SUMMARY = { status: "failure" as const, jp: "告。失敗しました。", fr: "Le build casse encore.", chips: [] };
const info = { attempt: 1, refused: false, improvement: false, sessionId: "s1" };

describe("retryReason", () => {
  it("retries a failure Claude reports, and retryable SDK failures", () => {
    expect(retryReason({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 }, info)).toBe("Le build casse encore.");
    expect(retryReason({ type: "failed", reason: "Nombre maximal d'étapes atteint.", retryable: true }, info)).toBe("Nombre maximal d'étapes atteint.");
  });

  it("never retries a success, a stop, a non-retryable failure, a refusal, an improvement or a session without id", () => {
    const failed = { type: "failed" as const, reason: "x", retryable: true };
    expect(retryReason({ type: "done", mode: "analyse", summary: { ...SUMMARY, status: "success" }, estimatedCostUsd: 0 }, info)).toBeNull();
    expect(retryReason({ type: "stopped" }, info)).toBeNull();
    expect(retryReason({ type: "failed", reason: "Erreur : réseau", retryable: false }, info)).toBeNull();
    expect(retryReason({ type: "failed", reason: "Erreur : réseau" }, info)).toBeNull();
    expect(retryReason(failed, { ...info, refused: true })).toBeNull();
    expect(retryReason(failed, { ...info, improvement: true })).toBeNull();
    expect(retryReason(failed, { ...info, sessionId: null })).toBeNull();
  });

  it("stops after 3 attempts in total", () => {
    const failed = { type: "failed" as const, reason: "x", retryable: true };
    expect(MAX_ATTEMPTS).toBe(3);
    expect(retryReason(failed, { ...info, attempt: 2 })).toBe("x");
    expect(retryReason(failed, { ...info, attempt: 3 })).toBeNull();
  });
});

describe("retry texts", () => {
  it("asks Claude to find the cause and fix it, with the attempt number", () => {
    expect(retryPrompt("Le build casse encore.", 2)).toBe(
      "La tentative précédente a échoué : Le build casse encore. Trouve la cause de cet échec et corrige-la pour réussir la tâche ; si cette approche ne peut pas aboutir, essaie-en une autre. Tentative 2/3.");
  });

  it("says the failure and the new attempt; the Japanese phrase is prepared", () => {
    expect(retryLine(2)).toEqual({ jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (2/3)" });
    expect(PREPARED_PHRASES).toContain("失敗。再度実行します。");
  });

  it("the report tells on which attempt it succeeded, or after how many it failed", () => {
    const ok = { type: "done" as const, mode: "execution" as const, summary: { ...SUMMARY, status: "success" as const, fr: "Build réparé." }, estimatedCostUsd: 0 };
    expect(outcomeLine(ok, 3, 1).fr).toBe("Build réparé.");
    expect(outcomeLine(ok, 3, 2).fr).toBe("Réussi à la 2ᵉ tentative. Build réparé.");
    expect(outcomeLine({ type: "done", mode: "execution", summary: SUMMARY, estimatedCostUsd: 0 }, 0, 3).fr)
      .toBe("Le build casse encore. (après 3 tentatives)");
    expect(outcomeLine({ type: "failed", reason: "Erreur : réseau", retryable: false }, 0, 2).fr).toBe("Erreur : réseau (après 2 tentatives)");
  });
});

describe("retry with skill bonuses", () => {
  const failed = { type: "failed" as const, reason: "x", retryable: true };

  it("a task may get more attempts", () => {
    expect(retryReason(failed, { ...info, attempt: 3, max: 4 })).toBe("x");
    expect(retryReason(failed, { ...info, attempt: 4, max: 4 })).toBeNull();
  });

  it("a network cut is retried only while a skill allows it", () => {
    const cut = { type: "failed" as const, reason: "Erreur : fetch failed", retryable: false };
    expect(retryReason(cut, info)).toBeNull();
    expect(retryReason(cut, { ...info, network: { allowed: 1, used: 0 } })).toBe("Erreur : fetch failed");
    expect(retryReason(cut, { ...info, network: { allowed: 1, used: 1 } })).toBeNull();
    expect(retryReason({ ...cut, reason: "Erreur : quota dépassé" }, { ...info, network: { allowed: 2, used: 0 } })).toBeNull();
  });

  it("recognises network failures", () => {
    for (const r of ["Erreur : réseau", "Erreur : fetch failed", "connect ECONNREFUSED 127.0.0.1:443", "getaddrinfo ENOTFOUND api.anthropic.com", "socket hang up"]) {
      expect(isNetworkFailure(r), r).toBe(true);
    }
    expect(isNetworkFailure("Erreur : type incorrect")).toBe(false);
  });

  it("defaults retryPrompt and retryLine to three attempts when max is omitted", () => {
    expect(retryPrompt("Le build casse.", 3)).toContain("Tentative 3/3.");
    expect(retryLine(3)).toEqual({ jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (3/3)" });
  });

  it("says the real number of attempts", () => {
    expect(retryLine(2, 4)).toEqual({ jp: "失敗。再度実行します。", fr: "Échec — nouvelle tentative (2/4)" });
    expect(retryPrompt("Le build casse.", 3, 4)).toContain("Tentative 3/4.");
  });

  it("after a network cut, only asks to take the task up again (no cause to fix)", () => {
    expect(networkRetryPrompt(2, 3)).toBe("La connexion a été coupée pendant la tentative précédente. Reprends la tâche là où elle s'était arrêtée, "
      + "sans refaire ce qui est déjà fait. Tentative 2/3.");
    expect(networkRetryPrompt(2, 3)).not.toContain("Trouve la cause");
  });
});
