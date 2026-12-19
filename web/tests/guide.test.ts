import { describe, expect, it } from "vitest";
import { buyTip, callTip, debrief, LESSON } from "../src/game/guide";

describe("guided match", () => {
  it("has one tip for each lesson, then gets out of the way", () => {
    const tips = [1, 2, 3, 4, 5, 6].map((r) => buyTip(r, true, true, "Force buy"));
    expect(tips.every((t) => t && t.text.length < 260)).toBe(true);
    expect(new Set(tips.map((t) => t!.title)).size).toBe(6);
    for (const r of [7, 8, 12, 14, 24, 30]) expect(buyTip(r, true, true, null)).toBeNull();
    expect(buyTip(13, false, true, null)!.title).toContain("defending");
    expect(Object.values(LESSON)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("talks about what happened", () => {
    expect(buyTip(2, true, true, "Force buy")!.text).toContain("force buy");
    expect(buyTip(2, true, false, null)!.text).toContain("You lost");
    expect(callTip(1, true)).toContain("Blue is you");
    expect(callTip(7, true)).toBeNull();
    const r = { round: 1, won: true, swing: 0.3, pWin: 0.35, usAttack: true };
    expect(debrief(r)).toBe("Your chance after the calls was 35%. Your calls helped. You stole that one.");
    expect(debrief({ ...r, won: false, pWin: 0.7, swing: -0.2 })).toContain("They read you");
    expect(debrief({ ...r, round: 6 })).toBeNull();
  });
});
