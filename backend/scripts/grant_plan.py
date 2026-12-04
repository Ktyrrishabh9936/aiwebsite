"""Give an account a paid plan without a payment (Arevei admin only).

Use it for customers who were calling before plans existed, or for deals agreed outside the app.
Run from backend/:

    python scripts/grant_plan.py owner@example.com growth 12       # Growth for 12 months
    python scripts/grant_plan.py owner@example.com growth_pro 1
    python scripts/grant_plan.py --list                            # owners who call on their own agent but are on Free

The plan runs from today, or is added on top of the months the account already has on that plan.
"""
import argparse
import asyncio
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))

from bson import ObjectId  # noqa: E402
from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402

import plans  # noqa: E402


async def grant(db, email, plan, months, now=None):
    now = now or datetime.now(timezone.utc)
    user = await db.users.find_one({"email": email.strip().lower()})
    if not user:
        raise SystemExit(f"No account with the email {email}")
    user_id = str(user["_id"])
    doc = await db.account_plans.find_one({"user_id": user_id}) or {}
    end = datetime.fromisoformat(doc["period_end"]) if plans.effective_plan(doc, now) == plan else now
    for _ in range(months):
        end = plans.add_month(end)
    await db.account_plans.update_one({"user_id": user_id}, {
        "$set": {"plan": plan, "period_start": now.isoformat(), "period_end": end.isoformat(), "granted_at": now.isoformat(), "updated_at": now.isoformat()},
        "$setOnInsert": {"user_id": user_id, "created_at": now.isoformat()}}, upsert=True)
    return end


async def owners_who_would_stop_calling(db):
    """Owners of workspaces with their own enabled voice agent whose account is on the Free plan."""
    rows = []
    for config in await db.workspace_voice_provider_configs.find({"enabled": True}).to_list(None):
        ws_id = config.get("workspace_id")
        workspace = await db.workspaces.find_one({"_id": ObjectId(ws_id)}) if ObjectId.is_valid(str(ws_id)) else None
        owner = str((workspace or {}).get("user_id") or "")
        user = await db.users.find_one({"_id": ObjectId(owner)}) if ObjectId.is_valid(owner) else None
        if not user or user.get("role") == "admin":
            continue
        if plans.effective_plan(await db.account_plans.find_one({"user_id": owner})) == "free":
            rows.append((user.get("email"), workspace.get("name"), config.get("provider")))
    return sorted(set(rows))


async def main():
    parser = argparse.ArgumentParser(description="Give an account a paid SalesMars plan without a payment.")
    parser.add_argument("email", nargs="?")
    parser.add_argument("plan", nargs="?", choices=plans.PAID)
    parser.add_argument("months", nargs="?", type=int, default=1)
    parser.add_argument("--list", action="store_true", help="show owners whose AI calls stop on the Free plan")
    args = parser.parse_args()
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = client[os.environ["DB_NAME"]]
    if args.list:
        rows = await owners_who_would_stop_calling(db)
        print("\n".join(f"{email}  ·  {name}  ·  {provider}" for email, name, provider in rows) or "Nobody: every calling account has a paid plan.")
        return
    if not args.email or not args.plan or not 1 <= args.months <= 36:
        parser.error("give an email, a plan (growth or growth_pro) and 1 to 36 months")
    end = await grant(db, args.email, args.plan, args.months)
    print(f"{args.email} is on {plans.PLANS[args.plan]['name']} until {end.strftime('%d %B %Y')}.")


if __name__ == "__main__":
    asyncio.run(main())
