"use client";

import { useMemo, useRef, useState } from "react";
import { barBox, closeSection } from "@/content/home";
import { appLinks } from "@/lib/app-links";
import { splitBars } from "@/lib/bars";
import { useLiveEngine } from "@/lib/live-engine-store";
import { headlineRise, usePlayOnceInView } from "@/lib/motion";
import { BarBox } from "./bar-box";
import { Container } from "./container";
import { PrimaryButton } from "./primary-button";
import { SectionHeading } from "./section-heading";

export function CloseSection({ engineDataUrl }: { engineDataUrl: string | null }) {
  const scope = useRef<HTMLElement>(null);
  const [bars, setBars] = useState("");
  const live = useLiveEngine(engineDataUrl);
  const { engine } = live;
  const analysis = useMemo(
    () => (engine ? engine.analyze(splitBars(bars), null) : null),
    [engine, bars],
  );

  usePlayOnceInView(scope, (timeline) => {
    headlineRise(timeline, "[data-headline]");
  });

  return (
    <section
      ref={scope}
      id={closeSection.id}
      aria-labelledby="close-heading"
      className="scroll-mt-16 pt-[72px] pb-[72px] md:scroll-mt-[72px] md:pt-[140px] md:pb-[140px]"
    >
      <Container>
        <SectionHeading id="close-heading" headline={closeSection.headline} />
        <form
          method="get"
          action={appLinks.signUp}
          onSubmit={(event) => {
            event.preventDefault();
            window.location.assign(appLinks.handOff({ service: "write", bars }));
          }}
          className="mt-8 md:mt-12"
        >
          <input type="hidden" name="service" value="write" />
          <BarBox
            name="bars"
            label={closeSection.label}
            value={bars}
            onValueChange={setBars}
            analysis={analysis}
            sharpening={live.sharpening}
            onFirstFocus={live.load}
            placeholder={barBox.placeholder}
            action={<PrimaryButton>{closeSection.action}</PrimaryButton>}
          />
        </form>
      </Container>
    </section>
  );
}
