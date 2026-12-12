import { useRef, useState } from "react";
import { EarlyQuote, initialCount, passName } from "./TeamQuote";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  useUpdateBooking,
  useCreateAttendee,
  useUpdateAttendee,
  customFetch,
} from "@workspace/api-client-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useQueryClient } from "@tanstack/react-query";
import SaveAndReturnButton from "@/components/checkout/SaveAndReturnButton";
import type { BookingWithAttendees } from "@/types/booking";

const formSchema = z.object({
  attendeeType: z.enum(["hr_professional", "consultant_vendor"]),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  jobTitle: z.string().min(1, "Job title is required"),
  company: z.string().min(1, "Company is required"),
  workEmail: z.string().email("Valid email is required"),
  phone: z.string().optional(),
  gdprConsent: z.boolean().refine((val) => val === true, {
    message: "You must agree to the terms and data processing",
  }),
});

type FormValues = z.infer<typeof formSchema>;

function bookingSaveErrorMessage(error: unknown) {
  const candidate = error as { data?: { error?: string }; message?: string } | null;
  const apiMessage = candidate?.data?.error || candidate?.message;

  if (apiMessage?.toLowerCase().includes("session token")) {
    return "We could not verify this booking session. Please refresh the page and try again.";
  }

  return apiMessage || "Something went wrong saving your details. Please try again.";
}

export default function Step1Lead({
  sessionToken,
  booking,
  onAdvance,
  submitError,
  onSubmitError,
}: {
  sessionToken: string;
  booking: BookingWithAttendees | undefined;
  onAdvance: (
    step: number | null,
    formData?: { attendeeType: string; sessionToken: string; quantity: number },
  ) => void;
  submitError: string | null;
  onSubmitError: (error: string | null) => void;
}) {
  const leadAttendee = booking?.attendees?.find((a) => a.isLead);

  const passParam =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("pass") : null;
  const urlPreselect =
    passParam === "business"
      ? "consultant_vendor"
      : passParam === "hr" || passParam === "single"
        ? "hr_professional"
        : null;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      attendeeType: booking?.attendeeType || urlPreselect || "hr_professional",
      firstName: leadAttendee?.firstName || "",
      lastName: leadAttendee?.lastName || "",
      jobTitle: leadAttendee?.jobTitle || "",
      company: leadAttendee?.company || "",
      workEmail: leadAttendee?.workEmail || "",
      phone: leadAttendee?.phone || "",
      gdprConsent: leadAttendee?.gdprConsent || false,
    },
  });

  const category = form.watch("attendeeType");
  const kind = category === "consultant_vendor" ? "business" : "single";
  const [choosing, setChoosing] = useState(!booking?.attendeeType && !urlPreselect);
  const [attending, setAttending] = useState(true);
  // Keep local entries separate if the buyer changes who is going.
  // The booking API still sends the confirmation to the lead attendee only.
  const otherLead = useRef<FormValues | null>(null);
  function switchLead(yes: boolean) {
    const current = form.getValues();
    const next = otherLead.current;
    otherLead.current = current;
    setAttending(yes);
    form.reset({
      firstName: "",
      lastName: "",
      jobTitle: "",
      workEmail: "",
      phone: "",
      company: current.company,
      ...next,
      attendeeType: current.attendeeType,
      gdprConsent: false,
    });
  }
  const [quantity, setQuantity] = useState(
    () =>
      booking?.quantity ||
      initialCount(kind, new URLSearchParams(window.location.search).get("quantity")),
  );
  const [unavailable, setUnavailable] = useState(false);
  const hasCode = !!booking?.promoCode || new URLSearchParams(window.location.search).has("promo");
  const queryClient = useQueryClient();
  const updateBooking = useUpdateBooking();
  const createAttendee = useCreateAttendee();
  const updateAttendee = useUpdateAttendee();

  const saveLeadDetails = async (data: FormValues, currentStep: 1 | 2) => {
    if (!booking) {
      await customFetch("/api/bookings/start", {
        method: "POST",
        body: JSON.stringify({
          sessionToken,
          attendeeType: data.attendeeType,
          passType: kind,
          quantity,
          firstName: data.firstName,
          lastName: data.lastName,
          jobTitle: data.jobTitle,
          company: data.company,
          workEmail: data.workEmail,
          phone: data.phone || null,
          gdprConsent: data.gdprConsent,
          currentStep,
        }),
      });
    } else {
      await updateBooking.mutateAsync({
        id: booking.id,
        data: { attendeeType: data.attendeeType, passType: kind, quantity, currentStep },
      });

      if (!leadAttendee) {
        await createAttendee.mutateAsync({
          bookingId: booking.id,
          data: {
            isLead: true,
            firstName: data.firstName,
            lastName: data.lastName,
            jobTitle: data.jobTitle,
            company: data.company,
            workEmail: data.workEmail,
            phone: data.phone || null,
            gdprConsent: data.gdprConsent,
            seatIndex: 0,
          },
        });
      } else {
        await updateAttendee.mutateAsync({
          bookingId: booking.id,
          attendeeId: leadAttendee.id,
          data: {
            firstName: data.firstName,
            lastName: data.lastName,
            jobTitle: data.jobTitle,
            company: data.company,
            workEmail: data.workEmail,
            phone: data.phone || null,
            gdprConsent: data.gdprConsent,
          },
        });
      }
    }

    await queryClient.invalidateQueries({ queryKey: ["booking", sessionToken] });
  };

  const onSubmit = async (data: FormValues) => {
    if (unavailable) return;
    onSubmitError(null);

    try {
      await saveLeadDetails(data, 2);
      onAdvance(2, { attendeeType: data.attendeeType, sessionToken, quantity });
    } catch (error) {
      onAdvance(null);
      onSubmitError(bookingSaveErrorMessage(error));
    }
  };

  const handleSaveAndReturn = async () => {
    if (unavailable) throw new Error("Please choose an available quantity before saving.");
    await form.handleSubmit(
      async (data) => {
        onSubmitError(null);
        try {
          await saveLeadDetails(data, 1);
        } catch (error) {
          throw new Error(bookingSaveErrorMessage(error), { cause: error });
        }
      },
      async () => {
        throw new Error("Please complete the required fields before saving.");
      },
    )();
  };

  return (
    <div className="mx-auto w-full max-w-6xl">
      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="grid items-start gap-5 lg:grid-cols-[0.92fr_1.08fr] lg:gap-9"
        >
          <section className="min-w-0 space-y-4 lg:pt-2">
            <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">Book your passes</h1>
            {choosing ? (
              <FormField
                control={form.control}
                name="attendeeType"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between gap-2">
                      <FormLabel className="font-semibold">Which pass is right for you?</FormLabel>
                      <button
                        type="button"
                        className="min-h-11 text-sm text-primary underline"
                        onClick={() => setChoosing(false)}
                      >
                        Done
                      </button>
                    </div>
                    <FormControl>
                      <RadioGroup
                        disabled={form.formState.isSubmitting}
                        value={field.value}
                        className="grid gap-2"
                        onValueChange={(value) => {
                          field.onChange(value);
                          if (value === "consultant_vendor" && quantity > 10) setQuantity(1);
                          setChoosing(false);
                        }}
                      >
                        {(["hr_professional", "consultant_vendor"] as const).map((value) => (
                          <label
                            key={value}
                            className={
                              field.value === value ? "swp-category selected" : "swp-category"
                            }
                          >
                            <RadioGroupItem value={value} />
                            <span>
                              <strong className="block">
                                {value === "hr_professional" ? "Workforce Pass" : "Business Pass"}
                              </strong>
                              {value === "hr_professional"
                                ? "For people working in-house on their organisation’s workforce."
                                : "For consultants, vendors, recruiters and service providers."}
                            </span>
                          </label>
                        ))}
                      </RadioGroup>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <div>
                  <p className="font-bold text-primary">{passName(kind)} Pass</p>
                  <p className="text-sm text-muted-foreground">
                    {kind === "single"
                      ? "In-house teams only"
                      : "Consultants, vendors and service providers"}
                  </p>
                </div>
                <button
                  type="button"
                  className="min-h-11 text-primary underline"
                  onClick={() => setChoosing(true)}
                >
                  Change pass
                </button>
              </div>
            )}
            <EarlyQuote
              kind={kind}
              quantity={quantity}
              onChange={setQuantity}
              hasCode={hasCode}
              disabled={form.formState.isSubmitting}
              onUnavailable={setUnavailable}
            />
          </section>
          <div className="min-w-0 space-y-4">
            <section className="swp-card space-y-4 rounded-2xl p-4 sm:p-6">
              <h2 className="text-2xl font-bold">Lead attendee</h2>
              <div
                role="radiogroup"
                aria-label="Are you attending?"
                className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
              >
                <span className="font-semibold">Are you attending?</span>
                {([true, false] as const).map((yes) => (
                  <label className="flex min-h-11 items-center gap-2" key={String(yes)}>
                    <input
                      type="radio"
                      disabled={form.formState.isSubmitting}
                      className="size-4 accent-primary"
                      checked={attending === yes}
                      name="attending"
                      onChange={() => switchLead(yes)}
                    />
                    {yes ? "Yes" : "Booking for a colleague"}
                  </label>
                ))}
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {attending
                  ? "Enter your details. We’ll send you the confirmation and the link to manage the booking."
                  : "Enter your colleague’s details below. They’ll receive the confirmation and manage the booking. You can enter a different billing contact at payment."}
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="firstName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First Name *</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete={attending ? "given-name" : "off"}
                          placeholder="Jane"
                          {...field}
                          className="h-12 bg-white"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="lastName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Last Name *</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete={attending ? "family-name" : "off"}
                          placeholder="Doe"
                          {...field}
                          className="h-12 bg-white"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="workEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Work Email *</FormLabel>
                      <FormControl>
                        <Input
                          type="email"
                          autoComplete={attending ? "email" : "off"}
                          placeholder="jane@company.com"
                          {...field}
                          className="h-12 bg-white"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Contact number (optional)</FormLabel>
                      <FormControl>
                        <Input
                          type="tel"
                          autoComplete={attending ? "tel" : "off"}
                          placeholder="+44 7700 900077"
                          {...field}
                          className="h-12 bg-white"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="jobTitle"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Job Title *</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete={attending ? "organization-title" : "off"}
                          placeholder="VP of People"
                          {...field}
                          className="h-12 bg-white"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="company"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Company *</FormLabel>
                      <FormControl>
                        <Input
                          autoComplete={attending ? "organization" : "off"}
                          placeholder="Acme Corp"
                          {...field}
                          className="h-12 bg-white"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="pt-4 mt-6 border-t border-border">
                <FormField
                  control={form.control}
                  name="gdprConsent"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          className="mt-1"
                        />
                      </FormControl>
                      <div className="space-y-2 leading-normal">
                        <FormLabel className="font-normal text-base cursor-pointer">
                          {attending
                            ? "I understand how my data will be processed in accordance with"
                            : "I have permission to register this attendee and have shared the information about data processing in"}{" "}
                          <a
                            href="https://peoplestrategyhub.com/your-data-gdpr"
                            target="_blank"
                            rel="noreferrer"
                            className="underline text-primary hover:text-primary/80"
                          >
                            GDPR
                          </a>{" "}
                          and{" "}
                          <a
                            href="https://swpsummit.com/terms-and-conditions"
                            target="_blank"
                            rel="noreferrer"
                            className="underline text-primary hover:text-primary/80"
                          >
                            Conference T&Cs
                          </a>
                        </FormLabel>
                        <p className="text-sm text-muted-foreground">
                          Sponsor badge scanning is optional. A scan shares the attendee’s name, job
                          title, company and work email. Contact the SWP Summit team to opt out.
                        </p>
                        <FormMessage />
                      </div>
                    </FormItem>
                  )}
                />
              </div>
            </section>

            {submitError && (
              <div className="text-sm text-destructive border border-destructive/30 bg-destructive/5 rounded p-3">
                {submitError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
              <SaveAndReturnButton
                appearance="link"
                disabled={unavailable || form.formState.isSubmitting}
                onSave={handleSaveAndReturn}
                className="sm:items-start"
              />
              <Button
                type="submit"
                disabled={unavailable || form.formState.isSubmitting}
                size="lg"
                className="swp-primary-btn h-14 w-full min-w-0 shrink-0 px-6 text-lg sm:w-auto"
              >
                Continue to Passes
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </div>
  );
}
