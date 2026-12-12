import { ReactNode } from "react";
import logoUrl from "@assets/swp-summit-logo.png";
import pshLogoUrl from "@assets/people-strategy-hub.png";
import CheckoutProgress from "@/components/checkout/CheckoutProgress";

interface CheckoutLayoutProps {
  children: ReactNode;
  currentStep?: number;
}

export default function CheckoutLayout({ children, currentStep = 1 }: CheckoutLayoutProps) {
  return (
    <div className="checkout-shell min-h-[100dvh] flex flex-col bg-white selection:bg-primary/20 selection:text-primary">
      <header className="w-full border-b border-border bg-white">
        <div className="mx-auto flex max-w-[1408px] items-center justify-between gap-2 px-4 py-3 md:px-8">
          <div className="flex min-w-0 items-center gap-3 md:gap-6">
            <img
              src={logoUrl}
              alt="SWP Summit"
              className="h-12 w-12 shrink-0 object-contain md:h-14 md:w-14"
            />
            <div>
              <p className="text-lg font-bold tracking-tight md:text-2xl">SWP Summit 2027</p>
              <p className="mt-1 text-xs text-muted-foreground md:text-sm">
                Wednesday, 3 March 2027
                <span className="block sm:inline">
                  <span className="hidden sm:inline"> · </span>1 Basinghall Avenue, London
                </span>
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-sm text-muted-foreground md:block">An event by</span>
            <img
              src={pshLogoUrl}
              alt="People Strategy Hub"
              className="h-12 w-12 object-contain md:h-14 md:w-14"
            />
          </div>
        </div>
        <CheckoutProgress currentStep={currentStep} />
      </header>

      <main className="relative mx-auto flex w-full max-w-[1408px] flex-1 flex-col px-4 py-5 md:px-8 md:py-6">
        {children}
      </main>

      <footer className="relative w-full border-t border-border mt-auto py-8">
        <div className="max-w-6xl mx-auto px-6 text-center text-sm text-muted-foreground font-medium">
          SWP Summit 2027 - Wednesday, 3 March 2027 - 1 Basinghall Avenue, London
        </div>
      </footer>
    </div>
  );
}
