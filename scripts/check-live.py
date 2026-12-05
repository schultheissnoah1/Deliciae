#!/usr/bin/env python3
"""Check that the deployed site, its domain, the consultation form and Resend all work.

Uses only the Python standard library. Run it from any computer after a deploy:

    # Site on Cloudflare Pages (works before the domain moves)
    python3 scripts/check-live.py --url https://deliciae.pages.dev

    # After the domain has moved: DNS, mail records, HTTPS and redirects too
    python3 scripts/check-live.py --url https://deliciae-detailing.com --domain deliciae-detailing.com

    # Also send one test email through Resend (needs the key in your shell, never in a file)
    RESEND_API_KEY=re_... python3 scripts/check-live.py --domain deliciae-detailing.com --send-test

Each check prints PASS, WARN, FAIL or SKIP. The script exits with 1 if anything FAILs.
WARN means "works, but should be improved"; SKIP means "not set up yet or not requested".
"""
import argparse
import json
import os
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

PAGES = ("", "aircraft-and-services/", "our-work/", "about/", "consultation/", "legal/")
SITE_NAME = "Deliciae Jet Detailing"
FORM_ENDPOINT = "api/consultation"
# Records that must survive the move, so contact@ keeps receiving mail (Google Workspace).
DEFAULT_MAIL_MX = "aspmx.l.google.com"
SECURITY_HEADERS = ("x-content-type-options", "referrer-policy", "x-frame-options", "strict-transport-security")
USER_AGENT = "deliciae-live-check/1.0"

results = []


def report(status, name, detail=""):
    results.append(status)
    print(f"{status:<4}  {name}" + (f"  ({detail})" if detail else ""))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url, method="GET", data=None, headers=None, follow=True, timeout=20):
    """Return (status, headers, body text, final url). Never raises for HTTP errors."""
    request = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": USER_AGENT, **(headers or {})})
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(request, timeout=timeout) as response:
            return response.status, response.headers, response.read().decode("utf-8", "replace"), response.geturl()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read().decode("utf-8", "replace"), url
    except (urllib.error.URLError, ssl.SSLError, TimeoutError, ConnectionError) as error:
        return 0, {}, str(getattr(error, "reason", error)), url


# ---------------------------------------------------------------- site

def check_site(base):
    base = base.rstrip("/") + "/"
    print(f"\n== Site: {base}")
    for page in PAGES:
        status, headers, body, final = fetch(base + page)
        name = "/" + page
        if status != 200:
            report("FAIL", f"page {name} loads", f"HTTP {status} {body[:80] if status == 0 else ''}".strip())
            continue
        problems = []
        if "text/html" not in headers.get("content-type", ""):
            problems.append("not served as HTML")
        if SITE_NAME not in body.split("</title>")[0]:
            problems.append("tab title is missing the site name")
        report("FAIL" if problems else "PASS", f"page {name} loads", ", ".join(problems))
        if page == "":
            home_headers, home_body = headers, body

    if "home_body" not in locals():
        return
    for asset in ("assets/css/deliciae.css", "assets/js/state.js", "assets/js/consultation.js",
                  "assets/fonts/manrope.woff2", "assets/img/jet-mark-champagne.svg"):
        status = fetch(base + asset)[0]
        report("PASS" if status == 200 else "FAIL", f"file /{asset}", "" if status == 200 else f"HTTP {status}")

    cache = home_headers.get("cache-control", "")
    if "no-cache" in cache or "max-age=0" in cache or "must-revalidate" in cache:
        report("PASS", "new versions show straight away", f"cache-control: {cache}")
    else:
        report("WARN", "new versions show straight away", f"HTML cache-control is '{cache or 'not set'}'; add site/_headers")
    missing = [h for h in SECURITY_HEADERS if not home_headers.get(h)]
    report("WARN" if missing else "PASS", "security headers", ("missing: " + ", ".join(missing)) if missing else "")

    status = fetch(base + "this-page-does-not-exist-" + "x" * 8 + "/")[0]
    report("PASS" if status == 404 else "WARN", "unknown pages return 404", f"HTTP {status}")


def check_https(domain):
    print(f"\n== HTTPS and redirects: {domain}")
    for host in (domain, "www." + domain):
        status, headers, body, _ = fetch(f"http://{host}/", follow=False)
        location = headers.get("location", "") if headers else ""
        ok = status in (301, 302, 307, 308) and location.startswith("https://")
        report("PASS" if ok else "FAIL", f"http://{host} redirects to https", f"HTTP {status} -> {location or body[:60]}")
    status, headers, body, final = fetch(f"https://www.{domain}/")
    ok = status == 200 and urllib.parse.urlsplit(final).hostname == domain
    report("PASS" if ok else "WARN", f"www.{domain} ends up on {domain}", f"HTTP {status}, landed on {final}")
    status, _, body, _ = fetch(f"https://{domain}/")
    report("PASS" if status == 200 else "FAIL", f"https://{domain} loads", f"HTTP {status} {body[:60] if status == 0 else ''}".strip())


# ---------------------------------------------------------------- DNS

def dns(doh, name, rtype):
    """Ask a DNS-over-HTTPS resolver. Returns a list of answer strings (None if the lookup failed)."""
    url = f"{doh}?{urllib.parse.urlencode({'name': name, 'type': rtype})}"
    status, _, body, _ = fetch(url, headers={"Accept": "application/dns-json"})
    if status != 200:
        return None
    try:
        data = json.loads(body)
    except ValueError:
        return None
    want = {"A": 1, "NS": 2, "CNAME": 5, "MX": 15, "TXT": 16, "AAAA": 28, "DS": 43}[rtype]
    return [a["data"].strip('"').replace('" "', "").lower() for a in data.get("Answer", []) if a.get("type") == want]


def check_dns(domain, doh, mail_mx):
    print(f"\n== DNS: {domain}")
    ns = dns(doh, domain, "NS")
    if ns is None:
        report("FAIL", "DNS lookup works", f"could not query {doh}")
        return
    on_cf = bool(ns) and all(n.rstrip(".").endswith(".ns.cloudflare.com") for n in ns)
    report("PASS" if on_cf else "FAIL", "nameservers are Cloudflare's", ", ".join(ns) or "none")

    addresses = (dns(doh, domain, "A") or []) + (dns(doh, domain, "AAAA") or [])
    squarespace = [a for a in addresses if a.startswith("198.49.23.") or a.startswith("198.185.159.")]
    if not addresses:
        report("FAIL", "domain points to a server", "no A/AAAA record")
    elif squarespace:
        report("FAIL", "domain points to Cloudflare Pages, not Squarespace", ", ".join(squarespace))
    else:
        report("PASS", "domain points to a server", ", ".join(addresses[:3]))
    www = dns(doh, "www." + domain, "CNAME") or []
    if any("squarespace" in w for w in www):
        report("FAIL", "www points to Cloudflare Pages, not Squarespace", ", ".join(www))

    mx = dns(doh, domain, "MX") or []
    report("PASS" if any(mail_mx in m for m in mx) else "FAIL", "mailbox MX records kept (contact@ receives mail)",
           ", ".join(sorted(mx)) or "no MX records")

    txt = dns(doh, domain, "TXT") or []
    spf = [t for t in txt if t.startswith("v=spf1")]
    if len(spf) > 1:
        report("FAIL", "one SPF record for the main domain", f"{len(spf)} found; merge them into one")
    elif not spf:
        report("WARN", "SPF for the main domain (mail from contact@ not marked as spam)", "none; add v=spf1 include:_spf.google.com ~all")
    else:
        report("PASS", "SPF for the main domain", spf[0])
    google_dkim = dns(doh, "google._domainkey." + domain, "TXT") or []
    report("PASS" if any("p=" in t for t in google_dkim) else "WARN", "Google Workspace DKIM",
           "" if google_dkim else "none; turn on DKIM in Google Admin > Apps > Gmail > Authenticate email")

    # Resend's sending records: older setups use Amazon SES (amazonses.com) directly; newer ones
    # point "send" at Resend's own servers (a CNAME to *.rmta.net) that carry the MX and SPF.
    RESEND_HOSTS = ("amazonses.com", "amazonaws.com", "rmta.net")
    send_cname = dns(doh, "send." + domain, "CNAME") or []
    send_mx = dns(doh, "send." + domain, "MX") or []
    report("PASS" if any(h in r for r in send_cname + send_mx for h in RESEND_HOSTS) else "FAIL",
           "Resend MX record (send.)", ", ".join(send_cname + send_mx) or "missing")
    send_txt = dns(doh, "send." + domain, "TXT") or []
    spf_ok = any(t.startswith("v=spf1") and any(h in t for h in RESEND_HOSTS) for t in send_txt) \
        or any("rmta.net" in c for c in send_cname)
    report("PASS" if spf_ok else "FAIL", "Resend SPF record (send.)",
           ", ".join(send_txt) or ("handled by Resend through " + send_cname[0] if send_cname else "missing"))
    dkim = dns(doh, "resend._domainkey." + domain, "TXT") or []
    report("PASS" if any("p=" in t for t in dkim) else "FAIL", "Resend DKIM record (resend._domainkey)",
           "" if dkim else "missing (if it shows as a CNAME/proxied, set it to DNS only)")
    dmarc = dns(doh, "_dmarc." + domain, "TXT") or []
    report("PASS" if any(t.startswith("v=dmarc1") for t in dmarc) else "WARN", "DMARC record (_dmarc)",
           dmarc[0] if dmarc else "none; add v=DMARC1; p=none; once mail is confirmed working")
    ds = dns(doh, domain, "DS") or []
    report("PASS" if ds else "WARN", "DNSSEC", "on" if ds else "off; turn on in Cloudflare after the move, then add the DS record at Squarespace")


# ---------------------------------------------------------------- form

def check_form(base):
    base = base.rstrip("/") + "/"
    print(f"\n== Consultation form: {base}{FORM_ENDPOINT}")
    status, _, page, _ = fetch(base + "consultation/")
    if "challenges.cloudflare.com/turnstile" in page:
        report("PASS", "spam check (Turnstile) is on the form page")
    else:
        report("WARN", "spam check (Turnstile) is on the form page", "not found; the form email step is not deployed yet")

    status, headers, body, _ = fetch(base + FORM_ENDPOINT)
    if status == 404:
        report("SKIP", "form endpoint", "not deployed yet (404)")
        return
    report("PASS" if status == 405 else "FAIL", "GET is refused", f"HTTP {status}")

    def post(fields):
        data = urllib.parse.urlencode(fields).encode()
        return fetch(base + FORM_ENDPOINT, "POST", data, {"Content-Type": "application/x-www-form-urlencoded", "Origin": base.rstrip("/")})

    status, _, body, _ = post({})
    report("PASS" if status == 400 else "FAIL", "an empty request is refused", f"HTTP {status}")

    filled = {"fn": "Live", "ln": "Check", "em": "delivered@resend.dev", "ph-cc": "+41", "ph": "790000000",
              "interior": "LV-1", "exterior": "", "msg": "Automated check - please ignore.", "consent": "on"}
    status, _, body, _ = post({**filled, "cf-turnstile-response": ""})
    ok = status in (400, 403, 422)
    report("PASS" if ok else "FAIL", "a request without the spam check is refused", f"HTTP {status}" + ("" if ok else " - spam protection is not working"))
    status, _, body, _ = post({**filled, "consent": "", "cf-turnstile-response": "x"})
    report("PASS" if status in (400, 403, 422) else "FAIL", "a request without consent is refused", f"HTTP {status}")
    leaked = "re_" in body and "api" in body.lower()
    report("FAIL" if leaked else "PASS", "error replies don't expose secrets")


# ---------------------------------------------------------------- Resend

def resend_call(api, key, method, path, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    status, _, body, _ = fetch(api + path, method, data, {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        return status, json.loads(body)
    except ValueError:
        return status, {"message": body[:120]}


def check_resend(domain, api, send_test):
    print(f"\n== Resend: {domain}")
    key = os.environ.get("RESEND_API_KEY", "")
    if not key:
        report("SKIP", "Resend API", "set RESEND_API_KEY in your shell to run these checks")
        return
    status, data = resend_call(api, key, "GET", "/domains")
    if status == 200:
        match = [d for d in data.get("data", []) if d.get("name") == domain]
        if not match:
            report("FAIL", "domain added in Resend", f"{domain} not in this team")
        else:
            state = match[0].get("status")
            report("PASS" if state == "verified" else "FAIL", "domain verified in Resend", f"status: {state}")
    elif status in (401, 403):
        report("SKIP", "domain verified in Resend", "this key can only send (that's correct for the site); check the Domains page instead")
    else:
        report("FAIL", "Resend API reachable", f"HTTP {status}: {data.get('message', '')}")

    if not send_test:
        report("SKIP", "test email", "add --send-test to send one")
        return
    status, data = resend_call(api, key, "POST", "/emails", {
        "from": f"Deliciae website <website@{domain}>",
        "to": ["delivered@resend.dev"],
        "subject": "Deliciae live check",
        "text": "Automated check from scripts/check-live.py.",
    })
    ok = status == 200 and data.get("id")
    report("PASS" if ok else "FAIL", "Resend accepts a test email from the domain",
           f"id {data.get('id')}" if ok else f"HTTP {status}: {data.get('message', data)}")


# ---------------------------------------------------------------- main

def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--url", help="site address, e.g. https://deliciae.pages.dev or https://deliciae-detailing.com")
    parser.add_argument("--domain", help="the client's domain, e.g. deliciae-detailing.com (adds DNS, mail and HTTPS checks)")
    parser.add_argument("--send-test", action="store_true", help="send one email through Resend to its test inbox")
    parser.add_argument("--mail-mx", default=DEFAULT_MAIL_MX, help="part of the mailbox MX host that must stay (default: %(default)s)")
    parser.add_argument("--doh", default="https://cloudflare-dns.com/dns-query", help=argparse.SUPPRESS)
    parser.add_argument("--resend-api", default="https://api.resend.com", help=argparse.SUPPRESS)
    parser.add_argument("--skip-https", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if not args.url and not args.domain:
        parser.error("give --url, --domain, or both")

    results.clear()
    if args.url:
        check_site(args.url)
    if args.domain:
        check_dns(args.domain, args.doh, args.mail_mx)
        if not args.skip_https and (not args.url or urllib.parse.urlsplit(args.url).hostname == args.domain):
            check_https(args.domain)
    if args.url:
        check_form(args.url)
    if args.domain:
        check_resend(args.domain, args.resend_api, args.send_test)

    counts = {s: results.count(s) for s in ("PASS", "WARN", "FAIL", "SKIP")}
    print("\n" + "  ".join(f"{k} {v}" for k, v in counts.items()))
    return 1 if counts["FAIL"] else 0


if __name__ == "__main__":
    sys.exit(main())
