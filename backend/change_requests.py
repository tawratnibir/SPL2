from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .schemas import ChangeRequestInput, ChangeRequestReviewInput, ImpactResolutionInput
from .security import is_project_manager, require_project_member, signed_in_user
from .work_items import add_history

router = APIRouter()


def _notify(db, user_ids, kind, title, body, project_id, item_id=None, request_id=None):
    db.executemany(
        """INSERT INTO notifications
           (user_id,kind,title,body,project_id,work_item_id,change_request_id)
           VALUES (?,?,?,?,?,?,?)""",
        [(uid, kind, title, body, project_id, item_id, request_id) for uid in set(user_ids)],
    )


def _project_leads(db, project_id):
    rows = db.execute(
        """SELECT DISTINCT tm.user_id FROM project_teams pt
           JOIN team_members tm ON tm.team_id=pt.team_id
           WHERE pt.project_id=? AND tm.role='team_lead'
           UNION SELECT tm.user_id FROM projects p JOIN team_members tm ON tm.team_id=p.team_id
           WHERE p.id=? AND tm.role='team_lead'""", (project_id, project_id)
    ).fetchall()
    return [row["user_id"] for row in rows]


def _project_users(db, project_id):
    rows = db.execute(
        """SELECT user_id FROM project_members WHERE project_id=?
           UNION SELECT tm.user_id FROM project_teams pt JOIN team_members tm ON tm.team_id=pt.team_id
             WHERE pt.project_id=?
           UNION SELECT tm.user_id FROM projects p JOIN team_members tm ON tm.team_id=p.team_id
             WHERE p.id=?""", (project_id, project_id, project_id)
    ).fetchall()
    return [row["user_id"] for row in rows]


@router.get("/api/projects/{project_id}/change-requests")
def list_change_requests(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        rows = db.execute(
            """SELECT cr.*,u.name AS requester,w.title AS work_item_title
               FROM change_requests cr JOIN users u ON u.id=cr.requester_id
               JOIN work_items w ON w.id=cr.work_item_id
               WHERE cr.project_id=? ORDER BY cr.id DESC""", (project_id,)
        ).fetchall()
        result = []
        for row in rows:
            payload = dict(row)
            payload["affected_items"] = [dict(x) for x in db.execute(
                """SELECT i.work_item_id,i.reason,i.resolved_at,i.resolved_by,i.resolution_note,
                          resolver.name AS resolved_by_name,w.title
                   FROM change_request_impacts i JOIN work_items w ON w.id=i.work_item_id
                   LEFT JOIN users resolver ON resolver.id=i.resolved_by
                   WHERE i.request_id=?""", (row["id"],)
            ).fetchall()]
            result.append(payload)
        return result


@router.post("/api/projects/{project_id}/items/{item_id}/impacts/{request_id}/resolve")
def resolve_change_impact(
    project_id: int, item_id: int, request_id: int, data: ImpactResolutionInput, request: Request
):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        impact = db.execute(
            """SELECT i.resolved_at,c.status FROM change_request_impacts i
               JOIN change_requests c ON c.id=i.request_id
               WHERE i.request_id=? AND i.work_item_id=? AND c.project_id=?""",
            (request_id, item_id, project_id),
        ).fetchone()
        if impact is None:
            raise HTTPException(status_code=404, detail="Requirement change impact not found")
        if impact["status"] == "declined":
            raise HTTPException(status_code=409, detail="A declined change cannot have an active impact")
        if impact["resolved_at"]:
            return {"resolved": True, "already_resolved": True}
        db.execute(
            """UPDATE change_request_impacts
               SET resolved_at=CURRENT_TIMESTAMP,resolved_by=?,resolution_note=?
               WHERE request_id=? AND work_item_id=? AND resolved_at IS NULL""",
            (user["id"], data.note.strip(), request_id, item_id),
        )
        if data.requires_reestimation:
            db.execute("UPDATE work_items SET estimate_confirmed=0,confirmed_at=NULL,confirmed_by=NULL WHERE id=?", (item_id,))
        add_history(db, item_id, user["id"], "change_impact_resolved", {
            "change_request_id": request_id,
            "note": data.note.strip(),
            "requires_reestimation": data.requires_reestimation,
        })
        return {"resolved": True, "already_resolved": False}


@router.post("/api/projects/{project_id}/items/{item_id}/change-requests", status_code=201)
def create_change_request(project_id: int, item_id: int, data: ChangeRequestInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        item = db.execute("SELECT id,title FROM work_items WHERE id=? AND project_id=?", (item_id, project_id)).fetchone()
        if item is None:
            raise HTTPException(status_code=404, detail="Work item not found")
        project = db.execute(
            "SELECT change_request_route FROM projects WHERE id=?", (project_id,)
        ).fetchone()
        team_leads = _project_leads(db, project_id) if project["change_request_route"] == "team_lead" else []
        status = "awaiting_team_lead" if team_leads else "awaiting_project_manager"
        result = db.execute(
            """INSERT INTO change_requests
               (project_id,work_item_id,requester_id,rationale,proposed_description,status)
               VALUES (?,?,?,?,?,?)""",
            (project_id, item_id, user["id"], data.rationale, data.proposed_description, status),
        )
        request_id = result.lastrowid
        for impact in data.affected_items:
            affected_id = int(impact.get("item_id", 0))
            if affected_id == item_id:
                continue
            valid = db.execute("SELECT 1 FROM work_items WHERE id=? AND project_id=?", (affected_id, project_id)).fetchone()
            if valid:
                db.execute("INSERT OR IGNORE INTO change_request_impacts (request_id,work_item_id,reason) VALUES (?,?,?)",
                           (request_id, affected_id, str(impact.get("reason", ""))[:1000]))
        db.execute("UPDATE change_requests SET updated_at=CURRENT_TIMESTAMP WHERE id=?", (request_id,))
        add_history(db, item_id, user["id"], "change_request_submitted", {"request_id": request_id, "rationale": data.rationale})
        if status == "awaiting_team_lead":
            _notify(db, team_leads, "change_request", "Requirement change needs team lead review",
                    f"A change was proposed for {item['title']}.", project_id, item_id, request_id)
        else:
            managers = [row["user_id"] for row in db.execute(
                "SELECT user_id FROM project_members WHERE project_id=? AND role='project_manager'",
                (project_id,),
            ).fetchall()]
            _notify(db, managers, "change_request", "Requirement change needs review",
                    f"A change was proposed for {item['title']}.", project_id, item_id, request_id)
        return {"id": request_id, "status": status}


@router.post("/api/projects/{project_id}/change-requests/{request_id}/review")
def review_change_request(project_id: int, request_id: int, data: ChangeRequestReviewInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        change = db.execute(
            "SELECT * FROM change_requests WHERE id=? AND project_id=?", (request_id, project_id)
        ).fetchone()
        if change is None:
            raise HTTPException(status_code=404, detail="Change request not found")
        if data.action == "forward":
            if change["status"] != "awaiting_team_lead" or user["id"] not in _project_leads(db, project_id):
                raise HTTPException(status_code=403, detail="A project team lead must forward this request")
            db.execute("UPDATE change_requests SET status='awaiting_project_manager',reviewer_id=?,review_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
                       (user["id"], data.note, request_id))
            managers = [row["user_id"] for row in db.execute(
                "SELECT user_id FROM project_members WHERE project_id=? AND role='project_manager'", (project_id,)
            ).fetchall()]
            _notify(db, managers, "change_request", "Requirement change forwarded",
                    f"A team lead forwarded a request for review.", project_id, change["work_item_id"], request_id)
            return {"id": request_id, "status": "awaiting_project_manager"}
        if not is_project_manager(db, user["id"], project_id):
            raise HTTPException(status_code=403, detail="Only a project manager can make the final decision")
        if change["status"] == "awaiting_team_lead":
            raise HTTPException(status_code=409, detail="A team lead must forward this request before the manager decision")
        if change["status"] != "awaiting_project_manager":
            raise HTTPException(status_code=409, detail="This request has already been decided")
        if data.action not in ("accept", "decline"):
            raise HTTPException(status_code=422, detail="Choose accept or decline")
        status = "accepted" if data.action == "accept" else "declined"
        db.execute("UPDATE change_requests SET status=?,reviewer_id=?,review_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
                   (status, user["id"], data.note, request_id))
        affected_rows = db.execute(
            "SELECT work_item_id,reason FROM change_request_impacts WHERE request_id=?", (request_id,)
        ).fetchall()
        item_id = change["work_item_id"]
        if status == "accepted":
            calibration = db.execute("SELECT estimator_project FROM projects WHERE id=?", (project_id,)).fetchone()["estimator_project"]
            old = db.execute("SELECT title,description FROM work_items WHERE id=?", (item_id,)).fetchone()
            db.execute("UPDATE work_items SET description=?,estimate_confirmed=0,confirmed_at=NULL,confirmed_by=NULL,suggested_points=NULL WHERE id=?", (change["proposed_description"], item_id))
            add_history(db, item_id, user["id"], "change_request_accepted", {
                "request_id": request_id,
                "before": old["description"],
                "after": change["proposed_description"],
                "review_note": data.note,
            })
            # Re-estimate the changed requirement. Keep the accepted point value
            # untouched; suggested and accepted points remain separate values.
            rows = [item_id, *[row["work_item_id"] for row in affected_rows]]
            reasons = {row["work_item_id"]: row["reason"] for row in affected_rows}
            for affected_id in rows:
                work_item = db.execute("SELECT title,description FROM work_items WHERE id=?", (affected_id,)).fetchone()
                if work_item is None:
                    continue
                if affected_id != item_id:
                    add_history(db, affected_id, user["id"], "change_may_affect_item",
                                {"change_request_id": request_id, "reason": reasons.get(affected_id, "")})
                try:
                    from .app.services.gemsp_client import predict_story_points
                    points, details = predict_story_points(work_item["title"], work_item["description"], calibration)
                    db.execute("UPDATE work_items SET suggested_points=? WHERE id=?", (points, affected_id))
                    add_history(db, affected_id, user["id"], "suggested_points_changed",
                                {"points": points, "details": details, "change_request_id": request_id})
                except Exception:
                    add_history(db, affected_id, user["id"], "suggested_recalculation_failed",
                                {"change_request_id": request_id})
            for affected_id in rows:
                _notify(db, _project_users(db, project_id), "requirement_changed", "Requirement change accepted",
                        f"A change may affect this work item. Review its description and suggested story points.",
                        project_id, affected_id, request_id)
        else:
            add_history(db, item_id, user["id"], "change_request_declined",
                        {"request_id": request_id, "review_note": data.note})
            _notify(db, [change["requester_id"]], "change_request_declined", "Requirement change declined",
                    data.note or "Your requirement change request was declined.", project_id, item_id, request_id)
        return {"id": request_id, "status": status}
