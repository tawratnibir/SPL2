import hashlib
import secrets

from fastapi import HTTPException, Request, Response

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


def authenticated_user(request: Request, db):
    token = request.cookies.get(SESSION_COOKIE)
    if token is None:
        raise HTTPException(status_code=401, detail="Please log in")
    user = db.execute(
        "SELECT id, name, email, username, password_hash, email_verified, photo_version FROM users WHERE id = "
        "(SELECT user_id FROM sessions WHERE token = ?)",
        (token,),
    ).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Please log in")
    return user


def signed_in_user(request: Request, db):
    user = authenticated_user(request, db)
    if not user["email_verified"]:
        raise HTTPException(status_code=403, detail="Verify your email before continuing")
    if not user["username"]:
        raise HTTPException(status_code=409, detail="Choose a unique username to finish setting up your account")
    return user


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
        """SELECT projects.id, projects.name, projects.team_id, projects.organization_id
           FROM projects WHERE projects.id = ? AND (
             EXISTS (SELECT 1 FROM project_members pm
                     WHERE pm.project_id = projects.id AND pm.user_id = ?)
             OR EXISTS (SELECT 1 FROM project_teams pt
                        JOIN team_members tm ON tm.team_id = pt.team_id
                        WHERE pt.project_id = projects.id AND tm.user_id = ?)
             OR (projects.team_id IS NOT NULL AND EXISTS (
                        SELECT 1 FROM team_members tm
                        WHERE tm.team_id = projects.team_id AND tm.user_id = ?))
           )""",
        (project_id, user_id, user_id, user_id),
    ).fetchone()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


def require_project_manager(db, user_id: int, project_id: int):
    project = db.execute(
        """SELECT id, name, team_id, organization_id FROM projects
           WHERE id = ? AND EXISTS (
             SELECT 1 FROM project_members
             WHERE project_id = projects.id AND user_id = ? AND role = 'project_manager'
           )""",
        (project_id, user_id),
    ).fetchone()
    if project is None:
        raise HTTPException(status_code=403, detail="Only a project manager can do that")
    return project


def is_project_manager(db, user_id: int, project_id: int) -> bool:
    return db.execute(
        """SELECT 1 FROM project_members
           WHERE project_id = ? AND user_id = ? AND role = 'project_manager'""",
        (project_id, user_id),
    ).fetchone() is not None


def can_add_work_item(db, user_id: int, project_id: int) -> bool:
    project = require_project_member(db, user_id, project_id)
    if is_project_manager(db, user_id, project_id):
        return True
    policy = db.execute(
        "SELECT allow_work_item_creation FROM projects WHERE id = ?", (project_id,)
    ).fetchone()["allow_work_item_creation"]
    if policy == "team_members":
        return True
    return db.execute(
        """SELECT 1 FROM team_members tm
           JOIN project_teams pt ON pt.team_id = tm.team_id
           WHERE pt.project_id = ? AND tm.user_id = ? AND tm.role = 'team_lead'
           UNION SELECT 1 FROM team_members tm
           WHERE tm.team_id = ? AND tm.user_id = ? AND tm.role = 'team_lead'
           LIMIT 1""",
        (project_id, user_id, project["team_id"], user_id),
    ).fetchone() is not None
