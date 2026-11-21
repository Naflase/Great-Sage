// Facts about Riot's web API answers and the user's development key. T14 adds the paths and the parsers.
// The host and the header are named only in electron/coach/riotWeb.ts (core/tests/coachNoWebApi.test.ts).

/** A Riot development key: « RGAPI- » then a lowercase UUID. */
export const RIOT_KEY_SHAPE = /^RGAPI-[0-9a-f-]{36}$/;
