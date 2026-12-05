"""Offline tests for scripts/check-live.py.

They run the checks against a local fake of the site, DNS-over-HTTPS and the Resend API,
so they prove the checks catch real problems without touching the internet.

    python3 -m unittest discover -s tests
"""
import contextlib
import importlib.util
import io
import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("check_live", ROOT / "scripts" / "check-live.py")
check_live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_live)

DOMAIN = "deliciae-detailing.com"
GOOD_DNS = {
    (DOMAIN, "NS"): ["ada.ns.cloudflare.com.", "bob.ns.cloudflare.com."],
    (DOMAIN, "A"): ["172.66.44.1"],
    (DOMAIN, "MX"): ["1 aspmx.l.google.com.", "5 alt1.aspmx.l.google.com."],
    (DOMAIN, "TXT"): ['"v=spf1 include:_spf.google.com ~all"', '"google-site-verification=abc"'],
    ("google._domainkey." + DOMAIN, "TXT"): ['"v=DKIM1; k=rsa; p=MIIBgoogle"'],
    ("send." + DOMAIN, "MX"): ["10 feedback-smtp.eu-west-1.amazonses.com."],
    ("send." + DOMAIN, "TXT"): ['"v=spf1 include:amazonses.com ~all"'],
    ("resend._domainkey." + DOMAIN, "TXT"): ['"p=MIGfMA0resend"'],
    ("_dmarc." + DOMAIN, "TXT"): ['"v=DMARC1; p=none;"'],
    (DOMAIN, "DS"): ["2371 13 2 abcdef"],
}
TYPES = {"A": 1, "NS": 2, "CNAME": 5, "MX": 15, "TXT": 16, "AAAA": 28, "DS": 43}


def page(title="Deliciae Jet Detailing", turnstile=True):
    script = '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" defer></script>' if turnstile else ""
    return f"<!doctype html><html><head><title>{title}</title>{script}</head><body>ok</body></html>"


class Fake:
    """Settings the fake server reads; each test changes what it needs."""
    def __init__(self):
        self.dns = dict(GOOD_DNS)
        self.html_headers = {"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin",
                             "X-Frame-Options": "DENY", "Strict-Transport-Security": "max-age=31536000"}
        self.missing = set()           # paths that return 404
        self.titles = {}               # path -> title
        self.endpoint = "secure"       # secure | open | absent
        self.resend_status = "verified"
        self.resend_key_full = True
        self.sent = []


class Handler(BaseHTTPRequestHandler):
    fake: Fake = None

    def log_message(self, *args):
        pass

    def reply(self, status, body="", headers=None, ctype="text/html; charset=utf-8"):
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        f, url = self.fake, urlsplit(self.path)
        if url.path == "/dns-query":
            q = parse_qs(url.query)
            name, rtype = q["name"][0], q["type"][0]
            answers = [{"name": name + ".", "type": TYPES[rtype], "data": d} for d in f.dns.get((name, rtype), [])]
            return self.reply(200, json.dumps({"Status": 0, "Answer": answers}), ctype="application/dns-json")
        if url.path == "/resend/domains":
            if not self.headers.get("Authorization", "").startswith("Bearer re_"):
                return self.reply(401, '{"message":"bad key"}', ctype="application/json")
            if not f.resend_key_full:
                return self.reply(401, '{"name":"restricted_api_key"}', ctype="application/json")
            return self.reply(200, json.dumps({"data": [{"name": DOMAIN, "status": f.resend_status}]}), ctype="application/json")
        if url.path == "/api/consultation":
            return self.reply(404 if f.endpoint == "absent" else 405, "Method not allowed", {"Allow": "POST"})
        path = url.path.lstrip("/")
        if path in f.missing or path.startswith("this-page-does-not-exist"):
            return self.reply(404, "not found")
        if path.endswith("/") or path == "":
            title = f.titles.get(path, "Deliciae Jet Detailing")
            return self.reply(200, page(title, turnstile=f.endpoint != "absent"), f.html_headers)
        return self.reply(200, "asset", ctype="application/octet-stream")

    def do_POST(self):
        f, url = self.fake, urlsplit(self.path)
        body = self.rfile.read(int(self.headers.get("Content-Length", 0))).decode()
        if url.path == "/resend/emails":
            f.sent.append(json.loads(body))
            return self.reply(200, '{"id":"em_123"}', ctype="application/json")
        if url.path == "/api/consultation":
            if f.endpoint == "absent":
                return self.reply(404, "")
            fields = {k: v[0] for k, v in parse_qs(body, keep_blank_values=True).items()}
            required = ("fn", "ln", "em", "ph", "consent")
            if any(not fields.get(k) for k in required):
                return self.reply(400, '{"error":"missing fields"}', ctype="application/json")
            if f.endpoint == "secure" and fields.get("cf-turnstile-response") != "real-token":
                return self.reply(403, '{"error":"spam check failed"}', ctype="application/json")
            return self.reply(200, '{"ok":true}', ctype="application/json")
        return self.reply(404, "")


class CheckLiveTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        Handler.fake = Fake()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        Handler.fake = self.fake = Fake()
        os.environ.pop("RESEND_API_KEY", None)

    def run_checks(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = check_live.main(["--doh", self.base + "/dns-query", "--resend-api", self.base + "/resend", "--skip-https", *args])
        return code, out.getvalue()

    def line(self, output, name):
        found = [l for l in output.splitlines() if name in l]
        self.assertTrue(found, f"no line for {name!r} in:\n{output}")
        return found[0]

    # -- everything set up correctly
    def test_healthy_setup_passes(self):
        os.environ["RESEND_API_KEY"] = "re_test"
        code, out = self.run_checks("--url", self.base, "--domain", DOMAIN, "--send-test")
        self.assertEqual(code, 0, out)
        statuses = {l.split()[0] for l in out.splitlines() if l[:4] in ("PASS", "WARN", "FAIL", "SKIP")}
        self.assertEqual(statuses, {"PASS"}, out)
        self.assertEqual(self.fake.sent[0]["to"], ["delivered@resend.dev"])
        self.assertTrue(self.fake.sent[0]["from"].endswith(f"@{DOMAIN}>"))

    # -- site
    def test_missing_page_fails(self):
        self.fake.missing.add("our-work/")
        code, out = self.run_checks("--url", self.base)
        self.assertEqual(code, 1)
        self.assertTrue(self.line(out, "page /our-work/").startswith("FAIL"))

    def test_wrong_tab_title_fails(self):
        self.fake.titles["about/"] = "About · Deliciae"
        code, out = self.run_checks("--url", self.base)
        self.assertIn("site name", self.line(out, "page /about/"))
        self.assertEqual(code, 1)

    def test_missing_asset_fails(self):
        self.fake.missing.add("assets/js/consultation.js")
        code, out = self.run_checks("--url", self.base)
        self.assertTrue(self.line(out, "consultation.js").startswith("FAIL"))

    def test_caching_and_security_headers_warn(self):
        self.fake.html_headers = {"Cache-Control": "public, max-age=600"}
        code, out = self.run_checks("--url", self.base)
        self.assertTrue(self.line(out, "new versions show").startswith("WARN"))
        self.assertTrue(self.line(out, "security headers").startswith("WARN"))

    def test_unreachable_site_fails(self):
        code, out = self.run_checks("--url", "http://127.0.0.1:9/")
        self.assertEqual(code, 1)
        self.assertTrue(self.line(out, "page / loads").startswith("FAIL"))

    # -- DNS
    def test_not_yet_on_cloudflare(self):
        self.fake.dns[(DOMAIN, "NS")] = ["ns-cloud-d1.googledomains.com."]
        self.fake.dns[(DOMAIN, "A")] = ["198.49.23.144"]
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertTrue(self.line(out, "nameservers").startswith("FAIL"))
        self.assertTrue(self.line(out, "not Squarespace").startswith("FAIL"))

    def test_lost_mailbox_records_fail(self):
        self.fake.dns[(DOMAIN, "MX")] = []
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertTrue(self.line(out, "mailbox MX").startswith("FAIL"))

    def test_two_spf_records_fail(self):
        self.fake.dns[(DOMAIN, "TXT")] = ['"v=spf1 include:_spf.google.com ~all"', '"v=spf1 include:amazonses.com ~all"']
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertTrue(self.line(out, "one SPF record").startswith("FAIL"))

    def test_missing_resend_records_fail(self):
        for key in [("send." + DOMAIN, "MX"), ("send." + DOMAIN, "TXT"), ("resend._domainkey." + DOMAIN, "TXT")]:
            self.fake.dns.pop(key)
        code, out = self.run_checks("--domain", DOMAIN)
        for name in ("Resend MX", "Resend SPF", "Resend DKIM"):
            self.assertTrue(self.line(out, name).startswith("FAIL"), name)

    def test_resend_records_on_rmta_pass(self):
        self.fake.dns.pop(("send." + DOMAIN, "MX")); self.fake.dns.pop(("send." + DOMAIN, "TXT"))
        self.fake.dns[("send." + DOMAIN, "CNAME")] = ["send.forge.rmta.net."]
        self.fake.dns[("send." + DOMAIN, "MX")] = ["10 feedback.forge.rmta.net."]
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertEqual(code, 0, out)
        self.assertTrue(self.line(out, "Resend MX").startswith("PASS"))
        self.assertTrue(self.line(out, "Resend SPF").startswith("PASS"))

    def test_mail_hygiene_warns_only(self):
        self.fake.dns[(DOMAIN, "TXT")] = ['"google-site-verification=abc"']
        for key in [("_dmarc." + DOMAIN, "TXT"), (DOMAIN, "DS"), ("google._domainkey." + DOMAIN, "TXT")]:
            self.fake.dns.pop(key)
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertEqual(code, 0, out)
        for name in ("SPF for the main domain", "Google Workspace DKIM", "DMARC", "DNSSEC"):
            self.assertTrue(self.line(out, name).startswith("WARN"), name)

    # -- form
    def test_form_not_deployed_is_skipped(self):
        self.fake.endpoint = "absent"
        code, out = self.run_checks("--url", self.base)
        self.assertTrue(self.line(out, "form endpoint").startswith("SKIP"))
        self.assertTrue(self.line(out, "Turnstile").startswith("WARN"))

    def test_form_without_spam_check_fails(self):
        self.fake.endpoint = "open"
        code, out = self.run_checks("--url", self.base)
        self.assertEqual(code, 1)
        self.assertIn("spam protection is not working", self.line(out, "without the spam check"))

    # -- Resend
    def test_resend_skipped_without_key(self):
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertTrue(self.line(out, "Resend API").startswith("SKIP"))

    def test_unverified_domain_fails(self):
        os.environ["RESEND_API_KEY"] = "re_test"
        self.fake.resend_status = "pending"
        code, out = self.run_checks("--domain", DOMAIN)
        self.assertTrue(self.line(out, "domain verified").startswith("FAIL"))

    def test_sending_only_key_is_fine(self):
        os.environ["RESEND_API_KEY"] = "re_test"
        self.fake.resend_key_full = False
        code, out = self.run_checks("--domain", DOMAIN, "--send-test")
        self.assertEqual(code, 0, out)
        self.assertTrue(self.line(out, "domain verified").startswith("SKIP"))
        self.assertTrue(self.line(out, "test email").startswith("PASS"))


if __name__ == "__main__":
    unittest.main()
