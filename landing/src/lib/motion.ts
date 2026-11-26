"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { RefObject } from "react";

gsap.registerPlugin(ScrollTrigger, useGSAP);
// Phone and desktop layouts share timelines; a selector absent at one width is expected.
gsap.config({ nullTargetWarn: false });

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

// The section's top has reached 70% down the viewport: about 30% of a screen in view.
export const ONCE_IN_VIEW_START = "top 70%";

export function usePlayOnceInView(
  scope: RefObject<HTMLElement | null>,
  build: (timeline: gsap.core.Timeline) => void,
) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const timeline = gsap.timeline({
          scrollTrigger: { trigger: scope.current, start: ONCE_IN_VIEW_START, once: true },
        });
        build(timeline);
      });
      return () => {
        mm.revert();
      };
    },
    { scope },
  );
}

export function headlineRise(timeline: gsap.core.Timeline, target: string) {
  timeline.from(target, { y: 16, opacity: 0, duration: 0.5, ease: "power3.out" });
}

export { gsap, useGSAP };
