"""Log-domain Viterbi over a CTC graph of the pinned lyrics, with the arcs rappers need:
next bar (free), skip bars (a cost per skipped bar), repeat the current section from its first
bar (a cost), wildcard states that absorb untranscribed speech and ad-libs (a cost per frame),
and optional words. Beam-pruned, so memory stays bounded on 10-minute takes."""

from dataclasses import dataclass, field

import numpy as np

BLANK, PHONE, WILD = 0, 1, 2
NO_WORD = -1
WILDCARD_COST = 1.0
SKIP_BAR_COST = 20.0
REPEAT_COST = 10.0
OPTIONAL_SKIP_COST = 2.0
MAX_SKIP_BARS = 8
BEAM_NATS = 40.0
MAX_ACTIVE = 4000


@dataclass(frozen=True)
class WordSpec:
    classes: list[int] | None
    optional: bool = False


@dataclass(frozen=True)
class BarSpec:
    section: int
    words: list[WordSpec]


@dataclass
class Graph:
    kind: list[int] = field(default_factory=list)
    cls: list[int] = field(default_factory=list)
    bar: list[int] = field(default_factory=list)
    word: list[int] = field(default_factory=list)
    phone: list[int] = field(default_factory=list)
    arcs: list[tuple[int, int, float]] = field(default_factory=list)
    entries: list[list[int]] = field(default_factory=list)
    exits: list[list[int]] = field(default_factory=list)
    gaps: list[int] = field(default_factory=list)

    def add(self, kind: int, cls: int, bar: int, word: int, phone: int) -> int:
        self.kind.append(kind)
        self.cls.append(cls)
        self.bar.append(bar)
        self.word.append(word)
        self.phone.append(phone)
        state = len(self.kind) - 1
        self.arcs.append((state, state, 0.0))
        return state

    def link(self, src: int, dst: int, cost: float = 0.0) -> None:
        self.arcs.append((src, dst, cost))


def _build_word(
    graph: Graph, bar: int, w: int, word: WordSpec, before_blank: int, before_phone: int | None
) -> int:
    """Adds a word's states after `before_blank` (and `before_phone`); returns its last one."""
    if word.classes is None:
        wild = graph.add(WILD, -1, bar, w, 0)
        graph.link(before_blank, wild)
        if before_phone is not None:
            graph.link(before_phone, wild)
        return wild
    last: int | None = None
    for p, cls in enumerate(word.classes):
        state = graph.add(PHONE, cls, bar, w, p)
        if last is None:
            graph.link(before_blank, state)
            if before_phone is not None and graph.cls[before_phone] != cls:
                graph.link(before_phone, state)
        else:
            between = graph.add(BLANK, -1, bar, NO_WORD, -1)
            graph.link(last, between)
            graph.link(between, state)
            if graph.cls[last] != cls:
                graph.link(last, state)
        last = state
    assert last is not None  # noqa: S101
    return last


def _build_bar(graph: Graph, index: int, bar: BarSpec) -> None:
    previous_blank = graph.add(BLANK, -1, index, NO_WORD, -1)
    previous_last: int | None = None
    entries = [previous_blank]
    for w, word in enumerate(bar.words):
        first_state = len(graph.kind)
        last = _build_word(graph, index, w, word, previous_blank, previous_last)
        if w == 0:
            entries.append(first_state)
        blank_after = graph.add(BLANK, -1, index, NO_WORD, -1)
        graph.link(last, blank_after)
        if word.optional:
            graph.link(previous_blank, blank_after, OPTIONAL_SKIP_COST)
        previous_blank, previous_last = blank_after, last
    graph.entries.append(entries)
    graph.exits.append([previous_blank] + ([previous_last] if previous_last is not None else []))


def build_graph(bars: list[BarSpec]) -> Graph:
    graph = Graph()
    start_gap = graph.add(WILD, -1, -1, NO_WORD, -1)
    for index, bar in enumerate(bars):
        _build_bar(graph, index, bar)
        graph.gaps.append(graph.add(WILD, -1, index, NO_WORD, -1))
    section_start = {}
    for index, bar in enumerate(bars):
        section_start.setdefault(bar.section, index)
    for entry in graph.entries[0] if bars else []:
        graph.link(start_gap, entry)
    for index, bar in enumerate(bars):
        sources = [*graph.exits[index], graph.gaps[index]]
        for source in graph.exits[index]:
            graph.link(source, graph.gaps[index])
        targets: list[tuple[int, float]] = []
        if index + 1 < len(bars):
            targets.append((index + 1, 0.0))
        for skipped in range(1, MAX_SKIP_BARS + 1):
            if index + 1 + skipped < len(bars):
                targets.append((index + 1 + skipped, SKIP_BAR_COST * skipped))
        first = section_start[bar.section]
        targets.append((first, REPEAT_COST))
        for target, cost in targets:
            for source in sources:
                for entry in graph.entries[target]:
                    graph.link(source, entry, cost)
    graph.gaps.insert(0, start_gap)
    return graph


@dataclass(frozen=True)
class Path:
    states: np.ndarray
    score: float


def _initial(graph: Graph, bars: int) -> tuple[np.ndarray, np.ndarray]:
    states = [graph.gaps[0]]
    costs = [0.0]
    for index in range(min(bars, MAX_SKIP_BARS + 1)):
        for entry in graph.entries[index]:
            states.append(entry)
            costs.append(SKIP_BAR_COST * index)
    return np.array(states), np.array(costs, dtype=np.float64)


def _end_costs(graph: Graph, bars: int) -> np.ndarray:
    cost = np.full(len(graph.kind), -np.inf)
    for index in range(bars):
        remaining = bars - 1 - index
        for state in [*graph.exits[index], graph.gaps[index + 1]]:
            cost[state] = -SKIP_BAR_COST * remaining
    return cost


def viterbi(
    graph: Graph, class_scores: np.ndarray, blank: np.ndarray, wild: np.ndarray, bars: int
) -> Path:
    """Best path through the graph; class_scores is frames x classes (log domain)."""
    kind = np.array(graph.kind)
    cls = np.array(graph.cls)
    arcs = np.array(graph.arcs, dtype=np.float64)
    order = np.argsort(arcs[:, 0], kind="stable")
    src, dst, cost = arcs[order, 0].astype(int), arcs[order, 1].astype(int), arcs[order, 2]
    pointer = np.searchsorted(src, np.arange(len(graph.kind) + 1))

    def emission(t: int, states: np.ndarray) -> np.ndarray:
        values = np.where(kind[states] == BLANK, blank[t], wild[t])
        phones = kind[states] == PHONE
        values[phones] = class_scores[t, cls[states[phones]]]
        return values

    active, initial_cost = _initial(graph, bars)
    order_initial = np.argsort(active)
    active, initial_cost = active[order_initial], initial_cost[order_initial]
    scores = -initial_cost + emission(0, active)
    history: list[tuple[np.ndarray, np.ndarray]] = [(active, np.full(active.size, -1))]
    for t in range(1, class_scores.shape[0]):
        counts = pointer[active + 1] - pointer[active]
        arc_index = np.repeat(
            pointer[active] - np.cumsum(np.r_[0, counts[:-1]]), counts
        ) + np.arange(counts.sum())
        candidate = np.repeat(scores, counts) - cost[arc_index]
        target = dst[arc_index]
        ranked = np.lexsort((-candidate, target))
        first = np.r_[True, target[ranked][1:] != target[ranked][:-1]]
        chosen = ranked[first]
        new_states = target[chosen]
        new_scores = candidate[chosen] + emission(t, new_states)
        previous = src[arc_index[chosen]]
        keep = new_scores >= new_scores.max() - BEAM_NATS
        if keep.sum() > MAX_ACTIVE:
            threshold = np.partition(new_scores, -MAX_ACTIVE)[-MAX_ACTIVE]
            keep &= new_scores >= threshold
        active, scores = new_states[keep], new_scores[keep]
        history.append((active, previous[keep]))
    final = scores + _end_costs(graph, bars)[active]
    state = int(active[int(np.argmax(final))])
    path = np.empty(len(history), dtype=int)
    for t in range(len(history) - 1, -1, -1):
        states, previous = history[t]
        path[t] = state
        state = int(previous[np.searchsorted(states, state)])
    return Path(states=path, score=float(np.max(final)))


def baseline_score(blank: np.ndarray, wild: np.ndarray) -> float:
    """Score of the all-wildcard path: every frame is silence or untranscribed speech."""
    return float(np.maximum(blank, wild).sum())
