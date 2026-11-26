import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { sessionQuery, type SessionUser } from "@/shared/session/session-query";
import { AvatarMenu } from "./avatar-menu";

const artist: SessionUser = {
  id: "65f1c0ffee0123456789abcd",
  email: "artist@barz.test",
  email_verified: true,
  profile: { artist_name: "Raat Ka Raja", avatar_url: null, onboarding_completed: true },
};

function renderMenu(showName: boolean) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(sessionQuery.queryKey, artist);
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AvatarMenu showName={showName} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function visibleText(element: Element): string {
  if (element.getAttribute("aria-hidden") === "true" || element.classList.contains("sr-only")) {
    return "";
  }
  return Array.from(element.childNodes)
    .map((node) =>
      node instanceof Element
        ? visibleText(node)
        : node.nodeType === Node.TEXT_NODE
          ? (node.textContent ?? "")
          : "",
    )
    .join("");
}

describe("AvatarMenu trigger", () => {
  it.each([true, false])(
    "is named from its content, which holds every visible word (showName %s)",
    (showName) => {
      renderMenu(showName);
      const trigger = screen.getByRole("button", { name: "Raat Ka Raja, account menu" });
      expect(trigger).not.toHaveAttribute("aria-label");
      expect(screen.getByText("RK").closest("[aria-hidden='true']")).not.toBeNull();
      expect("Raat Ka Raja, account menu").toContain(visibleText(trigger).trim());
      expect(visibleText(trigger).trim()).toBe(showName ? "Raat Ka Raja" : "");
    },
  );
});
