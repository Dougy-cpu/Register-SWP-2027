import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingWithAttendees } from "@/types/booking";
import Step1Lead from "./Step1Lead";

const api = vi.hoisted(() => ({ start: vi.fn(), advance: vi.fn(), price: vi.fn() }));
vi.mock("@workspace/api-client-react", () => ({
  calculatePricing: api.price,
  customFetch: api.start,
  useUpdateBooking: () => ({}),
  useUpdateAttendee: () => ({}),
  useCreateAttendee: () => ({}),
}));
function openForm(search = "?pass=hr", saved?: Partial<BookingWithAttendees>) {
  window.history.replaceState(null, "", "/" + search);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Step1Lead
        booking={saved as BookingWithAttendees | undefined}
        sessionToken="private"
        onAdvance={api.advance}
        submitError={null}
        onSubmitError={vi.fn()}
      />
    </QueryClientProvider>,
  );
}
function buy(quantity: number) {
  const button = screen.getByRole("button", { name: new RegExp("^" + quantity + " pass") });
  return button.getAttribute("aria-pressed") === "true";
}
let stock: { single: number | null; business: number | null };
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  stock = { single: null, business: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => stock })),
  );
  api.price.mockImplementation(async ({ passType, quantity }) => {
    const baseSubtotal = (passType === "business" ? 399 : 189) * quantity;
    const groupDiscountAmount =
      quantity === 3 && passType === "single"
        ? 85.05
        : quantity === 2 && passType === "business"
          ? 79.8
          : 0;
    const subtotalAfterDiscounts = baseSubtotal - groupDiscountAmount;
    return {
      passType,
      quantity,
      baseSubtotal,
      groupDiscountAmount,
      groupDiscountPercent: groupDiscountAmount > 0 ? (passType === "business" ? 10 : 15) : 0,
      subtotalAfterDiscounts,
      total: subtotalAfterDiscounts * 1.2,
      vatAmount: subtotalAfterDiscounts * 0.2,
    };
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("Price comparison before contact details", () => {
  it("prices the third person before any details have been entered", async () => {
    openForm("?pass=hr&quantity=2");
    const add = await screen.findByRole("button", { name: /Add a third person for £103.95/ });
    fireEvent.click(add);
    expect(buy(3)).toBe(true);
    expect(api.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^1 pass/ }));
    expect(buy(1)).toBe(true);
  });
  it("shows a linked price while availability is unavailable, without suggesting extra places", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false })),
    );
    openForm("?pass=hr&quantity=3");
    await screen.findByText(/Availability still needs checking/);
    expect(await screen.findByText(/£578.34 incl/)).toBeTruthy();
    expect(screen.queryByText("Copy team quote")).toBeNull();
    expect(screen.queryByText("Recommended for teams")).toBeNull();
  });
  it.each([
    ["hr", 3],
    ["business", 2],
  ] as const)(
    "labels five %s passes for larger teams and keeps the recommendation",
    async (pass, recommended) => {
      openForm("?pass=" + pass);
      const five = await screen.findByRole("button", { name: /^5 passes/ });
      expect(screen.getByText("For larger teams").closest("button")).toBe(five);
      expect(screen.getByText("Recommended for teams").closest("button")).toBe(
        screen.getByRole("button", { name: new RegExp("^" + recommended + " passes") }),
      );
      expect(buy(1)).toBe(true);
      fireEvent.click(five);
      expect(buy(5)).toBe(true);
      expect(screen.getByText("For larger teams").closest("button")).toBe(five);
    },
  );
  it("defaults to one and posts the chosen three passes on the first booking request", async () => {
    openForm();
    await screen.findByText("£160.65");
    expect(buy(1)).toBe(true);
    expect(buy(3)).toBe(false);
    expect(screen.getByText("Recommended for teams")).toBeTruthy();
    expect(api.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^3 passes/ }));
    expect(screen.getByText(/£578.34 incl/)).toBeTruthy();
    expect(screen.getByText(/Save £85.05/)).toBeTruthy();
    for (const [label, value] of [
      ["First Name", "Alex"],
      ["Last Name", "Test"],
      ["Work Email", "alex@example.com"],
      ["Company", "Sample"],
      ["Job Title", "HR Lead"],
    ]) {
      fireEvent.change(screen.getByRole("textbox", { name: new RegExp(label) }), {
        target: { value },
      });
    }
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Continue to Passes" }));
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(1));
    expect(JSON.parse(api.start.mock.calls[0][1].body)).toMatchObject({
      quantity: 3,
      passType: "single",
      currentStep: 2,
      workEmail: "alex@example.com",
    });
    expect(api.advance).toHaveBeenCalledWith(2, expect.objectContaining({ quantity: 3 }));
  });
  it("uses Business prices when switching, and distinguishes consent for a colleague", async () => {
    openForm("?pass=hr&quantity=3");
    await screen.findByText("£160.65");
    expect(buy(3)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Change pass" }));
    fireEvent.click(screen.getByText("Business Pass"));
    await screen.findByText("£359.10");
    expect(screen.queryByText("£160.65")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^2 passes/ }));
    expect(buy(2)).toBe(true);
    const firstName = () => screen.getByRole("textbox", { name: /First Name/ }) as HTMLInputElement;
    fireEvent.change(firstName(), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("radio", { name: "Booking for a colleague" }));
    expect(screen.getByText(/receive the confirmation and manage/)).toBeTruthy();
    expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("false");
    expect(firstName().value).toBe("");
    fireEvent.click(screen.getByRole("radio", { name: "Yes" }));
    expect(firstName().value).toBe("Alex");
    expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("false");
  });
  it("shows public prices as pre-code and avoids generating a misleading team quote", async () => {
    openForm("?pass=hr&quantity=3&promo=private123");
    await screen.findByText("£160.65");
    expect(screen.getByText(/Prices before your code/)).toBeTruthy();
    expect(screen.queryByText("Copy team quote")).toBeNull();
    expect(JSON.stringify(api.price.mock.calls)).not.toContain("private123");
  });
  it("keeps an existing booking ahead of link defaults", async () => {
    openForm("?pass=hr&quantity=3", {
      quantity: 2,
      attendeeType: "consultant_vendor",
      attendees: [],
    });
    await screen.findByText("£359.10");
    expect(buy(2)).toBe(true);
  });
  it("offers a selectable quote when clipboard access fails, and clears it on a change", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    openForm("?pass=hr&quantity=3");
    fireEvent.click(await screen.findByRole("button", { name: "Copy team quote" }));
    const quote = (await screen.findByRole("textbox", {
      name: "Team quote",
    })) as HTMLTextAreaElement;
    expect(quote.value).toContain("£578.34");
    expect(quote.value).not.toContain("private");
    fireEvent.click(screen.getByRole("button", { name: /^1 pass/ }));
    expect(screen.queryByRole("textbox", { name: "Team quote" })).toBeNull();
  });
  it("prevents continuing when a team link exceeds remaining places", async () => {
    stock.single = 2;
    openForm("?pass=hr&quantity=3");
    await screen.findByText(/Only 2 places/);
    expect(screen.queryByText("Recommended for teams")).toBeNull();
    const next = screen.getByRole("button", { name: "Continue to Passes" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove one pass" }));
    await waitFor(() => expect(next.disabled).toBe(false));
  });
  it.each(["0", "21", "2.5", "-1", "abc"])(
    "ignores invalid quantities in links (%s)",
    async (value) => {
      openForm("?pass=hr&quantity=" + value);
      await screen.findByText("£160.65");
      expect(buy(1)).toBe(true);
    },
  );
});
