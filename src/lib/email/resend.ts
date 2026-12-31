type ResendError = {
  message?: string;
  name?: string;
};

const resendEmailEndpoint = "https://api.resend.com/emails";

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    "\"": "&quot;",
  })[character] || character);
}

async function providerMessage(response: Response) {
  try {
    const payload = await response.json() as ResendError;
    return payload.message || payload.name || "Resend did not accept the message.";
  } catch {
    return "Resend did not accept the message.";
  }
}

export function isEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

export async function deliverVerificationCode(email: string, code: string, purpose: "verify_email" | "reset_password" = "verify_email") {
  if (!isEmailConfigured()) {
    if (process.env.NODE_ENV === "development") {
      return { delivered: false, developmentCode: code };
    }
    throw new Error("Email delivery is not configured. Add RESEND_API_KEY and EMAIL_FROM to the server environment.");
  }

  const response = await fetch(resendEmailEndpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "User-Agent": "GetResumeAI/1.0",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [email],
      subject: purpose === "reset_password" ? "Your GetResume AI password reset code" : "Your GetResume AI verification code",
      text: "Your " + (purpose === "reset_password" ? "password reset" : "verification") + " code is " + code + ". It expires in 10 minutes.",
      html: "<p>Your GetResume AI " + (purpose === "reset_password" ? "password reset" : "verification") + " code is:</p><p style=\"font-size:28px;font-weight:700;letter-spacing:4px\">" + escapeHtml(code) + "</p><p>It expires in 10 minutes. If you did not request this code, you can ignore this email.</p>",
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error("Email delivery failed: " + await providerMessage(response));
  }

  return { delivered: true };
}
