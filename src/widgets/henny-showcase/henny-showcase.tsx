import { ArrowRightIcon } from "lucide-react";
import { getImageProps } from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import henny from "./henny-feed-4x5.png";

/*
 * Brand campaign "A · Feed 4:5" (Henny) on the signed-out homepage, right after the quick generator. It spans the page
 * container like the sections around it: the whole 4:5 poster fills the larger (55 %) column, and the line beside it is
 * an incoming message from Henny (ink bubble, its tail pointing at the poster: the start edge from 768 px, the top edge
 * when stacked) with the CTA centred under it. The line doesn't repeat the poster's words. No client JavaScript:
 * getImageProps gives the optimized, responsive <img> (srcset from the image optimizer, lazy-loaded below the fold)
 * without next/image's client component. The poster's code decodes to HENNY_QR_VALUE (henny.ts), which the test checks.
 */
export async function HennyShowcase() {
  const t = await getTranslations("home.henny");
  const { props: image } = getImageProps({
    src: henny,
    alt: t("alt"),
    // Full container width below 768 px (gutters 16 / 24 px); about 55 % of the 1240 px page from there.
    sizes: "(min-width: 1280px) 650px, (min-width: 768px) 54vw, calc(100vw - 2rem)",
    loading: "lazy",
  });
  return (
    <section
      aria-labelledby="home-henny"
      className="grid reveal grid-cols-[minmax(0,1fr)] items-center gap-8 py-12 md:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] md:gap-10 lg:gap-14 lg:py-18"
    >
      <div className="w-full overflow-hidden rounded-2xl bg-subtle shadow-2 ring-1 ring-border ring-inset">
        {/* eslint-disable-next-line @next/next/no-img-element -- props come from next/image's getImageProps (optimized srcset). */}
        <img {...image} alt={image.alt} className="block aspect-[4/5] h-auto w-full" decoding="async" />
      </div>
      <div className="mx-auto flex w-full max-w-[28rem] flex-col items-center gap-6">
        <h2
          id="home-henny"
          className={cn(
            "relative w-full rounded-2xl bg-inverse px-6 py-5 text-start text-h1x text-pretty text-inverse-foreground shadow-2 sm:px-7 sm:py-6",
            // The tail: a small rounded square turned 45°, half outside the bubble, on the side facing the poster.
            "before:absolute before:start-10 before:-top-2 before:size-4 before:rotate-45 before:rounded-xs before:bg-inverse before:content-['']",
            "md:before:-start-2 md:before:top-auto md:before:bottom-8",
          )}
        >
          {t("title")}
        </h2>
        <Button asChild variant="primary" size="lg">
          <Link href="/create">
            {t("cta")}
            <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
