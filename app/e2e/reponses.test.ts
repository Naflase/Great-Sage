import { join } from "node:path";
import { describe, expect } from "vitest";
import { fakeEnv, it } from "./resources.js";

const WORDS = "The game ID I used is from memory, so if a different page shows up it is wrong. ";
const JP = "告。Slay the Spire 2のワークショップを開くようSteamに指示しました。ゲームIDは記憶に基づくもので、画面はまだ確認していません。";
const text = (n: number) => WORDS.repeat(Math.ceil(n / WORDS.length)).slice(0, n);
const answer = (n: number, status = "success") => ({ phase: "annonce", mode: "execution", command: "x", subtitle: { jp: JP, fr: text(n) },
  outcome: { type: "done", mode: "execution", estimatedCostUsd: 0, summary: { status, jp: JP, fr: text(n), chips: ["Steam", "Workshop", "Not checked on screen", "A very long label that does not fit"] } } });
const tools = Array.from({ length: 12 }, (_, i) => ({ detail: `Read src/very/long/path/file${i}.ts`, denied: false }));
const VIEWS: [string, object][] = [...[10, 130, 420, 421, 1200, 2400].map((n): [string, object] => [`answer of ${n}`, answer(n)]), ["failure", answer(420, "failure")],
  ["local answer", { phase: "annonce", mode: null, command: "", outcome: null, subtitle: { jp: "解。九時半です。", fr: "It is 9:30." } }],
  ["work", { phase: "travail", mode: "execution", command: "x", outcome: null, tools, subtitle: { jp: "", fr: text(200) } }],
  ["question", { phase: "confirmation", mode: "execution", command: "x", outcome: null, tools, subtitle: { jp: "問。", fr: text(200) }, confirm: { id: "c1", kind: "action", detail: text(900), reason: "" } }]];

// The big scene, hidden window: the title, the diamond and the text never meet, and no text is cut. `npm run build` first.
describe.skipIf(!process.env.RUN_E2E)("answers in the big scene", () => {
  for (const affichage of ["scene", "plaque", "cinema"]) for (const [width, height] of [[1728, 1084], [1280, 720], [2560, 1440]] as const) it(`${affichage}, ${width} × ${height}: nothing overlaps`, async ({ resources }) => {
    const dir = resources.tempDir("sage-reponses-");
    const app = await resources.launch({ args: [join(import.meta.dirname, ".."), `--user-data-dir=${join(dir, "ud")}`], env: fakeEnv(dir, { SAGE_DEMO: "" }) });
    const page = await app.firstWindow();
    await page.waitForSelector('#sage[data-phase="veille"]', { state: "attached", timeout: 20_000 });
    await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setBounds({ x: 0, y: 0, ...s }), { width, height });
    const base = { tools: [], confirm: null, affichage, warning: null, voiceOnline: true, micOnline: true, celebration: null, growth: null, animations: "reduit" };
    for (const [name, view] of VIEWS) {
      await app.evaluate(({ BrowserWindow }, v) => BrowserWindow.getAllWindows()[0]!.webContents.send("view", v), { ...base, lineId: name + affichage, ...view });
      await page.waitForTimeout(250);
      const found = await page.evaluate(() => {
        const shown = ["result", "report", "panel", "subtitle"].map((id) => ({ id, el: document.getElementById(id)! })).filter(({ el }) => el.getBoundingClientRect().height > 0);
        const floors = shown.map(({ id, el }) => ({ id, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }));
        const plate = document.getElementById("subtitle")!;
        const yes = document.getElementById("yes")!.getBoundingClientRect(), panel = document.getElementById("panel")!.getBoundingClientRect();
        return { meet: floors.slice(1).filter((f, i) => f.top < floors[i]!.bottom).map((f) => f.id), outside: floors.filter((f) => f.bottom > innerHeight).map((f) => f.id),
          cut: plate.scrollHeight > plate.clientHeight + 1, buttonOut: yes.height > 0 && yes.bottom > panel.bottom };
      });
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${affichage}-${width}-${name}.png`), scale: "css" });
      expect(found, name).toEqual({ meet: [], outside: [], cut: false, buttonOut: false });
    }
    await resources.close(app);
  }, 60_000);
});
