"""Idempotent deployment migration for indexes and hot-path data normalization.

Run once per environment before deploying the API:
    python migrate_runtime.py

Set SEED_ADMIN=1 only when the environment should provision/update the configured
admin account. Keeping it opt-in avoids bcrypt work during normal deployments.
"""

import asyncio
import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

from auth import seed_admin
from crm import ensure_crm_settings, normalize_states, phone_first_fields


load_dotenv(Path(__file__).with_name(".env"))


def _iso_to_datetime(value):
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


async def migrate():
    client = AsyncIOMotorClient(os.environ["MONGO_URL"], appname="arevei-migration")
    db = client[os.environ["DB_NAME"]]
    indexes = [
        (db.users, "email", {"unique": True}),
        (db.password_reset_tokens, "token_hash", {"unique": True}),
        (db.password_reset_tokens, "expires_at", {"expireAfterSeconds": 0}),
        (db.workspaces, "public_key", {}),
        (db.blogs, "slug", {"unique": True}),
        (db.code_projects, "user_id", {}),
        (db.code_projects, "workspace_id", {}),
        (db.workflows, [("workspace_id", 1), ("kind", 1)], {}),
        (db.google_sheet_connections, "drive_watch_channel_id", {"unique": True, "sparse": True}),
        (db.crm_leads, [("workspace_id", 1), ("sheet_row_key", 1)], {"unique": True}),
        (db.crm_leads, [("workspace_id", 1), ("plivo_call_uuid", 1)], {}),
        (db.crm_leads, [("workspace_id", 1), ("created_at", -1)], {}),
        (db.crm_leads, [("workspace_id", 1), ("deleted_at", 1), ("created_at", -1)], {}),
        (db.crm_leads, [("workspace_id", 1), ("status", 1), ("deleted_at", 1), ("created_at", -1)], {}),
        (db.crm_leads, "delete_after", {"expireAfterSeconds": 0}),
        (db.crm_settings, "workspace_id", {"unique": True}),
        (db.workspace_voice_provider_configs, [("workspace_id", 1), ("provider", 1)], {"unique": True}),
        (db.sarvam_account_connections, "workspace_id", {"unique": True}),
        (db.sarvam_agent_creations, [("workspace_id", 1), ("creation_key", 1)], {"unique": True}),
        (db.workspace_voice_agents, "workspace_id", {"unique": True}),
        (db.sarvam_oauth_clients, "redirect_uri", {"unique": True}),
        (db.plivo_agent_configs, [("workspace_id", 1), ("enabled", 1), ("is_default", 1)], {}),
        (db.plivo_call_sessions, [("workspace_id", 1), ("lead_id", 1), ("status", 1)], {}),
        (db.plivo_call_sessions, [("workspace_id", 1), ("created_at", -1)], {}),
        (db.plivo_call_events, [("workspace_id", 1), ("idempotency_key", 1)], {"unique": True}),
        (db.plivo_call_events, [("workspace_id", 1), ("lead_id", 1), ("created_at", -1)], {}),
        (db.qualification_profiles, [("workspace_id", 1), ("campaign_id", 1)], {"unique": True, "partialFilterExpression": {"campaign_id": {"$type": "string"}}}),
        (db.crm_call_logs, [("workspace_id", 1), ("lead_id", 1), ("kind", 1)], {}),
        (db.tasks, [("workspace_id", 1), ("lead_id", 1), ("source", 1), ("status", 1)], {}),
        (db.catalog_items, [("workspace_id", 1), ("kind", 1), ("status", 1)], {}),
        (db.properties, [("workspace_id", 1), ("status", 1)], {}),
        (db.property_units, [("workspace_id", 1), ("property_id", 1), ("tower", 1), ("unit_number", 1)], {"unique": True}),
        (db.property_units, [("workspace_id", 1), ("status", 1), ("property_id", 1)], {}),
        (db.crm_leads, [("workspace_id", 1), ("status", 1), ("opportunity.total_minor", 1)], {}),
        (db.ai_usage_events, [("workspace_id", 1), ("day", -1), ("process", 1)], {}),
        (db.ai_manager_voice_sessions, "expires_at", {"expireAfterSeconds": 0}),
        (db.ai_manager_voice_sessions, [("workspace_id", 1), ("started_at", -1)], {}),
        (db.ai_manager_voice_sessions, [("caller_phone", 1), ("session_id", 1)], {}),
        (db.lead_forms, "form_key", {"unique": True}),
        (db.lead_forms, [("workspace_id", 1), ("created_at", -1)], {}),
        (db.lead_form_submissions, [("form_id", 1), ("created_at", -1)], {}),
        (db.lead_form_submissions, "expires_at", {"expireAfterSeconds": 0}),
        (db.lead_form_rate, "expires_at", {"expireAfterSeconds": 0}),
        (db.booking_pages, "page_key", {"unique": True}),
        (db.website_chat_widgets, "widget_key", {"unique": True}),
        (db.website_chat_widgets, [("workspace_id", 1), ("created_at", 1)], {}),
        (db.website_chat_sessions, [("workspace_id", 1), ("widget_id", 1), ("updated_at", -1)], {}),
        (db.booking_pages, [("workspace_id", 1), ("created_at", 1)], {}),
        (db.ai_ops_meetings, [("workspace_id", 1), ("booking_page_id", 1), ("created_at", -1)], {}),
        (db.crm_leads, [("workspace_id", 1), ("phone", 1)], {}),
        (db.crm_leads, [("workspace_id", 1), ("email", 1)], {}),
        (db.sarvam_inbound_routes, "agent_phone_number", {"unique": True}),
        (db.sarvam_inbound_events, [("status", 1), ("received_at", 1)], {}),
        (db.sarvam_inbound_events, [("workspace_id", 1), ("received_at", -1)], {}),
        # ---- speed round, 2026-12-08: every one of these backs a query that runs on a page load or a scheduler tick
        (db.workspaces, [("user_id", 1), ("created_at", -1)], {}),                                  # workspace list, plan usage
        (db.notifications, [("workspace_id", 1), ("created_at", -1)], {}),                           # shell bell
        (db.tasks, [("workspace_id", 1), ("source", 1), ("status", 1), ("scheduled_time", 1)], {}),  # follow-ups, due count
        (db.tasks, [("workspace_id", 1), ("lead_id", 1), ("status", 1)], {}),                        # lead insights
        (db.tasks, [("status", 1), ("requires_approval", 1), ("scheduled_time", 1)], {}),            # 5-second scheduler tick
        (db.site_rate_limits, [("key", 1), ("at", 1)], {}),  # landing site rate limits
        (db.site_rate_limits, [("expires_at", 1)], {"expireAfterSeconds": 0}),  # old hits clean themselves up
        (db.crm_leads, [("qualification_call.status", 1), ("qualification_call.scheduled_for", 1)], {"sparse": True}),  # scheduler tick, due calls
        (db.crm_leads, [("workspace_id", 1), ("customer_id", 1)], {}),                               # customers and their repeat deals
        (db.crm_leads, [("google_sheet_sync_status", 1), ("google_sheet_sync_next_attempt_at", 1)], {}),  # sheet status retries
        (db.lead_plans, [("workspace_id", 1), ("status", 1), ("created_at", -1)], {}),               # Home, waiting plans
        (db.ai_ops_actions, [("workspace_id", 1), ("status", 1), ("scheduled_for", 1)], {}),         # Home, today's actions
        (db.ai_ops_actions, [("workspace_id", 1), ("created_at", 1)], {}),                           # Reports, work by agent role
        (db.ai_ops_meetings, [("workspace_id", 1), ("status", 1), ("created_at", -1)], {}),          # Home, meeting requests
        (db.workspace_memberships, [("workspace_id", 1), ("active", 1)], {}),                        # plan usage, team size
        (db.account_plans, "user_id", {}),                                                           # plan card, setup strip
        (db.plan_invoices, [("user_id", 1), ("date", -1)], {}),                                      # plan card
        (db.plan_payments, [("payment_id", 1)], {"unique": True}),                                    # one row per Dodo payment
        (db.plan_payments, [("user_id", 1), ("date", -1)], {}),                                       # billing page
        (db.google_sheet_connections, "workspace_id", {}),                                           # lead sources, sheet poller
        (db.workflows, [("kind", 1), ("status", 1)], {}),                                            # sheet poller
        (db.crm_sales_people, [("workspace_id", 1), ("active", 1)], {}),                             # team lists
        (db.automations, [("workspace_id", 1), ("enabled", 1)], {}),                                 # Automations
        (db.workspace_mcp_servers, [("workspace_id", 1), ("created_at", 1)], {}),                    # AI crew connectors
        (db.ai_agent_knowledge, [("workspace_id", 1), ("agent_id", 1), ("created_at", 1)], {}),       # what each crew agent knows
        (db.activity_events, [("workspace_id", 1), ("user_id", 1), ("kind", 1), ("hour", 1)], {}),   # hourly activity upsert
    ]
    for collection, keys, options in indexes:
        name = await collection.create_index(keys, **options)
        print(f"index ready: {collection.name}.{name}")

    async for settings in db.crm_settings.find({}, {"fields": 1, "states": 1}):
        fields = phone_first_fields(settings.get("fields") or [])
        states = normalize_states(settings.get("states") or [])
        if fields != settings.get("fields") or states != settings.get("states"):
            await db.crm_settings.update_one({"_id": settings["_id"]}, {"$set": {"fields": fields, "states": states}})

    async for workspace in db.workspaces.find({}, {"_id": 1}):
        await ensure_crm_settings(db, str(workspace["_id"]))

    async for lead in db.crm_leads.find({"delete_after": {"$type": "string"}}, {"delete_after": 1}):
        converted = _iso_to_datetime(lead.get("delete_after"))
        if converted:
            await db.crm_leads.update_one({"_id": lead["_id"]}, {"$set": {"delete_after": converted}})

    if os.environ.get("SEED_ADMIN", "").strip().lower() in {"1", "true", "yes"}:
        await seed_admin(db)
        print("admin provisioning complete")
    client.close()


if __name__ == "__main__":
    asyncio.run(migrate())
