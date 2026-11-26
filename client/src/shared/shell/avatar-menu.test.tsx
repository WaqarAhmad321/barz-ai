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

describe("AvatarMenu trigger", () => {
  it.each([true, false])(
    "keeps every visible word it exposes inside its accessible name (showName %s)",
    (showName) => {
      renderMenu(showName);
      const trigger = screen.getByRole("button", { name: "Account menu for Raat Ka Raja" });
      expect(screen.getByText("RK").closest("[aria-hidden='true']")).not.toBeNull();
      const exposedText = Array.from(trigger.querySelectorAll("*"))
        .filter((element) => element.closest("[aria-hidden='true']") === null)
        .flatMap((element) => Array.from(element.childNodes))
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent?.trim() ?? "")
        .filter((text) => text !== "");
      for (const text of exposedText) {
        expect(trigger.getAttribute("aria-label")).toContain(text);
      }
    },
  );
});
