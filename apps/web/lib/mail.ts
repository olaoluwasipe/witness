import nodemailer from "nodemailer";

export async function sendMail(input: { to: string; subject: string; text: string; html: string }) {
  const driver = (process.env.MAIL_DRIVER ?? "").toLowerCase();
  if (driver === "resend") {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.MAIL_FROM;
    if (!key || !from) {
      throw new Error("RESEND_API_KEY and MAIL_FROM are required");
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(detail || "Could not send email");
    }
    return;
  }

  if (driver === "smtp") {
    const from = process.env.MAIL_FROM;
    const host = process.env.SMTP_HOST;
    if (!from || !host) {
      throw new Error("SMTP_HOST and MAIL_FROM are required");
    }
    const port = Number(process.env.SMTP_PORT ?? "587");
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth:
        process.env.SMTP_USER && process.env.SMTP_PASS
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
    });
    await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
    return;
  }

  console.info(`[mail] ${input.subject} → ${input.to}\n${input.text}`);
}
