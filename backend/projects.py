from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .planning import item_payload, project_people, project_teams
from .schemas import ProjectAccessInput, ProjectCreateInput, ProjectSettingsInput
from .security import (
    require_project_manager,
    require_project_member,
    signed_in_user,
)

router = APIRouter()


def _project_payload(db, project_id: int, user_id: int):
    row = db.execute(
        """SELECT p.id, p.name, p.organization_id, o.name AS organization,
                  p.allow_work_item_creation,
                  -- BEGIN OPTIONAL: project-level requirement change routing preference.
                  p.change_request_route,
                  -- END OPTIONAL BACKEND BLOCK
                  p.estimator_project,
                  EXISTS(SELECT 1 FROM project_members pm
                         WHERE pm.project_id=p.id AND pm.user_id=?
                           AND pm.role='project_manager') AS is_manager,
                  (EXISTS(SELECT 1 FROM project_teams pt JOIN team_members tm ON tm.team_id=pt.team_id
                          WHERE pt.project_id=p.id AND tm.user_id=? AND tm.role='team_lead')
                   OR EXISTS(SELECT 1 FROM team_members tm
                          WHERE tm.team_id=p.team_id AND tm.user_id=? AND tm.role='team_lead')) AS is_team_lead
           FROM projects p LEFT JOIN organizations o ON o.id=p.organization_id
           WHERE p.id=?""", (user_id, user_id, user_id, project_id)
    ).fetchone()
    if row is None:
        return None
    teams = db.execute(
        """SELECT t.id, t.name, o.name AS organization
           FROM project_teams pt JOIN teams t ON t.id=pt.team_id
           JOIN organizations o ON o.id=t.organization_id
           WHERE pt.project_id=? ORDER BY t.name""", (project_id,)
    ).fetchall()
    if not teams:
        teams = db.execute(
            """SELECT t.id, t.name, o.name AS organization FROM projects p
               JOIN teams t ON t.id=p.team_id JOIN organizations o ON o.id=t.organization_id
               WHERE p.id=?""", (project_id,)
        ).fetchall()
    team_names = [item["name"] for item in teams]
    return {
        **dict(row),
        "is_manager": bool(row["is_manager"]),
        "is_team_lead": bool(row["is_team_lead"]),
        "teams": [dict(item) for item in teams],
        "team": ", ".join(team_names),
        "role": "project_manager" if row["is_manager"] else "member",
    }


@router.get("/api/projects")
def list_projects(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        rows = db.execute(
            """SELECT DISTINCT p.id FROM projects p
               WHERE EXISTS (SELECT 1 FROM project_members pm
                 WHERE pm.project_id=p.id AND pm.user_id=?)
               OR EXISTS (SELECT 1 FROM project_teams pt JOIN team_members tm
                 ON tm.team_id=pt.team_id WHERE pt.project_id=p.id AND tm.user_id=?)
               OR (p.team_id IS NOT NULL AND EXISTS (SELECT 1 FROM team_members tm
                 WHERE tm.team_id=p.team_id AND tm.user_id=?))
               ORDER BY p.name""", (user["id"], user["id"], user["id"])
        ).fetchall()
        return [payload for row in rows if (payload := _project_payload(db, row["id"], user["id"]))]


@router.post("/api/projects", status_code=201)
def create_project(data: ProjectCreateInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        team_ids = list(dict.fromkeys(data.team_ids))
        org_id = data.organization_id
        if team_ids:
            placeholders = ",".join("?" for _ in team_ids)
            teams = db.execute(
                f"SELECT id, organization_id FROM teams WHERE id IN ({placeholders})", team_ids
            ).fetchall()
            if len(teams) != len(team_ids):
                raise HTTPException(status_code=404, detail="One or more teams were not found")
            organizations = {team["organization_id"] for team in teams}
            if len(organizations) != 1 or (org_id and org_id not in organizations):
                raise HTTPException(status_code=422, detail="Project teams must belong to one organization")
            org_id = organizations.pop()
            access = db.execute(
                f"SELECT COUNT(*) AS count FROM team_members WHERE user_id=? AND team_id IN ({placeholders})",
                [user["id"], *team_ids],
            ).fetchone()["count"]
            if access != len(team_ids):
                raise HTTPException(status_code=403, detail="You must belong to each selected team")
        if org_id is not None:
            organization = db.execute("SELECT id, owner_id FROM organizations WHERE id=?", (org_id,)).fetchone()
            if organization is None:
                raise HTTPException(status_code=404, detail="Organization not found")
            if organization["owner_id"] != user["id"] and not db.execute(
                """SELECT 1 FROM team_members tm JOIN teams t ON t.id=tm.team_id
                   WHERE tm.user_id=? AND t.organization_id=?""", (user["id"], org_id)
            ).fetchone():
                raise HTTPException(status_code=403, detail="You are not a member of this organization")
        first_team = team_ids[0] if team_ids else None
        result = db.execute(
            "INSERT INTO projects (team_id, name, organization_id) VALUES (?, ?, ?)",
            (first_team, data.name, org_id),
        )
        project_id = result.lastrowid
        db.executemany("INSERT INTO project_teams (project_id, team_id) VALUES (?, ?)",
                       [(project_id, team_id) for team_id in team_ids])
        db.execute("INSERT INTO project_members (project_id,user_id,role) VALUES (?,?,'project_manager')",
                   (project_id, user["id"]))
        for member_id in dict.fromkeys(data.member_ids):
            if member_id == user["id"]:
                continue
            allowed = db.execute(
                """SELECT 1 FROM team_members tm JOIN teams t ON t.id=tm.team_id
                   WHERE tm.user_id=? AND t.organization_id=?""", (member_id, org_id)
            ).fetchone() if org_id is not None else None
            if not allowed:
                raise HTTPException(status_code=422, detail="Selected people must belong to the project organization")
            db.execute("INSERT OR IGNORE INTO project_members (project_id,user_id,role) VALUES (?,?,'member')",
                       (project_id, member_id))
        return _project_payload(db, project_id, user["id"])


@router.get("/api/projects/{project_id}")
def get_project(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        project = _project_payload(db, project_id, user["id"])
        project["members"] = [dict(row) for row in db.execute(
            """SELECT u.id,u.name,u.email,u.username,pm.role FROM project_members pm
               JOIN users u ON u.id=pm.user_id WHERE pm.project_id=? ORDER BY pm.role,u.name""",
            (project_id,),
        ).fetchall()]
        return project


@router.get("/api/projects/{project_id}/access-options")
def project_access_options(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        project = require_project_manager(db, user["id"], project_id)
        org_id = project["organization_id"]
        teams = db.execute(
            "SELECT id,name FROM teams WHERE organization_id=? ORDER BY name", (org_id,)
        ).fetchall() if org_id is not None else []
        return {"teams": [dict(row) for row in teams]}


@router.post("/api/projects/{project_id}/memberships")
def update_project_memberships(project_id: int, data: ProjectAccessInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        project = require_project_manager(db, user["id"], project_id)
        org_id = project["organization_id"]
        for team_id in dict.fromkeys(data.team_ids):
            team = db.execute("SELECT organization_id FROM teams WHERE id=?", (team_id,)).fetchone()
            if team is None or team["organization_id"] != org_id:
                raise HTTPException(status_code=422, detail="Teams must belong to the project organization")
            db.execute("INSERT OR IGNORE INTO project_teams VALUES (?,?)", (project_id, team_id))
        for member_id in dict.fromkeys(data.member_ids):
            valid = db.execute(
                "SELECT 1 FROM users WHERE id=? AND email_verified=1", (member_id,)
            ).fetchone()
            if not valid:
                raise HTTPException(status_code=422, detail="Choose an existing verified user")
            db.execute("INSERT INTO project_members VALUES (?,?,'member') ON CONFLICT(project_id,user_id) DO UPDATE SET role='member'",
                       (project_id, member_id))
        for manager_id in dict.fromkeys(data.manager_ids):
            valid = db.execute(
                "SELECT 1 FROM users WHERE id=? AND email_verified=1", (manager_id,)
            ).fetchone()
            if manager_id != user["id"] and not valid:
                raise HTTPException(status_code=422, detail="Choose an existing verified user")
            db.execute("INSERT INTO project_members VALUES (?,?,'project_manager') ON CONFLICT(project_id,user_id) DO UPDATE SET role='project_manager'",
                       (project_id, manager_id))
        return _project_payload(db, project_id, user["id"])


@router.patch("/api/projects/{project_id}/settings")
def update_project_settings(project_id: int, data: ProjectSettingsInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        db.execute("""UPDATE projects
                      SET allow_work_item_creation=?,change_request_route=?,estimator_project=?
                      WHERE id=?""",
                   (data.allow_work_item_creation, data.change_request_route,
                    data.estimator_project, project_id))
        return _project_payload(db, project_id, user["id"])


@router.delete("/api/projects/{project_id}", status_code=204)
def delete_project(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        db.execute("DELETE FROM projects WHERE id=?", (project_id,))


@router.get("/api/projects/{project_id}/items")
def list_items(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        items = db.execute(
            """SELECT *
               FROM work_items WHERE project_id=? ORDER BY id""", (project_id,)
        ).fetchall()
        return [item_payload(db, item, user["id"]) for item in items]


@router.get("/api/projects/{project_id}/people")
def list_project_people(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        return {"people": project_people(db, project_id), "teams": project_teams(db, project_id), "current_user_id": user["id"]}


@router.get("/api/projects/{project_id}/people/{person_id}")
def developer_profile(project_id: int, person_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        person = next((p for p in project_people(db, project_id) if p['id'] == person_id), None)
        if person is None:
            raise HTTPException(404, 'Developer not found in this project')
        person['teams'] = [dict(row) for row in db.execute('''SELECT t.id,t.name,tm.role,o.name AS organization
            FROM team_members tm JOIN teams t ON t.id=tm.team_id JOIN organizations o ON o.id=t.organization_id
            WHERE tm.user_id=? ORDER BY o.name,t.name''', (person_id,))]
        person['roles'] = []
        manager = db.execute("SELECT 1 FROM project_members WHERE project_id=? AND user_id=? AND role='project_manager'", (project_id, person_id)).fetchone()
        if manager:
            person['roles'].append({'role': 'Project manager', 'context': db.execute('SELECT name FROM projects WHERE id=?', (project_id,)).fetchone()['name']})
        for row in db.execute("SELECT name FROM sprints WHERE project_id=? AND scrum_master_id=? AND lifecycle_status IN ('planned','active')", (project_id, person_id)):
            person['roles'].append({'role': 'Scrum master', 'context': row['name']})
        for team in person['teams']:
            if team['role'] == 'team_lead':
                person['roles'].append({'role': 'Team lead', 'context': team['name']})
        return person


@router.post("/api/teams/{team_id}/projects", status_code=201)
def create_team_project(team_id: int, data: ProjectCreateInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        from .security import require_team_member
        if require_team_member(db, user["id"], team_id) != "team_lead":
            raise HTTPException(status_code=403, detail="Only a team lead can create projects")
    data.team_ids = list(dict.fromkeys([team_id, *data.team_ids]))
    return create_project(data, request)
