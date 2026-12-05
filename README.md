# Deliciae

This repository contains the source for the [Deliciae website](https://www.deliciae-detailing.com/). Site files live in `site/`.

## Hosting and previews

The site is built and served by **Cloudflare Pages** (project `deliciae`): `main` is the live site at https://deliciae-detailing.com, and every other branch gets its own preview at `https://<branch>.deliciae.pages.dev`. For example, the branch `feature/seo-basics` becomes https://feature-seo-basics.deliciae.pages.dev. The link also appears in the **Cloudflare Pages** check on each pull request. The consultation form's email is sent by `functions/api/consultation.js`, which uses the `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY` secrets set in the Cloudflare project.

GitHub Actions only builds the site and runs `scripts/check-site.py` on pull requests (`.github/workflows/check-site.yml`).

## Project status

See [issue #10](https://github.com/schultheissnoah1/Deliciae/issues/10) for the original site scope.

## Checking the live site

`scripts/check-live.py` checks the deployed site, the domain's DNS, the consultation form and Resend. It needs only Python 3 and prints PASS, WARN, FAIL or SKIP for each check; it exits with an error if anything fails.

The easiest way to run it is from GitHub: **Actions → Check live site → Run workflow**, then fill in the site address and domain. To include a test email, the repository owner adds a `RESEND_API_KEY` secret (Settings → Secrets and variables → Actions) and ticks **Send one test email**.

From a terminal in the repository:

```sh
# Site on Cloudflare Pages, before the domain moves
python3 scripts/check-live.py --url https://deliciae.pages.dev

# After the domain moves: also DNS, mail records, HTTPS and redirects
python3 scripts/check-live.py --url https://deliciae-detailing.com --domain deliciae-detailing.com

# Also send one email through Resend to its test inbox (key only in your shell, never in a file)
RESEND_API_KEY=re_... python3 scripts/check-live.py --domain deliciae-detailing.com --send-test
```

What it checks:

| Area | Checks |
|---|---|
| Site | every page loads with the right tab title; CSS, scripts, fonts and logo load; HTML isn't cached for long; security headers; unknown pages return 404 |
| Domain | nameservers are Cloudflare's; the domain and `www` no longer point to Squarespace; `http://` and `www` redirect to `https://deliciae-detailing.com` |
| Mailbox | Google Workspace MX records are still there (contact@ keeps receiving mail); one SPF record; Google DKIM; DMARC; DNSSEC |
| Resend | the `send` MX and SPF records (Amazon SES or Resend's own `rmta.net` servers) and the `resend._domainkey` DKIM record exist; the domain is verified; a test email is accepted |
| Form | Turnstile is on the form page; the endpoint refuses GET, empty requests, requests without the spam check and requests without consent |

The checks are tested offline against a fake site, DNS and Resend: `python3 -m unittest discover -s tests`.

### By hand, after each form change

The script can't solve the spam check, so once per release also:

1. Open the consultation page in a private window, fill it in with your own email and send it.
2. Within a minute, contact@deliciae-detailing.com receives the request, with every field and the chosen levels, and **Reply** goes to the address you entered.
3. The page shows the thank-you message, and the email is in Resend → Emails as *Delivered*.
4. Send the form again with the spam check blocked (for example, with a content blocker on): it must show an error, and no email arrives.
