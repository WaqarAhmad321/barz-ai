import pytest

PERF_MARK = "perf"


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "perf: render-time targets; run with -m perf")


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    if PERF_MARK in (config.getoption("-m") or ""):
        return
    skip = pytest.mark.skip(reason="render-time targets run only with -m perf")
    for item in items:
        if item.get_closest_marker(PERF_MARK):
            item.add_marker(skip)
