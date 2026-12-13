from fastapi import APIRouter, Request

from .database import connect
from .security import require_project_member, signed_in_user

router = APIRouter()


def _sprint_metrics(db, sprint):
    links = db.execute(
        """SELECT committed_points,completed_points,added_at,removed_at
           FROM sprint_work_items WHERE sprint_id=?""", (sprint["id"],)
    ).fetchall()
    current_links = [row for row in links if row["removed_at"] is None]
    planned = sprint["planned_points"]
    if planned is None:
        planned = sum(row["committed_points"] for row in current_links)
    completed = sum(row["completed_points"] or 0 for row in links)
    completed_count = sum(row["completed_points"] is not None for row in links)
    current_committed = sum(row["committed_points"] for row in current_links)
    remaining = sum(row["committed_points"] for row in current_links if row["completed_points"] is None)
    added_after_start = sum(
        row["committed_points"] for row in links
        if sprint["started_at"] and row["added_at"] > sprint["started_at"]
    )
    removed_after_start = sum(
        row["committed_points"] for row in links
        if sprint["started_at"] and row["removed_at"] and row["removed_at"] >= sprint["started_at"]
    )
    target = sprint["target_points"] or 0
    return {
        "planned_points": round(planned, 2),
        "current_committed_points": round(current_committed, 2),
        "completed_points": round(completed, 2),
        "remaining_committed_points": round(remaining, 2),
        "target_progress": round(completed / target * 100, 1) if target else None,
        "completed_item_count": completed_count,
        "planned_item_count": len(current_links),
        "scope_added_points": round(added_after_start, 2),
        "scope_removed_points": round(removed_after_start, 2),
    }


@router.get("/api/projects/{project_id}/analytics")
def project_analytics(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user["id"], project_id)
        teams = db.execute(
            """SELECT t.id,t.name FROM project_teams pt JOIN teams t ON t.id=pt.team_id
               WHERE pt.project_id=?
               UNION SELECT t.id,t.name FROM projects p JOIN teams t ON t.id=p.team_id WHERE p.id=?
               ORDER BY name""", (project_id, project_id)
        ).fetchall()
        sprint_rows = db.execute(
            """SELECT s.*,t.name AS team_name FROM sprints s JOIN teams t ON t.id=s.team_id
               WHERE s.project_id=? ORDER BY s.start_date DESC,s.id DESC""", (project_id,)
        ).fetchall()
        sprints = []
        for row in sprint_rows:
            sprint = dict(row)
            sprint.update(_sprint_metrics(db, row))
            sprints.append(sprint)

        velocity = []
        for team in teams:
            completed_sprints = [sprint for sprint in sprints if sprint["team_id"] == team["id"] and sprint["status"] == "completed"]
            recent = sorted(completed_sprints, key=lambda value: (value["completed_at"] or "", value["id"]), reverse=True)[:3]
            velocity.append({
                "team_id": team["id"],
                "team_name": team["name"],
                "completed_sprints": len(completed_sprints),
                "average_velocity": round(sum(item["completed_points"] for item in recent) / len(recent), 2) if recent else None,
                "recent_velocities": [
                    {"sprint_id": item["id"], "sprint_name": item["name"], "points": item["completed_points"]}
                    for item in reversed(recent)
                ],
            })

        changes = db.execute(
            """SELECT cr.id,cr.work_item_id,w.title AS work_item_title,cr.requester_id,
                      u.name AS requester,cr.rationale,cr.proposed_description,cr.status,
                      cr.created_at,cr.updated_at,
                      (SELECT COUNT(*) FROM change_request_impacts ci WHERE ci.request_id=cr.id) AS affected_count
               FROM change_requests cr
               JOIN work_items w ON w.id=cr.work_item_id
               JOIN users u ON u.id=cr.requester_id
               WHERE cr.project_id=?
               ORDER BY cr.updated_at DESC,cr.id DESC LIMIT 10""", (project_id,)
        ).fetchall()
        totals = db.execute(
            """SELECT COUNT(*) AS total,
                      SUM(CASE WHEN status='accepted' THEN 1 ELSE 0 END) AS applied,
                      SUM(CASE WHEN status='declined' THEN 1 ELSE 0 END) AS declined,
                      SUM(CASE WHEN status IN ('awaiting_team_lead','awaiting_project_manager') THEN 1 ELSE 0 END) AS pending
               FROM change_requests WHERE project_id=?""", (project_id,)
        ).fetchone()
        affected_total = db.execute(
            """SELECT COUNT(DISTINCT ci.work_item_id) AS count
               FROM change_request_impacts ci JOIN change_requests cr ON cr.id=ci.request_id
               WHERE cr.project_id=? AND cr.status='accepted'""", (project_id,)
        ).fetchone()["count"]
        return {
            "teams": [dict(team) for team in teams],
            "sprints": sprints,
            "velocity_by_team": velocity,
            "requirement_changes": {
                "total": totals["total"] or 0,
                "applied": totals["applied"] or 0,
                "declined": totals["declined"] or 0,
                "pending": totals["pending"] or 0,
                "affected_item_count": affected_total,
                "recent": [dict(row) for row in changes],
            },
        }
