# Review checklist

For the independent reviewer: a person or an agent that did not make the work. The reviewer reads
and looks; it does not edit. It reports first, and the human decides what gets fixed.

## Inputs

- The spec (`docs/design.md`), including its project rules and benchmark notes.
- `RULES.md`.
- Screenshots: desktop 1440 and phone 390 (360 for overflow), light and dark, every section.
  For a build, the output of `patterns/test-like-a-user.mjs`. For a design, Figma frame exports.
- The benchmark site (screenshots or the live page).
- For a build review: the diff or the repo, and the base commit.

## Method

1. Read the spec's "page in one line" and sections table. Hold the page to that.
2. Look at the benchmark first, then the work, section by section.
3. Walk the hard fails. Any one is a FIX.
4. Score each dimension 1 to 5 against the benchmark (5 = as good or better).
5. List findings with a rule ID, where (section, mode, width), what is wrong, and the smallest fix.
6. Do not fix anything. Do not soften a finding because it would be work to fix.

## Hard fails

- [ ] Any banned item (B1 to B14) is present.
- [ ] A section has more than one idea, or more than a headline plus one short line (P2).
- [ ] Copy describes how the system works, uses team jargon, or lists features (W1, W2, B4, B5).
- [ ] The accent colour appears on anything other than the main action (C2).
- [ ] The motif colour is used for something that is not the core metaphor (C3).
- [ ] A photo is unnamed, unlicensed, AI-made or stock-looking (I1, I2, B6).
- [ ] Content is hidden until JavaScript runs, or a whole block fades or slides in (M3, B10).
- [ ] Something loops that is not a loading state (M9).
- [ ] A motion moment ignores reduced motion (M5).
- [ ] Light mode is a straight inversion: white text on photos turned dark, glows on white, a
      black band at the end (L3, L5, L8).
- [ ] Sideways scroll at 360px, or a console error (A8, A9).
- [ ] Text below AA contrast in either mode (C6).
- [ ] A button or form goes nowhere, or loses the visitor's input on hand-off (P9, H3).
- [ ] The hero does not fill the first screen, or the next headline peeks in (P5).

## Score against the benchmark

| Dimension | What 5 looks like |
|---|---|
| Clarity | The one question is obvious in two seconds; every section answers it |
| Copy economy | As few words as the benchmark or fewer, in the visitor's language |
| Proof | Each section shows the product working with real data |
| Imagery | Real, named, sharp, varied, credited |
| Colour discipline | Accent, motif and logo colours each do one job |
| Motion meaning | Every moving thing shows the product; nothing decorative moves |
| Light and dark | Both look designed; islands, shadows, logo and ending handled |
| Phone | Designed for 390, not squeezed; 44px targets; nothing overflows |
| Craft | Spacing, radius and type scale consistent; no layout shift |

A dimension scored 2 or lower is a FIX even without a hard fail.

## Report format

Keep it short. The human reads this before anything changes.

```
Reviewed: <design frames | build at <commit>> against <spec path> and <benchmark>
Base: <base commit or "design">

Hard fails
- <rule ID> <section, mode, width>: <what is wrong>. Fix: <smallest change>.

Scores (1-5 vs benchmark)
Clarity 4 · Copy 5 · Proof 3 · Imagery 4 · Colour 5 · Motion 4 · Light/dark 3 · Phone 4 · Craft 4

Other findings, most important first
- <rule ID or "taste"> <where>: <what>. Fix: <change>.

Already decided by the client (not findings)
- <item from the spec's project rules or open decisions>

VERDICT: PASS
```

The last line is exactly `VERDICT: PASS` or `VERDICT: FIX`. PASS means no hard fails and no
dimension at 2 or lower.
