import { bookingPlaces, isNamed } from "./bookingPlaces";
import { ArrowUpRight, CheckCircle2, FileText, Calendar, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BookingWithAttendees } from "@/types/booking";
import { InvoiceBadge } from "@/components/InvoiceBadge";
import linkedIn from "../../../../../lib/swp-linkedin.json";

const pagesToFollow = [
  {
    href: linkedIn.swp,
    label: "Follow SWP Summit",
    description: "Hear who’s speaking and what’s new on the programme.",
  },
  {
    href: linkedIn.psh,
    label: "Follow People Strategy Hub",
    description: "Local meet-ups, our other HR events and new talks from the Content Hub.",
  },
];

interface ConfirmationProps {
  booking: BookingWithAttendees;
}

export default function Confirmation({ booking }: ConfirmationProps) {
  const places = bookingPlaces(booking);
  const later = places.filter((person) => !isNamed(person)).length;
  const due = booking.invoiceDueDate ? new Date(booking.invoiceDueDate) : null;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 text-center">
      <div className="flex items-center justify-center gap-3">
        <CheckCircle2 className="size-9 shrink-0 text-primary" aria-hidden />
        <h1 className="text-3xl font-extrabold md:text-4xl">You are registered!</h1>
      </div>
      <div className="space-y-3">
        <p className="text-lg font-bold">
          {booking.quantity} {booking.quantity === 1 ? "place" : "places"} confirmed
          {later > 0 && " · " + later + (later === 1 ? " name" : " names") + " to add"}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {booking.managementToken && (
            <a
              href={
                import.meta.env.BASE_URL.replace(/\/$/, "") + "/manage/" + booking.managementToken
              }
              className="swp-primary-btn inline-flex min-h-12 items-center justify-center rounded-lg px-6 font-bold"
            >
              Manage attendees
            </a>
          )}
          <a
            href={import.meta.env.BASE_URL + "swp-summit-2027.ics"}
            download="SWP-Summit-2027.ics"
            className="inline-flex min-h-12 items-center gap-2 px-3 font-semibold text-primary underline"
          >
            <Calendar aria-hidden className="size-4" /> Add to calendar
          </a>
        </div>
        {later > 0 && booking.managementToken && (
          <p className="text-sm text-muted-foreground">
            Use the management link in your confirmation email to add names later.
          </p>
        )}
      </div>

      <div className="swp-card relative grid grid-cols-1 gap-6 overflow-hidden rounded-2xl p-4 text-left [overflow-wrap:anywhere] sm:p-7 md:grid-cols-2">
        <div className="absolute top-0 right-0 p-8 opacity-5">
          <CheckCircle2 className="w-48 h-48" />
        </div>

        <div className="space-y-6 relative z-10">
          <div>
            <h3 className="text-sm text-muted-foreground font-bold uppercase tracking-wider mb-1">
              Order Reference
            </h3>
            <p className="text-2xl font-mono font-bold">{booking.orderReference || "PENDING"}</p>
          </div>

          <div>
            <h3 className="text-sm text-muted-foreground font-bold uppercase tracking-wider mb-2">
              Event Details
            </h3>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <Calendar className="w-5 h-5 text-primary" />
                <span className="font-medium">Wednesday, 3 March 2027</span>
              </div>
              <div className="flex items-center gap-3">
                <MapPin className="w-5 h-5 text-primary" />
                <span className="font-medium">1 Basinghall Avenue, London</span>
              </div>
            </div>
          </div>

          {booking.paymentMethod === "invoice" && (
            <div className="rounded-md border border-primary/20 bg-primary/5 p-5">
              <div className="flex min-w-0 items-start gap-3">
                <FileText className="w-5 h-5 text-primary mt-0.5" />
                <div className="min-w-0 space-y-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-bold text-foreground">Invoice issued</h4>
                    <InvoiceBadge status={booking.invoiceBadgeStatus} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Your registration is confirmed and the invoice has been emailed to{" "}
                    <span className="font-semibold text-foreground">
                      {booking.billingEmail || "the billing contact"}
                    </span>
                    .
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {booking.status === "invoiced" && (
                      <strong className="mb-2 block">
                        {due && Number.isFinite(due.getTime())
                          ? "Payment due " +
                            due.toLocaleDateString("en-GB", {
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                              timeZone: "Europe/London",
                            })
                          : "Pay within 14 days or before the event, whichever is sooner."}
                      </strong>
                    )}
                    The invoice email includes supplier details, bank information, payment
                    instructions and a secure Stripe payment link. Your finance team can settle the
                    invoice by bank transfer or through Stripe.
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Need to add a PO number later? Use the secure billing link in your confirmation
                    email. Once updated, we will automatically re-issue the invoice with the PO
                    included.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    If you do not see the email within a few minutes, please check your junk or spam
                    folder.
                  </p>
                  {booking.poNumber && (
                    <p className="text-sm text-muted-foreground">
                      <span className="font-semibold">PO Number:</span>{" "}
                      <span className="font-mono">{booking.poNumber}</span>
                    </p>
                  )}
                  {(booking.stripeInvoicePaymentUrl || booking.managementToken) && (
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap">
                      {booking.stripeInvoicePaymentUrl && (
                        <Button variant="outline" size="sm" asChild>
                          <a
                            href={booking.stripeInvoicePaymentUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Pay invoice online
                          </a>
                        </Button>
                      )}
                      {booking.managementToken && (
                        <Button variant="outline" size="sm" asChild>
                          <a
                            href={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/manage/${booking.managementToken}/billing`}
                          >
                            Add PO number or update billing
                          </a>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-6 relative z-10">
          <div>
            <h3 className="text-sm text-muted-foreground font-bold uppercase tracking-wider mb-2">
              Registration
            </h3>
            <div className="flex justify-between items-end border-b border-border pb-2 mb-2">
              <span className="font-bold text-lg">
                {booking.quantity} x{" "}
                {booking.passType === "single" ? "Workforce Pass" : "Business Pass"}
              </span>
              <span className="font-bold text-lg">&pound;{booking.totalAmount.toFixed(2)}</span>
            </div>
          </div>

          <div>
            <h3 className="text-sm text-muted-foreground font-bold uppercase tracking-wider mb-3">
              Attendees
            </h3>
            <div className="space-y-3">
              {places.map((attendee, i) => {
                const isTbc = !isNamed(attendee);
                const attendeeName = isTbc
                  ? `Attendee ${i + 1} (TBC)`
                  : [attendee?.firstName, attendee?.lastName].join(" ");
                const initials = isTbc
                  ? "TBC"
                  : (attendee?.firstName?.charAt(0) ?? "") + (attendee?.lastName?.charAt(0) ?? "");

                return (
                  <div key={i} className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">
                      {initials}
                    </div>
                    <div>
                      <p className="font-bold">{attendeeName}</p>
                      {!isTbc && attendee?.workEmail && (
                        <p className="text-xs text-muted-foreground">{attendee.workEmail}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="pt-8">
        <p className="text-muted-foreground mb-6">
          A confirmation email has been sent to the lead attendee. If you do not see the email
          within a few minutes, please check your junk or spam folder.
        </p>
        <section
          aria-labelledby="confirmation-linkedin-heading"
          className="mb-6 overflow-hidden rounded-2xl border border-primary/20 bg-white text-left"
        >
          <div className="bg-[var(--swp-blue-wash)] p-5 sm:p-6">
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-primary">
              On LinkedIn
            </p>
            <h2
              id="confirmation-linkedin-heading"
              className="text-2xl font-extrabold tracking-tight sm:text-3xl"
            >
              Meet the people coming to London
            </h2>
            <p className="mt-2 text-muted-foreground">
              Introduce yourself to speakers and fellow attendees before 3 March.
            </p>
            <a
              href={linkedIn.event}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg border border-primary px-4 py-2 text-sm font-bold text-primary hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Open the LinkedIn event <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </a>
          </div>
          <div className="grid divide-y divide-border border-t border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            {pagesToFollow.map(({ href, label, description }) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="block px-5 py-4 hover:bg-[var(--swp-blue-wash)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-6"
              >
                <span className="inline-flex items-center gap-1 font-bold text-primary underline underline-offset-4">
                  {label} <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
              </a>
            ))}
          </div>
        </section>
        <Button
          size="lg"
          className="swp-primary-btn h-14 px-10 text-lg"
          onClick={() => (window.location.href = "https://swpsummit.com")}
        >
          Return to Website
        </Button>
      </div>

      {import.meta.env.DEV && (
        <div className="pt-4 border-t border-dashed border-border mt-4">
          <p className="text-xs text-muted-foreground mb-3 font-mono uppercase tracking-wider">
            Dev only
          </p>
          <Button
            variant="outline"
            size="sm"
            className="border-dashed border-muted-foreground/50 text-muted-foreground hover:text-foreground"
            onClick={() => {
              try {
                sessionStorage.removeItem("booking_session");
              } catch {
                /* ignore */
              }
              try {
                localStorage.removeItem("booking_session");
              } catch {
                /* ignore */
              }
              window.location.href = "/";
            }}
          >
            Start new test registration
          </Button>
        </div>
      )}
    </div>
  );
}
