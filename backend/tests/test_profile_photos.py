import asyncio
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from PIL import Image
from starlette.requests import Request

from backend import database
from backend.auth import me
from backend.profile_photos import upload_photo, get_photo, remove_photo, normalize_photo, MAX_UPLOAD_BYTES


def image_bytes(color='red', format='PNG'):
    output = io.BytesIO()
    Image.new('RGB', (640, 320), color).save(output, format=format)
    return output.getvalue()


def request(user_id, data=b'', content_type='image/png'):
    async def receive():
        return {'type': 'http.request', 'body': data, 'more_body': False}
    headers = [(b'content-type', content_type.encode())]
    if user_id:
        headers.append((b'cookie', f'taskcraft_session=photo-{user_id}'.encode()))
    return Request({'type': 'http', 'method': 'PUT', 'path': '/api/me/photo', 'headers': headers}, receive)


async def inline(func, *args):
    return func(*args)


class ProfilePhotoTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.original = database.DATABASE
        database.DATABASE = Path(self.directory.name) / 'photos.sqlite3'
        database.initialize_database()
        with database.connect() as db:
            for uid in (1,2):
                db.execute('INSERT INTO users (id,name,email,username) VALUES (?,?,?,?)', (uid,f'User {uid}',f'user{uid}@example.com',f'user{uid}'))
                db.execute('INSERT INTO sessions VALUES (?,?)', (f'photo-{uid}',uid))

    def tearDown(self):
        database.DATABASE = self.original
        self.directory.cleanup()

    def upload(self, user_id, data, content_type='image/png'):
        # Exercise the request stream and handler without a server or worker thread.
        with patch('backend.profile_photos.run_in_threadpool', side_effect=inline):
            return asyncio.run(upload_photo(request(user_id,data,content_type)))

    def test_upload_normalizes_and_persists_a_member_photo(self):
        result = self.upload(1,image_bytes())
        self.assertTrue(result['photo_url'].startswith('/api/users/1/photo?v='))
        self.assertEqual(me(request(1))['photo_url'],result['photo_url'])
        database.initialize_database()
        response = get_photo(1,request(2))
        self.assertEqual(response.media_type,'image/webp')
        self.assertTrue(response.headers['cache-control'].startswith('private'))
        with Image.open(io.BytesIO(response.body)) as image:
            self.assertEqual(image.size,(512,512))
            self.assertEqual(image.format,'WEBP')
            self.assertNotIn('exif',image.info)

    def test_replacement_versions_and_own_account_removal(self):
        first = self.upload(1,image_bytes())['photo_url']
        second = self.upload(1,image_bytes('blue',format='JPEG'),'image/jpeg')['photo_url']
        self.assertNotEqual(first,second)
        with self.assertRaises(HTTPException) as error:
            get_photo(1,request(2),v=first.split('v=')[1])
        self.assertEqual(error.exception.status_code,404)
        remove_photo(request(2))
        self.assertEqual(get_photo(1,request(2)).status_code,200)
        remove_photo(request(1))
        self.assertIsNone(me(request(1))['photo_url'])
        with self.assertRaises(HTTPException):
            get_photo(1,request(1))

    def test_invalid_files_and_oversized_uploads_leave_existing_photo(self):
        original = self.upload(1,image_bytes())['photo_url']
        for contents, content_type, expected in [(b'<svg></svg>','image/svg+xml',415),(b'Not an image','image/png',422),(b'x'*(MAX_UPLOAD_BYTES+1),'image/png',413)]:
            with self.subTest(content_type=content_type,expected=expected):
                with self.assertRaises(HTTPException) as error:
                    self.upload(1,contents,content_type)
                self.assertEqual(error.exception.status_code,expected)
        self.assertEqual(me(request(1))['photo_url'],original)
        with self.assertRaises(HTTPException):
            normalize_photo(b'')

    def test_signed_out_requests_cannot_upload_read_or_remove(self):
        self.upload(1,image_bytes())
        for action in [lambda: self.upload(None,image_bytes()), lambda: get_photo(1,request(None)), lambda: remove_photo(request(None))]:
            with self.assertRaises(HTTPException) as error:
                action()
            self.assertEqual(error.exception.status_code,401)


if __name__ == '__main__':
    unittest.main()
