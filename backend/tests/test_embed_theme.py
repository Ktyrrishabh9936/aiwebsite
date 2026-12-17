"""Shared embed theme: validation, older documents and the colour maths used by every embed."""
import pytest
from fastapi import HTTPException

from embed_theme import DEFAULT_THEME, HOST_LOOK_JS, RESOLVE_JS, clean_theme, contrast, legacy_theme_name


def test_defaults_and_strict_owner_input():
    assert clean_theme() == DEFAULT_THEME
    theme = clean_theme({"mode": "custom", "accent": "#2563eb", "background": "#FFFFFF", "text": "#111111", "radius": "pill", "font": "inter"})
    assert theme["accent"] == "#2563EB" and theme["radius"] == "pill" and theme["font"] == "inter"
    for bad in ({"mode": "neon"}, {"accent": "blue"}, {"background": "#FFF"}, {"radius": "round"}, {"font": "Comic"}):
        with pytest.raises(HTTPException) as refused:
            clean_theme(bad)
        assert refused.value.status_code == 422


def test_older_documents_fall_back_quietly():
    assert clean_theme(stored={"accent": "nope", "mode": "weird"})["accent"] == DEFAULT_THEME["accent"]
    old = clean_theme(stored={}, legacy_accent="#4F46E5", legacy_theme="dark", legacy_rounded=False)
    assert old["mode"] == "dark" and old["accent"] == "#4F46E5" and old["radius"] == "square"
    assert clean_theme({"mode": "light"}, stored={"mode": "dark", "accent": "#111111"}) == {**DEFAULT_THEME, "mode": "light", "accent": "#111111"}


def test_legacy_name_and_contrast():
    assert legacy_theme_name({**DEFAULT_THEME, "mode": "dark"}) == "dark"
    assert legacy_theme_name({**DEFAULT_THEME, "mode": "custom", "background": "#0B0D12"}) == "dark"
    assert legacy_theme_name({**DEFAULT_THEME, "mode": "auto"}) == "light"
    assert round(contrast("#FFFFFF", "#000000")) == 21


def test_loader_helpers_are_present():
    assert "function smAddLook" in HOST_LOOK_JS and "sm_bg" in HOST_LOOK_JS
    assert "function smResolve" in RESOLVE_JS
