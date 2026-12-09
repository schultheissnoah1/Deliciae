// Cloudflare Pages Function: receives the consultation form and emails it through Resend.
// Needs two secrets in the Cloudflare Pages project (Settings > Variables and secrets):
//   RESEND_API_KEY        a Resend key with sending access for deliciae-detailing.com
//   TURNSTILE_SECRET_KEY  the secret key of the Turnstile widget on the form
const TO = "contact@deliciae-detailing.com";
const FROM = "Deliciae Jet Detailing <website@deliciae-detailing.com>";
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

// HTML version of the copy sent to the client (the plain-text version is sent alongside it).
// The email to Noah stays plain text.
// Tables and inline styles only, so it looks the same in Gmail, Outlook and Apple Mail.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const FOOTER_TEXT = "Deliciae Jet Detailing\n\nHEADQUARTERS\nVia Cantonale 176\n6537 Grono, Switzerland\n\nMAIN BASE\nLSZA Lugano Airport\n\n+41 79 600 87 71\ncontact@deliciae-detailing.com";
const SERIF = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
function emailHtml({ eyebrow, title, intro, label, rows, message }) {
  const cell = `font-family:${SANS};font-size:15px;line-height:1.5;padding:12px 0;border-bottom:1px solid #E6DCCB;vertical-align:top`;
  const detail = rows.map(([k, v]) => `<tr><td style="${cell};color:#8A7A6E;width:96px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;padding-top:14px">${esc(k)}</td><td style="${cell};color:#2A1E20">${String(v).split(", ").map(esc).join("<br>")}</td></tr>`).join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:0;background:#F1EBE1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1EBE1"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#F8F3EA">
<tr><td style="background:#170A0C;padding:26px 32px"><div style="font-family:${SERIF};font-size:22px;letter-spacing:.32em;color:#F8F3EA">DELICIAE</div><div style="font-family:'Courier New',monospace;font-size:11px;letter-spacing:.42em;color:#C8A97E;margin-top:4px">JET DETAILING</div></td></tr>
<tr><td style="padding:36px 32px 8px"><div style="font-family:${SANS};font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#6E1A2A">${esc(eyebrow)}</div><div style="font-family:${SERIF};font-size:30px;line-height:1.2;color:#2A1E20;margin:10px 0 14px">${esc(title)}</div><div style="font-family:${SANS};font-size:16px;line-height:1.6;color:#4A3F41">${esc(intro)}</div></td></tr>
<tr><td style="padding:16px 32px 0">${label ? `<div style="font-family:${SANS};font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#8A7A6E;margin:12px 0 4px">${esc(label)}</div>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${detail}</table></td></tr>
<tr><td style="padding:22px 32px 0"><div style="font-family:${SANS};font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#8A7A6E;margin-bottom:8px">Message</div><div style="font-family:${SANS};font-size:15px;line-height:1.6;color:#2A1E20;white-space:pre-wrap">${esc(message || "-")}</div></td></tr>
<tr><td style="padding:22px 32px 30px"><div style="border-top:1px solid #E6DCCB;padding-top:20px;font-family:${SANS};font-size:13px;line-height:1.7;color:#8A7A6E"><span style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#2A1E20">Deliciae Jet Detailing</span><br><br><span style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#6E1A2A">Headquarters</span><br>Via Cantonale 176<br>6537 Grono, Switzerland<br><br><span style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#6E1A2A">Main base</span><br>LSZA Lugano Airport<br><br><a href="tel:+41796008771" style="color:#8A7A6E;text-decoration:none">+41 79 600 87 71</a><br><a href="mailto:contact@deliciae-detailing.com" style="color:#6E1A2A">contact@deliciae-detailing.com</a></div></td></tr>
</table></td></tr></table></body></html>`;
}

function reply(status, message) {
  return new Response(JSON.stringify({ ok: status === 200, message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function send(env, mail) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      // Resend refuses requests without a User-Agent, and Workers send none by default.
      "User-Agent": "deliciae-website/1.0",
    },
    body: JSON.stringify(mail),
  });
  if (!res.ok) console.error("Resend refused the email", res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

export async function onRequestPost({ request, env }) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return reply(400, "Please fill in the form.");
  }
  const field = (name, max = 200) => String(form.get(name) || "").replace(/\r/g, "").trim().slice(0, max);
  const data = {
    first: field("fn"), last: field("ln"), email: field("em"),
    code: field("ph-cc", 8), phone: field("ph", 40),
    aircraft: ["Private jet", "Helicopter"].includes(field("aircraft")) ? field("aircraft") : "", interior: field("interior", 400), exterior: field("exterior", 400), message: field("msg", 5000),
  };
  if (!data.first || !data.last || !data.phone || !EMAIL.test(data.email)) {
    return reply(400, "Please fill in all fields marked with *.");
  }
  if (field("consent") !== "on") return reply(400, "Please agree to the Privacy Policy and Terms & Conditions.");

  const token = field("cf-turnstile-response", 4096);
  if (!token) return reply(403, "The spam check did not load. Please reload the page and try again.");
  const check = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET_KEY || "",
      response: token,
      remoteip: request.headers.get("CF-Connecting-IP") || "",
    }),
  }).then((r) => r.json()).catch(() => ({ success: false }));
  if (!check.success) return reply(403, "The spam check failed. Please reload the page and try again.");

  if (!env.RESEND_API_KEY) return reply(503, "Sending is not available right now. Please email us directly.");

  const name = `${data.first} ${data.last}`;
  const rows = [
    ["Name", name],
    ["Email", data.email],
    ["Phone", `${data.code} ${data.phone}`],
    ["Aircraft", data.aircraft || "-"],
    ["Interior", data.interior || "-"],
    ["Exterior", data.exterior || "-"],
  ];
  const lines = [...rows.map(([k, v]) => `${k}: ${v}`), "", "Message:", data.message || "-"].join("\n");
  const now = new Date();
  const zurich = (o) => now.toLocaleString("en-GB", { timeZone: "Europe/Zurich", ...o });
  const when = `${zurich({ day: "numeric", month: "long", year: "numeric" })} ${zurich({ hour: "2-digit", minute: "2-digit", hour12: false })}`;

  const toNoah = await send(env, {
    from: FROM,
    to: [TO],
    reply_to: data.email,
    subject: `Consultation Request | ${name} ${data.aircraft}`.trim(),
    text: `New consultation request on ${when}\n\n${name}\n\nA new request came in through deliciae-detailing.com.\n\n${lines}\n\nReply to this email to answer ${data.first} directly.`,
  });
  if (!toNoah) return reply(502, "Your request could not be sent. Please email us directly.");

  // Copy for the visitor; a failure here does not undo the request.
  const thanks = "Thank you for your request. We will be in contact within one business day.";
  await send(env, {
    from: FROM,
    to: [data.email],
    bcc: [TO], // Noah gets the same copy the client sees
    reply_to: TO,
    subject: "Consultation Request to Deliciae Jet Detailing",
    text: `Dear ${data.first},\n\n${thanks}\n\nA copy of what you sent us:\n\n${lines}\n\n${FOOTER_TEXT}`,
    html: emailHtml({
      eyebrow: "Your consultation request",
      title: `Dear ${data.first},`,
      intro: thanks,
      label: "A copy of what you sent us",
      rows, message: data.message,
    }),
  }).catch(() => false);

  return reply(200, "Sent");
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
