/** The longest line the coach shows, in code points. */
export const LINE_MAX = 64;

/** Fixed spoken phrases (the voice service prepares them so they play at once). */
export const COACH_JP = {
  dragonSoul: "告。一分後、ドラゴン。",
  baron: "告。一分後、バロン。",
  elder: "告。一分後、エルダードラゴン。",
  inhib: "告。一分後、インヒビター復活。",
  item: "告。次のアイテムが買えます。",
  ahead: "告。相手より優勢です。",
  behind: "告。相手より劣勢です。",
  threat: "告。相手の構成が変わりました。",
  check10: "告。十分経過。",
  check20: "告。二十分経過。",
  swingUp: "告。勝率上昇。",
  swingDown: "告。勝率低下。",
  death: "告。戦闘不能。",
  outnumber: "告。数的優位。",
  planReady: "告。作戦があります。",
  firstPercent: "告。予測勝率。",
  runesImported: "了。ルーンを設定しました。",
  runesFailed: "告。ルーンを設定できません。",
  reportReady: "告。試合の分析があります。",
} as const satisfies Record<string, string>;
export type CoachJpKey = keyof typeof COACH_JP;

/** The distinct phrases, for the voice service's prepared list. */
export const COACH_PHRASES: string[] = [...new Set<string>(Object.values(COACH_JP))];

/** Game seconds as m:ss; a negative count is 0:00. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
