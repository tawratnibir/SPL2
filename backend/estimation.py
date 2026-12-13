import logging

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool

from .app.schemas import EstimateRequest, EstimateResponse, ProjectsResponse
from .app.services.gemsp_client import KNOWN_PROJECTS, predict_story_points

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/api/story-point-projects", response_model=ProjectsResponse)
def list_calibration_projects():
    return ProjectsResponse(projects=list(KNOWN_PROJECTS))


@router.post("/api/estimate", response_model=EstimateResponse)
async def estimate_story_points(payload: EstimateRequest):
    try:
        points, details = await run_in_threadpool(
            predict_story_points, payload.title, payload.description, payload.project
        )
    except Exception as exc:
        logger.exception("Story point estimation failed")
        raise HTTPException(status_code=502, detail="Hugging Face inference failed. Check the estimator service configuration.") from exc
    return EstimateResponse(story_points=points, details=details)
import logging
