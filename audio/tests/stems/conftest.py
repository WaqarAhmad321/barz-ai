import pytest

from app.stems import separator
from tests.stems.helpers import StubSeparator


@pytest.fixture
def stub(monkeypatch: pytest.MonkeyPatch) -> StubSeparator:
    fake = StubSeparator()
    monkeypatch.setattr(separator, "make_separator", lambda _threads: fake)
    return fake
