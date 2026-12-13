from fastapi import APIRouter, HTTPException, Request

from .database import connect
from .security import require_project_member, signed_in_user
from .planning import project_teams, item_payload
from .sprints import _sprint_payload

router = APIRouter()


def _sprint_metrics(db, sprint):
    links = list(db.execute('SELECT * FROM sprint_work_items WHERE sprint_id=?', (sprint['id'],)))
    live = [r for r in links if r['removed_at'] is None]
    events = list(db.execute('SELECT * FROM sprint_scope_events WHERE sprint_id=?', (sprint['id'],)))
    completed = sum(r['completed_points'] or 0 for r in live)
    current = sum(r['committed_points'] for r in live)
    return {
        'planned_points': sprint['planned_points'],
        'current_committed_points': current,
        'completed_points': completed,
        'remaining_committed_points': sum(r['committed_points'] for r in live if r['completed_points'] is None),
        'target_progress': round(completed / sprint['target_points'] * 100, 1) if sprint['target_points'] else None,
        'completed_item_count': sum(r['completed_points'] is not None for r in live),
        'planned_item_count': len(live),
        'scope_added_points': sum(e['after_points'] for e in events if e['event_type']=='added'),
        'scope_removed_points': sum(e['before_points'] for e in events if e['event_type']=='removed'),
        'scope_estimate_change': sum(e['after_points']-e['before_points'] for e in events if e['event_type']=='estimate_changed'),
    }


@router.get('/api/projects/{project_id}/analytics')
def project_analytics(project_id: int, request: Request, team_id: int | None = None, sprint_id: int | None = None):
    with connect() as db:
        user = signed_in_user(request, db)
        require_project_member(db, user['id'], project_id)
        teams = project_teams(db, project_id)
        if team_id is not None and team_id not in {t['id'] for t in teams}:
            raise HTTPException(422, 'Choose a team in this project')
        sprint_rows = list(db.execute('SELECT * FROM sprints WHERE project_id=? ORDER BY start_date DESC,id DESC', (project_id,)))
        selected_sprint = next((s for s in sprint_rows if s['id']==sprint_id), None)
        if sprint_id is not None and selected_sprint is None:
            raise HTTPException(404, 'Sprint not found')
        historical = selected_sprint is not None and selected_sprint['lifecycle_status'] in ('completed','cancelled')
        rows = list(db.execute('SELECT * FROM work_items WHERE project_id=? ORDER BY id', (project_id,)))
        links = {}
        if selected_sprint:
            links = {r['work_item_id']: r for r in db.execute('SELECT * FROM sprint_work_items WHERE sprint_id=? AND removed_at IS NULL', (sprint_id,))}
            rows = [r for r in rows if r['id'] in links]
        if team_id:
            if selected_sprint:
                rows = [r for r in rows if (links[r['id']]['reporting_team_id'] if historical else r['reporting_team_id'])==team_id]
            else:
                assigned = {r['work_item_id'] for r in db.execute('SELECT work_item_id FROM work_item_teams WHERE team_id=?', (team_id,))}
                rows = [r for r in rows if r['id'] in assigned or r['reporting_team_id']==team_id]
        pending = [r for r in rows if not r['estimate_confirmed'] or r['accepted_points'] is None] if not historical else []
        progress = {k: 0 for k in ['backlog','ready','in_progress','in_review','done']}
        for row in rows:
            state = links[row['id']]['finished_status'] if historical else row['progress_state']
            progress[state or 'backlog'] += 1
        summary = {
            'work_item_count': len(rows),
            'team_estimated_points': sum(links[r['id']]['committed_points'] for r in rows) if historical else sum(r['accepted_points'] for r in rows if r['estimate_confirmed'] and r['accepted_points'] is not None),
            'awaiting_confirmation': len(pending),
            'finished_points': sum(links[r['id']]['completed_points'] or 0 for r in rows) if historical else sum(r['accepted_points'] for r in rows if r['progress_state']=='done' and r['estimate_confirmed'] and r['accepted_points'] is not None),
            'blocked_count': sum(bool(r['blocked_reason']) and r['progress_state']!='done' for r in rows) if not historical else 0,
            'historical': historical,
        }
        sprints = []
        for row in sprint_rows:
            payload = _sprint_payload(db, row['id'], user['id'])
            payload.update(_sprint_metrics(db, row))
            sprints.append(payload)
        velocity = []
        for team in teams:
            completed = [s for s in sprints if s['status']=='completed' and team['id'] in {t['id'] for t in s['teams']}]
            recent = sorted(completed, key=lambda s: (s['completed_at'] or '',s['id']), reverse=True)[:3]
            values = [{'sprint_id': s['id'], 'sprint_name': s['name'], 'points': sum(i['completed_points'] or 0 for i in s['items'] if not i['removed_at'] and db.execute('SELECT reporting_team_id FROM sprint_work_items WHERE sprint_id=? AND work_item_id=?', (s['id'],i['id'])).fetchone()['reporting_team_id']==team['id'])} for s in recent]
            velocity.append({'team_id': team['id'], 'team_name': team['name'], 'completed_sprints': len(completed),
                'average_velocity': round(sum(v['points'] for v in values)/len(values),2) if values else None,
                'recent_velocities': list(reversed(values))})
        # Change totals follow the same selected work-item scope as the headline metrics.
        ids = {r['id'] for r in rows}
        changes = [dict(r) for r in db.execute('''SELECT c.*,u.name AS requester,w.title AS work_item_title,
            (SELECT COUNT(*) FROM change_request_impacts i WHERE i.request_id=c.id) AS affected_count
            FROM change_requests c JOIN users u ON u.id=c.requester_id JOIN work_items w ON w.id=c.work_item_id
            WHERE c.project_id=? ORDER BY c.updated_at DESC,c.id DESC''', (project_id,)) if r['work_item_id'] in ids]
        affected = {r['work_item_id'] for r in db.execute('''SELECT i.work_item_id FROM change_request_impacts i
            JOIN change_requests c ON c.id=i.request_id WHERE c.project_id=? AND c.status='accepted' ''', (project_id,)) if r['work_item_id'] in ids}
        return {
            'summary': summary, 'progress': progress,
            'pending_items': [item_payload(db,r,user['id']) for r in pending],
            'blocked_items': [item_payload(db,r,user['id']) for r in rows if r['blocked_reason'] and not historical and r['progress_state']!='done'],
            'teams': teams, 'sprints': sprints, 'velocity_by_team': velocity,
            'requirement_changes': {'total': len(changes), 'applied': sum(c['status']=='accepted' for c in changes),
                'declined': sum(c['status']=='declined' for c in changes), 'pending': sum(c['status'].startswith('awaiting_') for c in changes),
                'affected_item_count': len(affected), 'recent': changes[:10]},
        }
