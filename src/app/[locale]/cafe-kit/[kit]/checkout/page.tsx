import { redirect } from "@/i18n/navigation";
import { resolveLocale } from "@/i18n/server";

/**
 * Where Stripe Checkout returns for a Café Kit (createCheckout / createPrintPackCheckout with the kit's return URL):
 * paid → the kit's done page (which waits for the webhook if needed); cancelled → back to review, the kit unchanged.
 * Nothing is granted here: the webhook does that.
 */
export default async function KitCheckoutReturn({ params, searchParams }: PageProps<"/[locale]/cafe-kit/[kit]/checkout">) {
  const locale = await resolveLocale(params);
  const { kit } = await params;
  const query = await searchParams;
  const id = encodeURIComponent(kit);
  // HEY-218: a seasonal reprint returns to its page, which shows the outcome and the files.
  if (query.then === "seasonal")
    return redirect({ href: `/cafe-kit/${id}/seasonal?checkout=${query.checkout === "success" ? "success" : "cancelled"}`, locale });
  if (query.checkout === "success") return redirect({ href: `/cafe-kit/${id}/done?checkout=success`, locale });
  return redirect({ href: `/cafe-kit/${id}/review?checkout=cancelled`, locale });
}
