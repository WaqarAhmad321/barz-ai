import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTransport, useTransportPosition } from "./transport-context";
import { TransportProvider } from "./transport-provider";

function Position() {
  const transport = useTransport();
  const position = useTransportPosition();
  return (
    <button
      type="button"
      onClick={() => {
        transport.seek(8);
      }}
    >
      {position}
    </button>
  );
}

describe("useTransportPosition", () => {
  it("follows a seek made while the transport is stopped", () => {
    render(
      <TransportProvider>
        <Position />
      </TransportProvider>,
    );
    const button = screen.getByRole("button");
    expect(button).toHaveTextContent("0");
    act(() => {
      button.click();
    });
    expect(button).toHaveTextContent("8");
  });
});
