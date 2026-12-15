"""Read every account's Dodo subscription and payments into ``plan_payments`` (the Billing page and invoices).

Run once after deploying the billing update, so payments made before it appear straight away (the app
also does this by itself when an owner opens Billing). No receipt emails are sent for old payments.
Run from backend/:

    python scripts/sync_payments.py            # show what would be read, change nothing
    python scripts/sync_payments.py --apply    # write the payments
"""
import argparse
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))

from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402

import plans  # noqa: E402


async def main(apply):
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ.get("DB_NAME", "aiwebsite")]
    accounts = await db.account_plans.find({"dodo_subscription_id": {"$exists": True, "$ne": None}}).to_list(5000)
    print(f"{len(accounts)} account(s) with a Dodo subscription ({'writing' if apply else 'dry run'})")
    for doc in accounts:
        if not apply:
            print(" ", doc["user_id"], doc["dodo_subscription_id"], doc.get("plan"), doc.get("dodo_status"))
            continue
        await plans.sync_account(db, doc["user_id"], force=True)
        rows = await db.plan_payments.find({"user_id": doc["user_id"]}).to_list(100)
        print(" ", doc["user_id"], ", ".join(f"{row['payment_id']} {row['status']} {row['currency']} {row['total']}" for row in rows) or "no payments")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true")
    asyncio.run(main(parser.parse_args().apply))
