from types import SimpleNamespace

import pytest
from bson import ObjectId
from fastapi import HTTPException, Response

import auth
from tests.test_auth_password_reset import FakeDb, route, run


def google_route(db):
    return route(auth.build_auth_router(db), "/api/auth/google")


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "test-secret-test-secret-test-secret")
    monkeypatch.setattr(auth, "send_email_background", lambda *args: None)


def identity(monkeypatch, **values):
    async def fake(_token):
        return {"email": "riya@example.com", "name": "Riya", "sub": "google-1", **values}
    monkeypatch.setattr(auth, "google_identity", fake)


def test_first_google_sign_in_creates_an_account_that_starts_quick_start(monkeypatch):
    db = FakeDb()
    identity(monkeypatch)

    session = run(google_route(db)(SimpleNamespace(access_token="t" * 30), Response()))

    assert session["user"]["email"] == "riya@example.com"
    assert session["user"]["onboarding"]["step"] == "company"
    assert session["user"]["onboarding"]["completed"] is False
    assert db.users.docs[0]["google_sub"] == "google-1"
    assert "password_hash" not in db.users.docs[0]


def test_google_sign_in_reuses_the_account_with_the_same_email(monkeypatch):
    db = FakeDb()
    user_id = ObjectId()
    db.users.docs.append({"_id": user_id, "name": "Riya", "email": "riya@example.com", "password_hash": auth.hash_password("secret1")})
    identity(monkeypatch)

    session = run(google_route(db)(SimpleNamespace(access_token="t" * 30), Response()))

    assert session["user"]["id"] == str(user_id)
    assert len(db.users.docs) == 1
    assert db.users.docs[0]["google_sub"] == "google-1"


def test_password_login_is_refused_for_an_account_without_a_password(monkeypatch):
    db = FakeDb()
    db.users.docs.append({"_id": ObjectId(), "name": "Riya", "email": "riya@example.com", "google_sub": "google-1"})
    login = route(auth.build_auth_router(db), "/api/auth/login")

    with pytest.raises(HTTPException) as error:
        run(login(SimpleNamespace(email="riya@example.com", password="anything"), Response()))
    assert error.value.status_code == 401


def test_google_identity_needs_a_configured_client(monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    with pytest.raises(HTTPException) as error:
        run(auth.google_identity("t" * 30))
    assert error.value.status_code == 503
