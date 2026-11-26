export const APP_NAME = "BARZ AI";
export const MAIN_CONTENT_ID = "main-content";
const TITLE_SEPARATOR = " · ";

export function formatPageTitle(parts: readonly string[]): string {
  return [...parts.filter((part) => part.trim() !== ""), APP_NAME].join(TITLE_SEPARATOR);
}

export function focusMainHeading(doc: Document): void {
  const heading =
    doc.querySelector<HTMLElement>(`#${MAIN_CONTENT_ID} h1`) ?? doc.querySelector("h1");
  if (heading === null) {
    return;
  }
  if (!heading.hasAttribute("tabindex")) {
    heading.setAttribute("tabindex", "-1");
  }
  heading.focus({ preventScroll: true });
}
