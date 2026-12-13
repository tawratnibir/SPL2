import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from .database import connect
from .schemas import WorkItemEditInput, WorkItemInput
from .schemas import WorkItemStatusInput, WorkItemAssignmentsInput, AcceptedPointsInput
from .planning import can_update_progress, item_payload, project_people, project_teams, scope_event
from .security import require_project_manager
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
    with connect(write=True) as db:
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
        return item_payload(db, db.execute("SELECT * FROM work_items WHERE id=?", (result.lastrowid,)).fetchone(), user["id"])


@router.post("/api/projects/{project_id}/items/import", status_code=201)
def import_items(project_id: int, items: list[WorkItemInput], request: Request):
    if not items or len(items) > 100:
        raise HTTPException(status_code=422, detail="Import between 1 and 100 work items")
    with connect(write=True) as db:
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
            imported.append(item_payload(db, db.execute("SELECT * FROM work_items WHERE id=?", (result.lastrowid,)).fetchone(), user["id"]))
        return imported


@router.patch("/api/projects/{project_id}/items/{item_id}")
def update_item(project_id: int, item_id: int, data: WorkItemEditInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        existing = db.execute("SELECT * FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail="Work item not found")
        if not is_project_manager(db, user["id"], project_id) and not can_add_work_item(db, user["id"], project_id):
            raise HTTPException(status_code=403, detail="You cannot edit work items in this project")
        if existing["title"] == data.title and existing["description"] == data.description:
            return item_payload(db, existing, user["id"])
        db.execute("UPDATE work_items SET title=?,description=?,suggested_points=NULL,estimate_confirmed=0,confirmed_by=NULL,confirmed_at=NULL WHERE id=?",
                   (data.title, data.description, item_id))
        add_history(db, item_id, user["id"], "requirement_edited", {
            "reason": data.change_reason,
            "before": {"title": existing["title"], "description": existing["description"]},
            "after": {"title": data.title, "description": data.description},
            "previous_suggested_points": existing["suggested_points"],
        })
        row = db.execute("SELECT * FROM work_items WHERE id=?", (item_id,)).fetchone()
        return item_payload(db, row, user["id"])


@router.patch("/api/projects/{project_id}/items/{item_id}/accepted-points")
def set_accepted_points(project_id: int, item_id: int, payload: AcceptedPointsInput, request: Request):
    points = payload.points
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user['id'], project_id)
        item = db.execute('SELECT * FROM work_items WHERE id=? AND project_id=?', (item_id, project_id)).fetchone()
        if item is None:
            raise HTTPException(404, 'Work item not found')
        if item['progress_state'] == 'done' and points is None:
            raise HTTPException(409, 'Reopen the item before clearing its confirmed estimate')
        db.execute("""UPDATE work_items SET accepted_points=?,estimate_confirmed=?,confirmed_by=?,
                      confirmed_at=CASE WHEN ? IS NOT NULL THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?""",
                   (points, int(points is not None), user['id'] if points is not None else None, points, item_id))
        for link in db.execute("""SELECT wi.sprint_id,wi.committed_points FROM sprint_work_items wi
            JOIN sprints s ON s.id=wi.sprint_id WHERE wi.work_item_id=? AND wi.removed_at IS NULL
            AND s.lifecycle_status='active'""", (item_id,)).fetchall():
            if points is not None and link['committed_points'] != points:
                scope_event(db, link['sprint_id'], item_id, user['id'], 'estimate_changed', link['committed_points'], points)
                db.execute('UPDATE sprint_work_items SET committed_points=? WHERE sprint_id=? AND work_item_id=?',
                           (points, link['sprint_id'], item_id))
        add_history(db, item_id, user['id'], 'estimate_confirmed' if points is not None else 'estimate_cleared',
                    {'before': item['accepted_points'], 'after': points})
        return {'id': item_id, 'accepted_points': points, 'estimate_confirmed': points is not None}


@router.patch("/api/projects/{project_id}/items/{item_id}/assignments")
def update_assignments(project_id: int, item_id: int, data: WorkItemAssignmentsInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user['id'], project_id)
        item = db.execute('SELECT * FROM work_items WHERE id=? AND project_id=?', (item_id, project_id)).fetchone()
        if item is None:
            raise HTTPException(404, 'Work item not found')
        team_ids, people_ids = set(data.team_ids), set(data.developer_ids)
        if not team_ids.issubset({t['id'] for t in project_teams(db, project_id)}):
            raise HTTPException(422, 'Choose teams assigned to this project')
        if not people_ids.issubset({p['id'] for p in project_people(db, project_id)}):
            raise HTTPException(422, 'Choose developers with project access')
        if data.reporting_team_id is not None and data.reporting_team_id not in team_ids:
            raise HTTPException(422, 'The reporting team must be one of the assigned teams')
        before = item_payload(db, item)
        db.execute('DELETE FROM work_item_teams WHERE work_item_id=?', (item_id,))
        db.execute('DELETE FROM work_item_developers WHERE work_item_id=?', (item_id,))
        db.executemany('INSERT INTO work_item_teams VALUES (?,?)', [(item_id, i) for i in team_ids])
        db.executemany('INSERT INTO work_item_developers VALUES (?,?)', [(item_id, i) for i in people_ids])
        db.execute('UPDATE work_items SET reporting_team_id=? WHERE id=?', (data.reporting_team_id, item_id))
        after = item_payload(db, db.execute('SELECT * FROM work_items WHERE id=?', (item_id,)).fetchone(), user['id'])
        add_history(db, item_id, user['id'], 'assignments_changed', {
            'before': {'teams': [t['name'] for t in before['teams']], 'developers': [p['name'] for p in before['developers']], 'reporting_team': next((t['name'] for t in before['teams'] if t['id']==before['reporting_team_id']), None)},
            'after': {'teams': [t['name'] for t in after['teams']], 'developers': [p['name'] for p in after['developers']], 'reporting_team': next((t['name'] for t in after['teams'] if t['id']==data.reporting_team_id), None)},
        })
        return after


@router.post("/api/projects/{project_id}/items/{item_id}/claim")
def claim_item(project_id: int, item_id: int, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user['id'], project_id)
        item = db.execute('SELECT * FROM work_items WHERE id=? AND project_id=?', (item_id, project_id)).fetchone()
        if item is None:
            raise HTTPException(404, 'Work item not found')
        result = db.execute('INSERT OR IGNORE INTO work_item_developers VALUES (?,?)', (item_id, user['id']))
        if result.rowcount:
            add_history(db, item_id, user['id'], 'developer_joined', {'name': user['name']})
        return item_payload(db, item, user['id'])


@router.patch("/api/projects/{project_id}/items/{item_id}/status")
def update_item_status(project_id: int, item_id: int, data: WorkItemStatusInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user['id'], project_id)
        item = db.execute('SELECT * FROM work_items WHERE id=? AND project_id=?', (item_id, project_id)).fetchone()
        if item is None:
            raise HTTPException(404, 'Work item not found')
        if not can_update_progress(db, user['id'], project_id, item_id):
            raise HTTPException(403, 'Join this work item or ask its assigned developers, project manager, or scrum master to update progress')
        previous = item['progress_state']
        if previous == 'done' and data.status != 'done' and not data.reason:
            raise HTTPException(422, 'Explain why this completed work item is being reopened')
        if data.status == 'done' and (item['accepted_points'] is None or not item['estimate_confirmed']):
            raise HTTPException(422, 'Confirm the team estimate before marking this work item done')
        blocked = item['blocked_reason'] if data.blocked_reason is None else data.blocked_reason
        if data.status == 'done' and blocked:
            raise HTTPException(422, 'Clear the blocked reason before completing this work item')
        if previous == data.status and blocked == item['blocked_reason']:
            return item_payload(db, item, user['id'])
        legacy_status = {'ready': 'backlog', 'in_review': 'in_progress'}.get(data.status, data.status)
        db.execute("""UPDATE work_items SET status=?,progress_state=?,blocked_reason=?,
            finished_at=CASE WHEN ?='done' THEN COALESCE(finished_at,CURRENT_TIMESTAMP) ELSE NULL END WHERE id=?""",
            (legacy_status, data.status, blocked, data.status, item_id))
        for link in db.execute("""SELECT wi.sprint_id FROM sprint_work_items wi JOIN sprints s ON s.id=wi.sprint_id
            WHERE wi.work_item_id=? AND wi.removed_at IS NULL AND s.lifecycle_status='active'""", (item_id,)).fetchall():
            if data.status == 'done' and previous != 'done':
                db.execute("""UPDATE sprint_work_items SET completed_points=?,completed_at=CURRENT_TIMESTAMP
                    WHERE sprint_id=? AND work_item_id=?""", (item['accepted_points'], link['sprint_id'], item_id))
            elif data.status != 'done':
                db.execute('UPDATE sprint_work_items SET completed_points=NULL,completed_at=NULL WHERE sprint_id=? AND work_item_id=?', (link['sprint_id'], item_id))
        if previous != data.status:
            add_history(db, item_id, user['id'], 'reopened' if previous == 'done' else 'status_changed',
                        {'before': previous, 'after': data.status, 'reason': data.reason})
        if blocked != item['blocked_reason']:
            add_history(db, item_id, user['id'], 'blocked_changed', {'before': item['blocked_reason'], 'after': blocked, 'reason': data.reason})
        return item_payload(db, db.execute('SELECT * FROM work_items WHERE id=?', (item_id,)).fetchone(), user['id'])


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
            """SELECT h.id,h.event_type,h.details,h.created_at,u.name AS actor,u.id AS actor_id
               FROM work_item_history h LEFT JOIN users u ON u.id=h.actor_id
               JOIN work_items w ON w.id=h.work_item_id
               WHERE h.work_item_id=? AND w.project_id=? ORDER BY h.id DESC""", (item_id, project_id)
        ).fetchall()
        return [dict(row) for row in rows]
