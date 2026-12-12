import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Minus, Plus } from "lucide-react";
import type { PricingBreakdown } from "@workspace/api-client-react";
import { calculateCheckoutPricing } from "@/lib/checkout-pricing";

type Pass = "single" | "business";
const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
export const money = (amount: number) => pounds.format(amount);
const pennies = (amount: number) => Math.round(amount * 100);
export const difference = (a: number, b: number) => (pennies(a) - pennies(b)) / 100;

export function perPerson(quote: PricingBreakdown) {
  const total = pennies(quote.subtotalAfterDiscounts);
  return (total % quote.quantity ? "≈ " : "") + money(total / 100 / quote.quantity);
}

export const passName = (kind: Pass) => (kind === "business" ? "Business" : "Workforce");
export function teamText(kind: Pass, q: PricingBreakdown) {
  const saving = difference(q.baseSubtotal, q.subtotalAfterDiscounts);
  return [
    "SWP Summit 2027 · Wednesday 3 March 2027",
    "1 Basinghall Avenue, London",
    "",
    q.quantity +
      " " +
      passName(kind) +
      " " +
      (q.quantity === 1 ? "pass" : "passes") +
      " at " +
      perPerson(q) +
      " each before VAT",
    ...(saving > 0 ? ["Saving before VAT: " + money(saving)] : []),
    "Subtotal: " + money(q.subtotalAfterDiscounts),
    "VAT: " + money(q.vatAmount),
    "Total including VAT: " + money(q.total),
    "",
    ...(q.quantity >= 3
      ? [
          "We could cover the Enterprise Decisions Forum, the Workforce Intelligence Forum and the Planning Lab, then compare notes over coffee.",
        ]
      : []),
    "Each named attendee gets a year of Content Hub Premium.",
    ...(q.quantity > 1 ? ["We can confirm additional names later."] : []),
    "Card and invoice payments are available.",
    ...(q.promoDiscountAmount > 0 ? ["Includes an eligible offer. Reapply it at checkout."] : []),
    "Prices and availability are confirmed at checkout.",
    "https://register.swpsummit.com/?pass=" +
      (kind === "business" ? "business" : "hr") +
      "&quantity=" +
      q.quantity,
  ].join("\n");
}

export function CopyQuote({ kind, quote }: { kind: Pass; quote: PricingBreakdown }) {
  const content = teamText(kind, quote);
  const [last, setLast] = useState<{ content: string; copied: boolean } | null>(null);
  const state = last?.content === content ? last.copied : undefined;
  return (
    <div className="text-center">
      <button
        type="button"
        className="inline-flex min-h-11 items-center justify-center gap-2 font-semibold text-sm text-primary underline underline-offset-4"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            setLast({ content, copied: true });
          } catch {
            setLast({ content, copied: false });
          }
        }}
      >
        <Copy aria-hidden className="size-4" />
        Copy team quote
      </button>
      <span className="block text-sm text-primary" role="status">
        {state === true ? "Quote copied" : state === false ? "Select and copy this quote." : ""}
      </span>
      {state === false && (
        <textarea
          aria-label="Team quote"
          readOnly
          value={content}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full rounded-md border p-3 text-base"
          rows={7}
        />
      )}
    </div>
  );
}

export function initialCount(kind: Pass, raw: string | null) {
  const count = Number(raw);
  return raw && /^[1-9]\d?$/.test(raw) && count <= (kind === "business" ? 10 : 20) ? count : 1;
}

function usePublicPrice(kind: Pass, count: number, enabled: boolean) {
  return useQuery({
    queryKey: ["public-pass-preview", kind, count],
    queryFn: ({ signal }) =>
      calculateCheckoutPricing({ passType: kind, quantity: count }, { signal }),
    staleTime: 60000,
    retry: false,
    enabled,
  });
}

export function EarlyQuote({
  kind,
  quantity,
  onChange,
  hasCode,
  disabled,
  onUnavailable,
}: {
  kind: Pass;
  quantity: number;
  onChange: (n: number) => void;
  hasCode: boolean;
  disabled: boolean;
  onUnavailable: (unavailable: boolean) => void;
}) {
  const inventoryQuery = useQuery({
    queryKey: ["public-pass-inventory"],
    queryFn: async ({ signal }) => {
      const response = await fetch("/api/passes/inventory", { signal });
      if (!response.ok) throw new Error("Unable to check availability");
      return (await response.json()) as Record<Pass, number | null>;
    },
    retry: false,
    staleTime: 30000,
  });
  const inventory = inventoryQuery.data?.[kind];
  const available =
    inventory === null ||
    (typeof inventory === "number" && Number.isInteger(inventory) && inventory >= 0)
      ? inventory
      : undefined;
  const limit = Math.min(kind === "business" ? 10 : 20, available ?? Infinity);
  useEffect(() => onUnavailable(quantity > limit), [onUnavailable, quantity, limit]);
  const recommended = kind === "business" ? 2 : 3;
  const single = usePublicPrice(kind, 1, limit >= 1);
  const team = usePublicPrice(
    kind,
    recommended,
    (available !== undefined || quantity === recommended) && limit >= recommended,
  );
  const larger = usePublicPrice(kind, 5, (available !== undefined || quantity === 5) && limit >= 5);
  const options = [
    { n: 1, quote: single },
    { n: recommended, quote: team },
    { n: 5, quote: larger },
  ];
  const selected = options.find((o) => o.n === quantity);
  const other = usePublicPrice(kind, quantity, !selected && quantity <= limit);
  const current = selected?.quote ?? other;
  const price = current.data;
  const nextTeam = options.find(({ n }) => n === quantity + 1)?.quote.data;
  const additional =
    !hasCode &&
    available !== undefined &&
    price &&
    nextTeam &&
    nextTeam.quantity <= limit &&
    nextTeam.groupDiscountPercent > price.groupDiscountPercent
      ? difference(nextTeam.subtotalAfterDiscounts, price.subtotalAfterDiscounts)
      : 0;
  return (
    <section aria-label="Pass prices" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">How many people?</h2>
        <div className="inline-flex items-center rounded-lg border border-input">
          <button
            type="button"
            aria-label="Remove one pass"
            className="grid size-11 place-items-center text-primary disabled:opacity-40"
            disabled={quantity <= 1 || disabled}
            onClick={() => onChange(quantity - 1)}
          >
            <Minus className="size-4" aria-hidden />
          </button>
          <output aria-label="Passes selected" className="min-w-9 text-center text-lg font-bold">
            {quantity}
          </output>
          <button
            type="button"
            aria-label="Add one pass"
            className="grid size-11 place-items-center text-primary disabled:opacity-40"
            disabled={quantity >= limit || disabled}
            onClick={() => onChange(quantity + 1)}
          >
            <Plus className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div role="group" aria-label="Quick quantities" className="swp-presets">
        {options.map(({ n, quote }) => {
          if (n > limit || (n > 1 && available === undefined)) return null;
          const rec = n === recommended;
          const label = rec ? "Recommended for teams" : n === 5 ? "For larger teams" : null;
          return (
            <button
              key={n}
              type="button"
              aria-pressed={quantity === n}
              onClick={() => onChange(n)}
              disabled={disabled}
              className="swp-preset"
              data-featured={rec}
            >
              <span className="flex flex-wrap items-center justify-between gap-1 text-sm font-bold">
                {n} {n === 1 ? "pass" : "passes"}
                {quantity === n && <Check aria-hidden className="size-4" />}
              </span>
              {label && <span className="swp-preset-label">{label}</span>}
              {quote.data && (
                <>
                  <span className="block font-extrabold tracking-tight text-lg">
                    {perPerson(quote.data)}
                  </span>
                  <span className="block text-xs">each + VAT</span>
                  {quote.data.groupDiscountAmount > 0 && (
                    <span className="swp-preset-saving mt-1 block text-xs font-semibold">
                      Save {money(quote.data.groupDiscountAmount)} in total
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>
      <div aria-live="polite" aria-atomic="true" className="text-sm">
        {quantity > limit ? (
          <span role="alert">
            {limit === 0
              ? "This pass is sold out."
              : limit === 1
                ? "Only 1 place available. Please adjust the quantity."
                : "Only " + limit + " places available. Please adjust the quantity."}
          </span>
        ) : price ? (
          <>
            <strong className="text-lg">{money(price.subtotalAfterDiscounts)} + VAT</strong> ·{" "}
            {money(price.total)} incl. VAT for {quantity} {quantity === 1 ? "person" : "people"}
          </>
        ) : current.isError ? (
          <button
            className="text-primary underline"
            type="button"
            onClick={() => void current.refetch()}
          >
            Check price again
          </button>
        ) : (
          "Checking prices…"
        )}
      </div>
      {additional > 0 && (
        <button
          type="button"
          className="min-h-11 text-left text-sm font-bold text-primary underline underline-offset-4"
          onClick={() => onChange(quantity + 1)}
          disabled={disabled}
        >
          {quantity === 2 ? "Add a third person" : "Add one more person"} for {money(additional)}{" "}
          extra + VAT
        </button>
      )}
      {available === undefined && !inventoryQuery.isPending && (
        <p className="text-sm text-muted-foreground">
          Availability still needs checking.{" "}
          <button
            type="button"
            className="text-primary underline"
            onClick={() => void inventoryQuery.refetch()}
          >
            Check again
          </button>
        </p>
      )}
      {hasCode && quantity <= limit && (
        <p className="text-sm font-semibold text-primary">
          Prices before your code. We’ll check it on the next step.
        </p>
      )}
      {kind === "single" && available !== undefined && limit >= 3 && (
        <p className="text-sm text-muted-foreground">
          <strong className="text-foreground">Three people, three streams.</strong> Cover both
          forums and the Planning Lab, then compare notes over coffee.
        </p>
      )}
      {limit > 0 && (
        <p className="text-sm text-muted-foreground">
          {limit > 1 && "Add colleagues’ names later. "}Pay by card or invoice.
        </p>
      )}
      {price && available !== undefined && quantity > 1 && quantity <= limit && !hasCode && (
        <CopyQuote kind={kind} quote={price} />
      )}
    </section>
  );
}
