from datetime import date

from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .schemas import SprintInput, SprintItemsInput
from .security import require_project_manager, require_project_member, signed_in_user
from .work_items import add_history

router = APIRouter()


def _sprint_payload(db, sprint_id: int):
    sprint = db.execute(
        """SELECT s.*,t.name AS team_name FROM sprints s JOIN teams t ON t.id=s.team_id
           WHERE s.id=?""", (sprint_id,)
    ).fetchone()
    if sprint is None:
        return None
    items = db.execute(
        """SELECT w.id,w.title,w.description,w.status,w.accepted_points,w.suggested_points,
                  swi.committed_points,swi.completed_points,swi.added_at,swi.removed_at,swi.completed_at
           FROM sprint_work_items swi JOIN work_items w ON w.id=swi.work_item_id
           WHERE swi.sprint_id=? ORDER BY swi.added_at,w.id""", (sprint_id,)
    ).fetchall()
    return {**dict(sprint), "items": [dict(item) for item in items]}


def _visible_sprint(db, user_id: int, project_id: int, sprint_id: int):
    require_project_member(db, user_id, project_id)
    sprint = db.execute("SELECT * FROM sprints WHERE id=? AND project_id=?", (sprint_id, project_id)).fetchone()
    if sprint is None:
        raise HTTPException(status_code=404, detail="Sprint not found")
    return sprint


@router.get("/api/projects/{project_id}/sprints")
def list_sprints(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        rows = db.execute("SELECT id FROM sprints WHERE project_id=? ORDER BY start_date DESC,id DESC", (project_id,)).fetchall()
        return [_sprint_payload(db, row["id"]) for row in rows]


@router.post("/api/projects/{project_id}/sprints", status_code=201)
def create_sprint(project_id: int, data: SprintInput, request: Request):
    try:
        start = date.fromisoformat(data.start_date)
        end = date.fromisoformat(data.end_date)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Enter valid sprint dates") from exc
    if end <= start:
        raise HTTPException(status_code=422, detail="Sprint end date must be after its start date")
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        team = db.execute("SELECT organization_id FROM teams WHERE id=?", (data.team_id,)).fetchone()
        assigned = db.execute(
            "SELECT 1 FROM project_teams WHERE project_id=? AND team_id=? UNION SELECT 1 FROM projects WHERE id=? AND team_id=?",
            (project_id, data.team_id, project_id, data.team_id),
        ).fetchone()
        project = db.execute("SELECT organization_id FROM projects WHERE id=?", (project_id,)).fetchone()
        if team is None or assigned is None or team["organization_id"] != project["organization_id"]:
            raise HTTPException(status_code=422, detail="Choose a team assigned to this project")
        result = db.execute(
            """INSERT INTO sprints (project_id,team_id,name,goal,start_date,end_date,target_points,created_by)
               VALUES (?,?,?,?,?,?,?,?)""",
            (project_id, data.team_id, data.name, data.goal, data.start_date, data.end_date,
             data.target_points, user["id"]),
        )
        return _sprint_payload(db, result.lastrowid)


@router.get("/api/projects/{project_id}/sprints/{sprint_id}")
def get_sprint(project_id: int, sprint_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        _visible_sprint(db, user["id"], project_id, sprint_id)
        return _sprint_payload(db, sprint_id)


@router.post("/api/projects/{project_id}/sprints/{sprint_id}/items")
def add_sprint_items(project_id: int, sprint_id: int, data: SprintItemsInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        sprint = db.execute("SELECT * FROM sprints WHERE id=? AND project_id=?", (sprint_id, project_id)).fetchone()
        if sprint is None:
            raise HTTPException(status_code=404, detail="Sprint not found")
        if sprint["status"] == "completed":
            raise HTTPException(status_code=409, detail="Completed sprints cannot be changed")
        for item_id in dict.fromkeys(data.work_item_ids):
            item = db.execute(
                "SELECT id,accepted_points,status FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)
            ).fetchone()
            if item is None:
                raise HTTPException(status_code=404, detail=f"Work item {item_id} was not found in this project")
            if item["accepted_points"] is None:
                raise HTTPException(status_code=422, detail=f"Set accepted story points before planning work item {item_id}")
            if item["status"] == "done":
                raise HTTPException(status_code=422, detail=f"Completed work item {item_id} cannot be planned into a sprint")
            already_planned = db.execute(
                """SELECT 1 FROM sprint_work_items swi JOIN sprints s ON s.id=swi.sprint_id
                   WHERE swi.work_item_id=? AND swi.removed_at IS NULL AND s.status IN ('planned','active')
                     AND s.id<>?""", (item_id, sprint_id)
            ).fetchone()
            if already_planned:
                raise HTTPException(status_code=409, detail=f"Work item {item_id} is already in another open sprint")
            db.execute(
                """INSERT INTO sprint_work_items (sprint_id,work_item_id,committed_points)
                   VALUES (?,?,?) ON CONFLICT(sprint_id,work_item_id) DO UPDATE SET
                     committed_points=excluded.committed_points,added_at=CURRENT_TIMESTAMP,
                     removed_at=NULL,completed_points=NULL,completed_at=NULL""",
                (sprint_id, item_id, item["accepted_points"]),
            )
            add_history(db, item_id, user["id"], "added_to_sprint",
                        {"sprint_id": sprint_id, "sprint_name": sprint["name"], "committed_points": item["accepted_points"]})
        return _sprint_payload(db, sprint_id)


@router.delete("/api/projects/{project_id}/sprints/{sprint_id}/items/{item_id}")
def remove_sprint_item(project_id: int, sprint_id: int, item_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        sprint = db.execute("SELECT * FROM sprints WHERE id=? AND project_id=?", (sprint_id, project_id)).fetchone()
        if sprint is None:
            raise HTTPException(status_code=404, detail="Sprint not found")
        if sprint["status"] == "completed":
            raise HTTPException(status_code=409, detail="Completed sprints cannot be changed")
        assignment = db.execute(
            "SELECT completed_points FROM sprint_work_items WHERE sprint_id=? AND work_item_id=? AND removed_at IS NULL",
            (sprint_id, item_id),
        ).fetchone()
        if assignment is not None and assignment["completed_points"] is not None:
            raise HTTPException(status_code=409, detail="A completed sprint item cannot be removed")
        result = db.execute(
            "UPDATE sprint_work_items SET removed_at=CURRENT_TIMESTAMP WHERE sprint_id=? AND work_item_id=? AND removed_at IS NULL",
            (sprint_id, item_id),
        )
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Work item is not in this sprint")
        add_history(db, item_id, user["id"], "removed_from_sprint", {"sprint_id": sprint_id, "sprint_name": sprint["name"]})
        return _sprint_payload(db, sprint_id)


@router.post("/api/projects/{project_id}/sprints/{sprint_id}/start")
def start_sprint(project_id: int, sprint_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        sprint = db.execute("SELECT * FROM sprints WHERE id=? AND project_id=?", (sprint_id, project_id)).fetchone()
        if sprint is None:
            raise HTTPException(status_code=404, detail="Sprint not found")
        if sprint["status"] != "planned":
            raise HTTPException(status_code=409, detail="Only planned sprints can be started")
        items = db.execute(
            """SELECT swi.work_item_id,w.accepted_points,w.status FROM sprint_work_items swi
               JOIN work_items w ON w.id=swi.work_item_id
               WHERE swi.sprint_id=? AND swi.removed_at IS NULL""", (sprint_id,)
        ).fetchall()
        if any(item["accepted_points"] is None for item in items):
            raise HTTPException(status_code=422, detail="Every planned item needs accepted story points before the sprint starts")
        if any(item["status"] == "done" for item in items):
            raise HTTPException(status_code=422, detail="Remove completed work items before starting the sprint")
        planned = sum(item["accepted_points"] for item in items)
        db.execute(
            """UPDATE sprint_work_items SET committed_points=(
                   SELECT accepted_points FROM work_items WHERE work_items.id=sprint_work_items.work_item_id
               ) WHERE sprint_id=? AND removed_at IS NULL""", (sprint_id,)
        )
        db.execute(
            "UPDATE sprints SET status='active',planned_points=?,started_at=CURRENT_TIMESTAMP WHERE id=?",
            (planned, sprint_id),
        )
        return _sprint_payload(db, sprint_id)


@router.post("/api/projects/{project_id}/sprints/{sprint_id}/complete")
def complete_sprint(project_id: int, sprint_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user["id"], project_id)
        sprint = db.execute("SELECT status FROM sprints WHERE id=? AND project_id=?", (sprint_id, project_id)).fetchone()
        if sprint is None:
            raise HTTPException(status_code=404, detail="Sprint not found")
        if sprint["status"] != "active":
            raise HTTPException(status_code=409, detail="Only active sprints can be completed")
        db.execute("UPDATE sprints SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=?", (sprint_id,))
        return _sprint_payload(db, sprint_id)
