/** An entrance that waits `delay` s then runs `dur` s, written as one animation (no animation-delay): hidden until its share of the total. */
const entrance = (name: string, delay: number, dur: number, from: string, to: string): string =>
  `@keyframes ${name} { 0%,${(delay / (delay + dur) * 100).toFixed(1)}% { ${from} } 100% { ${to} } }`;
const EFF_LINES: Array<[string, string, number, number]> = [['.tag', 'effTag', .25, .45], ['h3', 'effH', .38, .5], ['p', 'effP', .52, .5], ['.src', 'effSrc', .68, .5]];
const effLine = ([sel, name, delay, dur]: [string, string, number, number]): string =>
  `.fin-root .eff ${sel} { animation: ${name} ${+(delay + dur).toFixed(2)}s ease-out both; }\n` +
  entrance(name, delay, dur, 'opacity: 0; transform: translateX(-14px)', 'opacity: 1; transform: translateX(0)');
/** The four retry dots fill one after the other inside the same 3.4 s cycle (offsets in the keyframes, no animation-delay). */
const retDot = (d: number, i: number): string => {
  const a = d / 3.4 * 100;
  return `.fin-root .dm .ret i:nth-child(${i + 1}) { animation-name: dmRet${i + 1}; }\n` +
    `@keyframes dmRet${i + 1} { 0%,${(a + 6).toFixed(1)}% { border-color: rgba(127,240,228,.3); background: transparent } ${(a + 14).toFixed(1)}%,100% { border-color: #7ff0e4; background: rgba(127,240,228,.3) } }`;
};

/** Scoped by `.fin-root`; injected once by onboardingFin.ts, so no build copy list change is needed. */
export const FIN_CSS = `
.fin-root { position: absolute; inset: 0; background: #02060f; min-height: 420px; overflow: hidden; color: #fff; }
.fin-root .fin-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.fin-root .sc { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.fin-root .sc > svg[data-skill-id] { width: 100%; max-width: 1100px; display: block; --d: 5.6s !important; }
.fin-root svg[data-skill-id] * { animation-iteration-count: 1 !important; animation-fill-mode: both !important; }
.fin-root .ph { text-align: center; color: #fff; font-family: "Hiragino Mincho ProN", Georgia, serif; width: 100%; }
.fin-root .ph b { display: block; font-size: 54px; font-weight: 900; text-shadow: -3px 0 rgba(106,168,255,.6), 3px 0 rgba(127,240,228,.6), 0 0 22px rgba(225,255,250,.5); }
.fin-root .ph small { display: block; font: 600 14px -apple-system, Helvetica, sans-serif; letter-spacing: 4px; margin-top: 6px; color: #dffcf8; }
.fin-root .init b { font-size: 40px; }
.fin-root .init .bar { width: 320px; max-width: 80%; height: 3px; margin: 18px auto 0; background: rgba(127,240,228,.22); overflow: hidden; position: relative; }
.fin-root .init .bar i { position: absolute; left: 0; top: 0; height: 100%; width: 0; background: #7ff0e4; box-shadow: 0 0 10px #7ff0e4; animation: finBar 3.4s ease-in-out both; }
@keyframes finBar { to { width: 100%; } }
.fin-root .gs { position: absolute; inset: 0; }
.fin-root .gs .neb { position: absolute; left: 50%; top: 50%; width: 120vmin; height: 120vmin; translate: -50% -50%; border-radius: 50%; background: conic-gradient(from 0deg, #2ee6d2, #5a64e6, #9a6cf0, #d2aa46, #2ee6d2); filter: blur(34px) saturate(1.15); -webkit-mask: radial-gradient(circle, #000 0%, transparent 62%); mask: radial-gradient(circle, #000 0%, transparent 62%); animation: finNeb 6.6s ease-out both; }
.fin-root .gs .rays { position: absolute; left: 50%; top: 50%; width: 150vmax; height: 150vmax; translate: -50% -50%; border-radius: 50%; background: repeating-conic-gradient(rgba(225,255,250,.95) 0 .7deg, transparent .7deg 7.5deg); -webkit-mask: radial-gradient(circle, transparent 7%, #000 9%, transparent 60%); mask: radial-gradient(circle, transparent 7%, #000 9%, transparent 60%); animation: finRays 6.6s ease-out both; }
.fin-root .gs .plate { position: absolute; left: 50%; top: 50%; width: 250px; height: 250px; translate: -50% -50%; rotate: 45deg; background: #02060f; border: 4px solid #7ff0e4; box-shadow: 0 0 0 6px #03101a, 0 0 70px rgba(127,240,228,.9); overflow: hidden; animation: finPlate 6.6s cubic-bezier(.2,.8,.2,1.1) both; }
.fin-root .gs .plate svg { position: absolute; inset: -32%; width: 164%; height: 164%; rotate: -45deg; }
.fin-root .gs .kj { position: absolute; left: 0; right: 0; top: 50%; translate: 0 -62%; text-align: center; color: #fff; font: 900 76px "Hiragino Mincho ProN", serif; text-shadow: 0 0 16px #000, 0 0 6px #7ff0e4; animation: finPlate 6.6s ease-out both; }
.fin-root .gs .fr { position: absolute; left: 0; right: 0; top: 50%; translate: 0 38px; text-align: center; color: #e1fffa; font: 800 22px Georgia, serif; letter-spacing: 2px; text-shadow: 0 0 10px #000; animation: finPlate 6.6s ease-out both; }
.fin-root .gs .burst { position: absolute; left: 50%; top: 50%; width: 46vmin; height: 46vmin; translate: -50% -50%; border-radius: 50%; pointer-events: none; opacity: 0;
  background: radial-gradient(circle, rgba(225,255,250,.85) 0, rgba(127,240,228,.4) 30%, transparent 68%); animation: finBurst 6.6s ease-out both; }
@keyframes finNeb { 0%,8% { opacity: 0; scale: .3 } 24%,80% { opacity: 1; scale: 1 } 100% { opacity: 0; scale: 1.4 } }
@keyframes finRays { 0%,10% { opacity: 0; scale: 0 } 22%,78% { opacity: 1; scale: 1 } 100% { opacity: 0; scale: 1.3 } }
@keyframes finPlate { 0%,16% { opacity: 0; scale: 0 } 28%,84% { opacity: 1; scale: 1 } 100% { opacity: 0; scale: 1.1 } }
@keyframes finBurst { 0%,2% { opacity: 0; scale: .4 } 10% { opacity: .7; scale: 1 } 26%,84% { opacity: .25; scale: 1.1 } 100% { opacity: 0; scale: 1.1 } }
.fin-root .rs { position: relative; width: 100%; max-width: 1000px; margin: 0 auto; }
.fin-root .rs svg { width: 340px; max-width: 100%; margin: 0 auto; display: block; }
.fin-root .rs .fr { fill: none; stroke: #7ff0e4; stroke-width: 2.5; stroke-dasharray: 1; stroke-dashoffset: 1; stroke-linecap: butt; opacity: 0; animation: rsDraw 3.4s cubic-bezier(.4,.1,.2,1) both; }
.fin-root .rs .fr2 { stroke-width: 1.2; stroke-opacity: .6; animation-name: rsDraw2; }
.fin-root .rs .scan { fill: url(#rsG); opacity: 0; animation: rsScan 3.4s ease-in-out both; }
.fin-root .rs .glow { fill: none; stroke: #7ff0e4; stroke-width: 6; opacity: 0; filter: blur(5px); animation: rsGlow 3.4s ease-out both; }
.fin-root .rs .kj { font-family: "Hiragino Mincho ProN", serif; font-weight: 900; text-anchor: middle; opacity: 0; }
.fin-root .rs .k0 { fill: #f4f4f2; animation: rsK 3.4s ease-out both; }
.fin-root .rs .k1 { fill: #ff5a78; animation: rsKr 3.4s ease-out both; }
.fin-root .rs .k2 { fill: #4dd8ff; animation: rsKc 3.4s ease-out both; }
.fin-root .rs .sub { letter-spacing: 7px; font: 700 17px -apple-system, Helvetica, sans-serif; text-anchor: middle; fill: #dffcf8; opacity: 0; animation: rsSub 3.4s ease-out both; }
.fin-root .rs .micro { font: 9px Menlo, monospace; text-anchor: middle; fill: #7ff0e4; opacity: 0; letter-spacing: 3px; animation: rsMicro 3.4s ease-out both; }
@keyframes rsDraw { 0%,4% { stroke-dashoffset: 1; opacity: 0 } 5% { opacity: 1 } 38%,100% { stroke-dashoffset: 0; opacity: 1 } }
@keyframes rsDraw2 { 0%,9.3% { stroke-dashoffset: 1; opacity: 0 } 10.3% { opacity: 1 } 43.3%,100% { stroke-dashoffset: 0; opacity: 1 } }
@keyframes rsScan { 0%,30% { opacity: 0; transform: translateX(-60px) } 34% { opacity: .9 } 62% { opacity: .9; transform: translateX(520px) } 66%,100% { opacity: 0; transform: translateX(520px) } }
@keyframes rsGlow { 0%,36% { opacity: 0 } 44% { opacity: .9 } 70%,100% { opacity: 0 } }
@keyframes rsK { 0%,30% { opacity: 0 } 31% { opacity: 1; transform: translate(0,0) } 35% { transform: translate(-6px,2px) } 38% { transform: translate(5px,-1px) } 42%,100% { opacity: 1; transform: translate(0,0) } }
@keyframes rsKr { 0%,30% { opacity: 0 } 31% { opacity: .85; transform: translate(-10px,0) } 38% { transform: translate(-12px,-2px) } 46%,100% { opacity: .75; transform: translate(-3px,0) } }
@keyframes rsKc { 0%,30% { opacity: 0 } 31% { opacity: .85; transform: translate(10px,0) } 38% { transform: translate(12px,2px) } 46%,100% { opacity: .75; transform: translate(3px,0) } }
@keyframes rsSub { 0%,44% { opacity: 0; letter-spacing: 16px } 60%,100% { opacity: 1; letter-spacing: 6px } }
@keyframes rsMicro { 0%,52% { opacity: 0 } 66%,100% { opacity: .8 } }
.fin-root .eff { display: flex; align-items: stretch; gap: 26px; width: 100%; max-width: 900px; margin: 0 auto; padding: 0 20px; box-sizing: border-box; color: #fff; font-family: "Hiragino Mincho ProN", Georgia, serif; }
.fin-root .eff .demo { position: relative; width: 250px; height: 170px; flex: none; border: 1px solid rgba(127,240,228,.55); background: #04101c; overflow: hidden; box-shadow: 0 0 22px rgba(127,240,228,.18); animation: effDemo .55s cubic-bezier(.2,.8,.2,1) both; }
.fin-root .eff .txt { flex: 1; display: flex; flex-direction: column; justify-content: center; }
.fin-root .eff .tag { font: 600 10px Menlo, monospace; letter-spacing: 4px; color: #7ff0e4; }
.fin-root .eff h3 { margin: 6px 0 4px; font: 800 34px Georgia, serif; color: #fff; text-shadow: 0 0 14px rgba(127,240,228,.6); }
.fin-root .eff p { margin: 0; font: 15px/1.5 -apple-system, Helvetica, sans-serif; color: #d6e6f1; max-width: 460px; }
.fin-root .eff .src { margin-top: 10px; font: 11px Menlo, monospace; letter-spacing: 2px; color: #8fb7b2; }
${EFF_LINES.map(effLine).join('\n')}
@keyframes effDemo { 0% { clip-path: inset(0 100% 0 0); opacity: 0 } 100% { clip-path: inset(0 0 0 0); opacity: 1 } }
.fin-root .dm { position: absolute; inset: 0; }
.fin-root .dm .win { position: absolute; left: 22px; right: 22px; top: 20px; bottom: 20px; border-radius: 6px; animation: dmTheme 3.4s ease-in-out infinite; }
.fin-root .dm .win i { position: absolute; left: 50%; top: 50%; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; border: 2px solid var(--ac); box-shadow: 0 0 16px var(--ac); animation: dmOrb 3.4s ease-in-out infinite; }
.fin-root .dm .win b { position: absolute; left: 10px; top: 8px; width: 60px; height: 5px; border-radius: 3px; background: var(--ac); opacity: .7; }
.fin-root .dm .lab2 { position: absolute; left: 10px; bottom: 6px; font: 600 9px Menlo, monospace; letter-spacing: 2px; color: #9fb4bf; }
@keyframes dmTheme { 0%,30% { background: #0a1730; } 55%,100% { background: var(--bg); } }
@keyframes dmOrb { 0%,30% { border-color: #7ff0e4; box-shadow: 0 0 16px #7ff0e4 } 55%,100% { border-color: var(--ac); box-shadow: 0 0 var(--gl) var(--ac) } }
.fin-root .dm .tm { position: absolute; left: 50%; top: 50%; width: 92px; height: 92px; margin: -46px 0 0 -46px; }
.fin-root .dm .tm circle { fill: none; stroke-width: 6; stroke-linecap: round; }
.fin-root .dm .tm .bg { stroke: rgba(127,240,228,.18); }
.fin-root .dm .tm .a { stroke: #7ff0e4; stroke-dasharray: 1; stroke-dashoffset: 1; animation: dmTm var(--t1) linear infinite; }
.fin-root .dm .tm .b { stroke: #ffd36b; stroke-dasharray: 1; stroke-dashoffset: 1; animation: dmTm var(--t2) linear infinite; opacity: .95; }
@keyframes dmTm { to { stroke-dashoffset: 0 } }
.fin-root .dm .bar { position: absolute; left: 22px; right: 22px; height: 12px; background: rgba(127,240,228,.15); border-radius: 6px; overflow: hidden; }
.fin-root .dm .bar i { position: absolute; left: 0; top: 0; bottom: 0; width: 0; background: #7ff0e4; animation: dmBar var(--t) ease-in-out infinite; }
.fin-root .dm .bar i.alt { background: #ffd36b; }
@keyframes dmBar { 0% { width: 0 } 80%,100% { width: 100% } }
.fin-root .dm .sl { position: absolute; left: 24px; right: 24px; height: 4px; background: rgba(127,240,228,.25); border-radius: 2px; }
.fin-root .dm .sl i { position: absolute; top: -6px; width: 16px; height: 16px; border-radius: 50%; background: #7ff0e4; box-shadow: 0 0 10px #7ff0e4; animation: dmSl var(--t) ease-in-out infinite alternate; }
@keyframes dmSl { 0% { left: 6% } 100% { left: 78% } }
.fin-root .dm .sb { position: absolute; left: 18px; right: 18px; bottom: 26px; background: rgba(0,0,0,.7); border: 1px solid rgba(127,240,228,.4); padding: 8px 10px; font: 700 13px Georgia, serif; color: #fff; white-space: nowrap; overflow: hidden; }
.fin-root .dm .sb span { display: inline-block; overflow: hidden; vertical-align: bottom; width: 0; animation: dmType 3.4s steps(18) infinite; }
@keyframes dmType { 0%,8% { width: 0 } 50%,92% { width: 17ch } 100% { width: 17ch } }
.fin-root .dm .ret { position: absolute; left: 22px; right: 22px; top: 62px; display: flex; justify-content: space-between; }
.fin-root .dm .ret i { width: 36px; height: 36px; border-radius: 50%; border: 2px solid rgba(127,240,228,.3); position: relative; animation: 3.4s ease-out infinite; }
${[.1, .5, .9, 1.3].map(retDot).join('\n')}
/* Glitch between the end screens: played by playFin on the motion kit (translate + opacity, then two red / cyan bands crossing once). */
.fin-root .gl { position: absolute; inset: 0; pointer-events: none; z-index: 5; overflow: hidden; }
.fin-root .gl i { position: absolute; left: 0; right: 0; height: 14%; opacity: 0; mix-blend-mode: screen; }
.fin-root .gl i.r { top: 30%; background: linear-gradient(90deg, transparent, rgba(255,77,109,.55), transparent); }
.fin-root .gl i.c { top: 58%; background: linear-gradient(90deg, transparent, rgba(77,216,255,.55), transparent); }
/* Reduced motion: one static framed state per phase, same texts, nothing flashes. */
.fin-root.fin-reduced *, .fin-root.fin-reduced svg * { animation: none !important; }
.fin-root.fin-reduced svg[data-skill-id] .whole, .fin-root.fin-reduced svg[data-skill-id] .band, .fin-root.fin-reduced svg[data-skill-id] .draw,
.fin-root.fin-reduced svg[data-skill-id] .schema .ln, .fin-root.fin-reduced svg[data-skill-id] .schema .m, .fin-root.fin-reduced svg[data-skill-id] .vtag,
.fin-root.fin-reduced svg[data-skill-id] .lab, .fin-root.fin-reduced svg[data-skill-id] .k-main, .fin-root.fin-reduced svg[data-skill-id] .cap,
.fin-root.fin-reduced svg[data-skill-id] .micro { opacity: 1 !important; transform: none !important; stroke-dashoffset: 0 !important; }
.fin-root.fin-reduced svg[data-skill-id] .k-r { opacity: .75 !important; transform: translateX(-3px) !important; }
.fin-root.fin-reduced svg[data-skill-id] .k-c { opacity: .75 !important; transform: translateX(3px) !important; }
.fin-root.fin-reduced svg[data-skill-id] .wipe { width: 470px !important; }
.fin-root.fin-reduced svg[data-skill-id] .sweep { opacity: 0 !important; }
.fin-root.fin-reduced .rs .fr, .fin-root.fin-reduced .rs .k0 { opacity: 1; stroke-dashoffset: 0; }
.fin-root.fin-reduced .rs .sub { opacity: 1; letter-spacing: 6px; }
.fin-root.fin-reduced .rs .micro { opacity: .8; }
.fin-root.fin-reduced .init .bar i { width: 100%; }
.fin-root.fin-reduced .gs .plate, .fin-root.fin-reduced .gs .kj, .fin-root.fin-reduced .gs .fr { opacity: 1; scale: 1; }
.fin-root.fin-reduced .dm .win { background: var(--bg); }
.fin-root.fin-reduced .dm .win i { border-color: var(--ac); }
.fin-root.fin-reduced .dm .bar i { width: 75%; }
.fin-root.fin-reduced .dm .sl i { left: 50%; }
.fin-root.fin-reduced .dm .sb span { width: 17ch; }
.fin-root.fin-reduced .dm .tm .a, .fin-root.fin-reduced .dm .tm .b { stroke-dashoffset: .35; }
.fin-root.fin-reduced .dm .ret i { border-color: #7ff0e4; background: rgba(127,240,228,.3); }
`;
