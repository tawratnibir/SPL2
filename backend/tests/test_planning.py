import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

from backend import database
from backend.analytics import project_analytics
from backend.change_requests import resolve_change_impact, review_change_request
from backend.projects import list_items, developer_profile
from backend.schemas import (WorkItemInput, WorkItemEditInput, WorkItemStatusInput, WorkItemAssignmentsInput,
                             AcceptedPointsInput, SprintInput, SprintItemsInput, SprintCloseInput,
                             ImpactResolutionInput, ChangeRequestReviewInput)
from backend.sprints import (create_sprint, add_sprint_items, start_sprint, get_sprint, complete_sprint,
                             cancel_sprint, remove_sprint_item)
from backend.work_items import (create_item, update_item, update_item_status, update_assignments,
                                set_accepted_points, claim_item)


def request(user_id):
    return Request({'type': 'http', 'method': 'GET', 'path': '/', 'headers': [(b'cookie', f'taskcraft_session=test-{user_id}'.encode())]})


class PlanningWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.original = database.DATABASE
        database.DATABASE = Path(self.directory.name) / 'planning.sqlite3'
        database.initialize_database()
        with database.connect() as db:
            for uid, name in [(1,'Manager'), (2,'Scrum Master'), (3,'Developer'), (4,'Outsider'), (5,'Other developer')]:
                db.execute('INSERT INTO users (id,name,email,username) VALUES (?,?,?,?)', (uid,name,f'user{uid}@example.com',f'user{uid}'))
                db.execute('INSERT INTO sessions VALUES (?,?)', (f'test-{uid}',uid))
            db.execute("INSERT INTO organizations VALUES (1,'Organization',1)")
            db.executemany('INSERT INTO teams VALUES (?,1,?)', [(1,'Team A'),(2,'Team B'),(3,'Other team')])
            db.executemany("INSERT INTO team_members VALUES (?,?,'member')", [(2,1),(3,1),(3,2),(5,2)])
            db.execute("INSERT INTO projects (id,name,organization_id) VALUES (1,'Project',1)")
            db.executemany('INSERT INTO project_teams VALUES (1,?)', [(1,),(2,)])
            db.execute("INSERT INTO project_members VALUES (1,1,'project_manager')")

    def tearDown(self):
        database.DATABASE = self.original
        self.directory.cleanup()

    def item(self, points=None, reporting=1):
        item_id = create_item(1, WorkItemInput(title='Story', description='Original requirement'), request(1))['id']
        update_assignments(1,item_id,WorkItemAssignmentsInput(team_ids=[1,2],developer_ids=[3],reporting_team_id=reporting),request(1))
        if points is not None:
            self.confirm(item_id,points)
        return item_id

    def confirm(self, item_id, points):
        return set_accepted_points(1,item_id,AcceptedPointsInput(points=points),request(3))

    def sprint(self):
        return create_sprint(1,SprintInput(name='Sprint',goal='Deliver the stories',team_ids=[1,2],scrum_master_id=2,start_date='2026-12-01',end_date='2026-12-15'),request(1))['id']

    def add(self, sprint_id, *items):
        return add_sprint_items(1,sprint_id,SprintItemsInput(work_item_ids=list(items)),request(2))

    def status(self, item_id, status, reason='', blocked_reason=None):
        return update_item_status(1,item_id,WorkItemStatusInput(status=status,reason=reason,blocked_reason=blocked_reason),request(3))

    def test_unconfirmed_planning_zero_point_confirmation_and_reopening(self):
        item_id = self.item()
        sprint_id = self.sprint()
        self.add(sprint_id,item_id)
        with self.assertRaises(HTTPException) as error:
            start_sprint(1,sprint_id,request(2))
        self.assertEqual(error.exception.status_code,422)
        self.confirm(item_id,0)
        self.assertEqual(start_sprint(1,sprint_id,request(2))['planned_points'],0)
        self.status(item_id,'done')
        complete_sprint(1,sprint_id,request(2),SprintCloseInput())
        with self.assertRaises(HTTPException):
            self.status(item_id,'in_progress')
        self.status(item_id,'in_progress','Follow-up work is needed')
        snapshot = get_sprint(1,sprint_id,request(3))
        self.assertEqual(snapshot['items'][0]['status'],'done')
        self.assertEqual(snapshot['items'][0]['current_status'],'in_progress')
        self.assertEqual(project_analytics(1,request(3))['progress']['done'],0)
        historical = project_analytics(1,request(3),sprint_id=sprint_id)
        self.assertEqual(historical['progress']['done'],1)
        self.assertTrue(historical['summary']['historical'])

    def test_scope_changes_delivery_attribution_and_frozen_snapshots(self):
        item_id = self.item(5)
        sprint_id = self.sprint()
        self.add(sprint_id,item_id)
        start_sprint(1,sprint_id,request(2))
        self.confirm(item_id,8)
        before = get_sprint(1,sprint_id,request(2))
        self.assertEqual(before['planned_points'],5)
        self.assertEqual(before['items'][0]['started_points'],5)
        self.assertEqual(before['items'][0]['committed_points'],8)
        self.assertEqual(before['scope_events'][0]['event_type'],'estimate_changed')
        # Re-adding an existing item cannot reset its original commitment.
        self.add(sprint_id,item_id)
        self.status(item_id,'done')
        self.add(sprint_id,item_id)
        complete_sprint(1,sprint_id,request(2),SprintCloseInput())
        self.status(item_id,'in_progress','Revisit implementation')
        self.confirm(item_id,13)
        analytics = project_analytics(1,request(3))
        self.assertEqual(analytics['velocity_by_team'][0]['average_velocity'],8)
        self.assertEqual(analytics['velocity_by_team'][1]['average_velocity'],0)
        self.assertEqual(project_analytics(1,request(3),sprint_id=sprint_id)['summary']['finished_points'],8)
        database.initialize_database()
        self.assertEqual(get_sprint(1,sprint_id,request(3))['items'][0]['started_points'],5)

    def test_closeout_moves_unfinished_items_and_cancellation_excludes_velocity(self):
        first, second = self.item(3), self.item(5)
        sprint_id, destination = self.sprint(), self.sprint()
        self.add(sprint_id,first,second)
        start_sprint(1,sprint_id,request(2))
        self.status(first,'done')
        self.status(second,'in_review')
        complete_sprint(1,sprint_id,request(2),SprintCloseInput(move_to_sprint_id=destination))
        moved = get_sprint(1,destination,request(2))
        self.assertEqual(moved['items'][0]['id'],second)
        self.assertEqual(moved['items'][0]['status'],'backlog')
        old = get_sprint(1,sprint_id,request(2))
        self.assertEqual(old['items'][1]['status'],'in_review')
        start_sprint(1,destination,request(2))
        cancel_sprint(1,destination,request(2),SprintCloseInput())
        self.assertEqual(get_sprint(1,destination,request(2))['status'],'cancelled')
        self.assertEqual(project_analytics(1,request(3))['velocity_by_team'][0]['completed_sprints'],1)

    def test_permissions_reporting_team_and_profile_visibility(self):
        item_id = self.item(3,reporting=None)
        sprint_id = self.sprint()
        self.add(sprint_id,item_id)
        with self.assertRaises(HTTPException):
            start_sprint(1,sprint_id,request(2))
        with self.assertRaises(HTTPException):
            update_assignments(1,item_id,WorkItemAssignmentsInput(team_ids=[3]),request(1))
        with self.assertRaises(HTTPException):
            self.add(self.sprint(),item_id)
        with self.assertRaises(HTTPException):
            update_item_status(1,item_id,WorkItemStatusInput(status='ready'),request(5))
        claim_item(1,item_id,request(5))
        update_item_status(1,item_id,WorkItemStatusInput(status='ready'),request(5))
        update_item_status(1,item_id,WorkItemStatusInput(status='in_progress'),request(2))
        with self.assertRaises(HTTPException):
            developer_profile(1,3,request(4))
        profile = developer_profile(1,3,request(1))
        self.assertEqual(profile['email'],'user3@example.com')
        self.assertEqual(len(profile['teams']),2)
        self.assertNotIn('password_hash',profile)

    def test_blocked_progress_and_estimate_invalidation(self):
        item_id = self.item(5)
        self.status(item_id,'in_progress',blocked_reason='Waiting on API')
        with self.assertRaises(HTTPException):
            self.status(item_id,'done')
        self.status(item_id,'in_review',blocked_reason='')
        update_item(1,item_id,WorkItemEditInput(title='Story',description='Updated requirement',change_reason='Expanded scope'),request(1))
        item = list_items(1,request(3))[0]
        self.assertFalse(item['estimate_confirmed'])
        self.assertEqual(item['accepted_points'],5)
        analytics = project_analytics(1,request(3))
        self.assertEqual(analytics['summary']['awaiting_confirmation'],1)
        self.assertEqual(analytics['summary']['team_estimated_points'],0)
        self.assertEqual(analytics['summary']['work_item_count'],1) # Two assigned teams count once.
        with self.assertRaises(HTTPException):
            self.status(item_id,'done')
        self.confirm(item_id,8)
        self.status(item_id,'done')
        self.assertEqual(project_analytics(1,request(3))['summary']['finished_points'],8)

    def test_accepted_change_and_resolved_impact_invalidate_estimates(self):
        first, affected = self.item(3), self.item(5)
        with database.connect() as db:
            result = db.execute("INSERT INTO change_requests (project_id,work_item_id,requester_id,rationale,proposed_description,status) VALUES (1,?,3,'New scope','New description','awaiting_project_manager')", (first,))
            change_id = result.lastrowid
            db.execute("INSERT INTO change_request_impacts (request_id,work_item_id,reason) VALUES (?,?,'Dependent API')", (change_id,affected))
        with patch('backend.app.services.gemsp_client.predict_story_points', return_value=(8,{})):
            review_change_request(1,change_id,ChangeRequestReviewInput(action='accept'),request(1))
        rows = list_items(1,request(3))
        self.assertFalse(rows[0]['estimate_confirmed'])
        self.assertTrue(rows[1]['estimate_confirmed'])
        resolve_change_impact(1,affected,change_id,ImpactResolutionInput(note='Needs changes too',requires_reestimation=True),request(3))
        self.assertFalse(list_items(1,request(3))[1]['estimate_confirmed'])

    def test_add_remove_scope_log_and_repeated_migration(self):
        first, added = self.item(3), self.item(5)
        sprint_id = self.sprint()
        self.add(sprint_id,first)
        start_sprint(1,sprint_id,request(2))
        self.add(sprint_id,added)
        database.initialize_database()
        payload = get_sprint(1,sprint_id,request(2))
        self.assertEqual(payload['planned_points'],3)
        self.assertEqual(payload['items'][1]['started_points'],0)
        remove_sprint_item(1,sprint_id,added,request(2))
        metrics = project_analytics(1,request(3))['sprints'][0]
        self.assertEqual(metrics['scope_added_points'],5)
        self.assertEqual(metrics['scope_removed_points'],5)

    def test_upgrade_preserves_legacy_progress_points_and_delivery(self):
        import sqlite3
        from backend.planning_migrations import migrate_planning
        db = sqlite3.connect(':memory:')
        db.row_factory = sqlite3.Row
        try:
            db.executescript('''
                CREATE TABLE users (id INTEGER PRIMARY KEY);
                CREATE TABLE teams (id INTEGER PRIMARY KEY);
                CREATE TABLE work_items (id INTEGER PRIMARY KEY, status TEXT CHECK(status IN ('backlog','in_progress','done')), accepted_points REAL);
                CREATE TABLE sprints (id INTEGER PRIMARY KEY, team_id INTEGER, status TEXT CHECK(status IN ('planned','active','completed')), started_at TEXT);
                CREATE TABLE sprint_work_items (sprint_id INTEGER, work_item_id INTEGER, committed_points REAL, completed_points REAL);
                INSERT INTO work_items VALUES (1,'done',5);
                INSERT INTO sprints VALUES (1,7,'completed','2026-12-01');
                INSERT INTO sprint_work_items VALUES (1,1,5,5);
            ''')
            migrate_planning(db)
            migrate_planning(db)
            item = db.execute('SELECT * FROM work_items').fetchone()
            link = db.execute('SELECT * FROM sprint_work_items').fetchone()
            self.assertEqual(item['progress_state'],'done')
            self.assertEqual(item['accepted_points'],5)
            self.assertEqual(item['estimate_confirmed'],1)
            self.assertEqual(link['completed_points'],5)
            self.assertEqual(link['started_points'],5)
            self.assertEqual(link['reporting_team_id'],7)
            self.assertEqual(link['finished_status'],'done')
        finally:
            db.close()


if __name__ == '__main__':
    unittest.main()
