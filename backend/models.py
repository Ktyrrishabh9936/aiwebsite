from datetime import datetime, timezone
from typing import Any, List, Optional
from bson import ObjectId
from pydantic import BaseModel, Field, ConfigDict, BeforeValidator
from typing_extensions import Annotated


def _validate_objectid(v: Any) -> str:
    if isinstance(v, ObjectId):
        return str(v)
    return str(v)


PyObjectId = Annotated[str, BeforeValidator(_validate_objectid)]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, arbitrary_types_allowed=True)

    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        if not doc:
            return None
        return cls(**doc)

    def to_mongo(self, exclude_none: bool = True) -> dict:
        data = self.model_dump(by_alias=True, exclude_none=exclude_none)
        if data.get("_id") is None:
            data.pop("_id", None)
        return data


# ---------- Workspace / Brain ----------
class Workspace(BaseDocument):
    user_id: str
    name: str
    website_url: str
    public_key: str
    allowed_blog_origins: List[str] = Field(default_factory=list)
    model_id: str = "claude-sonnet-5-5"
    ai_qualification_config: dict = Field(default_factory=dict)
    modules: dict = Field(default_factory=lambda: {"real_estate": True, "agency": False})
    currency: str = "INR"
    qualification_profile_id: Optional[str] = None
    qualification_voice_provider: str = "plivo"
    brain: dict = Field(default_factory=dict)
    brain_status: str = "pending"  # pending | building | ready | error
    roadmap: List[dict] = Field(default_factory=list)
    created_at: str = Field(default_factory=now_iso)


class Task(BaseDocument):
    workspace_id: str
    title: str
    objective: str
    agent: str  # content | seo | creative | analytics
    deliverable_type: str = "blog_post"
    success_criteria: str = ""
    month_number: int = 1
    requires_approval: bool = False
    scheduled_time: str = Field(default_factory=now_iso)
    status: str = "pending"  # pending | running | awaiting_approval | done | failed
    output_ref: Optional[str] = None
    output_summary: str = ""
    output_payload: dict = Field(default_factory=dict)
    logs: List[str] = Field(default_factory=list)
    created_at: str = Field(default_factory=now_iso)


class Blog(BaseDocument):
    workspace_id: str
    title: str
    slug: str
    excerpt: str = ""
    hero_image: str = ""
    author: str = "SalesMars AI"
    read_time: str = "5 min read"
    tags: List[str] = Field(default_factory=list)
    blocks: List[dict] = Field(default_factory=list)
    content_html: str = ""
    meta_title: str = ""
    meta_description: str = ""
    keywords: List[str] = Field(default_factory=list)
    status: str = "draft"  # draft | published
    generated_by: str = ""
    created_at: str = Field(default_factory=now_iso)
    published_at: Optional[str] = None


class Notification(BaseDocument):
    workspace_id: str
    kind: str = "info"  # info | success | approval | error
    title: str
    body: str = ""
    read: bool = False
    created_at: str = Field(default_factory=now_iso)


class Workflow(BaseDocument):
    workspace_id: str
    kind: str = "ads_to_crm"
    status: str = "draft"  # draft | published
    sheet_connection_id: Optional[str] = None
    published_at: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)


class GoogleSheetConnection(BaseDocument):
    workspace_id: str
    google_email: Optional[str] = None
    spreadsheet_id: Optional[str] = None
    spreadsheet_name: Optional[str] = None
    sheet_name: Optional[str] = None
    header_row: List[str] = Field(default_factory=list)
    column_map: dict = Field(default_factory=dict)  # maps standard keys to headers
    cursor: int = 1  # processed rows cursor
    import_start_row: int = 2  # hard lower bound established when live sync starts
    live_import_started_at: Optional[str] = None
    tokens: dict = Field(default_factory=dict)  # access_token, refresh_token, etc.
    drive_watch_channel_id: Optional[str] = None
    drive_watch_resource_id: Optional[str] = None
    drive_watch_token: Optional[str] = None
    drive_watch_expiration: Optional[int] = None
    drive_watch_status: str = "inactive"
    drive_watch_error: Optional[str] = None
    pending_drive_watch_channel_id: Optional[str] = None
    pending_drive_watch_token: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)


class CRMLead(BaseDocument):
    workspace_id: str
    workflow_kind: str = "ads_to_crm"
    source: str = "google_sheet"
    sheet_row_key: str  # spreadsheet_id + tab + row_number or lead_id
    meta_lead_id: Optional[str] = None
    meta_created_time: Optional[str] = None
    meta_ad_id: Optional[str] = None
    meta_ad_name: Optional[str] = None
    meta_adset_id: Optional[str] = None
    meta_adset_name: Optional[str] = None
    meta_campaign_id: Optional[str] = None
    meta_campaign_name: Optional[str] = None
    meta_form_id: Optional[str] = None
    meta_form_name: Optional[str] = None
    meta_is_organic: Optional[bool] = None
    meta_platform: Optional[str] = None
    google_sheet_spreadsheet_id: Optional[str] = None
    google_sheet_name: Optional[str] = None
    google_sheet_row_number: Optional[int] = None
    last_google_sheet_sync_at: Optional[str] = None
    google_sheet_sync_status: Optional[str] = None
    google_sheet_sync_error: Optional[str] = None
    email: Optional[str] = None
    full_name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    assigned_salesperson: Optional[str] = None
    notes: str = ""
    lead_notes: List[dict] = Field(default_factory=list)
    communication_summary: dict = Field(default_factory=dict)
    qualification_call: dict = Field(default_factory=dict)
    lead_status: str = "NEW"
    call_outcome: Optional[str] = None
    qualification_score: Optional[int] = None
    lead_temperature: Optional[str] = None
    call_attempt_count: int = 0
    campaign_id: Optional[str] = None
    qualification_profile_id: Optional[str] = None
    fields: dict = Field(default_factory=dict)
    field_values: dict = Field(default_factory=dict)
    status: str = "new"  # new | contacted | won | lost
    customer_status: Optional[str] = None  # lead | customer
    conversion_type: Optional[str] = None  # single_payment | payment_plan
    converted_at: Optional[str] = None
    opportunity: dict = Field(default_factory=dict)
    payment_plan: dict = Field(default_factory=dict)
    timeline: List[dict] = Field(default_factory=list)
    receipts: List[dict] = Field(default_factory=list)
    final_invoice: dict = Field(default_factory=dict)
    deleted_at: Optional[str] = None
    delete_after: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)


BLOG_IMAGE_POOL = [
    "https://images.unsplash.com/photo-1742292042826-cc35ffd81c74?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
    "https://images.unsplash.com/photo-1737442528819-5526652236e8?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
    "https://images.unsplash.com/photo-1633365088446-9e0d76f54ce5?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
    "https://images.unsplash.com/photo-1662505172500-5dd7a764c746?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
    "https://images.unsplash.com/photo-1449247709967-d4461a6a6103?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
    "https://images.unsplash.com/photo-1497215842964-222b430dc094?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
    "https://images.unsplash.com/photo-1499951360447-b19be8fe80f5?crop=entropy&cs=srgb&fm=jpg&q=85&w=1600",
]
