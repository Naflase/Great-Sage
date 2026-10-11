import { fakeEnv, it, type Resources } from "./resources.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
const APP = join(import.meta.dirname, "..");
const OUT = join(import.meta.dirname, "out");
const PROJET = "/tmp/sage-e2e-projet";
describe.skipIf(!process.env.RUN_E2E)("language skills from local editor time",()=>{
  async function launch(r: Resources, dir: string, demo: string) {
    const app=await r.launch({args:[APP,`--user-data-dir=${join(dir,"ud")}`],env:fakeEnv(dir,{SAGE_DEMO:demo,SAGE_PROJECT_DIR:PROJET,SAGE_OBJECTIF:"100000000"})});
    return {app,page:await app.firstWindow()};
  }
  it("acquires a language skill and shows its time and level after restart",async({resources})=>{
    const dir=resources.tempDir("sage-lang-");mkdirSync(OUT,{recursive:true});
    const end=Date.now()-3600000;
    const battements=Array.from({length:64},(_,i)=>({time:end-(63-i)*300000,project:PROJET,file:i%2?"src/ui/Menu.tsx":"src/ui/App.tsx",language:"typescript",branch:"main",isWrite:false,editor:"vscode"}));
    writeFileSync(join(dir,"travail.json"),JSON.stringify({version:1,battements,anciens:{},dependances:{}}));
    const first=await launch(resources,dir,"analyse ce projet");
    await first.page.waitForSelector('#herald[data-kind="skill"][data-rank="courante"]',{state:"attached",timeout:30000});
    expect(await first.page.textContent("#herald .t")).toBe("言語 · Plume du code");
    await first.page.waitForTimeout(3300);
    await first.page.screenshot({path:join(OUT,"langage-1-acquise.png")});
    await resources.close(first.app);
    const saved=JSON.parse(readFileSync(join(dir,"croissance.json"),"utf8"));
    expect(saved.langages[0]).toMatchObject({id:"langage:typescript",niveau:1});
    expect(saved.pointsCode).toBeGreaterThanOrEqual(31);
    const second=await launch(resources,dir,"montre ta croissance");
    await second.page.waitForSelector('#sage[data-celebration="croissance"] #code-time-list li[data-lang="typescript"]',{state:"attached",timeout:15000});
    await second.page.click("#growth-tab-code",{timeout:15000}); // the Code tab of the Croissance panel
    await second.page.waitForSelector('#code-time-list li[data-lang="typescript"]',{state:"visible",timeout:15000});
    expect(await second.page.textContent('#code-time-list li[data-lang="typescript"]')).toContain("TypeScript");
    expect(await second.page.textContent('#code-time-list li[data-lang="typescript"]')).toContain("niv. 1");
    await second.page.waitForTimeout(700);
    await second.page.screenshot({path:join(OUT,"langage-2-croissance.png")});
    await resources.close(second.app);
  },90000);
});
