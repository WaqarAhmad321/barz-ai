"use client";

import { useRef } from "react";
import { finderSummary, writeSection } from "@/content/home";
import type { FinderGroup, MarkedWord } from "@/lib/marks";
import { headlineRise, usePlayOnceInView } from "@/lib/motion";
import { Container } from "./container";
import { RhymeText } from "./rhyme-text";
import { SectionHeading } from "./section-heading";

const TYPE_SECONDS_PER_CHARACTER = 0.028;

interface WriteSectionProps {
  query: MarkedWord;
  groups: readonly FinderGroup[];
}

export function WriteSection({ query, groups }: WriteSectionProps) {
  const scope = useRef<HTMLElement>(null);

  usePlayOnceInView(scope, (timeline) => {
    headlineRise(timeline, "[data-headline]");
    timeline
      .from(
        "[data-query]",
        {
          clipPath: "inset(0 100% 0 0)",
          duration: TYPE_SECONDS_PER_CHARACTER * query.text.length,
          ease: `steps(${query.text.length})`,
        },
        0.2,
      )
      .from("[data-finder-group]", {
        opacity: 0,
        y: 8,
        duration: 0.16,
        stagger: 0.12,
        ease: "power2.out",
      });
  });

  const results = groups.flatMap((group) => group.words.map((word) => word.text));

  return (
    <section
      ref={scope}
      aria-labelledby="write-heading"
      id={writeSection.id}
      className="scroll-mt-16 pt-[72px] md:scroll-mt-[72px] md:pt-[140px]"
    >
      <Container>
        <SectionHeading
          id="write-heading"
          headline={writeSection.headline}
          line={writeSection.line}
        />
        <p className="sr-only">{finderSummary(query.text, results)}</p>
        <div
          aria-hidden="true"
          className="mt-8 rounded-2xl border border-line bg-surface p-5 md:mt-12 md:p-10"
        >
          <div className="lyric inline-flex h-14 min-w-44 items-center rounded-[20px] border border-control px-5 md:h-16 md:px-6">
            <span data-query className="inline-block">
              <RhymeText text={query.text} marks={query.marks} />
            </span>
          </div>
          <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-8 md:mt-10 md:grid-cols-3 md:gap-10">
            {groups.map((group) => (
              <div key={group.kind} data-finder-group>
                <h3 className="ui border-b border-line pb-3 text-ink-soft">
                  {writeSection.groups[group.kind]}
                </h3>
                <ul className="lyric mt-3 flex flex-wrap gap-x-6 md:flex-col md:gap-0">
                  {group.words.map((word) => (
                    <li key={word.text} className="py-1">
                      <RhymeText text={word.text} marks={word.marks} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </section>
  );
}
