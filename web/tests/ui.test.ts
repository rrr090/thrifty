import { describe, expect, it } from "vitest";
import { barcodeBits, inkOn } from "../src/ui";

describe("supermarket parts", () => {
  it("prints a valid Code 39 barcode", () => {
    // Every character is 9 bars and spaces, exactly 3 of them wide, and starts and ends on a bar.
    const bits = barcodeBits("ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789-");
    const chars = Array.from({ length: (bits.length + 1) / 13 }, (_, i) => bits.slice(i * 13, i * 13 + 12));
    expect(chars).toHaveLength(40);
    for (const c of chars) {
      const runs = c.match(/1+|0+/g)!;
      expect(runs).toHaveLength(9);
      expect(runs.filter((r) => r.length === 2)).toHaveLength(3);
      expect(c[0] + c[11]).toBe("11");
    }
    expect(new Set(chars).size).toBe(39); // all different, except the start and stop mark
    expect(barcodeBits("thrifty 13–9")).toBe(barcodeBits("THRIFTY 139"));
  });
  it("picks ink that reads on any team colour", () => {
    expect(inkOn("#61dbcf")).toBe("#14211b");
    expect(inkOn("#1556c8")).toBe("#ffffff");
  });
});
