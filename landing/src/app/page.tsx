import { CloseSection } from "@/components/close-section";
import { HeroSection } from "@/components/hero-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteNav } from "@/components/site-nav";
import { WriteSection } from "@/components/write-section";
import { nav } from "@/content/home";
import { pageData } from "@/lib/page-data";

export default function HomePage() {
  const { engineDataUrl, headline, tracks, finder } = pageData();
  const sections = nav.sections.filter((section) => section.id !== "write" || finder !== null);

  return (
    <>
      <div id="top" aria-hidden="true" className="absolute top-0" />
      <SiteNav sections={sections} />
      <main id="main" data-menu-inert className="overflow-x-clip">
        <HeroSection headline={headline} tracks={tracks} engineDataUrl={engineDataUrl} />
        {finder ? <WriteSection query={finder.query} groups={finder.groups} /> : null}
        <CloseSection engineDataUrl={engineDataUrl} />
      </main>
      <SiteFooter />
    </>
  );
}
