import { describe, expect, it } from "vitest";

import { hashPassword, hashToken, randomOtp, verifyPassword } from "@/lib/auth/security";

describe("authentication security helpers", () => {
  it("hashes passwords with a unique salt and verifies the original value", async () => {
    const first = await hashPassword("a long password for test");
    const second = await hashPassword("a long password for test");
    expect(first).not.toBe(second);
    await expect(verifyPassword("a long password for test", first)).resolves.toBe(true);
    await expect(verifyPassword("not the right password", first)).resolves.toBe(false);
  });

  it("creates six-digit OTP values and one-way token hashes", () => {
    expect(randomOtp()).toMatch(/^\d{6}$/);
    expect(hashToken("hello")).toHaveLength(64);
    expect(hashToken("hello")).toBe(hashToken("hello"));
  });
});
