from functools import lru_cache
from gradio_client import Client
from app.config import HF_SPACE_ID, HF_TOKEN

@lru_cache(maxsize=1)
def get_hf_client() -> Client:
    return Client(HF_SPACE_ID, token=HF_TOKEN)

def predict_story_points(title: str, description: str="", project: str = "") -> tuple[float, dict]:
    client = get_hf_client()
    story_points, details = client.predict(
        title.strip(),
        description.strip(),
        project.strip(),
        api_name="/predict",
    )
    return float(story_points), dict(details)