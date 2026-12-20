import type { WhatsappLinkCode, WhatsappStatus } from "@barz/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WhatsappCard, type WhatsappCardProps } from "./whatsapp-card";

const NOW = Date.parse("2026-12-21T10:00:00.000Z");
const UNLINKED: WhatsappStatus = {
  enabled: true,
  linked: false,
  phone_masked: null,
  linked_at: null,
  bot_number: "+923009998877",
};
const CODE: WhatsappLinkCode = {
  code: "012345",
  expires_at: "2026-12-21T10:10:00.000Z",
  bot_number: "+923009998877",
};

function renderCard(props: Partial<WhatsappCardProps> = {}) {
  const handlers = { onRequestCode: vi.fn(), onUnlink: vi.fn() };
  render(
    <WhatsappCard
      status={UNLINKED}
      code={null}
      nowMs={NOW}
      requesting={false}
      unlinking={false}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe("WhatsappCard", () => {
  it("asks for a code when not linked", async () => {
    const { onRequestCode } = renderCard();
    expect(screen.getByRole("heading", { name: "Connect WhatsApp" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Get a code" }));
    expect(onRequestCode).toHaveBeenCalledOnce();
  });

  it("shows the code, the countdown and a wa.me link with the command typed in", () => {
    renderCard({ code: CODE, nowMs: NOW + 1_000 });
    expect(screen.getByLabelText("Code 012345")).toHaveTextContent("012345");
    expect(screen.getByText("9:59")).toBeInTheDocument();
    expect(screen.getByText(/to \+923009998877 on WhatsApp/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open WhatsApp" })).toHaveAttribute(
      "href",
      "https://wa.me/923009998877?text=link%20012345",
    );
    expect(screen.queryByRole("button", { name: "Get a code" })).not.toBeInTheDocument();
  });

  it("offers a new code once the code expires", () => {
    renderCard({ code: CODE, nowMs: NOW + 10 * 60 * 1000 });
    expect(screen.getByText("Code expired.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get a new code" })).toBeEnabled();
  });

  it("shows the masked number when linked and unlinks after confirming", async () => {
    const { onUnlink } = renderCard({
      status: {
        ...UNLINKED,
        linked: true,
        phone_masked: "+92••••••4567",
        linked_at: "2026-12-20T09:00:00.000Z",
      },
    });
    expect(screen.getByText(/\+92••••••4567/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Unlink" }));
    expect(onUnlink).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("alertdialog").querySelector("button:last-child") ?? document.body,
    );
    expect(onUnlink).toHaveBeenCalledOnce();
  });
});
