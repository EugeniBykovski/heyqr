import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/shared/lib/utils";

const link = "font-semibold text-accent-text underline underline-offset-2";

/**
 * The current Terms of Service and Privacy & Cookies Policy, linked next to every button that leads to payment, so the
 * terms can be read, saved and printed before paying. Both open in a new tab (in the page's language), so the checkout
 * in progress stays where it is.
 */
export function CheckoutTerms({ className }: { className?: string }) {
  const t = useTranslations("checkoutTerms");
  return (
    <p className={cn("text-caption text-muted-foreground", className)}>
      {t.rich("note", {
        terms: (chunks) => (
          <Link href="/terms" target="_blank" rel="noopener" className={link}>
            {chunks}
          </Link>
        ),
        privacy: (chunks) => (
          <Link href="/privacy" target="_blank" rel="noopener" className={link}>
            {chunks}
          </Link>
        ),
      })}
    </p>
  );
}
