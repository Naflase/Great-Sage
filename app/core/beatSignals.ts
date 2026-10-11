import { t } from "./i18n.js";
import type { Beat } from "./beats.js";
import type { GrowthData } from "./growth.js";
import { isClean, observeSigned, trancheOf, TRANCHE_LABELS, type Signed } from "./emergent.js";
import { GAP_MS } from "./workTime.js";
import { TEST_FILE, familyOf } from "./languages.js";
import { dayKey } from "./journal.js";
import { norm } from "./quick.js";
import { safeRelPath, safeProject } from "./beatRules.js";
export const SESSION_MIN_S = 600;
export const ALTERNANCE_MIN = 4;
export interface Session { projet: string; debut: number; fin: number; beats: Beat[] }
const dirOf = (f: string) => f.includes("/") ? f.slice(0,f.lastIndexOf("/")) : ".";
const extOf = (f: string) => /\.[^./]+$/.exec(f)?.[0] ?? "";
const most = (xs: string[]) => {
  const counts = new Map<string,number>();
  for(const x of xs) counts.set(x,(counts.get(x)??0)+1);
  return [...counts].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
};
export function sessionsOf(beats: Beat[]): Session[] {
  const projects = new Map<string,Beat[]>();
  for(const b of beats) {
    if (!Number.isFinite(b.time) || !safeProject(b.project)) continue;
    const list = projects.get(b.project) ?? []; list.push(b); projects.set(b.project,list);
  }
  const out: Session[]=[];
  for(const [projet, list] of projects) {
    const sorted=[...list].sort((a,b)=>a.time-b.time);
    let current: Beat[]=[];
    const keep=()=>{ if(current.length && current.at(-1)!.time-current[0].time >= SESSION_MIN_S*1000) out.push({projet,debut:current[0].time,fin:current.at(-1)!.time,beats:current}); };
    for(const b of sorted) {
      if(current.length && b.time-current.at(-1)!.time >= GAP_MS) { keep();current=[]; }
      current.push(b);
    }
    keep();
  }
  return out.sort((a,b)=>a.debut-b.debut);
}
export function signalsOf(s: Session): Signed[] {
  const safe=s.beats.filter(b=>safeRelPath(b.file) && isClean(b.file) && familyOf(b.language)!==null);
  const safeSet=new Set(safe);
  const times=new Map<string,number>();
  for(let i=0;i+1<s.beats.length;i++) {
    const b=s.beats[i]; const dir=dirOf(b.file); const gap=s.beats[i+1].time-b.time;
    if(!safeSet.has(b) || dir==="." || !isClean(dir) || gap<=0 || gap>=GAP_MS) continue;
    times.set(dir,(times.get(dir)??0)+gap/1000);
  }
  const zone=[...times].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])).find(([dir,t])=>t>=600 && new Set(safe.filter(b=>dirOf(b.file)===dir).map(b=>b.file)).size>=2)?.[0];
  const out: Signed[]=[];
  if(zone) {
    const files=[...new Set(safe.filter(b=>dirOf(b.file)===zone).map(b=>b.file))];
    const ext=most(files.map(extOf)) ?? ""; const base=norm(zone.slice(zone.lastIndexOf("/")+1));
    out.push({key:`zone:${s.projet}:${zone}:${ext}`,data:{type:"zone",projet:s.projet,libelle:`${zone}/${ext?` (*${ext})`:""}`,fichiers:files.slice(0,20),commandes:[],motsCles:[base,...(ext?[ext.slice(1).toLowerCase()]:[])].filter(Boolean)}});
    const date=new Date(s.debut),tranche=trancheOf(date),weekend=[0,6].includes(date.getDay());
    out.push({key:`moment:${s.projet}:${weekend?"weekend":"semaine"}:${tranche}:zone ${zone}`,data:{type:"moment",projet:s.projet,libelle:t("beatSignals.work", { folder: zone, period: TRANCHE_LABELS[tranche] }),dossier:zone,tranche,weekend,motsCles:[base]}});
  }
  let changes=0;
  for(let i=1;i<safe.length;i++) if(TEST_FILE.test(safe[i].file)!==TEST_FILE.test(safe[i-1].file)) changes++;
  const codeDir=zone ?? most(safe.filter(b=>!TEST_FILE.test(b.file)).map(b=>dirOf(b.file)).filter(d=>d!=="." && isClean(d)));
  if(changes>=ALTERNANCE_MIN && codeDir) {
    const testsDans=[...new Set(safe.filter(b=>TEST_FILE.test(b.file)).map(b=>dirOf(b.file)))].filter(isClean).slice(0,3);
    out.push({key:`alternance:${s.projet}:${codeDir}`,data:{type:"alternance",projet:s.projet,libelle:codeDir,dossier:codeDir,testsDans,motsCles:[norm(codeDir.slice(codeDir.lastIndexOf("/")+1))]}});
  }
  return out;
}
export function observeBeats(d: GrowthData, beats: Beat[], now: Date): GrowthData {
  const yesterday=new Date(now);yesterday.setDate(yesterday.getDate()-1);
  const first=dayKey(yesterday),last=dayKey(now);
  const recent=beats.filter(b=>b.time<=now.getTime() && dayKey(new Date(b.time))>=first && dayKey(new Date(b.time))<=last);
  let data=d;
  for(const session of sessionsOf(recent)) data=observeSigned(data,signalsOf(session),new Date(session.debut),{oncePerDay:true});
  return data;
}
