const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

const escapeHtml = (text) =>
  String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

async function sendEmail({ to, subject, html }) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;

  if (!apiKey || !senderEmail) {
    throw new Error("BREVO_API_KEY ou BREVO_SENDER_EMAIL manquant");
  }
  console.log("Brevo API key présente :", !!apiKey);
console.log("Sender email présent :", !!senderEmail);
console.log("Sender email :", senderEmail);
  const res = await fetch(BREVO_URL, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: {
        name: process.env.BREVO_SENDER_NAME || "SagaTask",
        email: senderEmail,
      },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Brevo ${res.status} : ${detail}`);
  }
}

async function sendVerificationEmail(to, name, code, expiresInMinutes = 10) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #1a1a1a;">
      <h2 style="margin: 0 0 12px;">Bienvenue sur SagaTask${name ? ", " + escapeHtml(name) : ""} !</h2>
      <p>Voici ton code de vérification :</p>
      <p style="font-size: 34px; font-weight: bold; letter-spacing: 8px; background: #f3f2ef; padding: 16px; text-align: center; border-radius: 10px; margin: 16px 0;">
        ${escapeHtml(code)}
      </p>
      <p>Il est valable ${expiresInMinutes} minutes. Si tu n'es pas à l'origine de cette inscription, ignore simplement ce message.</p>
    </div>
  `;

  await sendEmail({
    to,
    subject: `${code} est ton code de vérification SagaTask`,
    html,
  });
}

module.exports = { sendEmail, sendVerificationEmail };