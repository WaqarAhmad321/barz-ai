import Link from "next/link";
import { footer } from "@/content/home";
import { appLinks } from "@/lib/app-links";
import { whatsappLink } from "@/lib/whatsapp";
import { Container } from "./container";
import { Wordmark } from "./wordmark";

export function SiteFooter() {
  return (
    <footer data-menu-inert aria-label={footer.label} className="border-t border-line">
      <Container className="flex flex-col gap-5 py-10 md:flex-row md:items-center md:justify-between md:py-12">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-6">
          <Wordmark className="h-6 w-auto self-start text-ink md:self-auto" />
          <p className="ui text-ink-soft">{footer.copyright}</p>
        </div>
        <ul className="-mx-3 flex flex-wrap items-center">
          <li>
            <a
              href={appLinks.signIn}
              className="ui inline-flex min-h-11 items-center px-3 text-ink-soft transition-colors duration-150 hover:text-ink"
            >
              {footer.logIn}
            </a>
          </li>
          {whatsappLink ? (
            <li>
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener"
                className="ui inline-flex min-h-11 items-center px-3 text-ink-soft transition-colors duration-150 hover:text-ink"
              >
                {footer.whatsapp}
              </a>
            </li>
          ) : null}
          <li>
            <Link
              href="/credits"
              className="ui inline-flex min-h-11 items-center px-3 text-ink-soft transition-colors duration-150 hover:text-ink"
            >
              {footer.credits}
            </Link>
          </li>
        </ul>
      </Container>
    </footer>
  );
}
