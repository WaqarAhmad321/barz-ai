import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AnnouncerProvider } from "./announcer";
import { PageTitle, PageTitleProvider } from "./page-title";
import { formatPageTitle } from "./page-title-utils";

function Page({ title }: { title: string }) {
  return (
    <main id="main-content">
      <PageTitle parts={[title]} />
      <h1>{title}</h1>
    </main>
  );
}

describe("page titles", () => {
  it("formats titles with the app name", () => {
    expect(formatPageTitle(["Write", "Dhoka"])).toBe("Write · Dhoka · BARZ AI");
    expect(formatPageTitle(["", "Beats"])).toBe("Beats · BARZ AI");
  });

  it("sets the title, then on navigation focuses the h1 and announces it", async () => {
    vi.useFakeTimers();
    const router = createMemoryRouter(
      [
        {
          element: (
            <PageTitleProvider>
              <Outlet />
            </PageTitleProvider>
          ),
          children: [
            { path: "/", element: <Page title="Your studio" /> },
            { path: "/beats", element: <Page title="Beats" /> },
          ],
        },
      ],
      { initialEntries: ["/"] },
    );
    render(
      <AnnouncerProvider>
        <RouterProvider router={router} />
      </AnnouncerProvider>,
    );
    expect(document.title).toBe("Your studio · BARZ AI");
    expect(screen.getByRole("heading", { name: "Your studio" })).not.toHaveFocus();

    await act(async () => {
      await router.navigate("/beats");
    });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(document.title).toBe("Beats · BARZ AI");
    expect(screen.getByRole("heading", { name: "Beats" })).toHaveFocus();
    expect(screen.getByTestId("live-polite")).toHaveTextContent("Beats · BARZ AI");
    vi.useRealTimers();
  });
});
