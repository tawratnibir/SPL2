from pathlib import Path

from fastapi import FastAPI
from dotenv import load_dotenv

from . import auth, change_analysis, projects, teams
from .database import initialize_database

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

app = FastAPI(title="TaskCraft")
initialize_database()

app.include_router(auth.router)
app.include_router(teams.router)
app.include_router(projects.router)
app.include_router(change_analysis.router)
