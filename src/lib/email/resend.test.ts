import { afterEach, describe, expect, it, vi } from "vitest";

import { deliverVerificationCode, isEmailConfigured } from "@/lib/email/resend";

const environmentKeys = ["NODE_ENV", "RESEND_API_KEY", "EMAIL_FROM"] as const;
const originalEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
const mutableEnvironment = process.env as Record<string, string | undefined>;

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of environmentKeys) {
    const value = originalEnvironment[key];
    if (value === undefined) delete mutableEnvironment[key];
    else mutableEnvironment[key] = value;
  }
});

describe("Resend email delivery", () => {
  it("uses a local development code only when email is not configured", async () => {
    mutableEnvironment.NODE_ENV = "development";
    delete mutableEnvironment.RESEND_API_KEY;
    delete mutableEnvironment.EMAIL_FROM;

    await expect(deliverVerificationCode("candidate@example.com", "123456")).resolves.toEqual({ delivered: false, developmentCode: "123456" });
    expect(isEmailConfigured()).toBe(false);
  });

  it("sends the verification code through Resend's HTTPS API", async () => {
    mutableEnvironment.RESEND_API_KEY = "re_test_key";
    mutableEnvironment.EMAIL_FROM = "GetResume AI <onboarding@resend.dev>";
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "email_123" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(deliverVerificationCode("candidate@example.com", "123456")).resolves.toEqual({ delivered: true });

    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(request).toMatchObject({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer re_test_key", "Content-Type": "application/json" }) });
    expect(JSON.parse(request.body as string)).toMatchObject({
      from: "GetResume AI <onboarding@resend.dev>",
      to: ["candidate@example.com"],
      subject: "Your GetResume AI verification code",
      text: expect.stringContaining("123456"),
    });
  });

  it("returns Resend's safe delivery error when the provider declines a message", async () => {
    mutableEnvironment.RESEND_API_KEY = "re_test_key";
    mutableEnvironment.EMAIL_FROM = "GetResume AI <onboarding@resend.dev>";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "The test sender can only send to its account owner." }), { status: 403 })));

    await expect(deliverVerificationCode("candidate@example.com", "123456")).rejects.toThrow("Email delivery failed: The test sender can only send to its account owner.");
  });
});
