from pydantic import BaseModel, ConfigDict, Field, model_validator


class AccountInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_]+$")
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class LoginInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    email: str = Field(min_length=5, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class ChangePasswordInput(BaseModel):
    current_password: str = Field(default="", max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class GoogleLoginInput(BaseModel):
    credential: str = Field(min_length=20, max_length=10000)


class VerifyEmailInput(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class ResendVerificationInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    email: str = Field(min_length=5, max_length=254)


class UsernameInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    username: str = Field(min_length=3, max_length=30, pattern=r"^[A-Za-z0-9_]+$")


class OrganizationInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    team_name: str | None = Field(default=None, min_length=1, max_length=100)


class TeamInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)


class InvitationInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    email: str | None = Field(default=None, min_length=5, max_length=254)
    username: str | None = Field(default=None, min_length=3, max_length=30)

    @model_validator(mode="after")
    def exactly_one_recipient(self):
        if bool(self.email) == bool(self.username):
            raise ValueError("Provide either an email address or a username")
        return self


class AcceptInvitationInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    code: str = Field(min_length=6, max_length=128)


class LeaveOrganizationInput(BaseModel):
    transfer_to_user_id: int | None = None


class WorkItemInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=5000)


class WorkItemEditInput(WorkItemInput):
    change_reason: str = Field(min_length=1, max_length=2000)


class ImpactResolutionInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    note: str = Field(default="", max_length=1000)
    requires_reestimation: bool = False


class ProjectCreateInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    organization_id: int | None = None
    team_ids: list[int] = Field(default_factory=list, max_length=50)
    member_ids: list[int] = Field(default_factory=list, max_length=200)


class ProjectSettingsInput(BaseModel):
    allow_work_item_creation: str = Field(pattern="^(team_members|team_leads)$")
    change_request_route: str = Field(default="project_manager", pattern="^(project_manager|team_lead)$")
    estimator_project: str = Field(default="", max_length=100)


class ProjectAccessInput(BaseModel):
    team_ids: list[int] = Field(default_factory=list, max_length=50)
    member_ids: list[int] = Field(default_factory=list, max_length=200)
    manager_ids: list[int] = Field(default_factory=list, max_length=100)


class ChangeRequestInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    rationale: str = Field(min_length=1, max_length=3000)
    proposed_description: str = Field(min_length=1, max_length=5000)
    affected_items: list[dict] = Field(default_factory=list, max_length=100)


class ChangeRequestReviewInput(BaseModel):
    action: str = Field(pattern="^(forward|accept|decline)$")
    note: str = Field(default="", max_length=2000)


class SprintInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    team_id: int | None = None
    team_ids: list[int] = Field(default_factory=list, max_length=50)
    scrum_master_id: int | None = None
    name: str = Field(min_length=1, max_length=100)
    goal: str = Field(default="", max_length=1000)
    start_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    target_points: float = Field(default=0, ge=0, le=100000)


class SprintItemsInput(BaseModel):
    work_item_ids: list[int] = Field(min_length=1, max_length=200)


class WorkItemStatusInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    status: str = Field(pattern="^(backlog|ready|in_progress|in_review|done)$")
    reason: str = Field(default="", max_length=2000)
    blocked_reason: str | None = Field(default=None, max_length=2000)


class AcceptedPointsInput(BaseModel):
    points: float | None = Field(default=None, ge=0, le=100, allow_inf_nan=False)


class WorkItemAssignmentsInput(BaseModel):
    team_ids: list[int] = Field(default_factory=list, max_length=50)
    developer_ids: list[int] = Field(default_factory=list, max_length=200)
    reporting_team_id: int | None = None


class SprintCloseInput(BaseModel):
    move_to_sprint_id: int | None = None
