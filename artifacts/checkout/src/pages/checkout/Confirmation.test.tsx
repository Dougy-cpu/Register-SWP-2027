import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BookingWithAttendees } from "@/types/booking";
import Confirmation from "./Confirmation";

describe("<Confirmation />", () => {
  it("shows TBC seats and the three LinkedIn destinations for an invoiced booking", () => {
    const booking = {
      id: 1,
      status: "invoiced",
      paymentMethod: "invoice",
      passType: "business",
      quantity: 2,
      totalAmount: 1293.84,
      orderReference: "SWP27-7002",
      invoiceBadgeStatus: "sent",
      managementToken: "example-123",
      attendees: [
        {
          id: 1,
          seatIndex: 0,
          isLead: true,
          isTbc: false,
          firstName: "Taylor",
          lastName: "Reed",
          workEmail: "taylor.reed@example.com",
        },
        {
          id: 2,
          seatIndex: 1,
          isLead: false,
          isTbc: true,
          firstName: null,
          lastName: null,
          workEmail: null,
        },
      ],
    } as unknown as BookingWithAttendees;

    render(<Confirmation booking={booking} />);

    expect(screen.getByRole("heading", { name: "You are registered!" })).toBeTruthy();
    expect(screen.getByText("Attendee 2 (TBC)")).toBeTruthy();
    expect(screen.getByText(/2 places confirmed.*1 name to add/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage attendees" }).getAttribute("href")).toBe(
      "/manage/example-123",
    );
    expect(screen.getByRole("link", { name: "Add to calendar" }).getAttribute("href")).toBe(
      "/swp-summit-2027.ics",
    );
    const linkedin = within(
      screen.getByRole("region", { name: "Meet the people coming to London" }),
    );
    expect(linkedin.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "https://www.linkedin.com/events/7531044388639035394?viewAsMember=true",
      "https://www.linkedin.com/showcase/swp-summit",
      "https://www.linkedin.com/company/people-strategy-hub",
    ]);
  });
});
