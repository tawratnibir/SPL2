import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request

from .app.config import APP_BASE_URL
from .database import connect
from .email_service import send_email
from .schemas import (
    AcceptInvitationInput,
    InvitationInput,
    LeaveOrganizationInput,
    OrganizationInput,
    TeamInput,
)
from .security import clean_email, require_team_member, signed_in_user

router = APIRouter()


def _remove_team_membership(db, user_id: int, team_id: int):
    membership = db.execute(
        "SELECT role FROM team_members WHERE user_id=? AND team_id=?", (user_id, team_id)
    ).fetchone()
    if membership is None:
        raise HTTPException(status_code=404, detail="Team membership not found")
    promoted = None
    if membership["role"] == "team_lead" and not db.execute(
        "SELECT 1 FROM team_members WHERE team_id=? AND role='team_lead' AND user_id<>?",
        (team_id, user_id),
    ).fetchone():
        successor = db.execute(
            """SELECT tm.user_id,u.name,u.username FROM team_members tm
               JOIN users u ON u.id=tm.user_id
               WHERE tm.team_id=? AND tm.user_id<>? ORDER BY tm.user_id LIMIT 1""",
            (team_id, user_id),
        ).fetchone()
        if successor:
            db.execute("UPDATE team_members SET role='team_lead' WHERE team_id=? AND user_id=?",
                       (team_id, successor["user_id"]))
            promoted = {"name": successor["name"], "username": successor["username"]}
    db.execute("DELETE FROM team_members WHERE user_id=? AND team_id=?", (user_id, team_id))
    return promoted


@router.post("/api/organizations", status_code=201)
def create_organization(data: OrganizationInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        organization = db.execute(
            "INSERT INTO organizations (name, owner_id) VALUES (?, ?)",
            (data.name, user["id"]),
        )
        team_id = None
        if data.team_name:
            team = db.execute(
                "INSERT INTO teams (organization_id, name) VALUES (?, ?)",
                (organization.lastrowid, data.team_name),
            )
            team_id = team.lastrowid
            db.execute(
                "INSERT INTO team_members (user_id, team_id, role) VALUES (?, ?, 'team_lead')",
                (user["id"], team_id),
            )
        return {
            "organization_id": organization.lastrowid,
            "team_id": team_id,
            "organization": data.name,
            "team": data.team_name,
        }


@router.get("/api/teams")
def list_teams(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        teams = db.execute(
            """SELECT teams.id, teams.name, organizations.name AS organization,
                      team_members.role
               FROM team_members
               JOIN teams ON teams.id = team_members.team_id
               JOIN organizations ON organizations.id = teams.organization_id
               WHERE team_members.user_id = ?
               ORDER BY organizations.name, teams.name""",
            (user["id"],),
        ).fetchall()
        return [dict(team) for team in teams]


@router.post("/api/organizations/{organization_id}/teams", status_code=201)
def create_team(organization_id: int, data: TeamInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        organization = db.execute("SELECT owner_id FROM organizations WHERE id=?", (organization_id,)).fetchone()
        if organization is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        allowed = organization["owner_id"] == user["id"] or db.execute(
            """SELECT 1 FROM team_members tm JOIN teams t ON t.id=tm.team_id
               WHERE t.organization_id=? AND tm.user_id=? AND tm.role='team_lead'""",
            (organization_id, user["id"]),
        ).fetchone() is not None
        if not allowed:
            raise HTTPException(status_code=403, detail="Only an organization owner or team lead can create a team")
        result = db.execute("INSERT INTO teams (organization_id,name) VALUES (?,?)", (organization_id, data.name))
        db.execute("INSERT INTO team_members (user_id,team_id,role) VALUES (?,?,'team_lead')", (user["id"], result.lastrowid))
        return {"id": result.lastrowid, "name": data.name, "organization_id": organization_id}


@router.get("/api/workspace-context")
def workspace_context(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        teams = db.execute(
            """SELECT t.id,t.name,o.id AS organization_id,o.name AS organization,
                      tm.role FROM team_members tm JOIN teams t ON t.id=tm.team_id
               JOIN organizations o ON o.id=t.organization_id
               WHERE tm.user_id=? ORDER BY o.name,t.name""", (user["id"],)
        ).fetchall()
        organizations = db.execute(
            """SELECT DISTINCT o.id,o.name,
                  (o.owner_id=?) AS is_owner,
                  (o.owner_id=? OR EXISTS (SELECT 1 FROM teams t JOIN team_members tm
                    ON tm.team_id=t.id WHERE t.organization_id=o.id AND tm.user_id=?
                    AND tm.role='team_lead')) AS can_create_team
               FROM organizations o
               WHERE o.owner_id=? OR EXISTS (SELECT 1 FROM teams t JOIN team_members tm
                 ON tm.team_id=t.id WHERE t.organization_id=o.id AND tm.user_id=?)
               ORDER BY o.name""", (user["id"], user["id"], user["id"], user["id"], user["id"])
        ).fetchall()
        return {"teams": [dict(row) for row in teams], "organizations": [dict(row) for row in organizations]}


@router.get("/api/organizations/{organization_id}/members")
def organization_members(organization_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        organization = db.execute(
            "SELECT owner_id FROM organizations WHERE id=?", (organization_id,)
        ).fetchone()
        if organization is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        is_member = db.execute(
            """SELECT 1 FROM teams t JOIN team_members tm ON tm.team_id=t.id
               WHERE t.organization_id=? AND tm.user_id=? LIMIT 1""",
            (organization_id, user["id"]),
        ).fetchone()
        if organization["owner_id"] != user["id"] and not is_member:
            raise HTTPException(status_code=403, detail="You are not a member of this organization")
        members = db.execute(
            """SELECT DISTINCT u.id,u.name,u.username FROM users u
               JOIN team_members tm ON tm.user_id=u.id
               JOIN teams t ON t.id=tm.team_id
               WHERE t.organization_id=? AND u.id<>?
               ORDER BY u.name,u.id""",
            (organization_id, user["id"]),
        ).fetchall()
        return [dict(row) for row in members]


@router.post("/api/organizations/{organization_id}/leave")
def leave_organization(
    organization_id: int, data: LeaveOrganizationInput, request: Request
):
    with connect() as db:
        user = signed_in_user(request, db)
        organization = db.execute(
            "SELECT owner_id FROM organizations WHERE id=?", (organization_id,)
        ).fetchone()
        if organization is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        is_owner = organization["owner_id"] == user["id"]
        memberships = db.execute(
            """SELECT tm.team_id FROM team_members tm JOIN teams t ON t.id=tm.team_id
               WHERE tm.user_id=? AND t.organization_id=? ORDER BY tm.team_id""",
            (user["id"], organization_id),
        ).fetchall()
        if not is_owner and not memberships:
            raise HTTPException(status_code=404, detail="Organization membership not found")
        if is_owner:
            if data.transfer_to_user_id is None:
                raise HTTPException(status_code=409, detail="Transfer organization ownership before leaving")
            successor = db.execute(
                """SELECT 1 FROM users u JOIN team_members tm ON tm.user_id=u.id
                   JOIN teams t ON t.id=tm.team_id
                   WHERE u.id=? AND u.email_verified=1 AND t.organization_id=?""",
                (data.transfer_to_user_id, organization_id),
            ).fetchone()
            if data.transfer_to_user_id == user["id"] or not successor:
                raise HTTPException(status_code=422, detail="Choose another verified member of this organization")
            db.execute("UPDATE organizations SET owner_id=? WHERE id=?",
                       (data.transfer_to_user_id, organization_id))
        promoted = []
        for membership in memberships:
            new_lead = _remove_team_membership(db, user["id"], membership["team_id"])
            if new_lead:
                promoted.append(new_lead)
        return {"message": "Left organization", "promoted_team_leads": promoted}


@router.post("/api/teams/{team_id}/leave")
def leave_team(team_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        team = db.execute("SELECT id FROM teams WHERE id=?", (team_id,)).fetchone()
        if team is None:
            raise HTTPException(status_code=404, detail="Team not found")
        promoted = _remove_team_membership(db, user["id"], team_id)
        return {"message": "Left team", "promoted_team_lead": promoted}


@router.post("/api/teams/{team_id}/invitations", status_code=201)
def invite_to_team(team_id: int, data: InvitationInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        role = require_team_member(db, user["id"], team_id)
        if role != "team_lead":
            raise HTTPException(status_code=403, detail="Only a team lead can invite members")
        team = db.execute("SELECT name FROM teams WHERE id=?", (team_id,)).fetchone()
        if team is None:
            raise HTTPException(status_code=404, detail="Team not found")
        if data.username:
            recipient = db.execute(
                "SELECT id,email,name,username FROM users WHERE username=? COLLATE NOCASE AND email_verified=1",
                (data.username.strip().lstrip("@"),),
            ).fetchone()
            if recipient is None:
                raise HTTPException(status_code=404, detail="No account has that username")
            email = recipient["email"]
            existing_member = db.execute(
                "SELECT 1 FROM team_members WHERE user_id=? AND team_id=?",
                (recipient["id"], team_id),
            ).fetchone()
            if existing_member:
                raise HTTPException(status_code=409, detail="That user is already in this team")
        else:
            email = clean_email(data.email or "")
            recipient = db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
            if recipient and db.execute(
                "SELECT 1 FROM team_members WHERE user_id=? AND team_id=?",
                (recipient["id"], team_id),
            ).fetchone():
                raise HTTPException(status_code=409, detail="That user is already in this team")

        db.execute(
            """UPDATE invitations SET expires_at=CURRENT_TIMESTAMP
               WHERE team_id=? AND email=? AND accepted=0 AND julianday(expires_at)>julianday('now')""",
            (team_id, email),
        )
        code = secrets.token_urlsafe(32)
        expires_at = (datetime.now(timezone.utc) + timedelta(days=14)).isoformat(timespec="seconds")
        db.execute(
            """INSERT INTO invitations (code,email,team_id,invited_by,expires_at)
               VALUES (?,?,?,?,?)""",
            (code, email, team_id, user["id"], expires_at),
        )
        send_email(
            email,
            f"Invitation to join {team['name']} on TaskCraft",
            f"{user['name']} invited you to join the {team['name']} team on TaskCraft.\n\n"
            f"Invitation code: {code}\n\n"
            f"If you do not have an account, create one using this email address and verify it. "
            f"Then open Notifications in TaskCraft and accept the invitation.\n\n"
            f"Sign in: {APP_BASE_URL}/login\n"
            f"Create an account: {APP_BASE_URL}/register\n"
            f"This invitation expires in 14 days.",
        )
    return {"email": email, "expires_at": expires_at}


@router.post("/api/invitations/accept")
def accept_invitation(data: AcceptInvitationInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        invitation = db.execute(
            "SELECT * FROM invitations WHERE code = ?", (data.code,)
        ).fetchone()
        if invitation is None or invitation["accepted"]:
            raise HTTPException(status_code=404, detail="Invitation not found or already used")
        expired = db.execute(
            "SELECT julianday(?)<=julianday('now')", (invitation["expires_at"],)
        ).fetchone()[0]
        if expired:
            raise HTTPException(status_code=410, detail="This invitation has expired")
        if invitation["email"] != user["email"]:
            raise HTTPException(status_code=403, detail="This invitation was sent to another email")
        db.execute(
            """INSERT OR IGNORE INTO team_members (user_id, team_id, role)
               VALUES (?, ?, 'member')""",
            (user["id"], invitation["team_id"]),
        )
        db.execute("UPDATE invitations SET accepted=1,accepted_at=CURRENT_TIMESTAMP WHERE code=?", (data.code,))
        return {"message": "You joined the team"}
