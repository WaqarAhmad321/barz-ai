import { hero } from "@/content/home";
import type { MarkedBar } from "@/lib/marks";
import type { ExampleTrack } from "@/lib/typing";
import { Container } from "./container";
import { HeroTabs } from "./hero-tabs";
import { RhymeText } from "./rhyme-text";

interface HeroSectionProps {
  headline: readonly MarkedBar[];
  tracks: readonly ExampleTrack[];
  engineDataUrl: string | null;
}

export function HeroSection({ headline, tracks, engineDataUrl }: HeroSectionProps) {
  return (
    <section className="flex min-h-[calc(100svh-64px)] flex-col justify-center py-10 md:min-h-[calc(100svh-72px)] md:py-14">
      <Container>
        <h1 className="display-hero text-ink">
          {headline.map((line) => (
            <span key={line.text} className="block">
              <RhymeText text={line.text} marks={line.marks} />
            </span>
          ))}
        </h1>
        <p className="lead mt-5 md:mt-7">{hero.line}</p>
        <HeroTabs tracks={tracks} engineDataUrl={engineDataUrl} />
      </Container>
    </section>
  );
}
