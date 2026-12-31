/** Checks shared by the game and the score server. */

export type Run = { score: number; dist: number; time: number; nears: number; coins: number };

/** Letters the game's font can draw: Latin and Hebrew, digits, spaces and - _ ' */
export const cleanName = (raw: unknown) => (typeof raw === 'string' ? raw.normalize('NFC').replace(/[^A-Za-z0-9À-ÖØ-öø-ÿא-ת _'-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14).trim() : '');

const RUDE = ['fuck', 'shit', 'cunt', 'bitch', 'nigg', 'fagot', 'whore', 'slut', 'porn', 'penis', 'vagina', 'rapist', 'hitler', 'nazi', 'kike', 'wank', 'twat', 'pedo', 'retard', 'זונה', 'שרמוט', 'כוסאמק', 'מניאק', 'היטלר', 'נאצי', 'זיון'];
const DIGITS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };
export function isRude(name: string) {
  const letters = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\d/g, (d) => DIGITS[d] ?? '').replace(/[^a-zא-ת]/g, '');
  const single = letters.replace(/(.)\1+/g, '$1');
  return RUDE.some((w) => letters.includes(w) || single.includes(w.replace(/(.)\1+/g, '$1')));
}

/** Could the game really produce this? Stops made-up numbers, though not a careful cheat. */
export function possible(r: any): r is Run {
  const ok = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
  if (!r || !ok(r.time, 7200) || !ok(r.dist, 250000) || !ok(r.score, 5e6) || !ok(r.nears, 20000) || !ok(r.coins, 200000)) return false;
  const streak = r.nears <= 10 ? 20 * r.nears * (r.nears + 1) : 2200 + 400 * (r.nears - 10);
  return r.score > 0 && r.dist <= (r.time + 1) * 33 && r.nears <= r.time * 2 + 5 && r.coins <= r.dist * 0.7 + 40 && r.score <= r.dist * 13 + streak + 1500;
}
