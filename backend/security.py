import hashlib
import secrets

from fastapi import HTTPException, Request, Response

from .database import connect

SESSION_COOKIE = "taskcraft_session"


def password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return salt.hex() + ":" + digest.hex()


def password_matches(password: str, saved_hash: str) -> bool:
    salt_hex, expected = saved_hash.split(":")
    actual = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), bytes.fromhex(salt_hex), 310_000
    ).hex()
    return secrets.compare_digest(actual, expected)


def clean_email(email: str) -> str:
    normalized = email.strip().lower()
    if "@" not in normalized or normalized.startswith("@") or normalized.endswith("@"):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    return normalized


def signed_in_user(request: Request, db):
    token = request.cookies.get(SESSION_COOKIE)
    if token is None:
        raise HTTPException(status_code=401, detail="Please log in")
    user = db.execute(
        "SELECT id, name, email FROM users WHERE id = "
        "(SELECT user_id FROM sessions WHERE token = ?)",
        (token,),
    ).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Please log in")
    return user


def current_user(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        return {"id": user["id"], "name": user["name"], "email": user["email"]}


def create_session(db, response: Response, user_id: int):
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, user_id))
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        samesite="lax",
        max_age=60 * 60 * 24 * 14,
    )


def require_team_member(db, user_id: int, team_id: int):
    membership = db.execute(
        "SELECT role FROM team_members WHERE user_id = ? AND team_id = ?",
        (user_id, team_id),
    ).fetchone()
    if membership is None:
        raise HTTPException(status_code=404, detail="Team not found")
    return membership["role"]


def require_project_member(db, user_id: int, project_id: int):
    project = db.execute(
        """SELECT projects.id, projects.name, projects.team_id
           FROM projects
           JOIN team_members ON team_members.team_id = projects.team_id
           WHERE projects.id = ? AND team_members.user_id = ?""",
        (project_id, user_id),
    ).fetchone()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project
