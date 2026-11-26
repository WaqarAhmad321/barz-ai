import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Transport } from "./transport";
import { TransportProvider } from "./transport-provider";

describe("TransportProvider", () => {
  it("disposes its transport when the studio unmounts", () => {
    const dispose = vi.spyOn(Transport.prototype, "dispose");
    const { unmount } = render(
      <TransportProvider>
        <p>studio</p>
      </TransportProvider>,
    );
    unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
    dispose.mockRestore();
  });
});
