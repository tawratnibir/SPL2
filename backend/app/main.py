import time                                                                                                                                                             
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware

from app.config import FRONTEND_ORIGIN, HF_SPACE_ID
from app.schemas import EstimateRequest, EstimateResponse
from app.services.gemsp_client import predict_story_points

app = FastAPI(title="TaskCraft API", version="0.1.0")

@app.middleware("http")
async def add_process_time_header(request: Request, call_next):                                                                                                         
        start = time.perf_counter()                                                                                                                                         
        response = await call_next(request)                                                                                                                                 
        elapsed_ms = (time.perf_counter() - start) * 1000                                                                                                                   
        response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.1f}"                                                                                                         
        return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Process-Time-Ms"],
)

@app.get("/health")
def health():
    return {"status":"ok", "space": HF_SPACE_ID}

@app.post("/api/estimate", response_model=EstimateResponse)
async def estimate_story_points(payload: EstimateRequest):
    try:
        story_points, details = await run_in_threadpool(
            predict_story_points,
            payload.title,
            payload.description,
            payload.project,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Higging Face interference failed: {exc}",
        ) from exc
    return EstimateResponse(story_points=story_points, details=details)