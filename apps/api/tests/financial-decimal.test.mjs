import { describe, expect, it } from "vitest";
import { formatUsdNano, parseUsdNano } from "../scripts/financial-decimal.mjs";

describe("canonical USD nanodollars", () => {
  it.each([
    ["0.003968725", 3_968_725n],
    ["0.250000000", 250_000_000n],
    ["0.057000000", 57_000_000n],
    ["0.006000000", 6_000_000n],
    ["0.004750000", 4_750_000n],
    ["1.000000000", 1_000_000_000n],
    ["0.189031275", 189_031_275n],
    ["0.183031275", 183_031_275n],
  ])("preserves the exact amount %s", (decimal, nanos) => {
    expect(parseUsdNano(decimal)).toBe(nanos);
    expect(formatUsdNano(nanos)).toBe(decimal);
  });

  it.each([0n, 6_000_000n, 3_968_725n, 250_000_000n, 2n ** 255n - 1n])(
    "round-trips %s",
    (amount) => {
      expect(parseUsdNano(formatUsdNano(amount))).toBe(amount);
    },
  );

  it("preserves adjacent integers beyond Number's safe range", () => {
    expect(parseUsdNano("9007199.254740993")).toBe(9_007_199_254_740_993n);
    expect(
      parseUsdNano("9007199.254740993") - parseUsdNano("9007199.254740992"),
    ).toBe(1n);
  });

  it.each([
    "0.00396872",
    "0.0039687250",
    "0.003968725000",
    "-0.003968725",
    "+0.003968725",
    "0.00396872e0",
    "3.968725e-3",
    ".003968725",
    "00.003968725",
    "0,003968725",
    "1,000.000000000",
    " 0.003968725",
    "0.003968725 ",
    "0.003968725\n",
    0.003968725,
  ])("rejects %j", (value) => {
    expect(() => parseUsdNano(value)).toThrow();
  });

  it("rejects negative or non-bigint formatting inputs", () => {
    expect(() => formatUsdNano(-1n)).toThrow();
    expect(() => formatUsdNano(1)).toThrow();
  });

  it("retains the historical arithmetic fixture exactly", () => {
    const remaining =
      parseUsdNano("0.250000000") -
      parseUsdNano("0.003968725") -
      parseUsdNano("0.057000000");
    expect(remaining).toBe(189_031_275n);
    expect(formatUsdNano(remaining)).toBe("0.189031275");
    const afterScreen = remaining - parseUsdNano("0.006000000");
    expect(afterScreen).toBe(183_031_275n);
    expect(formatUsdNano(afterScreen)).toBe("0.183031275");
  });
});
