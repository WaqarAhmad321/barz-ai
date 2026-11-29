import numpy as np
import pytest

from app.analysis.align.trellis import (
    PHONE,
    WILD,
    WILDCARD_COST,
    BarSpec,
    WordSpec,
    baseline_score,
    build_graph,
    history_dtype,
    viterbi,
)

CLASSES = 12
HIGH, LOW = -0.05, -9.0


class Planted:
    """Constructed emissions: each planted phone class is likely for 2 frames, else blank."""

    def __init__(self, frames: int) -> None:
        self.scores = np.full((frames, CLASSES), LOW, dtype=np.float32)
        self.blank = np.full(frames, HIGH, dtype=np.float32)
        self.speech = np.zeros(frames, dtype=bool)

    def phones(self, at: int, classes: list[int], step: int = 4) -> int:
        for k, cls in enumerate(classes):
            frame = at + k * step
            self.scores[frame : frame + 2, cls] = HIGH
            self.blank[frame : frame + 2] = LOW
            self.speech[frame : frame + 2] = True
        return at + len(classes) * step

    def babble(self, start: int, end: int) -> None:
        for frame in range(start, end, 3):
            self.scores[frame, (frame * 7) % CLASSES] = -1.5
            self.blank[frame] = LOW
            self.speech[frame] = True

    def run(self, bars: list[BarSpec]) -> tuple[list[tuple[int, int]], np.ndarray]:
        wild = np.maximum(self.scores.max(axis=1), self.blank) - WILDCARD_COST
        graph = build_graph(bars)
        path = viterbi(graph, self.scores, self.blank, wild, len(bars))
        kinds = np.array(graph.kind)[path.states]
        words = [
            (graph.bar[s], graph.word[s])
            for s, k in zip(path.states, kinds, strict=True)
            if k in (PHONE, WILD) and graph.word[s] >= 0
        ]
        ordered = _runs(words)
        return ordered, path.states


def _runs(items: list[tuple[int, int]]) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for item in items:
        if not out or out[-1] != item:
            out.append(item)
    return out


def _bar(section: int, *words: list[int] | None, optional: tuple[int, ...] = ()) -> BarSpec:
    return BarSpec(
        section=section,
        words=[WordSpec(classes=w, optional=i in optional) for i, w in enumerate(words)],
    )


BARS = [
    _bar(0, [1, 2], [3, 4]),
    _bar(0, [5, 6], [7]),
    _bar(1, [8, 9], [10, 11]),
    _bar(1, [2, 8], [4, 6]),
]


def _perform(planted: Planted, bars: list[int], start: int = 10, gap: int = 12) -> None:
    at = start
    for index in bars:
        for word in BARS[index].words:
            assert word.classes is not None
            at = planted.phones(at, word.classes) + 2
        at += gap


def _bars_visited(words: list[tuple[int, int]]) -> list[int]:
    visited: list[int] = []
    for bar, _ in words:
        if not visited or visited[-1] != bar:
            visited.append(bar)
    return visited


def test_next_bar_path() -> None:
    planted = Planted(400)
    _perform(planted, [0, 1, 2, 3])
    words, _ = planted.run(BARS)
    assert _bars_visited(words) == [0, 1, 2, 3]
    assert len(words) == 8


def test_skip_path_drops_a_bar() -> None:
    planted = Planted(400)
    _perform(planted, [0, 2, 3])
    words, _ = planted.run(BARS)
    assert _bars_visited(words) == [0, 2, 3]


def test_repeat_path_sings_the_hook_twice() -> None:
    planted = Planted(500)
    _perform(planted, [0, 1, 2, 3, 2, 3])
    words, _ = planted.run(BARS)
    assert _bars_visited(words) == [0, 1, 2, 3, 2, 3]


def test_wildcard_absorbs_an_ad_lib_between_bars() -> None:
    planted = Planted(500)
    _perform(planted, [0, 1], start=10)
    planted.babble(120, 200)
    _perform(planted, [2, 3], start=210)
    words, _ = planted.run(BARS)
    assert _bars_visited(words) == [0, 1, 2, 3]
    assert len(words) == 8


def test_wildcard_word_inside_a_bar() -> None:
    bars = [_bar(0, [1, 2], None, [3, 4])]
    planted = Planted(200)
    at = planted.phones(10, [1, 2]) + 2
    planted.babble(at, at + 20)
    planted.phones(at + 22, [3, 4])
    words, _ = planted.run(bars)
    assert words == [(0, 0), (0, 1), (0, 2)]


def test_optional_word_can_be_left_out() -> None:
    bars = [_bar(0, [1, 2], [5, 6], [3, 4], optional=(1,))]
    planted = Planted(200)
    at = planted.phones(10, [1, 2]) + 2
    planted.phones(at + 6, [3, 4])
    words, _ = planted.run(bars)
    assert words == [(0, 0), (0, 2)]


def test_lyrics_beat_the_all_wildcard_baseline_only_when_they_match() -> None:
    planted = Planted(400)
    _perform(planted, [0, 1, 2, 3])
    wild = np.maximum(planted.scores.max(axis=1), planted.blank) - WILDCARD_COST
    graph = build_graph(BARS)
    path = viterbi(graph, planted.scores, planted.blank, wild, len(BARS))
    margin = (path.score - baseline_score(planted.blank, wild)) / planted.speech.sum()
    assert margin > 0.5
    other = [_bar(0, [0, 0, 0], [11, 11])] * 4
    path = viterbi(build_graph(other), planted.scores, planted.blank, wild, 4)
    margin = (path.score - baseline_score(planted.blank, wild)) / planted.speech.sum()
    assert margin < 0.2


LONG_BARS = [
    _bar(0, [1, 2], [3], [4, 5], [6]),
    _bar(0, [7, 8], [9], [10, 11], [1]),
    _bar(1, [2, 3], [5], [8, 9], [11]),
]


def _sing(planted: Planted, at: int, words: list[WordSpec]) -> int:
    for word in words:
        assert word.classes is not None
        at = planted.phones(at, word.classes) + 2
    return at


def test_take_that_stops_mid_bar_keeps_every_sung_word() -> None:
    planted = Planted(300)
    at = _sing(planted, 10, LONG_BARS[0].words)
    _sing(planted, at + 12, LONG_BARS[1].words[:2])
    graph = build_graph(LONG_BARS)
    path = viterbi(graph, planted.scores, planted.blank, _wild(planted), len(LONG_BARS))
    assert np.isfinite(path.score)
    words, _ = planted.run(LONG_BARS)
    assert words == [(0, 0), (0, 1), (0, 2), (0, 3), (1, 0), (1, 1)]


def test_bar_that_drops_its_last_two_words_is_left_for_the_next_bar() -> None:
    planted = Planted(400)
    at = _sing(planted, 10, LONG_BARS[0].words)
    at = _sing(planted, at + 12, LONG_BARS[1].words[:2])
    _sing(planted, at + 12, LONG_BARS[2].words)
    words, _ = planted.run(LONG_BARS)
    assert words == [(0, w) for w in range(4)] + [(1, 0), (1, 1)] + [(2, w) for w in range(4)]


def test_second_pronunciation_is_a_parallel_branch() -> None:
    bars = [BarSpec(section=0, words=[WordSpec([1, 2]), WordSpec([3, 4], alternatives=([5, 6],))])]
    planted = Planted(200)
    at = planted.phones(10, [1, 2]) + 2
    planted.phones(at + 4, [5, 6])
    graph = build_graph(bars)
    path = viterbi(graph, planted.scores, planted.blank, _wild(planted), 1)
    second_word = [s for s in path.states if graph.word[s] == 1 and graph.kind[s] == PHONE]
    assert {graph.variant[s] for s in second_word} == {1}
    assert [graph.cls[s] for s in dict.fromkeys(second_word)] == [5, 6]


def _wild(planted: Planted) -> np.ndarray:
    return np.maximum(planted.scores.max(axis=1), planted.blank) - WILDCARD_COST


@pytest.mark.parametrize("frames", [1, 3])
def test_tiny_inputs_do_not_crash(frames: int) -> None:
    planted = Planted(frames)
    planted.run(BARS)


@pytest.mark.parametrize(
    ("states", "dtype"),
    [(1, np.uint8), (256, np.uint8), (257, np.uint16), (65_536, np.uint16), (65_537, np.uint32)],
)
def test_back_pointers_use_the_smallest_type_that_holds_every_state(
    states: int, dtype: type
) -> None:
    assert history_dtype(states) == dtype
