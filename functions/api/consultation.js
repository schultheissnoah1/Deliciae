// Cloudflare Pages Function: receives the consultation form and emails it through Resend.
// Needs two secrets in the Cloudflare Pages project (Settings > Variables and secrets):
//   RESEND_API_KEY        a Resend key with sending access for deliciae-detailing.com
//   TURNSTILE_SECRET_KEY  the secret key of the Turnstile widget on the form
const TO = "contact@deliciae-detailing.com";
const FROM = "Deliciae Jet Detailing <website@deliciae-detailing.com>";
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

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
  const lines = [
    `Name: ${name}`,
    `Email: ${data.email}`,
    `Phone: ${data.code} ${data.phone}`,
    `Aircraft: ${data.aircraft || "-"}`,
    `Interior: ${data.interior || "-"}`,
    `Exterior: ${data.exterior || "-"}`,
    "",
    "Message:",
    data.message || "-",
  ].join("\n");

  const toNoah = await send(env, {
    from: FROM,
    to: [TO],
    reply_to: data.email,
    subject: `New consultation request – ${name}`,
    text: `A new request came in through deliciae-detailing.com.\n\n${lines}\n\nReply to this email to answer ${data.first} directly.`,
  });
  if (!toNoah) return reply(502, "Your request could not be sent. Please email us directly.");

  // Copy for the visitor; a failure here does not undo the request.
  await send(env, {
    from: FROM,
    to: [data.email],
    reply_to: TO,
    subject: "Your consultation request – Deliciae Jet Detailing",
    text: `Dear ${data.first},\n\nThank you for your request. We will be in contact shortly.\n\nA copy of what you sent us:\n\n${lines}\n\nDeliciae Jet Detailing\nVia Cantonale 176, 6537 Grono, Switzerland\n+41 79 600 87 71 · contact@deliciae-detailing.com`,
  }).catch(() => false);

  return reply(200, "Sent");
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
