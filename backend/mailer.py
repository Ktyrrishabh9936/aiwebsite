import asyncio
import html
import logging
import os
import re
import smtplib
from email.utils import formataddr
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

logger = logging.getLogger("mailer")


def _smtp_configured():
    return all(os.environ.get(key) for key in ("SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"))


def frontend_url():
    return os.environ.get("FRONTEND_URL", "http://localhost:3000").rstrip("/")


def admin_notify_email():
    return os.environ.get("ADMIN_NOTIFY_EMAIL", "rishabh@arevei.com")


BRAND_SENDER = "SalesMars by Arevei"


def sender_name():
    """The name on SalesMars's own emails. The old "AI Manager" setting is ignored."""
    name = (os.environ.get("SMTP_FROM_NAME") or "").strip()
    return BRAND_SENDER if not name or name.lower() in ("ai manager", "salesmars") else name


def from_header():
    name = sender_name()
    email_address = os.environ.get("SMTP_FROM", "")
    return formataddr((name, email_address)) if name else email_address


# ---------------- One layout for every email ----------------
# Colours are the SalesMars tokens (frontend/src/styles/salesmars.css). Email clients
# ignore CSS variables, so the values are written out as solid colours.
FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
# "salesmars": emails to owners and team members, the app's dark look.
# "business": emails a business sends to its own leads and customers, headed by the business name.
THEMES = {
    "salesmars": {"scheme": "dark", "page": "#100806", "card": "#1D1411", "border": "#3A2A23", "rule": "#2C1B15",
                  "text": "#F5F0E8", "muted": "#B9A99C", "faint": "#817268", "accent": "#FF5A1F", "link": "#FF7A45", "on_accent": "#100806"},
    "business": {"scheme": "light", "page": "#F5F0E8", "card": "#FFFFFF", "border": "#E4DACB", "rule": "#EFE8DC",
                 "text": "#1D1411", "muted": "#6F6258", "faint": "#817268", "accent": "#1D1411", "link": "#B23A0E", "on_accent": "#FFFFFF"},
}
SM = THEMES["salesmars"]
P = 'style="margin:0 0 14px"'


def safe_accent(value):
    """A stored brand colour, only when it is a plain hex colour."""
    value = str(value or "").strip()
    return value if re.fullmatch(r"#[0-9a-fA-F]{6}", value) else ""


def _text_on(colour):
    r, g, b = (int(colour[i:i + 2], 16) for i in (1, 3, 5))
    return "#100806" if (r * 299 + g * 587 + b * 114) / 1000 > 150 else "#FFFFFF"


def _plain_text(html_body):
    """A readable text part for clients that do not show HTML."""
    text = re.sub(r"(?is)<(style|head|title)\b.*?</\1>", "", html_body)
    text = re.sub(r'(?is)<div[^>]*data-preheader[^>]*>.*?</div>', "", text)
    text = re.sub(r'(?is)<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', lambda m: m.group(2) if m.group(1) in m.group(2) else f"{m.group(2)} ({m.group(1)})", text)
    text = re.sub(r"(?i)<br\s*/?>|</(p|h1|h2|tr|li|div|table)>", "\n", text)
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    lines = [" ".join(line.split()) for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip() or "Please view this email in an HTML-capable email client."


def detail_table(rows, theme="salesmars"):
    """Label and value rows, e.g. the details of a request."""
    t = THEMES[theme]
    cells = "".join(
        f'<tr><td style="padding:10px 12px 10px 0;border-bottom:1px solid {t["rule"]};color:{t["muted"]};font-size:14px;line-height:20px;vertical-align:top;width:34%">{html.escape(str(label))}</td>'
        f'<td style="padding:10px 0;border-bottom:1px solid {t["rule"]};color:{t["text"]};font-size:14px;line-height:20px;font-weight:600;word-break:break-word">{html.escape(str(value if value not in (None, "") else "—"))}</td></tr>'
        for label, value in rows)
    return f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 6px">{cells}</table>'


def _button(label, url, t):
    safe_url = html.escape(url, quote=True)
    return f"""
            <tr><td style="padding:22px 0 4px">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
                <td bgcolor="{t['accent']}" style="background:{t['accent']};border-radius:10px;mso-padding-alt:13px 24px">
                  <a href="{safe_url}" target="_blank" style="display:inline-block;padding:13px 24px;font-family:{FONT};font-size:15px;line-height:20px;font-weight:700;color:{t['on_accent']};text-decoration:none;border-radius:10px;mso-padding-alt:0">{html.escape(label)}</a>
                </td>
              </tr></table>
            </td></tr>
            <tr><td style="padding:14px 0 0;color:{t['faint']};font-size:12px;line-height:18px">If the button does not work, paste this link into your browser:<br>
              <a href="{safe_url}" style="color:{t['link']};word-break:break-all">{safe_url}</a></td></tr>"""


def _layout(*, theme, header_html, body_html, title="", eyebrow="", cta_label=None, cta_url=None, footer_html="", preheader="", accent=""):
    t = dict(THEMES[theme])
    accent = safe_accent(accent)
    if accent:
        t.update(accent=accent, on_accent=_text_on(accent))
    preheader = preheader or " ".join(html.unescape(re.sub(r"<[^>]+>", " ", body_html)).split())[:140]
    eyebrow_row = f'<tr><td style="color:{t["link"] if theme == "salesmars" else t["muted"]};font-size:11px;line-height:16px;font-weight:700;letter-spacing:.12em;text-transform:uppercase">{html.escape(eyebrow)}</td></tr>' if eyebrow else ""
    title_row = f'<tr><td><h1 style="margin:{"8px" if eyebrow else "0"} 0 16px;font-family:{FONT};font-size:24px;line-height:32px;font-weight:700;color:{t["text"]}">{html.escape(title)}</h1></td></tr>' if title else ""
    cta = _button(cta_label, cta_url, t) if cta_label and cta_url else ""
    bar = f'<tr><td height="4" bgcolor="{t["accent"]}" style="height:4px;line-height:4px;font-size:0;background:{t["accent"]}">&nbsp;</td></tr>' if accent or theme == "salesmars" else ""
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="{t['scheme']}">
    <meta name="supported-color-schemes" content="{t['scheme']}">
    <title>{html.escape(title or eyebrow or "")}</title>
    <style>
      :root {{ color-scheme: {t['scheme']}; supported-color-schemes: {t['scheme']}; }}
      @media (max-width:480px) {{ .em-pad {{ padding:22px 18px !important; }} .em-page {{ padding:16px 8px !important; }} h1 {{ font-size:21px !important; line-height:28px !important; }} }}
    </style>
  </head>
  <body bgcolor="{t['page']}" style="margin:0;padding:0;background:{t['page']};font-family:{FONT};color:{t['text']};-webkit-text-size-adjust:100%">
    <div data-preheader="1" style="display:none;max-height:0;overflow:hidden;opacity:0;color:{t['page']};font-size:1px;line-height:1px">{html.escape(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="{t['page']}" style="background:{t['page']}">
      <tr><td class="em-page" align="center" style="padding:32px 16px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto">
          <tr><td style="padding:0 4px 18px">{header_html}</td></tr>
          <tr><td bgcolor="{t['card']}" style="background:{t['card']};border:1px solid {t['border']};border-radius:14px;overflow:hidden">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
              {bar}
              <tr><td class="em-pad" style="padding:30px 32px">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  {eyebrow_row}
                  {title_row}
                  <tr><td style="font-family:{FONT};color:{t['text']};font-size:15px;line-height:24px">{body_html}</td></tr>
                  {cta}
                </table>
              </td></tr>
            </table>
          </td></tr>
          <tr><td style="padding:18px 4px 0;font-family:{FONT};color:{t['faint']};font-size:12px;line-height:18px">{footer_html}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>"""


PUBLIC_APP_URL = "https://ainativemanager.vercel.app"


def email_logo_url():
    """The SalesMars mark (frontend/public/email-logo.png) as an absolute address a mail client can load.

    EMAIL_LOGO_URL overrides it. Otherwise it is served by the web app at FRONTEND_URL; a local
    FRONTEND_URL (localhost) cannot be reached from an inbox, so the public app address is used.
    """
    override = os.environ.get("EMAIL_LOGO_URL", "").strip()
    if override:
        return override
    base = frontend_url()
    if re.search(r"//(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|/|$)", base):
        base = PUBLIC_APP_URL
    return f"{base}/email-logo.png"


def _wordmark():
    """SalesMars header: the real mark (orange planet with its ring) and the name, as in the site's emails."""
    logo = html.escape(email_logo_url(), quote=True)
    return (f'<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>'
            f'<td width="32" style="width:32px;vertical-align:middle"><img src="{logo}" width="32" height="32" alt="SalesMars" '
            f'style="display:block;width:32px;height:32px;border:0;outline:none;text-decoration:none;border-radius:7px"></td>'
            f'<td style="padding-left:10px;vertical-align:middle;font-family:{FONT};font-size:20px;line-height:24px;font-weight:800;'
            f'letter-spacing:-.02em;color:{SM["text"]}">SalesMars</td></tr></table>')


def _base_email(title, eyebrow, body_html, cta_label=None, cta_url=None, *, preheader="", footer=""):
    """An email to an owner or team member, in the SalesMars look."""
    footer_html = html.escape(footer) if footer else "Sent by SalesMars (salesmars.si), by Arevei. If you did not request this, you can ignore it."
    return _layout(theme="salesmars", header_html=_wordmark(), title=title, eyebrow=eyebrow, body_html=body_html,
                   cta_label=cta_label, cta_url=cta_url, footer_html=footer_html, preheader=preheader)


def business_email(business_name, body_html, *, footer="", title="", accent="", preheader="", cta_label=None, cta_url=None):
    """An email a business sends to its own lead or customer. Headed by the business name, never by SalesMars."""
    t = THEMES["business"]
    header = f'<div style="font-family:{FONT};font-size:18px;line-height:24px;font-weight:700;color:{t["text"]}">{html.escape(business_name or "")}</div>'
    return _layout(theme="business", header_html=header, title=title, body_html=body_html, cta_label=cta_label, cta_url=cta_url,
                   footer_html=html.escape(footer), preheader=preheader, accent=accent)


def reset_password_email(name, reset_url):
    safe_name = html.escape(name or "there")
    body = f"""
      <p {P}>Hi {safe_name},</p>
      <p {P}>We received a request to reset your SalesMars password. This secure link expires in 30 minutes and can be used once.</p>
      <p style="margin:0">If this was not you, no action is needed and your current password will keep working.</p>
    """
    return _base_email("Reset your password", "Account security", body, "Reset password", reset_url)


def admin_new_user_email(user):
    body = f'<p {P}>A new user created a SalesMars account.</p>' + detail_table(
        [("Name", user.get("name") or "Unknown"), ("Email", user.get("email") or ""), ("Created", user.get("created_at", ""))])
    return _base_email("New account created", "Admin notification", body)


def _send_email_sync(to_email, subject, html_body):
    if not _smtp_configured():
        logger.warning("SMTP is not configured; skipped email to %s", to_email)
        return
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = from_header()
    msg["To"] = to_email
    msg.attach(MIMEText(_plain_text(html_body), "plain"))
    msg.attach(MIMEText(html_body, "html"))
    port = int(os.environ.get("SMTP_PORT", "465"))
    with smtplib.SMTP_SSL(os.environ["SMTP_HOST"], port, timeout=15) as server:
        server.login(os.environ["SMTP_USER"], os.environ["SMTP_PASS"])
        server.sendmail(os.environ["SMTP_FROM"], [to_email], msg.as_string())


async def send_email(to_email, subject, html_body):
    await asyncio.to_thread(_send_email_sync, to_email, subject, html_body)


def send_email_background(to_email, subject, html_body):
    """Send without making the request wait. On Lambda the email gets its own run, which finishes."""
    from background_jobs import on_lambda, dispatch
    if on_lambda() and dispatch("send_email", to_email=to_email, subject=subject, html_body=html_body) == "invoked":
        return

    async def runner():
        try:
            await send_email(to_email, subject, html_body)
        except Exception:
            logger.exception("Failed to send email to %s", to_email)

    asyncio.create_task(runner())
