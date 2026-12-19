// The guided first match: a real map against an easy team where the controls show up one round at a time.
// Round 1 is only the plan and the call; by round 6 you have everything. Anything still hidden is handled by the team.
import type { RoundLog } from "./sim";

/** What each lesson adds. A normal match is past the last one. */
export const LESSON = { plan: 1, buy: 2, abilities: 3, jobs: 4, extras: 5, done: 6 } as const;
const LAST = LESSON.extras;
const KEY = "thrifty.guide.v1";

export const guideDone = () => { try { return localStorage.getItem(KEY) === "done"; } catch { return false; } };
export const finishGuide = () => { try { localStorage.setItem(KEY, "done"); } catch { /* private window */ } };
export const restartGuide = () => { try { localStorage.removeItem(KEY); } catch { /* private window */ } };

export interface Tip { step?: string; title: string; text: string }

/** The coach's card for the buy screen. `best` is the solver's buy, if it has one. */
export function buyTip(round: number, attack: boolean, lastWon: boolean | null, best: string | null): Tip | null {
  const step = round <= LAST ? `Guide · ${round} of ${LAST}` : "Guide";
  switch (round) {
    case 1: return { step, title: "Pick where to go", text: `You're attacking: plant the spike on A or B, or beat all five of them. First to 13 rounds wins. Everyone has a pistol this round, so just pick a plan and lock it in.` };
    case 2: return { step, title: "Now you have money", text: `${lastWon ? "You won, so everyone got 3,000." : "You lost, so everyone got a smaller loss bonus."} Pick one buy for the whole team, or change players one by one. Better guns win more rounds, but money you spend now is gone if you lose.${best ? ` The solver's pick here: ${best.toLowerCase()}.` : ""}` };
    case 3: return { step, title: "Everyone has an ability", text: "It depends on their role, and you throw it with your call in the middle of the round. If you don't use one, that player's next buy is 200 cheaper." };
    case 4: return { step, title: "Choose who goes where", text: "First in takes the opening duel and often dies. Last man usually keeps their gun, so it's a good spot for an expensive one. Tap two players to swap them." };
    case 5: return { step, title: "The last few tools", text: "Ults charge from kills, deaths and plants. A timeout helps when you're losing rounds in a row. The analyst shows you the solver's buy, three times a map." };
    case 6: return { title: "That's everything", text: "Finish this map if you like. It's saved after every round, so you can also leave and start a Champions run." };
    case 13: return { title: attack ? "You're attacking now" : "You're defending now", text: "Sides swap after 12 rounds and money resets to pistols. On defense you set up first, then hold your spots or rotate once they show up." };
    default: return null;
  }
}

/** A line for the mid-round call. */
export function callTip(round: number, attack: boolean): string | null {
  if (round === 1) return "Blue is you, orange is them. You only see enemies near your players. Hit the site they aren't on, but a long walk gives them time to get there.";
  if (round === 3) return "Your team already picked what to throw. Tap one to keep it instead.";
  if (round === 13 && !attack) return "Rotate if you're sure where they're going. If you guess wrong, you have to run all the way back.";
  return null;
}
export const LATE_TIP = "The round is going badly, but some of your players are alive. Try to win it anyway, or save their guns for next round.";

/** What to take from the round that just ended. */
export function debrief(r: Pick<RoundLog, "round" | "won" | "swing" | "pWin" | "usAttack">): string | null {
  if (r.round > LAST) return null;
  const odds = `${Math.round(r.pWin * 100)}%`;
  const call = r.swing > 0.1 ? "Your calls helped." : r.swing < -0.1 ? "They read you this time." : "The calls were about even.";
  const luck = r.won ? (r.pWin < 0.4 ? "You stole that one." : "") : r.pWin > 0.6 ? "You were the favourite, it just didn't go your way." : "";
  return [`Your chance after the calls was ${odds}.`, call, luck].filter(Boolean).join(" ");
}
