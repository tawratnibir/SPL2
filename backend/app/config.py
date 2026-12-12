import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")

HF_SPACE_ID = os.getenv("HF_SPACE_ID", "tawratnibir/gemsp-story-point-estimator")
HF_TOKEN = os.getenv("HF_TOKEN") or None
FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173")