from datetime import date

from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .schemas import SprintInput, SprintItemsInput, SprintCloseInput
from .security import require_project_manager, require_project_member, signed_in_user
from .planning import project_teams, project_people, require_sprint_manager, can_manage_sprint, item_payload, scope_event
from .work_items import add_history
from .profile_photos import photo_url

router = APIRouter()


def _visible_sprint(db, user_id, project_id, sprint_id):
    require_project_member(db, user_id, project_id)
    row = db.execute('SELECT * FROM sprints WHERE id=? AND project_id=?', (sprint_id, project_id)).fetchone()
    if row is None:
        raise HTTPException(404, 'Sprint not found')
    return row


def _sprint_payload(db, sprint_id, user_id=None):
    sprint = db.execute('SELECT * FROM sprints WHERE id=?', (sprint_id,)).fetchone()
    if sprint is None:
        return None
    result = dict(sprint)
    result['status'] = sprint['lifecycle_status']
    result['teams'] = [dict(t) for t in db.execute('SELECT t.id,t.name FROM sprint_teams st JOIN teams t ON t.id=st.team_id WHERE st.sprint_id=? ORDER BY t.name', (sprint_id,))]
    result['team_name'] = ', '.join(t['name'] for t in result['teams'])
    master = db.execute('SELECT id,name,username,photo_version FROM users WHERE id=?', (sprint['scrum_master_id'],)).fetchone()
    result['scrum_master'] = {**dict(master), 'photo_url': photo_url(master['id'], master['photo_version'])} if master else None
    result['can_manage'] = can_manage_sprint(db, user_id, sprint) if user_id else False
    result['items'] = []
    for link in db.execute('SELECT * FROM sprint_work_items WHERE sprint_id=? ORDER BY added_at,work_item_id', (sprint_id,)):
        item = item_payload(db, db.execute('SELECT * FROM work_items WHERE id=?', (link['work_item_id'],)).fetchone(), user_id)
        item.update({key: link[key] for key in ['committed_points','completed_points','added_at','removed_at','completed_at','started_points','finished_status']})
        if sprint['lifecycle_status'] in ('completed', 'cancelled'):
            item['current_status'] = item['status']
            item['status'] = link['finished_status'] or item['status']
        result['items'].append(item)
    result['scope_events'] = [dict(e) for e in db.execute('''SELECT e.*,w.title,u.name AS actor FROM sprint_scope_events e
        LEFT JOIN work_items w ON w.id=e.work_item_id LEFT JOIN users u ON u.id=e.actor_id
        WHERE e.sprint_id=? ORDER BY e.id DESC''', (sprint_id,))]
    blockers = []
    if not result['scrum_master'] or sprint['scrum_master_id'] not in {p['id'] for p in project_people(db, sprint['project_id'])}:
        blockers.append({'item_id': None, 'title': 'Assign a scrum master with project access'})
    live = [i for i in result['items'] if not i['removed_at']]
    if not live:
        blockers.append({'item_id': None, 'title': 'Add at least one work item'})
    team_ids = {t['id'] for t in result['teams']}
    for item in live:
        reasons = []
        if not item['estimate_confirmed'] or item['accepted_points'] is None:
            reasons.append('team estimate needs confirmation')
        if item['status'] == 'done':
            reasons.append('already completed')
        if item['reporting_team_id'] not in team_ids:
            reasons.append('choose a reporting team participating in this sprint')
        if reasons:
            blockers.append({'item_id': item['id'], 'title': item['title'], 'reason': '; '.join(reasons)})
    result['start_blockers'] = blockers
    return result


def _validate_settings(db, project_id, data):
    teams = list(dict.fromkeys(data.team_ids or ([data.team_id] if data.team_id else [])))
    if not teams or not set(teams).issubset({t['id'] for t in project_teams(db, project_id)}):
        raise HTTPException(422, 'Choose one or more teams assigned to this project')
    if data.scrum_master_id is not None and data.scrum_master_id not in {p['id'] for p in project_people(db, project_id)}:
        raise HTTPException(422, 'Choose a scrum master with project access')
    try:
        if date.fromisoformat(data.end_date) <= date.fromisoformat(data.start_date):
            raise ValueError()
    except ValueError as exc:
        raise HTTPException(422, 'Enter valid dates; the end must be after the start') from exc
    return teams


@router.get('/api/projects/{project_id}/sprints')
def list_sprints(project_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user['id'], project_id)
        return [_sprint_payload(db, r['id'], user['id']) for r in db.execute('SELECT id FROM sprints WHERE project_id=? ORDER BY start_date DESC,id DESC', (project_id,))]


@router.post('/api/projects/{project_id}/sprints', status_code=201)
def create_sprint(project_id: int, data: SprintInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        require_project_manager(db, user['id'], project_id)
        teams = _validate_settings(db, project_id, data)
        result = db.execute('''INSERT INTO sprints (project_id,team_id,name,goal,start_date,end_date,target_points,created_by,scrum_master_id)
            VALUES (?,?,?,?,?,?,?,?,?)''', (project_id, teams[0], data.name, data.goal, data.start_date, data.end_date, data.target_points, user['id'], data.scrum_master_id))
        db.executemany('INSERT INTO sprint_teams VALUES (?,?)', [(result.lastrowid, t) for t in teams])
        return _sprint_payload(db, result.lastrowid, user['id'])


@router.get('/api/projects/{project_id}/sprints/{sprint_id}')
def get_sprint(project_id: int, sprint_id: int, request: Request):
    with connect() as db:
        user = signed_in_user(request, db)
        _visible_sprint(db, user['id'], project_id, sprint_id)
        return _sprint_payload(db, sprint_id, user['id'])


@router.patch('/api/projects/{project_id}/sprints/{sprint_id}')
def update_sprint(project_id: int, sprint_id: int, data: SprintInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        sprint = _visible_sprint(db, user['id'], project_id, sprint_id)
        require_sprint_manager(db, user['id'], sprint)
        if sprint['lifecycle_status'] != 'planned':
            raise HTTPException(409, 'Only planning sprints can change teams, dates, or scrum master')
        teams = _validate_settings(db, project_id, data)
        db.execute('UPDATE sprints SET name=?,goal=?,team_id=?,start_date=?,end_date=?,target_points=?,scrum_master_id=? WHERE id=?',
                   (data.name, data.goal, teams[0], data.start_date, data.end_date, data.target_points, data.scrum_master_id, sprint_id))
        db.execute('DELETE FROM sprint_teams WHERE sprint_id=?', (sprint_id,))
        db.executemany('INSERT INTO sprint_teams VALUES (?,?)', [(sprint_id, t) for t in teams])
        return _sprint_payload(db, sprint_id, user['id'])


def _add_item(db, sprint, item_id, user_id):
    item = db.execute('SELECT * FROM work_items WHERE id=? AND project_id=?', (item_id, sprint['project_id'])).fetchone()
    if item is None:
        raise HTTPException(404, f'Work item {item_id} was not found in this project')
    existing = db.execute('SELECT removed_at FROM sprint_work_items WHERE sprint_id=? AND work_item_id=?', (sprint['id'], item_id)).fetchone()
    if existing and existing['removed_at'] is None:
        return
    if item['progress_state'] == 'done':
        raise HTTPException(422, f'Completed work item {item_id} cannot be planned')
    if sprint['lifecycle_status'] == 'active':
        if not item['estimate_confirmed'] or item['accepted_points'] is None:
            raise HTTPException(422, f'Confirm the estimate of work item {item_id} before adding it to an active sprint')
        if not db.execute('SELECT 1 FROM sprint_teams WHERE sprint_id=? AND team_id=?', (sprint['id'], item['reporting_team_id'])).fetchone():
            raise HTTPException(422, f'Assign work item {item_id} a reporting team in this sprint')
    if db.execute('''SELECT 1 FROM sprint_work_items wi JOIN sprints s ON s.id=wi.sprint_id
        WHERE wi.work_item_id=? AND wi.removed_at IS NULL AND s.lifecycle_status IN ('planned','active') AND s.id<>?''', (item_id, sprint['id'])).fetchone():
        raise HTTPException(409, f'Work item {item_id} is already in another open sprint')
    points = item['accepted_points'] if item['accepted_points'] is not None else 0
    db.execute('''INSERT INTO sprint_work_items (sprint_id,work_item_id,committed_points,started_points,reporting_team_id)
        VALUES (?,?,?,?,?) ON CONFLICT(sprint_id,work_item_id) DO UPDATE SET committed_points=excluded.committed_points,
        started_points=COALESCE(sprint_work_items.started_points,excluded.started_points),reporting_team_id=excluded.reporting_team_id,
        added_at=CURRENT_TIMESTAMP,removed_at=NULL,completed_points=NULL,completed_at=NULL''',
        (sprint['id'], item_id, points, 0 if sprint['lifecycle_status']=='active' else None, item['reporting_team_id']))
    if sprint['lifecycle_status'] == 'active':
        scope_event(db, sprint['id'], item_id, user_id, 'added', after=points)
    add_history(db, item_id, user_id, 'added_to_sprint', {'sprint_id': sprint['id'], 'sprint_name': sprint['name'], 'committed_points': points})


@router.post('/api/projects/{project_id}/sprints/{sprint_id}/items')
def add_sprint_items(project_id: int, sprint_id: int, data: SprintItemsInput, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        sprint = _visible_sprint(db, user['id'], project_id, sprint_id)
        require_sprint_manager(db, user['id'], sprint)
        if sprint['lifecycle_status'] not in ('planned','active'):
            raise HTTPException(409, 'Closed sprints cannot be changed')
        for item_id in dict.fromkeys(data.work_item_ids):
            _add_item(db, sprint, item_id, user['id'])
        return _sprint_payload(db, sprint_id, user['id'])


@router.delete('/api/projects/{project_id}/sprints/{sprint_id}/items/{item_id}')
def remove_sprint_item(project_id: int, sprint_id: int, item_id: int, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        sprint = _visible_sprint(db, user['id'], project_id, sprint_id)
        require_sprint_manager(db, user['id'], sprint)
        if sprint['lifecycle_status'] not in ('planned','active'):
            raise HTTPException(409, 'Closed sprints cannot be changed')
        link = db.execute('SELECT * FROM sprint_work_items WHERE sprint_id=? AND work_item_id=? AND removed_at IS NULL', (sprint_id, item_id)).fetchone()
        if link is None:
            raise HTTPException(404, 'Work item is not in this sprint')
        if link['completed_points'] is not None:
            raise HTTPException(409, 'Reopen a completed item before removing it')
        db.execute('UPDATE sprint_work_items SET removed_at=CURRENT_TIMESTAMP WHERE sprint_id=? AND work_item_id=?', (sprint_id, item_id))
        if sprint['lifecycle_status'] == 'active':
            scope_event(db, sprint_id, item_id, user['id'], 'removed', before=link['committed_points'])
        add_history(db, item_id, user['id'], 'removed_from_sprint', {'sprint_id': sprint_id, 'sprint_name': sprint['name']})
        return _sprint_payload(db, sprint_id, user['id'])


@router.post('/api/projects/{project_id}/sprints/{sprint_id}/start')
def start_sprint(project_id: int, sprint_id: int, request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        sprint = _visible_sprint(db, user['id'], project_id, sprint_id)
        require_sprint_manager(db, user['id'], sprint)
        if sprint['lifecycle_status'] != 'planned':
            raise HTTPException(409, 'Only planning sprints can be started')
        payload = _sprint_payload(db, sprint_id, user['id'])
        if payload['start_blockers']:
            raise HTTPException(422, {'message': 'Resolve these items before starting the sprint', 'blockers': payload['start_blockers']})
        points = sum(i['accepted_points'] for i in payload['items'] if not i['removed_at'])
        db.execute('''UPDATE sprint_work_items SET committed_points=(SELECT accepted_points FROM work_items WHERE id=work_item_id),
            started_points=(SELECT accepted_points FROM work_items WHERE id=work_item_id),
            reporting_team_id=(SELECT reporting_team_id FROM work_items WHERE id=work_item_id)
            WHERE sprint_id=? AND removed_at IS NULL''', (sprint_id,))
        db.execute("UPDATE sprints SET status='active',lifecycle_status='active',planned_points=?,started_at=CURRENT_TIMESTAMP WHERE id=?", (points, sprint_id))
        return _sprint_payload(db, sprint_id, user['id'])


def _close_sprint(project_id, sprint_id, data, request, cancelled=False):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        sprint = _visible_sprint(db, user['id'], project_id, sprint_id)
        require_sprint_manager(db, user['id'], sprint)
        if sprint['lifecycle_status'] not in (('planned','active') if cancelled else ('active',)):
            raise HTTPException(409, 'This sprint cannot be closed in its current state')
        destination = None
        if data.move_to_sprint_id is not None:
            destination = _visible_sprint(db, user['id'], project_id, data.move_to_sprint_id)
            require_sprint_manager(db, user['id'], destination)
            if destination['id'] == sprint_id or destination['lifecycle_status'] != 'planned':
                raise HTTPException(422, 'Choose another planning sprint')
        live = db.execute('''SELECT wi.*,w.progress_state FROM sprint_work_items wi JOIN work_items w ON w.id=wi.work_item_id
            WHERE wi.sprint_id=? AND wi.removed_at IS NULL''', (sprint_id,)).fetchall()
        db.execute('''UPDATE sprint_work_items SET finished_status=(SELECT progress_state FROM work_items WHERE id=work_item_id)
            WHERE sprint_id=?''', (sprint_id,))
        status = 'cancelled' if cancelled else 'completed'
        db.execute("UPDATE sprints SET status='completed',lifecycle_status=?,completed_at=CURRENT_TIMESTAMP,cancelled_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?", (status, cancelled, sprint_id))
        for item in live:
            if item['progress_state'] != 'done':
                db.execute("UPDATE work_items SET progress_state='backlog',status='backlog' WHERE id=?", (item['work_item_id'],))
                add_history(db, item['work_item_id'], user['id'], 'sprint_closed', {'sprint_name': sprint['name'], 'destination': destination['name'] if destination else 'Backlog', 'before': item['progress_state'], 'after': 'backlog'})
                if destination:
                    _add_item(db, destination, item['work_item_id'], user['id'])
        return _sprint_payload(db, sprint_id, user['id'])


@router.post('/api/projects/{project_id}/sprints/{sprint_id}/complete')
def complete_sprint(project_id: int, sprint_id: int, request: Request, data: SprintCloseInput = SprintCloseInput()):
    return _close_sprint(project_id, sprint_id, data, request)


@router.post('/api/projects/{project_id}/sprints/{sprint_id}/cancel')
def cancel_sprint(project_id: int, sprint_id: int, request: Request, data: SprintCloseInput = SprintCloseInput()):
    return _close_sprint(project_id, sprint_id, data, request, cancelled=True)
