import hashlib
import logging
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request, Response
from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from .app.config import APP_BASE_URL, GOOGLE_CLIENT_ID
from .database import connect
from .profile_photos import photo_url
from .email_service import send_email
from .schemas import (
    AccountInput,
    ChangePasswordInput,
    GoogleLoginInput,
    LoginInput,
    ResendVerificationInput,
    UsernameInput,
    VerifyEmailInput,
)
from .security import (
    authenticated_user,
    clean_email,
    create_session,
    password_hash,
    password_matches,
    signed_in_user,
)

router = APIRouter()
logger = logging.getLogger(__name__)
VERIFICATION_MINUTES = 20
VERIFICATION_RESEND_SECONDS = 60


@router.get("/api/config")
def public_auth_config(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"google_client_id": GOOGLE_CLIENT_ID or None}


def _public_user(user):
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "username": user["username"],
        "email_verified": bool(user["email_verified"]),
        "photo_url": photo_url(user["id"], user["photo_version"]) if 'photo_version' in user.keys() else None,
    }


def _new_verification_token(db, user_id: int) -> str:
    latest = db.execute(
        """SELECT created_at FROM email_verification_tokens WHERE user_id=?
           ORDER BY created_at DESC LIMIT 1""", (user_id,)
    ).fetchone()
    if latest and db.execute(
        "SELECT julianday('now') - julianday(?) < ?",
        (latest["created_at"], VERIFICATION_RESEND_SECONDS / 86400),
    ).fetchone()[0]:
        raise HTTPException(status_code=429, detail="Wait a minute before requesting another verification email")

    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    expires_at = (datetime.now(timezone.utc) + timedelta(minutes=VERIFICATION_MINUTES)).isoformat()
    db.execute("DELETE FROM email_verification_tokens WHERE user_id=?", (user_id,))
    db.execute(
        "INSERT INTO email_verification_tokens (token_hash,user_id,expires_at) VALUES (?,?,?)",
        (digest, user_id, expires_at),
    )
    return token


def _send_verification(email: str, token: str) -> None:
    url = f"{APP_BASE_URL}/verify-email?token={quote(token)}"
    send_email(
        email,
        "Verify your TaskCraft email",
        f"Open this link to verify your TaskCraft account:\n\n{url}\n\n"
        f"The link expires in {VERIFICATION_MINUTES} minutes. If you did not create this account, ignore this email.",
    )


@router.post("/api/register", status_code=201)
def register(data: AccountInput):
    email = clean_email(data.email)
    username = data.username.strip().lower()
    with connect() as db:
        if db.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        if db.execute("SELECT 1 FROM users WHERE username=? COLLATE NOCASE", (username,)).fetchone():
            raise HTTPException(status_code=409, detail="That username is already taken")
        try:
            result = db.execute(
                """INSERT INTO users (name,username,email,password_hash,email_verified)
                   VALUES (?,?,?,?,0)""",
                (data.name, username, email, password_hash(data.password)),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="That email or username is already in use") from exc
        user_id = result.lastrowid
        token = _new_verification_token(db, user_id)
    _send_verification(email, token)
    return {"email": email, "message": "Check your email for a verification link."}


@router.post("/api/login")
def login(data: LoginInput, response: Response):
    email = clean_email(data.email)
    with connect() as db:
        user = db.execute(
            "SELECT id,name,email,username,password_hash,email_verified,photo_version FROM users WHERE email=?",
            (email,),
        ).fetchone()
        if user is None or not user["password_hash"] or not password_matches(data.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Email or password is incorrect")
        if not user["email_verified"]:
            raise HTTPException(status_code=403, detail="Verify your email before logging in")
        create_session(db, response, user["id"])
        return _public_user(user)


@router.post("/api/auth/google")
def google_login(data: GoogleLoginInput, response: Response):
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured")
    try:
        info = google_id_token.verify_oauth2_token(
            data.credential, google_requests.Request(), GOOGLE_CLIENT_ID
        )
    except ValueError:
        raise HTTPException(status_code=401, detail="Google credential is invalid or expired") from None
    except GoogleAuthError as exc:
        logger.exception("Google sign-in verification failed")
        raise HTTPException(status_code=503, detail="Google sign-in could not be verified right now") from exc
    except Exception as exc:
        logger.exception("Google sign-in verification failed")
        raise HTTPException(status_code=503, detail="Google sign-in could not be verified right now") from exc

    if info.get("email_verified") not in (True, "true") or not info.get("email") or not info.get("sub"):
        raise HTTPException(status_code=401, detail="Google did not provide a verified email address")
    email = clean_email(str(info["email"]))
    google_sub = str(info["sub"])
    with connect() as db:
        user = db.execute("SELECT * FROM users WHERE google_sub=?", (google_sub,)).fetchone()
        if user is None:
            user = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
            if user is None:
                result = db.execute(
                    """INSERT INTO users (name,email,password_hash,google_sub,email_verified)
                       VALUES (?,?, '', ?,1)""",
                    (str(info.get("name") or email.split("@", 1)[0])[:80], email, google_sub),
                )
                user = db.execute("SELECT * FROM users WHERE id=?", (result.lastrowid,)).fetchone()
            else:
                if user["google_sub"] and user["google_sub"] != google_sub:
                    raise HTTPException(status_code=409, detail="This email is linked to another Google account")
                db.execute(
                    "UPDATE users SET google_sub=?,email_verified=1 WHERE id=?",
                    (google_sub, user["id"]),
                )
                user = db.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        create_session(db, response, user["id"])
        return _public_user(user)


@router.post("/api/verify-email")
def verify_email(data: VerifyEmailInput, request: Request, response: Response):
    digest = hashlib.sha256(data.token.encode()).hexdigest()
    with connect() as db:
        row = db.execute(
            """SELECT t.user_id,t.expires_at,u.id,u.name,u.email,u.username,u.email_verified
               FROM email_verification_tokens t JOIN users u ON u.id=t.user_id
               WHERE t.token_hash=?""", (digest,)
        ).fetchone()
        if row is None or datetime.fromisoformat(row["expires_at"]) <= datetime.now(timezone.utc):
            if row is not None:
                db.execute("DELETE FROM email_verification_tokens WHERE token_hash=?", (digest,))
            raise HTTPException(status_code=400, detail="Verification link is invalid or expired")
        db.execute("UPDATE users SET email_verified=1 WHERE id=?", (row["user_id"],))
        db.execute("DELETE FROM email_verification_tokens WHERE token_hash=?", (digest,))
        create_session(db, response, row["user_id"])
        user = db.execute("SELECT * FROM users WHERE id=?", (row["user_id"],)).fetchone()
        return _public_user(user)


@router.post("/api/verify-email/resend")
def resend_verification(data: ResendVerificationInput):
    email = clean_email(data.email)
    token = None
    with connect() as db:
        user = db.execute("SELECT id,email_verified FROM users WHERE email=?", (email,)).fetchone()
        if user is not None and not user["email_verified"]:
            try:
                token = _new_verification_token(db, user["id"])
            except HTTPException as exc:
                # Keep resend responses indistinguishable for unknown, verified,
                # and recently emailed addresses.
                if exc.status_code != 429:
                    raise
    if token:
        _send_verification(email, token)
    return {"message": "If the account needs verification, a link has been sent."}


@router.post("/api/complete-profile")
def complete_profile(data: UsernameInput, request: Request):
    username = data.username.strip().lower()
    with connect() as db:
        user = authenticated_user(request, db)
        if not user["email_verified"]:
            raise HTTPException(status_code=403, detail="Verify your email before completing your profile")
        if user["username"]:
            raise HTTPException(status_code=409, detail="This account already has a username")
        try:
            db.execute("UPDATE users SET username=? WHERE id=?", (username, user["id"]))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail="That username is already taken") from exc
        updated = db.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        return _public_user(updated)


@router.get("/api/users/search")
def search_users(request: Request, q: str):
    with connect() as db:
        user = signed_in_user(request, db)
        query = q.strip().lstrip("@").lower()
        if len(query) < 2:
            return []
        escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        rows = db.execute(
            """SELECT id,name,username FROM users WHERE id<>? AND email_verified=1
               AND username LIKE ? ESCAPE '\\'
               ORDER BY username COLLATE NOCASE LIMIT 10""",
            (user["id"], f"{escaped}%"),
        ).fetchall()
        return [dict(row) for row in rows]


@router.post("/api/logout", status_code=204)
def logout(request: Request, response: Response):
    token = request.cookies.get("taskcraft_session")
    if token:
        with connect() as db:
            db.execute("DELETE FROM sessions WHERE token = ?", (token,))
    response.delete_cookie("taskcraft_session", httponly=True, samesite="lax")


@router.get("/api/me")
def me(request: Request):
    with connect() as db:
        user = authenticated_user(request, db)
        if not user["email_verified"]:
            raise HTTPException(status_code=403, detail="Verify your email before continuing")
        return {**_public_user(user), "has_password": bool(user["password_hash"])}


@router.post("/api/change-password")
def change_password(data: ChangePasswordInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        if user["password_hash"]:
            if not data.current_password:
                raise HTTPException(status_code=422, detail="Enter your current password")
            if not password_matches(data.current_password, user["password_hash"]):
                raise HTTPException(status_code=401, detail="Current password is incorrect")
        db.execute("UPDATE users SET password_hash=? WHERE id=?",
                   (password_hash(data.new_password), user["id"]))
        session_token = request.cookies.get("taskcraft_session")
        db.execute("DELETE FROM sessions WHERE user_id=? AND token<>?",
                   (user["id"], session_token or ""))
        return {"message": "Password updated", "has_password": True}
