import { describe, expect, it } from "vitest";
import { capacity, encodeQr, qrPath } from "./qr";

describe("encodeQr", () => {
  it("picks the smallest version that fits", () => {
    expect(encodeQr("hi")!.length).toBe(21); // version 1
    expect(encodeQr("x".repeat(capacity(1) + 1))!.length).toBe(25); // version 2
    expect(encodeQr("x".repeat(capacity(40)))!.length).toBe(177);
  });

  it("knows the byte-mode capacity from the standard", () => {
    expect([1, 10, 25, 40].map((v) => capacity(v, "L"))).toEqual([17, 271, 1273, 2953]);
    expect([1, 10, 40].map((v) => capacity(v, "M"))).toEqual([14, 213, 2331]);
  });

  it("returns null when the data does not fit", () => {
    expect(encodeQr("x".repeat(2954))).toBeNull();
    expect(encodeQr("x".repeat(400), "L", 5)).toBeNull();
  });

  it("draws finder patterns and the dark module", () => {
    const m = encodeQr("https://example.com/#import=abc")!;
    const n = m.length;
    const finder = (x: number, y: number) => [0, 1, 2, 3, 4, 5, 6].map((i) => m[y][x + i]);
    expect(finder(0, 0)).toEqual(Array(7).fill(true));
    expect(finder(n - 7, 0)).toEqual(Array(7).fill(true));
    expect(finder(0, 2)).toEqual([true, false, true, true, true, false, true]);
    expect(m[n - 8][8]).toBe(true);
    expect(qrPath([[true, false]], 1)).toBe("M1 1h1v1h-1z");
  });
});
