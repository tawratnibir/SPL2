import secrets

from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .schemas import AcceptInvitationInput, InvitationInput, OrganizationInput, ProjectInput
from .security import clean_email, require_team_member, signed_in_user

router = APIRouter()


@router.post("/api/organizations", status_code=201)
def create_organization(data: OrganizationInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        organization = db.execute(
            "INSERT INTO organizations (name, owner_id) VALUES (?, ?)",
            (data.name, user["id"]),
        )
        team = db.execute(
            "INSERT INTO teams (organization_id, name) VALUES (?, ?)",
            (organization.lastrowid, data.team_name),
        )
        db.execute(
            "INSERT INTO team_members (user_id, team_id, role) VALUES (?, ?, 'team_lead')",
            (user["id"], team.lastrowid),
        )
        return {
            "organization_id": organization.lastrowid,
            "team_id": team.lastrowid,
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


@router.post("/api/teams/{team_id}/invitations", status_code=201)
def invite_to_team(team_id: int, data: InvitationInput, request: Request):
    email = clean_email(data.email)
    with connect() as db:
        user = signed_in_user(request, db)
        role = require_team_member(db, user["id"], team_id)
        if role != "team_lead":
            raise HTTPException(status_code=403, detail="Only a team lead can invite members")
        code = secrets.token_hex(3).upper()
        db.execute(
            "INSERT INTO invitations (code, email, team_id, invited_by) VALUES (?, ?, ?, ?)",
            (code, email, team_id, user["id"]),
        )
        return {"code": code, "email": email}


@router.post("/api/invitations/accept")
def accept_invitation(data: AcceptInvitationInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        invitation = db.execute(
            "SELECT * FROM invitations WHERE code = ?", (data.code,)
        ).fetchone()
        if invitation is None or invitation["accepted"]:
            raise HTTPException(status_code=404, detail="Invitation not found or already used")
        if invitation["email"] != user["email"]:
            raise HTTPException(status_code=403, detail="This invitation was sent to another email")
        db.execute(
            """INSERT OR IGNORE INTO team_members (user_id, team_id, role)
               VALUES (?, ?, 'member')""",
            (user["id"], invitation["team_id"]),
        )
        db.execute("UPDATE invitations SET accepted = 1 WHERE code = ?", (data.code,))
        return {"message": "You joined the team"}


@router.post("/api/teams/{team_id}/projects", status_code=201)
def create_project(team_id: int, data: ProjectInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        role = require_team_member(db, user["id"], team_id)
        if role != "team_lead":
            raise HTTPException(status_code=403, detail="Only a team lead can create projects")
        result = db.execute(
            "INSERT INTO projects (team_id, name) VALUES (?, ?)",
            (team_id, data.name),
        )
        return {"id": result.lastrowid, "name": data.name, "team_id": team_id}
