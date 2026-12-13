from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .security import signed_in_user

router = APIRouter()


@router.get("/api/notifications")
def list_notifications(request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        # Pending invitations become visible after the invitee creates an account
        # with the invited address and verifies that email.
        invitations = db.execute(
            """SELECT i.code AS id,'invitation' AS kind,'Team invitation' AS title,
                      'Invitation to join ' || t.name || ' from ' || u.name AS body,NULL AS read_at,
                      i.team_id AS team_id,NULL AS project_id,NULL AS work_item_id,
                      NULL AS change_request_id,i.created_at
               FROM invitations i JOIN teams t ON t.id=i.team_id
               JOIN users u ON u.id=i.invited_by
               WHERE i.email=? AND i.accepted=0 AND julianday(i.expires_at)>julianday('now')
               ORDER BY i.created_at DESC""", (user["email"],)
        ).fetchall()
        notifications = db.execute(
            """SELECT id,kind,title,body,read_at,project_id,work_item_id,change_request_id,created_at
               FROM notifications WHERE user_id=? ORDER BY (read_at IS NULL) DESC,id DESC""",
            (user["id"],),
        ).fetchall()
        return [dict(row) for row in invitations] + [dict(row) for row in notifications]


@router.post("/api/notifications/{notification_id}/read")
def mark_read(notification_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        result = db.execute("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?",
                            (notification_id, user["id"]))
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Notification not found")
        return {"read": True}
