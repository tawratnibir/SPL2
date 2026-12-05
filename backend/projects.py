from fastapi import APIRouter, Request

from .database import connect
from .schemas import WorkItemInput
from .security import require_project_member, signed_in_user

router = APIRouter()


@router.get("/api/projects")
def list_projects(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        rows = db.execute(
            """SELECT projects.id, projects.name, teams.name AS team,
                      organizations.name AS organization, team_members.role
               FROM projects
               JOIN teams ON teams.id = projects.team_id
               JOIN organizations ON organizations.id = teams.organization_id
               JOIN team_members ON team_members.team_id = teams.id
               WHERE team_members.user_id = ?
               ORDER BY organizations.name, teams.name, projects.name""",
            (user["id"],),
        ).fetchall()
        return [dict(project) for project in rows]


@router.get("/api/projects/{project_id}/items")
def list_items(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        items = db.execute(
            "SELECT id, title, description FROM work_items WHERE project_id = ? ORDER BY id",
            (project_id,),
        ).fetchall()
        return [dict(item) for item in items]


@router.post("/api/projects/{project_id}/items", status_code=201)
def create_item(project_id: int, data: WorkItemInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        result = db.execute(
            "INSERT INTO work_items (project_id, title, description) VALUES (?, ?, ?)",
            (project_id, data.title, data.description),
        )
        return {
            "id": result.lastrowid,
            "title": data.title,
            "description": data.description,
        }
