import google_sheets as gs


def test_sheet_scopes_are_only_drive_file_and_email():
    assert gs.SCOPES.split() == ["https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/userinfo.email"]
    assert "drive.metadata" not in gs.SCOPES and "auth/spreadsheets" not in gs.SCOPES


def test_write_access_accepts_new_and_old_tokens():
    assert gs.can_write_sheet({"tokens": {"scope": "openid https://www.googleapis.com/auth/drive.file"}})
    assert gs.can_write_sheet({"tokens": {"scope": "https://www.googleapis.com/auth/spreadsheets"}})
    assert not gs.can_write_sheet({"tokens": {"scope": "https://www.googleapis.com/auth/userinfo.email"}})
    assert not gs.can_write_sheet({})


def test_picker_app_id_comes_from_client_id_or_env(monkeypatch):
    monkeypatch.delenv("GOOGLE_PROJECT_NUMBER", raising=False)
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "123456789012-abc.apps.googleusercontent.com")
    assert gs.picker_app_id() == "123456789012"
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "not-a-number.apps.googleusercontent.com")
    assert gs.picker_app_id() == ""
    monkeypatch.setenv("GOOGLE_PROJECT_NUMBER", "999")
    assert gs.picker_app_id() == "999"
