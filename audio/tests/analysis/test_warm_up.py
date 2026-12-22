import logging

import pytest

from app.analysis.runtime import AnalysisModels
from app.analysis.warm_up import warm_up_pipelines
from app.core.settings import Settings


def test_warm_up_runs_the_beat_and_take_pipelines_on_synthetic_audio(
    settings: Settings, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger="app.analysis.warm_up"):
        warm_up_pipelines(settings, AnalysisModels())

    assert [record.message for record in caplog.records] == ["pipelines_warmed"]


def test_warm_up_writes_nothing_to_the_shared_storage(settings: Settings) -> None:
    warm_up_pipelines(settings, AnalysisModels())

    assert list(settings.storage_dir.iterdir()) == []
