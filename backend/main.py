from pathlib import Path
import time

from fastapi import FastAPI, Request
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from . import auth, change_analysis, projects, teams
from . import change_requests, notifications, work_items
from . import analytics, sprints
from . import estimation
from . import profile_photos
from .database import initialize_database

app = FastAPI(title="TaskCraft")
initialize_database()


@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time-Ms"] = f"{(time.perf_counter() - start) * 1000:.1f}"
    return response

app.include_router(auth.router)
app.include_router(profile_photos.router)
app.include_router(teams.router)
app.include_router(projects.router)
app.include_router(work_items.router)
app.include_router(change_requests.router)
app.include_router(notifications.router)
app.include_router(sprints.router)
app.include_router(analytics.router)
app.include_router(change_analysis.router)
app.include_router(estimation.router)
