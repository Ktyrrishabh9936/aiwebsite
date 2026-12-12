import asyncio
import io
import zipfile
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId
from fastapi import HTTPException

import brain_context as ctx
import brain_conversation as chat

WS = ObjectId()


class Cursor:
    def __init__(self, docs): self.docs = docs
    def sort(self, key, direction):
        self.docs = sorted(self.docs, key=lambda doc: doc.get(key) or "", reverse=direction < 0); return self
    async def to_list(self, limit): return self.docs[:limit]


class Collection:
    """Just enough of a Mongo collection for these tests; nothing touches a real database."""
    def __init__(self): self.docs = []
    @staticmethod
    def matches(doc, query):  # revision guards ("a.b", {"$exists": ...}) are not modelled here
        return all(doc.get(key) == value for key, value in query.items() if "." not in key and not (isinstance(value, dict) and any(k.startswith("$") for k in value)))
    async def insert_one(self, doc):
        doc.setdefault("_id", ObjectId()); self.docs.append(doc); return SimpleNamespace(inserted_id=doc["_id"])
    def find(self, query): return Cursor([doc for doc in self.docs if self.matches(doc, query)])
    async def find_one(self, query): return next((doc for doc in self.docs if self.matches(doc, query)), None)
    async def count_documents(self, query): return len([doc for doc in self.docs if self.matches(doc, query)])
    async def update_one(self, query, update):
        doc = await self.find_one(query)
        if doc: doc.update(update.get("$set", {}))
        return SimpleNamespace(matched_count=int(bool(doc)))
    async def delete_one(self, query):
        doc = await self.find_one(query)
        if doc: self.docs.remove(doc)


class DB(SimpleNamespace):
    def __getitem__(self, name): return getattr(self, name)


def database():
    return DB(brain_context_items=Collection(), brain_suggestions=Collection(), workspaces=Collection(), brain_versions=Collection())


def docx_bytes(*paragraphs):
    body = "".join(f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" for text in paragraphs)
    xml = f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive: archive.writestr("word/document.xml", xml)
    return buffer.getvalue()


def test_reads_word_and_text_files_and_refuses_others():
    assert ctx.extract_text("brief.docx", docx_bytes("We sell villas", "Never discount")) == "We sell villas\nNever discount"
    assert ctx.extract_text("notes.md", "# Offer\nVillas in Goa".encode()) == "# Offer\nVillas in Goa"
    with pytest.raises(HTTPException) as kind: ctx.extract_text("photo.png", b"\x89PNG....")
    assert kind.value.status_code == 415
    with pytest.raises(HTTPException) as big: ctx.extract_text("big.txt", b"a" * (ctx.MAX_UPLOAD + 1))
    assert big.value.status_code == 413
    with pytest.raises(HTTPException): ctx.extract_text("empty.txt", b"   ")


def test_prune_keeps_what_fits_and_drops_the_rest():
    schema = chat.SCHEMAS["business_profile"]
    assert ctx.prune({"offers": "Villas", "made_up": "x", "industry": "Real estate"}, schema) == {"offers": ["Villas"], "industry": "Real estate"}
    assert ctx.prune("not an object", schema) is None
    assert ctx.merge_topic({"offers": ["Villas"], "industry": "Old"}, {"offers": ["Villas", "Plots"], "industry": "New"}) == {"offers": ["Villas", "Plots"], "industry": "New"}


def test_upload_saves_the_text_suggests_updates_and_refreshes_the_digest(monkeypatch):
    import llm_service
    async def run():
        db = database()
        ws = {"_id": WS, "brain": {"business_profile": {"company_name": "Goa Homes"}}}
        await db.workspaces.insert_one(ws)
        monkeypatch.setattr(ctx, "access", AsyncMock(return_value=(db, ws)))
        monkeypatch.setattr(llm_service, "generate_json", AsyncMock(return_value={
            "summary": "Villa sales in North Goa.", "wants": ["NRI buyers"], "avoids": ["Rentals"],
            "suggestions": [{"topic": "business_profile", "value": {"offers": ["Villas"]}, "reason": "Page 1"},
                            {"topic": "invented_topic", "value": {"x": "y"}}]}))
        upload = SimpleNamespace(filename="Brochure.docx", read=AsyncMock(return_value=docx_bytes("Villas in North Goa for NRI buyers")))
        result = await ctx.upload_document(str(WS), SimpleNamespace(state=SimpleNamespace()), upload)
        assert result["analysed"] and result["suggested"] == 1
        assert result["items"][0]["title"] == "Brochure" and result["items"][0]["summary"] == "Villa sales in North Goa."
        assert "Avoids: Rentals" in ws["brain_context_digest"]
        suggestion = result["suggestions"][0]
        accepted = await ctx.accept_suggestion(str(WS), suggestion["id"], SimpleNamespace(state=SimpleNamespace()))
        assert ws["brain"]["business_profile"] == {"company_name": "Goa Homes", "offers": ["Villas"]}
        assert accepted["suggestions"] == []
        with pytest.raises(HTTPException): await ctx.dismiss_suggestion(str(WS), suggestion["id"], SimpleNamespace(state=SimpleNamespace()))
    asyncio.run(run())


def test_upload_is_kept_even_when_the_model_is_down(monkeypatch):
    import llm_service
    async def run():
        db = database(); ws = {"_id": WS}
        await db.workspaces.insert_one(ws)
        monkeypatch.setattr(ctx, "access", AsyncMock(return_value=(db, ws)))
        monkeypatch.setattr(llm_service, "generate_json", AsyncMock(side_effect=TimeoutError()))
        upload = SimpleNamespace(filename="notes.txt", read=AsyncMock(return_value=b"We only sell to clinics."))
        result = await ctx.upload_document(str(WS), SimpleNamespace(state=SimpleNamespace()), upload)
        assert not result["analysed"] and len(result["items"]) == 1
        assert "only sell to clinics" in ws["brain_context_digest"]
    asyncio.run(run())


def test_brain_chat_never_refuses_an_off_topic_or_long_answer(monkeypatch):
    import llm_service
    async def run():
        db = database()
        ws = {"_id": WS, "brain": {"business_profile": {"company_name": "Studio", "description": "Design"}}}
        await db.workspaces.insert_one(ws)
        monkeypatch.setattr(chat, "access", AsyncMock(return_value=(db, ws)))
        # The model finds nothing for this topic: the words are kept as context and the chat moves on.
        monkeypatch.setattr(llm_service, "generate_json", AsyncMock(return_value={"value": None, "follow_up": "What else?"}))
        answer = "Honestly our biggest thing is word of mouth. " * 200
        result = await chat.answer_conversation(str(WS), None, chat.Answer(field="organization", answer=answer, revision=0))
        assert result["question"]["field"] != "organization"
        assert db.brain_context_items.docs[0]["kind"] == "chat"
        assert "Saved in your own words" in result["messages"][-1]["content"]
        # The model is down: still no error.
        ws["brain_conversation"] = {"draft": result["draft"], "messages": result["messages"], "revision": 1, "acknowledged": ["organization"]}
        monkeypatch.setattr(llm_service, "generate_json", AsyncMock(side_effect=TimeoutError()))
        result = await chat.answer_conversation(str(WS), None, chat.Answer(field="brand_identity", answer="Friendly", revision=1))
        assert result["question"] is None or result["question"]["field"] != "brand_identity"
        assert len(db.brain_context_items.docs) == 2
    asyncio.run(run())


def test_brain_chat_turns_details_for_other_topics_into_drafts_or_suggestions(monkeypatch):
    import llm_service
    async def run():
        db = database()
        ws = {"_id": WS, "brain": {"business_profile": {"company_name": "Studio", "description": "Design"}}}
        await db.workspaces.insert_one(ws)
        monkeypatch.setattr(chat, "access", AsyncMock(return_value=(db, ws)))
        monkeypatch.setattr(llm_service, "generate_json", AsyncMock(return_value={
            "value": {"voice": "Warm"}, "other_topics": {"business_profile": {"offers": ["Logos"]}, "audience": {"icps": [{"name": "Cafes"}]}}}))
        result = await chat.answer_conversation(str(WS), None, chat.Answer(field="brand_identity", answer="Warm. We do logos for cafes.", revision=0))
        assert result["draft"]["audience"]["icps"] == [{"name": "Cafes"}]          # empty topic: drafted
        assert db.brain_suggestions.docs[0]["topic"] == "business_profile"         # filled topic: suggested
    asyncio.run(run())
