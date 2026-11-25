"use client";

/*
 * Motion helpers. Stack: GSAP 3.13+ (all plugins free), @gsap/react, React 19, Next.js.
 * Put it at src/lib/motion.ts.
 *
 * When: every motion moment on the page goes through these (RULES M1 to M9).
 * Why:
 * - Content is visible by default. Timelines use gsap.from(), so only a running script adds the
 *   "before" state; a blocked or failed script leaves the finished page (M3).
 * - Everything runs inside matchMedia(MOTION_OK): with reduced motion nothing animates and the
 *   static layout is the final state (M5).
 * - Each moment plays once, when its section first comes into view (M4).
 * - useGSAP scopes selectors to the section and reverts on unmount (safe under Strict Mode).
 */
import gsap from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import type { RefObject } from "react";

gsap.registerPlugin(ScrollTrigger, DrawSVGPlugin, useGSAP);
// Desktop and phone layouts of a section can share one timeline; selectors absent at one width are expected.
gsap.config({ nullTargetWarn: false });

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

/* "top 70%": the section's top has reached 70% down the viewport, about 30% of a screen in view. */
export const ONCE_IN_VIEW_START = "top 70%";

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* One moment: a timeline that plays once when `scope` scrolls into view. */
export function usePlayOnceInView(
  scope: RefObject<HTMLElement | null>,
  build: (timeline: gsap.core.Timeline) => void,
  start: string = ONCE_IN_VIEW_START,
) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        const timeline = gsap.timeline({ scrollTrigger: { trigger: scope.current, start, once: true } });
        build(timeline);
      });
      return () => mm.revert();
    },
    { scope },
  );
}

/* A dashed line whose dashes move with scroll, so it feels like driving. Scrubbed, never looping. */
export function useScrollLinkedDash(scope: RefObject<HTMLElement | null>, selector: string, travelPx = 400) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add(MOTION_OK, () => {
        gsap.to(selector, {
          strokeDashoffset: -travelPx,
          ease: "none",
          scrollTrigger: { trigger: scope.current, start: "top bottom", end: "bottom top", scrub: true },
        });
      });
      return () => mm.revert();
    },
    { scope },
  );
}

/* A sign striking on like a tube: faint, a short flicker, then steady. `[data-late]` parts stutter after. */
export function useNeonFlickerOnce(scope: RefObject<HTMLElement | null>) {
  usePlayOnceInView(
    scope,
    (timeline) => {
      timeline
        .fromTo(
          scope.current,
          { opacity: 0.12 },
          {
            keyframes: [
              { opacity: 1, duration: 0.06 },
              { opacity: 0.2, duration: 0.1 },
              { opacity: 1, duration: 0.05 },
              { opacity: 0.45, duration: 0.08, delay: 0.14 },
              { opacity: 1, duration: 0.06 },
            ],
            ease: "none",
          },
        )
        .to(
          "[data-late]",
          {
            keyframes: [
              { opacity: 0.15, duration: 0.07 },
              { opacity: 1, duration: 0.05 },
              { opacity: 0.25, duration: 0.12 },
              { opacity: 1, duration: 0.05 },
            ],
            ease: "none",
          },
          "+=0.4",
        );
    },
    "top 75%",
  );
}

export { gsap, ScrollTrigger, useGSAP };

/*
 * Example: a product demo that builds itself (RULES M2). Markup is complete and visible without JS;
 * data-* attributes mark what the timeline animates.
 *
 *   export function DemoSection() {
 *     const scope = useRef<HTMLElement>(null);
 *     usePlayOnceInView(scope, (tl) => {
 *       tl.from("[data-reveal]", { y: 16, opacity: 0, duration: 0.5, ease: "power3.out" })           // section headline only (M7)
 *         .from("[data-step]", { opacity: 0.25, duration: 0.3, stagger: 0.5 }, 0.2)                  // steps tick off
 *         .from("[data-progress]", { scaleX: 0, duration: 0.8, ease: "power2.out" }, "-=0.2")        // progress uses scaleX (M6)
 *         .from("[data-route]", { drawSVG: 0, duration: 1.6, ease: "power2.inOut" }, 0.3)            // a line draws
 *         .from("[data-pin]", { scale: 0.6, opacity: 0, duration: 0.25, stagger: 0.32, ease: "back.out(2)" }, 0.5)
 *         .from("[data-result]", { y: 8, opacity: 0, duration: 0.4, stagger: 0.3, ease: "power2.out" }, 0.8);
 *     });
 *     return (
 *       <section ref={scope}>
 *         <h2 data-reveal className="display">Watch it build itself.</h2>
 *         ...
 *       </section>
 *     );
 *   }
 *
 * Example: the neon closing sign.
 *
 *   const sign = useRef<HTMLHeadingElement>(null);
 *   useNeonFlickerOnce(sign);
 *   <h2 ref={sign} className="neon tube-cyan neon-text">Your turn. Where to<span data-late>?</span></h2>
 */
