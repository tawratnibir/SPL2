import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from .database import connect
from .schemas import WorkItemEditInput, WorkItemInput
from .schemas import WorkItemStatusInput
from .security import can_add_work_item, is_project_manager, require_project_member, signed_in_user

router = APIRouter()
logger = logging.getLogger(__name__)


def add_history(db, item_id: int, actor_id: int | None, event_type: str, details: dict):
    import json
    db.execute(
        "INSERT INTO work_item_history (work_item_id,actor_id,event_type,details) VALUES (?,?,?,?)",
        (item_id, actor_id, event_type, json.dumps(details, ensure_ascii=False)),
    )


@router.post("/api/projects/{project_id}/items", status_code=201)
def create_item(project_id: int, data: WorkItemInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        if not can_add_work_item(db, user["id"], project_id):
            raise HTTPException(status_code=403, detail="Project policy does not allow you to add work items")
        result = db.execute(
            "INSERT INTO work_items (project_id,title,description) VALUES (?,?,?)",
            (project_id, data.title, data.description),
        )
        item = {"id": result.lastrowid, "project_id": project_id, "title": data.title,
                "description": data.description, "suggested_points": None, "accepted_points": None}
        add_history(db, result.lastrowid, user["id"], "created", item)
        return item


@router.post("/api/projects/{project_id}/items/import", status_code=201)
def import_items(project_id: int, items: list[WorkItemInput], request: Request):
    if not items or len(items) > 100:
        raise HTTPException(status_code=422, detail="Import between 1 and 100 work items")
    with connect() as db:
        user = signed_in_user(request, db)
        if not can_add_work_item(db, user["id"], project_id):
            raise HTTPException(status_code=403, detail="Project policy does not allow you to add work items")
        imported = []
        for data in items:
            result = db.execute(
                "INSERT INTO work_items (project_id,title,description) VALUES (?,?,?)",
                (project_id, data.title, data.description),
            )
            item = {"id": result.lastrowid, "project_id": project_id, "title": data.title,
                    "description": data.description, "suggested_points": None, "accepted_points": None}
            add_history(db, result.lastrowid, user["id"], "imported", item)
            imported.append(item)
        return imported


@router.patch("/api/projects/{project_id}/items/{item_id}")
def update_item(project_id: int, item_id: int, data: WorkItemEditInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        existing = db.execute("SELECT * FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail="Work item not found")
        if not is_project_manager(db, user["id"], project_id) and not can_add_work_item(db, user["id"], project_id):
            raise HTTPException(status_code=403, detail="You cannot edit work items in this project")
        if existing["title"] == data.title and existing["description"] == data.description:
            return dict(existing)
        db.execute("UPDATE work_items SET title=?,description=?,suggested_points=NULL WHERE id=?",
                   (data.title, data.description, item_id))
        add_history(db, item_id, user["id"], "requirement_edited", {
            "reason": data.change_reason,
            "before": {"title": existing["title"], "description": existing["description"]},
            "after": {"title": data.title, "description": data.description},
            "previous_suggested_points": existing["suggested_points"],
        })
        row = db.execute("SELECT * FROM work_items WHERE id=?", (item_id,)).fetchone()
        return dict(row)


@router.patch("/api/projects/{project_id}/items/{item_id}/accepted-points")
def set_accepted_points(project_id: int, item_id: int, payload: dict, request: Request):
    points = payload.get("points")
    if points is not None and (not isinstance(points, (int, float)) or points < 0 or points > 100):
        raise HTTPException(status_code=422, detail="Points must be between 0 and 100")
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        item = db.execute("SELECT * FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)).fetchone()
        if item is None:
            raise HTTPException(status_code=404, detail="Work item not found")
        db.execute("UPDATE work_items SET accepted_points=? WHERE id=?", (points, item_id))
        add_history(db, item_id, user["id"], "accepted_points_changed",
                    {"before": item["accepted_points"], "after": points})
        return {"id": item_id, "accepted_points": points}


@router.patch("/api/projects/{project_id}/items/{item_id}/status")
def update_item_status(project_id: int, item_id: int, data: WorkItemStatusInput, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        item = db.execute(
            "SELECT id,status,accepted_points FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)
        ).fetchone()
        if item is None:
            raise HTTPException(status_code=404, detail="Work item not found")
        active_assignments = db.execute(
            """SELECT swi.sprint_id,s.status FROM sprint_work_items swi
               JOIN sprints s ON s.id=swi.sprint_id
               WHERE swi.work_item_id=? AND swi.removed_at IS NULL AND s.status='active'""", (item_id,)
        ).fetchall()
        if data.status == "done" and active_assignments and item["accepted_points"] is None:
            raise HTTPException(status_code=422, detail="Set accepted story points before completing this sprint item")
        db.execute("UPDATE work_items SET status=? WHERE id=?", (data.status, item_id))
        for assignment in active_assignments:
            if data.status == "done":
                db.execute(
                    """UPDATE sprint_work_items SET completed_points=?,completed_at=CURRENT_TIMESTAMP
                       WHERE sprint_id=? AND work_item_id=?""",
                    (item["accepted_points"], assignment["sprint_id"], item_id),
                )
            else:
                db.execute(
                    """UPDATE sprint_work_items SET completed_points=NULL,completed_at=NULL
                       WHERE sprint_id=? AND work_item_id=?""", (assignment["sprint_id"], item_id)
                )
        add_history(db, item_id, user["id"], "status_changed", {"before": item["status"], "after": data.status})
        return {"id": item_id, "status": data.status}


@router.post("/api/projects/{project_id}/items/{item_id}/estimate")
async def estimate_item(project_id: int, item_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        item = db.execute("SELECT * FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)).fetchone()
        project = db.execute("SELECT estimator_project FROM projects WHERE id=?", (project_id,)).fetchone()
        if item is None:
            raise HTTPException(status_code=404, detail="Work item not found")
    try:
        from .app.services.gemsp_client import predict_story_points
        points, details = await run_in_threadpool(
            predict_story_points, item["title"], item["description"], project["estimator_project"]
        )
    except Exception as exc:
        logger.exception("Story point estimate failed for work item %s", item_id)
        raise HTTPException(status_code=502, detail="Story point estimation failed. Check Hugging Face service configuration.") from exc
    with connect() as db:
        db.execute("UPDATE work_items SET suggested_points=? WHERE id=?", (points, item_id))
        add_history(db, item_id, user["id"], "suggested_points_changed", {"points": points, "details": details})
        return {"suggested_points": points, "details": details}


@router.get("/api/projects/{project_id}/items/{item_id}/history")
def item_history(project_id: int, item_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        rows = db.execute(
            """SELECT h.id,h.event_type,h.details,h.created_at,u.name AS actor
               FROM work_item_history h LEFT JOIN users u ON u.id=h.actor_id
               JOIN work_items w ON w.id=h.work_item_id
               WHERE h.work_item_id=? AND w.project_id=? ORDER BY h.id DESC""", (item_id, project_id)
        ).fetchall()
        return [dict(row) for row in rows]
