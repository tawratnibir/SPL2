from pydantic import BaseModel, ConfigDict, Field, field_validator


class EstimateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    description: str = Field(default="", max_length=5000)
    project: str = Field(default="", max_length=100)

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank.")
        return cleaned


class EstimateDetails(BaseModel):
    model_config = ConfigDict(extra="allow")

    ensemble_story_points: float
    random_forest: float
    xgboost: float | None = None
    rf_weight: float
    boost_weight: float
    z_score: float | None = None
    project: str | None = None
    scale_source: str | None = None
    pca_components: int | None = None
    embedding_model: str
    embedding_dimensions: int
    target_mode: str


class EstimateResponse(BaseModel):
    story_points: float
    details: EstimateDetails


class ProjectsResponse(BaseModel):
    projects: list[str]
