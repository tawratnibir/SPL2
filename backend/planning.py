from fastapi import HTTPException

from .security import is_project_manager
from .profile_photos import photo_url


def project_teams(db, project_id):
    return [dict(row) for row in db.execute('''
        SELECT t.id,t.name FROM teams t WHERE t.id IN
        (SELECT team_id FROM project_teams WHERE project_id=?
         UNION SELECT team_id FROM projects WHERE id=?) ORDER BY t.name
    ''', (project_id, project_id))]


def project_people(db, project_id):
    return [{**dict(row), 'photo_url': photo_url(row['id'], row['photo_version'])} for row in db.execute('''
        SELECT u.id,u.name,u.username,u.email,u.photo_version FROM users u WHERE u.email_verified=1 AND u.id IN (
          SELECT user_id FROM project_members WHERE project_id=?
          UNION SELECT tm.user_id FROM team_members tm WHERE tm.team_id IN (
            SELECT team_id FROM project_teams WHERE project_id=?
            UNION SELECT team_id FROM projects WHERE id=?)) ORDER BY u.name,u.id
    ''', (project_id, project_id, project_id))]


def can_manage_sprint(db, user_id, sprint):
    return is_project_manager(db, user_id, sprint['project_id']) or sprint['scrum_master_id'] == user_id


def require_sprint_manager(db, user_id, sprint):
    if not can_manage_sprint(db, user_id, sprint):
        raise HTTPException(403, 'Only a project manager or this sprint’s scrum master can do that')


def can_update_progress(db, user_id, project_id, item_id):
    return is_project_manager(db, user_id, project_id) or bool(db.execute('''
        SELECT 1 FROM work_item_developers WHERE work_item_id=? AND user_id=?
        UNION SELECT 1 FROM sprint_work_items wi JOIN sprints s ON s.id=wi.sprint_id
          WHERE wi.work_item_id=? AND wi.removed_at IS NULL
          AND s.lifecycle_status IN ('planned','active') AND s.scrum_master_id=?
    ''', (item_id, user_id, item_id, user_id)).fetchone())


def item_payload(db, row, user_id=None):
    result = dict(row)
    result['status'] = row['progress_state']
    result['estimate_confirmed'] = bool(row['estimate_confirmed'])
    result['teams'] = [dict(x) for x in db.execute('''SELECT t.id,t.name FROM work_item_teams wt
        JOIN teams t ON t.id=wt.team_id WHERE wt.work_item_id=? ORDER BY t.name''', (row['id'],))]
    result['developers'] = [{**dict(x), 'photo_url': photo_url(x['id'], x['photo_version'])} for x in db.execute('''SELECT u.id,u.name,u.username,u.photo_version FROM work_item_developers wd
        JOIN users u ON u.id=wd.user_id WHERE wd.work_item_id=? ORDER BY u.name''', (row['id'],))]
    result['sprint'] = None
    current = db.execute('''SELECT s.id,s.name,s.lifecycle_status AS status FROM sprint_work_items wi
        JOIN sprints s ON s.id=wi.sprint_id WHERE wi.work_item_id=? AND wi.removed_at IS NULL
        AND s.lifecycle_status IN ('planned','active') LIMIT 1''', (row['id'],)).fetchone()
    if current:
        result['sprint'] = dict(current)
    result['can_update_progress'] = can_update_progress(db, user_id, row['project_id'], row['id']) if user_id else False
    result['can_manage_assignments'] = is_project_manager(db, user_id, row['project_id']) if user_id else False
    return result


def scope_event(db, sprint_id, item_id, actor_id, kind, before=0, after=0):
    db.execute('''INSERT INTO sprint_scope_events
        (sprint_id,work_item_id,actor_id,event_type,before_points,after_points) VALUES (?,?,?,?,?,?)''',
        (sprint_id, item_id, actor_id, kind, before, after))
