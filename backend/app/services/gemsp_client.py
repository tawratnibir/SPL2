from functools import lru_cache
from gradio_client import Client
from ..config import HF_SPACE_ID, HF_TOKEN

KNOWN_PROJECTS: tuple[str, ...] = (
    "APSTUD",
    "BAM",
    "CLOV",
    "DM",
    "DURACLOUD",
    "GHS",
    "JSW",
    "MDL",
    "MESOS",
    "MULE",
    "STUDIO",
    "TDQ",
    "TESB",
    "TIMOB",
    "TISTUD",
    "USERGRID",
    "XD",
)


@lru_cache(maxsize=1)
def get_hf_client() -> Client:
    # Model startup and ZeroGPU queueing can take longer than the client's
    # default HTTP read timeout. Keep enough time for a cold start to finish.
    return Client(HF_SPACE_ID, hf_token=HF_TOKEN, httpx_kwargs={"timeout": 300})


def predict_story_points(
    title: str,
    description: str = "",
    project: str = "",
) -> tuple[float, dict]:
    client = get_hf_client()
    try:
        story_points, details = client.predict(
            title.strip(),
            description.strip(),
            project.strip(),
            api_name="/predict",
        )
    except Exception:
        get_hf_client.cache_clear()
        raise
    return float(story_points), dict(details)
