import { bookingPlaces } from "./bookingPlaces";
import { useState, useEffect, useRef, useId } from "react";
import { z } from "zod";
import {
  useUpdateBooking,
  useCreateAttendee,
  useUpdateAttendee,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import SaveAndReturnButton from "@/components/checkout/SaveAndReturnButton";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Checkbox } from "@/components/ui/checkbox";
import { User, Clock, AlertTriangle } from "lucide-react";
import type { BookingWithAttendees } from "@/types/booking";

const attendeeSchema = z.object({
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  jobTitle: z.string().min(1, "Job title is required"),
  company: z.string().min(1, "Company is required"),
  workEmail: z.string().email("Valid email is required"),
  phone: z.string().optional(),
  gdprConsent: z.boolean().refine((val) => val === true, {
    message: "You must agree to the terms",
  }),
});

interface AttendeeFormData {
  firstName: string;
  lastName: string;
  jobTitle: string;
  company: string;
  workEmail: string;
  phone: string;
  dietaryAccessibility: string;
  gdprConsent: boolean;
  id?: number;
}

interface Step3AttendeesProps {
  booking: BookingWithAttendees;
  onAdvance?: (step: number) => void;
}

const validationFieldOrder: (keyof AttendeeFormData)[] = [
  "firstName",
  "lastName",
  "workEmail",
  "jobTitle",
  "company",
  "gdprConsent",
];

export default function Step3Attendees({ booking, onAdvance }: Step3AttendeesProps) {
  const updateBooking = useUpdateBooking();
  const createAttendee = useCreateAttendee();
  const updateAttendee = useUpdateAttendee();
  const queryClient = useQueryClient();
  const formId = useId();
  const fieldId = (index: number, field: keyof AttendeeFormData) =>
    `${formId}-attendee-${index}-${field}`;
  const [invalidFieldToFocus, setInvalidFieldToFocus] = useState<string | null>(null);

  const totalSeats = booking.quantity;
  const leadAttendee = booking.attendees?.find((a) => a.isLead);
  // A partially filled team can have gaps. Never shift a saved colleague into a different seat.
  const places = bookingPlaces(booking);
  const existingAt = (index: number) => places[index];

  const leadDefaults: AttendeeFormData = {
    firstName: leadAttendee?.firstName || "",
    lastName: leadAttendee?.lastName || "",
    jobTitle: leadAttendee?.jobTitle || "",
    company: leadAttendee?.company || "",
    workEmail: leadAttendee?.workEmail || "",
    phone: leadAttendee?.phone || "",
    dietaryAccessibility: leadAttendee?.dietaryAccessibility || "",
    gdprConsent: leadAttendee?.gdprConsent || false,
    id: leadAttendee?.id,
  };

  const [openItem, setOpenItem] = useState<string>(() =>
    attendeeSchema.safeParse(leadDefaults).success ? "" : "attendee-0",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formsData, setFormsData] = useState<AttendeeFormData[]>(() => {
    const forms: AttendeeFormData[] = [];
    for (let i = 0; i < totalSeats; i++) {
      if (i === 0) {
        forms.push({ ...leadDefaults });
      } else {
        const existing = existingAt(i);
        forms.push({
          firstName: existing?.isTbc ? "" : existing?.firstName || "",
          lastName: existing?.isTbc ? "" : existing?.lastName || "",
          jobTitle: existing?.isTbc ? "" : existing?.jobTitle || "",
          company: existing?.isTbc
            ? leadAttendee?.company || ""
            : existing?.company || leadAttendee?.company || "",
          workEmail: existing?.isTbc ? "" : existing?.workEmail || "",
          phone: existing?.isTbc ? "" : existing?.phone || "",
          dietaryAccessibility: existing?.isTbc ? "" : existing?.dietaryAccessibility || "",
          gdprConsent: existing?.isTbc ? false : existing?.gdprConsent || false,
          id: existing?.id,
        });
      }
    }
    return forms;
  });

  const [forMeFlags, setForMeFlags] = useState<boolean[]>(() =>
    Array.from({ length: totalSeats }, (_, i) => i === 0),
  );

  const [tbcFlags, setTbcFlags] = useState<boolean[]>(() =>
    Array.from({ length: totalSeats }, (_, i) => {
      if (i === 0) return false;
      const existing = existingAt(i);
      return existing?.isTbc ?? false;
    }),
  );

  const [touched, setTouched] = useState<Set<number>>(() => new Set());
  const [deferred, setDeferred] = useState<number[]>([]);
  const hasData = (form: AttendeeFormData, index: number) =>
    touched.has(index) ||
    !!form.id ||
    !!form.gdprConsent ||
    !!(
      form.firstName ||
      form.lastName ||
      form.jobTitle ||
      form.workEmail ||
      form.phone ||
      form.dietaryAccessibility ||
      (form.company && form.company !== leadDefaults.company)
    );
  const emptyPlaces = formsData.flatMap((form, index) =>
    index > 0 && !tbcFlags[index] && !hasData(form, index) ? [index] : [],
  );
  const [errors, setErrors] = useState<(Partial<Record<keyof AttendeeFormData, string>> | null)[]>(
    Array(totalSeats).fill(null),
  );

  useEffect(() => {
    if (!invalidFieldToFocus) return;
    // The accordion must mount the invalid attendee's fields before focus moves.
    const frame = requestAnimationFrame(() => {
      const field = document.getElementById(invalidFieldToFocus);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: "center" });
      setInvalidFieldToFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [invalidFieldToFocus]);

  const autosaveIdsRef = useRef<(number | undefined)[]>(formsData.map((f) => f.id));

  // Autosave status surfacing. The previous implementation swallowed every
  // network/server error silently — buyers could fill in 10 attendees and
  // click Continue without realising none of it had been persisted. We now
  // track an explicit status and surface failures via an inline banner +
  // disable the Continue button until the next autosave cycle succeeds.
  // Each user keystroke retriggers the effect, providing implicit retry.
  const [autosaveStatus, setAutosaveStatus] = useState<"idle" | "saving" | "error">("idle");
  const [autosaveAttempt, setAutosaveAttempt] = useState(0); // bump to force-retry
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Bounded exponential backoff for transient autosave failures: if a save
  // cycle fails we automatically re-trigger the effect at 2s, then 6s, then
  // 18s before giving up and waiting for the user (banner / manual retry /
  // next keystroke). This is reset whenever the user edits or a save
  // succeeds so the next failure window starts fresh.
  const autoRetryCountRef = useRef(0);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const AUTO_RETRY_DELAYS_MS = [2000, 6000, 18000];

  useEffect(() => {
    if (formsData.length === 0 || isSubmitting) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      // Decide whether anything is actually pending a save this cycle. If no
      // attendee row has the minimum fields needed for a save, stay idle so
      // the Continue button isn't gated for empty rows.
      // Bulk changes stay reversible until the buyer saves or continues.
      const anyEligible = formsData.some(
        (form, i) => !deferred.includes(i) && (tbcFlags[i] || (form.firstName && form.workEmail)),
      );
      if (!anyEligible) {
        setAutosaveStatus("idle");
        return;
      }

      setAutosaveStatus("saving");
      let hadError = false;

      for (let i = 0; i < formsData.length; i++) {
        if (cancelled) return;
        if (deferred.includes(i)) continue;
        const form = formsData[i];
        const isTbc = tbcFlags[i];

        if (!isTbc && (!form.firstName || !form.workEmail)) continue;

        if (i === 0) {
          if (leadAttendee?.id) {
            try {
              await updateAttendee.mutateAsync({
                bookingId: booking.id,
                attendeeId: leadAttendee.id,
                data: {
                  firstName: form.firstName,
                  lastName: form.lastName,
                  jobTitle: form.jobTitle,
                  company: form.company,
                  workEmail: form.workEmail,
                  phone: form.phone || null,
                  dietaryAccessibility: form.dietaryAccessibility || null,
                  gdprConsent: form.gdprConsent,
                },
              });
            } catch (e) {
              hadError = true;
              console.warn("autosave: lead attendee update failed", e);
            }
          }
        } else {
          const existingId = form.id ?? autosaveIdsRef.current[i];
          try {
            if (existingId) {
              await updateAttendee.mutateAsync({
                bookingId: booking.id,
                attendeeId: existingId,
                data: isTbc
                  ? { isTbc: true, company: leadDefaults.company }
                  : {
                      isTbc: false,
                      firstName: form.firstName,
                      lastName: form.lastName,
                      jobTitle: form.jobTitle,
                      company: form.company,
                      workEmail: form.workEmail,
                      phone: form.phone || null,
                      dietaryAccessibility: form.dietaryAccessibility || null,
                      gdprConsent: form.gdprConsent,
                    },
              });
            } else {
              const created = await createAttendee.mutateAsync({
                bookingId: booking.id,
                data: isTbc
                  ? {
                      isLead: false,
                      isTbc: true,
                      gdprConsent: false,
                      company: leadDefaults.company || "TBC",
                      seatIndex: i,
                    }
                  : {
                      isLead: false,
                      isTbc: false,
                      firstName: form.firstName,
                      lastName: form.lastName,
                      jobTitle: form.jobTitle,
                      company: form.company,
                      workEmail: form.workEmail,
                      phone: form.phone || null,
                      dietaryAccessibility: form.dietaryAccessibility || null,
                      gdprConsent: form.gdprConsent,
                      seatIndex: i,
                    },
              });
              autosaveIdsRef.current[i] = created.id;
            }
          } catch (e) {
            hadError = true;
            console.warn(`autosave: attendee ${i} save failed`, e);
          }
        }
      }

      if (cancelled) return;
      setAutosaveStatus(hadError ? "error" : "idle");
      if (hadError) {
        const nextAttempt = autoRetryCountRef.current;
        if (nextAttempt < AUTO_RETRY_DELAYS_MS.length) {
          const delay = AUTO_RETRY_DELAYS_MS[nextAttempt];
          autoRetryCountRef.current = nextAttempt + 1;
          if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
          autoRetryTimerRef.current = setTimeout(() => {
            setAutosaveAttempt((n) => n + 1);
          }, delay);
        }
      } else {
        autoRetryCountRef.current = 0;
        if (autoRetryTimerRef.current) {
          clearTimeout(autoRetryTimerRef.current);
          autoRetryTimerRef.current = null;
        }
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formsData, tbcFlags, autosaveAttempt, deferred, isSubmitting]);

  // Reset the backoff counter whenever the user edits — a fresh keystroke
  // implies a fresh attempt window and we shouldn't carry old retry counts.
  useEffect(() => {
    autoRetryCountRef.current = 0;
    if (autoRetryTimerRef.current) {
      clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
  }, [formsData, tbcFlags]);

  // Cleanup retry timer on unmount.
  useEffect(() => {
    return () => {
      if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
    };
  }, []);

  const handleForMeToggle = (index: number, checked: boolean) => {
    const newFlags = [...forMeFlags];
    newFlags[index] = checked;
    setForMeFlags(newFlags);

    const newForms = [...formsData];
    if (checked) {
      newForms[index] = {
        ...newForms[index],
        firstName: leadDefaults.firstName,
        lastName: leadDefaults.lastName,
        jobTitle: leadDefaults.jobTitle,
        company: leadDefaults.company,
        workEmail: leadDefaults.workEmail,
        phone: leadDefaults.phone,
        dietaryAccessibility: leadDefaults.dietaryAccessibility,
        gdprConsent: leadDefaults.gdprConsent,
      };
    } else {
      newForms[index] = {
        ...newForms[index],
        firstName: "",
        lastName: "",
        jobTitle: "",
        company: leadDefaults.company,
        workEmail: "",
        phone: "",
        dietaryAccessibility: "",
        gdprConsent: false,
      };
    }
    setFormsData(newForms);
  };

  const handleTbcToggle = (index: number, checked: boolean) => {
    if (
      checked &&
      hasData(formsData[index], index) &&
      !window.confirm(
        "Remove the details for attendee " + (index + 1) + " and add their name later?",
      )
    )
      return;
    setDeferred((previous) => previous.filter((i) => i !== index));
    const newTbc = [...tbcFlags];
    newTbc[index] = checked;
    setTbcFlags(newTbc);

    if (checked) {
      const newForms = [...formsData];
      newForms[index] = {
        ...newForms[index],
        firstName: "",
        lastName: "",
        jobTitle: "",
        company: leadDefaults.company,
        workEmail: "",
        phone: "",
        dietaryAccessibility: "",
        gdprConsent: false,
      };
      setFormsData(newForms);
      const newErrors = [...errors];
      newErrors[index] = null;
      setErrors(newErrors);
    }
  };

  const markEmptyPlaces = () => {
    if (!emptyPlaces.length) return;
    setDeferred((previous) => [...previous, ...emptyPlaces]);
    setTbcFlags((flags) => flags.map((flag, i) => flag || emptyPlaces.includes(i)));
    setErrors((previous) => previous.map((error, i) => (emptyPlaces.includes(i) ? null : error)));
    if (emptyPlaces.some((i) => openItem === "attendee-" + i)) setOpenItem("");
  };

  const undoDeferred = () => {
    setTbcFlags((flags) => flags.map((flag, i) => flag && !deferred.includes(i)));
    setOpenItem("attendee-" + deferred[0]);
    setDeferred([]);
  };

  const updateFormData = <K extends keyof AttendeeFormData>(
    index: number,
    field: K,
    value: AttendeeFormData[K],
  ) => {
    setTouched((previous) => new Set(previous).add(index));
    const newFormsData = [...formsData];
    newFormsData[index] = { ...newFormsData[index], [field]: value };
    if (
      (field === "firstName" || field === "lastName" || field === "workEmail") &&
      value !== formsData[index][field]
    ) {
      newFormsData[index].gdprConsent = false;
    }
    setFormsData(newFormsData);
    if (field !== "gdprConsent") {
      const newFlags = [...forMeFlags];
      newFlags[index] = false;
      setForMeFlags(newFlags);
    }
  };

  const saveAttendeesProgress = async () => {
    if (
      formsData.some(
        (data, i) =>
          i > 0 && !tbcFlags[i] && hasData(data, i) && !attendeeSchema.safeParse(data).success,
      )
    ) {
      throw new Error(
        "Finish the incomplete attendee details or mark that place TBC before saving.",
      );
    }
    setAutosaveStatus("saving");

    try {
      for (let i = 0; i < totalSeats; i++) {
        const data = formsData[i];
        const isTbc = tbcFlags[i];
        const existingId = data.id ?? autosaveIdsRef.current[i];
        const hasRequiredFields =
          !!data.firstName &&
          !!data.lastName &&
          !!data.jobTitle &&
          !!data.company &&
          !!data.workEmail;

        if (i === 0) {
          if (leadAttendee?.id) {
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
                dietaryAccessibility: data.dietaryAccessibility || null,
                gdprConsent: data.gdprConsent,
              },
            });
          } else if (hasRequiredFields) {
            const created = await createAttendee.mutateAsync({
              bookingId: booking.id,
              data: {
                isLead: true,
                firstName: data.firstName,
                lastName: data.lastName,
                jobTitle: data.jobTitle,
                company: data.company,
                workEmail: data.workEmail,
                phone: data.phone || null,
                dietaryAccessibility: data.dietaryAccessibility || null,
                gdprConsent: data.gdprConsent,
                seatIndex: 0,
              },
            });
            autosaveIdsRef.current[i] = created.id;
          }
          continue;
        }

        if (existingId) {
          await updateAttendee.mutateAsync({
            bookingId: booking.id,
            attendeeId: existingId,
            data: isTbc
              ? { isTbc: true, company: leadDefaults.company }
              : {
                  isTbc: false,
                  firstName: data.firstName,
                  lastName: data.lastName,
                  jobTitle: data.jobTitle,
                  company: data.company,
                  workEmail: data.workEmail,
                  phone: data.phone || null,
                  dietaryAccessibility: data.dietaryAccessibility || null,
                  gdprConsent: data.gdprConsent,
                },
          });
        } else if (isTbc || hasRequiredFields) {
          const created = await createAttendee.mutateAsync({
            bookingId: booking.id,
            data: isTbc
              ? {
                  isLead: false,
                  isTbc: true,
                  gdprConsent: false,
                  company: leadDefaults.company || "TBC",
                  seatIndex: i,
                }
              : {
                  isLead: false,
                  isTbc: false,
                  firstName: data.firstName,
                  lastName: data.lastName,
                  jobTitle: data.jobTitle,
                  company: data.company,
                  workEmail: data.workEmail,
                  phone: data.phone || null,
                  dietaryAccessibility: data.dietaryAccessibility || null,
                  gdprConsent: data.gdprConsent,
                  seatIndex: i,
                },
          });
          autosaveIdsRef.current[i] = created.id;
        }
      }

      await updateBooking.mutateAsync({
        id: booking.id,
        data: { currentStep: 3 },
      });
      queryClient.invalidateQueries({ queryKey: ["booking"] });
      setAutosaveStatus("idle");
    } catch (e) {
      console.error(e);
      setAutosaveStatus("error");
      throw e;
    }
  };

  const handleContinue = async () => {
    setSubmitError(null);
    let allValid = true;
    let firstInvalidField: { index: number; field: keyof AttendeeFormData } | null = null;
    const newErrors: (Partial<Record<keyof AttendeeFormData, string>> | null)[] =
      Array(totalSeats).fill(null);

    for (let i = 0; i < totalSeats; i++) {
      if (tbcFlags[i]) continue;
      const result = attendeeSchema.safeParse(formsData[i]);
      if (!result.success) {
        allValid = false;
        const fieldErrors: Partial<Record<keyof AttendeeFormData, string>> = {};
        for (const issue of result.error.issues) {
          const field = issue.path[0] as keyof AttendeeFormData;
          if (!fieldErrors[field]) fieldErrors[field] = issue.message;
        }
        newErrors[i] = fieldErrors;
        if (!firstInvalidField) {
          const field = validationFieldOrder.find((field) => fieldErrors[field]);
          if (field) firstInvalidField = { index: i, field };
        }
      }
    }

    setErrors(newErrors);
    if (!allValid) {
      if (firstInvalidField) {
        setOpenItem(`attendee-${firstInvalidField.index}`);
        setInvalidFieldToFocus(fieldId(firstInvalidField.index, firstInvalidField.field));
      }
      return;
    }

    setIsSubmitting(true);
    try {
      for (let i = 0; i < totalSeats; i++) {
        const data = formsData[i];
        const isTbc = tbcFlags[i];

        if (i === 0) {
          if (leadAttendee?.id) {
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
                dietaryAccessibility: data.dietaryAccessibility || null,
                gdprConsent: data.gdprConsent,
              },
            });
          }
        } else {
          const existingId = data.id ?? autosaveIdsRef.current[i];
          if (existingId) {
            await updateAttendee.mutateAsync({
              bookingId: booking.id,
              attendeeId: existingId,
              data: isTbc
                ? { isTbc: true, company: leadDefaults.company }
                : {
                    isTbc: false,
                    firstName: data.firstName,
                    lastName: data.lastName,
                    jobTitle: data.jobTitle,
                    company: data.company,
                    workEmail: data.workEmail,
                    phone: data.phone || null,
                    dietaryAccessibility: data.dietaryAccessibility || null,
                    gdprConsent: data.gdprConsent,
                  },
            });
          } else {
            const created = await createAttendee.mutateAsync({
              bookingId: booking.id,
              data: isTbc
                ? {
                    isLead: false,
                    isTbc: true,
                    gdprConsent: false,
                    company: leadDefaults.company || "TBC",
                    seatIndex: i,
                  }
                : {
                    isLead: false,
                    isTbc: false,
                    firstName: data.firstName,
                    lastName: data.lastName,
                    jobTitle: data.jobTitle,
                    company: data.company,
                    workEmail: data.workEmail,
                    phone: data.phone || null,
                    dietaryAccessibility: data.dietaryAccessibility || null,
                    gdprConsent: data.gdprConsent,
                    seatIndex: i,
                  },
            });
            autosaveIdsRef.current[i] = created.id;
          }
        }
      }

      await updateBooking.mutateAsync({
        id: booking.id,
        data: { currentStep: 4 },
      });
      await queryClient.invalidateQueries({ queryKey: ["booking"] });
      onAdvance?.(4);
    } catch (e) {
      console.error(e);
      setSubmitError("We could not save attendee details. Please try again before continuing.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const readySeatCount = formsData.reduce((count, form, index) => {
    if (tbcFlags[index]) return count + 1;
    return attendeeSchema.safeParse(form).success ? count + 1 : count;
  }, 0);

  const later = tbcFlags.filter(Boolean).length;
  const outstanding = totalSeats - readySeatCount;
  const nextMissing = (index: number) =>
    formsData.findIndex(
      (form, i) => i > index && !tbcFlags[i] && !attendeeSchema.safeParse(form).success,
    );
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">Attendee details</h1>
        <p className="mt-2 text-muted-foreground">
          {totalSeats === 1
            ? "Check your details or add dietary and access needs."
            : "You can add colleagues’ names after booking. Open a place to edit details or add dietary and access needs."}
        </p>
      </div>
      {totalSeats > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/15 bg-primary/5 p-4">
          <p role="status" className="font-semibold">
            {readySeatCount - later} named{later > 0 && " · " + later + " to add later"}
            {outstanding > 0 && " · " + outstanding + " incomplete"}
          </p>
          {emptyPlaces.length > 0 && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 bg-white text-primary"
              disabled={isSubmitting}
              onClick={markEmptyPlaces}
            >
              Add {emptyPlaces.length} {emptyPlaces.length === 1 ? "name" : "names"} later
            </Button>
          )}
          {deferred.length > 0 && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={undoDeferred}
              className="min-h-11 font-semibold text-primary underline"
            >
              Undo
            </button>
          )}
        </div>
      )}
      <Accordion type="single" value={openItem} onValueChange={setOpenItem} className="space-y-3">
        {formsData.map((data, index) => {
          const fieldErrors = errors[index];
          const fieldProps = (field: keyof AttendeeFormData, required = false) => ({
            id: fieldId(index, field),
            name: `attendees[${index}].${field}`,
            "aria-required": required || undefined,
            "aria-invalid": !!fieldErrors?.[field],
            "aria-describedby": fieldErrors?.[field] ? `${fieldId(index, field)}-error` : undefined,
          });
          const autocompleteSection = `section-attendee-${index}`;
          const isForMe = forMeFlags[index];
          const isTbc = tbcFlags[index];
          const label = isTbc
            ? "TBC — details to be confirmed"
            : data.firstName && data.lastName
              ? `${data.firstName} ${data.lastName}`
              : "Pending details";

          return (
            <AccordionItem
              key={index}
              value={`attendee-${index}`}
              className="swp-card overflow-hidden rounded-2xl px-5 md:px-6"
            >
              <AccordionTrigger className="hover:no-underline py-4">
                <div className="flex flex-col text-left">
                  <span className="font-bold text-xl">Attendee {index + 1}</span>
                  <span
                    className={`text-sm font-normal ${isTbc ? "text-amber-800 font-medium" : "text-muted-foreground"}`}
                  >
                    {label}
                    {index === 0 && data.workEmail && (
                      <span className="block break-all">
                        {data.workEmail} · Confirmation contact
                      </span>
                    )}
                  </span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pb-6">
                <div className="mb-5 pt-4 border-t border-border flex flex-wrap gap-2">
                  {index === 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleForMeToggle(index, !isForMe)}
                        aria-pressed={isForMe}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-sm font-medium transition-all ${
                          isForMe
                            ? "bg-primary text-white border-primary"
                            : "bg-white text-foreground border-border hover:border-primary/50"
                        }`}
                      >
                        <User className="w-4 h-4" />
                        Use lead attendee details
                      </button>
                      {isForMe && (
                        <p className="w-full mt-1 text-xs text-muted-foreground">
                          The lead attendee receives the booking confirmation. You can use a
                          different invoice address at payment.
                        </p>
                      )}
                    </>
                  )}

                  {index > 0 && (
                    <button
                      type="button"
                      onClick={() => handleTbcToggle(index, !isTbc)}
                      aria-pressed={isTbc}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-sm font-medium transition-all ${
                        isTbc
                          ? "bg-amber-50 text-amber-900 border-amber-600"
                          : "bg-white text-foreground border-border hover:border-amber-400"
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      Not confirmed yet (TBC)
                    </button>
                  )}
                </div>

                {isTbc ? (
                  <div className="bg-amber-50 border border-amber-200 rounded p-4 text-sm text-amber-800">
                    <p className="font-semibold mb-1">This pass is marked as TBC</p>
                    <p>You can confirm this attendee's details later.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <label
                          htmlFor={fieldId(index, "firstName")}
                          className="text-sm font-medium"
                        >
                          First Name *
                        </label>
                        <Input
                          {...fieldProps("firstName", true)}
                          autoComplete={`${autocompleteSection} given-name`}
                          value={data.firstName}
                          onChange={(e) => updateFormData(index, "firstName", e.target.value)}
                          className={`h-12 bg-white ${fieldErrors?.firstName ? "border-destructive" : ""}`}
                        />
                        {fieldErrors?.firstName && (
                          <p
                            id={`${fieldId(index, "firstName")}-error`}
                            className="text-xs text-destructive"
                          >
                            {fieldErrors.firstName}
                          </p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <label htmlFor={fieldId(index, "lastName")} className="text-sm font-medium">
                          Last Name *
                        </label>
                        <Input
                          {...fieldProps("lastName", true)}
                          autoComplete={`${autocompleteSection} family-name`}
                          value={data.lastName}
                          onChange={(e) => updateFormData(index, "lastName", e.target.value)}
                          className={`h-12 bg-white ${fieldErrors?.lastName ? "border-destructive" : ""}`}
                        />
                        {fieldErrors?.lastName && (
                          <p
                            id={`${fieldId(index, "lastName")}-error`}
                            className="text-xs text-destructive"
                          >
                            {fieldErrors.lastName}
                          </p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <label
                          htmlFor={fieldId(index, "workEmail")}
                          className="text-sm font-medium"
                        >
                          Work Email *
                        </label>
                        <Input
                          {...fieldProps("workEmail", true)}
                          type="email"
                          autoComplete={`${autocompleteSection} email`}
                          value={data.workEmail}
                          onChange={(e) => updateFormData(index, "workEmail", e.target.value)}
                          className={`h-12 bg-white ${fieldErrors?.workEmail ? "border-destructive" : ""}`}
                        />
                        {fieldErrors?.workEmail && (
                          <p
                            id={`${fieldId(index, "workEmail")}-error`}
                            className="text-xs text-destructive"
                          >
                            {fieldErrors.workEmail}
                          </p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <label htmlFor={fieldId(index, "phone")} className="text-sm font-medium">
                          Phone (optional)
                        </label>
                        <Input
                          {...fieldProps("phone")}
                          type="tel"
                          autoComplete={`${autocompleteSection} tel`}
                          value={data.phone}
                          onChange={(e) => updateFormData(index, "phone", e.target.value)}
                          className="h-12 bg-white"
                        />
                      </div>
                      <div className="space-y-2">
                        <label htmlFor={fieldId(index, "jobTitle")} className="text-sm font-medium">
                          Job Title *
                        </label>
                        <Input
                          {...fieldProps("jobTitle", true)}
                          autoComplete={`${autocompleteSection} organization-title`}
                          value={data.jobTitle}
                          onChange={(e) => updateFormData(index, "jobTitle", e.target.value)}
                          className={`h-12 bg-white ${fieldErrors?.jobTitle ? "border-destructive" : ""}`}
                        />
                        {fieldErrors?.jobTitle && (
                          <p
                            id={`${fieldId(index, "jobTitle")}-error`}
                            className="text-xs text-destructive"
                          >
                            {fieldErrors.jobTitle}
                          </p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <label htmlFor={fieldId(index, "company")} className="text-sm font-medium">
                          Company *
                        </label>
                        <Input
                          {...fieldProps("company", true)}
                          autoComplete={`${autocompleteSection} organization`}
                          value={data.company}
                          onChange={(e) => updateFormData(index, "company", e.target.value)}
                          className={`h-12 bg-white ${fieldErrors?.company ? "border-destructive" : ""}`}
                        />
                        {fieldErrors?.company && (
                          <p
                            id={`${fieldId(index, "company")}-error`}
                            className="text-xs text-destructive"
                          >
                            {fieldErrors.company}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-6 space-y-2">
                      <label
                        htmlFor={fieldId(index, "dietaryAccessibility")}
                        className="text-sm font-medium"
                      >
                        Dietary requirements or accessibility needs (optional)
                      </label>
                      <textarea
                        {...fieldProps("dietaryAccessibility")}
                        value={data.dietaryAccessibility}
                        onChange={(e) =>
                          updateFormData(index, "dietaryAccessibility", e.target.value)
                        }
                        placeholder="e.g. vegetarian, gluten free, wheelchair access, hearing loop..."
                        rows={3}
                        className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
                      />
                    </div>

                    <div className="pt-6 mt-6 border-t border-border">
                      <div className="flex items-start space-x-3">
                        <Checkbox
                          {...fieldProps("gdprConsent", true)}
                          checked={data.gdprConsent}
                          onCheckedChange={(val) => updateFormData(index, "gdprConsent", !!val)}
                          className="mt-1"
                        />
                        <div className="space-y-2 leading-normal">
                          <label
                            htmlFor={fieldId(index, "gdprConsent")}
                            className="font-normal text-base cursor-pointer"
                          >
                            I understand how my data will be processed in accordance with{" "}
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
                          </label>
                          <p className="text-sm text-muted-foreground">
                            At the event, sponsors may scan this attendee's badge to save their
                            name, job title, company and work email as a lead. Scanning is optional.
                            Contact the SWP Summit team if they want their badge excluded from
                            sponsor scanning.
                          </p>
                          {fieldErrors?.gdprConsent && (
                            <p
                              id={`${fieldId(index, "gdprConsent")}-error`}
                              className="text-xs text-destructive"
                            >
                              {fieldErrors.gdprConsent}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {nextMissing(index) !== -1 && (
                  <div className="flex justify-end mt-6">
                    <Button
                      type="button"
                      onClick={() => setOpenItem("attendee-" + nextMissing(index))}
                    >
                      Next Attendee
                    </Button>
                  </div>
                )}
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>

      {autosaveStatus === "error" && (
        <div
          role="alert"
          className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded p-4 text-sm text-amber-800"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">We couldn't save your last change</p>
            <p>
              Please check your connection. We'll retry automatically as you keep typing, or you can{" "}
              <button
                type="button"
                onClick={() => setAutosaveAttempt((n) => n + 1)}
                className="underline font-semibold hover:text-amber-900"
              >
                retry now
              </button>
              .
            </p>
          </div>
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="text-sm text-destructive border border-destructive/30 bg-destructive/5 rounded-md p-3"
        >
          {submitError}
        </div>
      )}

      <div className="flex flex-col gap-1 border-t border-border pt-4">
        <Button
          size="lg"
          className="swp-primary-btn h-14 w-full min-w-0 px-6 text-base"
          onClick={handleContinue}
          disabled={isSubmitting || autosaveStatus === "saving" || autosaveStatus === "error"}
        >
          {isSubmitting
            ? "Saving..."
            : autosaveStatus === "saving"
              ? "Saving changes..."
              : autosaveStatus === "error"
                ? "Save failed - retrying"
                : "Continue to Payment"}
        </Button>
        <div className="flex flex-wrap items-center justify-center sm:justify-between">
          <Button
            variant="link"
            size="lg"
            className="min-h-11 px-3 text-sm underline"
            onClick={async () => {
              await updateBooking.mutateAsync({ id: booking.id, data: { currentStep: 2 } });
              queryClient.invalidateQueries({ queryKey: ["booking"] });
            }}
            disabled={isSubmitting || updateBooking.isPending}
          >
            Back
          </Button>
          <SaveAndReturnButton
            onSave={saveAttendeesProgress}
            disabled={isSubmitting || autosaveStatus === "saving"}
            appearance="link"
            className="sm:max-w-xs"
          />
        </div>
      </div>
    </div>
  );
}
