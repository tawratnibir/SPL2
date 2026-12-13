import io
import secrets
import warnings

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps, UnidentifiedImageError

from .database import connect
from .security import signed_in_user

router = APIRouter()
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 16_000_000
ALLOWED_TYPES = {'image/jpeg', 'image/png', 'image/webp'}


def photo_url(user_id, version):
    return f'/api/users/{user_id}/photo?v={version}' if version else None


def normalize_photo(data: bytes) -> bytes:
    if not data or len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413 if data else 422, 'Choose an image smaller than 5 MB')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as image:
                if image.format not in {'JPEG', 'PNG', 'WEBP'}:
                    raise HTTPException(422, 'Choose a JPEG, PNG, or WebP image')
                if image.width * image.height > MAX_PIXELS:
                    raise HTTPException(422, 'Choose an image with at most 16 million pixels')
                image.load()
                oriented = ImageOps.exif_transpose(image)
                resized = ImageOps.fit(oriented.convert('RGBA'), (512, 512), method=Image.Resampling.LANCZOS)
                # Save fresh pixels, excluding the source image's EXIF and metadata.
                clean = Image.new('RGBA', resized.size)
                clean.paste(resized)
                output = io.BytesIO()
                clean.save(output, format='WEBP', quality=88)
                return output.getvalue()
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise HTTPException(422, 'This image could not be read. Choose a valid JPEG, PNG, or WebP image.') from exc


def store_photo(user_id, image):
    with connect(write=True) as db:
        version = secrets.token_hex(12)
        db.execute('INSERT INTO user_photos VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET image=excluded.image', (user_id, image))
        db.execute('UPDATE users SET photo_version=? WHERE id=?', (version, user_id))
        return {'photo_url': photo_url(user_id, version)}


@router.put('/api/me/photo')
async def upload_photo(request: Request):
    with connect() as db:
        user_id = signed_in_user(request, db)['id']
    if request.headers.get('content-type', '').split(';')[0].strip().lower() not in ALLOWED_TYPES:
        raise HTTPException(415, 'Choose a JPEG, PNG, or WebP image')
    contents = bytearray()
    async for chunk in request.stream():
        contents.extend(chunk)
        if len(contents) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, 'Profile photos must be smaller than 5 MB')
    image = await run_in_threadpool(normalize_photo, bytes(contents))
    return await run_in_threadpool(store_photo, user_id, image)


@router.delete('/api/me/photo', status_code=204)
def remove_photo(request: Request):
    with connect(write=True) as db:
        user = signed_in_user(request, db)
        db.execute('DELETE FROM user_photos WHERE user_id=?', (user['id'],))
        db.execute('UPDATE users SET photo_version=NULL WHERE id=?', (user['id'],))


@router.get('/api/users/{user_id}/photo')
def get_photo(user_id: int, request: Request, v: str | None = None):
    with connect() as db:
        signed_in_user(request, db)
        photo = db.execute('''SELECT p.image,u.photo_version FROM user_photos p
            JOIN users u ON u.id=p.user_id WHERE p.user_id=?''', (user_id,)).fetchone()
        if photo is None or (v is not None and v != photo['photo_version']):
            raise HTTPException(404, 'Profile photo not found')
        return Response(bytes(photo['image']), media_type='image/webp', headers={
            'Cache-Control': 'private, max-age=31536000, immutable' if v else 'private, no-cache',
            'X-Content-Type-Options': 'nosniff',
        })
