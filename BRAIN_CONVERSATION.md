# Brain conversation

Company knowledge now opens with a guided chat. The Brain coach asks about missing business profile, organisation, brand, audience, goals, evidence and decision-memory topics. The workspace model polishes answers into the existing Brain structure. Optional topics can be skipped and any draft topic can be revised through chat. Unclear answers request clarification; failed model requests preserve the draft and typed answer.

The authenticated `/workspaces/{ws_id}/brain/conversation` GET and POST endpoints save conversation history and owner-supplied patches with optimistic revisions. Drafts do not change active company knowledge. Completion uses `/brain/conversation/complete`, verifies the revision and current Brain, and publishes the reviewed knowledge with `brain_status=ready`. Website training must finish before completion to prevent conflicting updates. Crawl metadata, unknown Brain fields and existing organisation document settings are preserved. Unedited facts can still be refreshed by website training.

The existing editor, JSON editing and website retraining remain under **Advanced knowledge editor and website training**. Both frontend and Lambda backend must be redeployed to enable chat. Existing Sales Strategy chat remains available in the Sales strategy tab.

Tests cover structured-answer validation, draft persistence, stale revisions, optional evidence, readable previews, completion, and preserving crawl metadata and invoice settings.

## Free-form context (2026-12-12)

- **Answers are never refused.** The Brain coach and the sales strategist accept any answer, of any length (20,000 characters). What fits a topic is polished into it; anything else is kept in the owner's own words as extra context. If the AI model is down, the answer is saved as typed. Details for other Brain topics become drafts (empty topic) or suggested updates (filled topic).
- **Website first.** The coach says how many topics the website already filled and asks only about the rest.
- **Extra context** (`backend/brain_context.py`, `/workspaces/{id}/brain/context`): notes (`POST /notes`) and documents (`POST /upload`: PDF, Word .docx, text, Markdown, CSV; 10 MB) stored in the `brain_context_items` collection. Each document is summarised (what it says, what the business wants and avoids) and may produce suggested Brain updates (`brain_suggestions`, accept / dismiss; accepting saves a Brain version "Accepted suggestion"). `workspaces.brain_context_digest` (6,000 characters, rebuilt on every change) is read by the AI Manager chat, the sales strategist and the daily plan.
- **Sales strategy is flexible.** `sales_profile` fields are free text; revenue target and budget keep a number when one is given, otherwise the owner's words (`revenue_target_note`, `sales_budget_note`); `business_stage` / `offer_confidence` keep the known codes when the words match, else the words. New optional question "Anything else" saves to `sales_profile.notes`. `PUT /sales/strategy` lets the owner edit the summary and add any sections (`sales_strategy.sections`), or write a strategy with no AI; sections survive a rebuild.
- PDF reading needs `pypdf` (added to requirements.txt).
