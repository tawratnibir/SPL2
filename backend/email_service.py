import logging
import smtplib
import ssl
from email.message import EmailMessage

from fastapi import HTTPException

from .app.config import SMTP_FROM, SMTP_HOST, SMTP_PASSWORD, SMTP_PORT, SMTP_USERNAME

logger = logging.getLogger(__name__)


def send_email(recipient: str, subject: str, body: str) -> None:
    if not SMTP_USERNAME or not SMTP_PASSWORD or not SMTP_FROM:
        raise HTTPException(
            status_code=503,
            detail="Email is not configured. Set the Gmail SMTP credentials in the backend environment.",
        )
    message = EmailMessage()
    message["From"] = SMTP_FROM
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as smtp:
            smtp.ehlo()
            smtp.starttls(context=ssl.create_default_context())
            smtp.ehlo()
            smtp.login(SMTP_USERNAME, SMTP_PASSWORD)
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        logger.exception("SMTP delivery failed for %s", recipient)
        raise HTTPException(status_code=503, detail="Could not send email. Check the Gmail SMTP settings.") from None
