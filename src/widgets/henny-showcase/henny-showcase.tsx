import { ArrowRightIcon } from "lucide-react";
import { getImageProps } from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Button } from "@/shared/ui/button";
import henny from "./henny-feed-4x5.png";

/*
 * Brand campaign "A · Feed 4:5" (Henny) on the signed-out homepage, right after the quick generator. The poster is
 * shown whole at 4:5 on the paper ground it was made on; the one line beside it is set in the poster's ink speech
 * bubble (the brand's QR bubble: tight bottom-start corner) and doesn't repeat the poster's words. No client JavaScript: getImageProps gives
 * the optimized, responsive <img> (srcset from the image optimizer, lazy-loaded below the fold) without next/image's
 * client component. The poster's code decodes to HENNY_QR_VALUE (henny.ts), which the test checks.
 */
export async function HennyShowcase() {
  const t = await getTranslations("home.henny");
  const { props: image } = getImageProps({
    src: henny,
    alt: t("alt"),
    // One column below 768 px (page gutters 16 / 24 px), half of the 1240 px page from there.
    sizes: "(min-width: 1280px) 560px, (min-width: 768px) 46vw, calc(100vw - 2rem)",
    loading: "lazy",
  });
  return (
    <section
      aria-labelledby="home-henny"
      className="grid reveal grid-cols-[minmax(0,1fr)] items-center gap-6 py-12 sm:gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-10 lg:gap-16 lg:py-18"
    >
      <div className="mx-auto w-full max-w-[35rem] overflow-hidden rounded-2xl bg-subtle shadow-2 ring-1 ring-border ring-inset">
        {/* eslint-disable-next-line @next/next/no-img-element -- props come from next/image's getImageProps (optimized srcset). */}
        <img {...image} alt={image.alt} className="block aspect-[4/5] h-auto w-full" decoding="async" />
      </div>
      <div className="flex flex-col items-start gap-6 md:max-w-[30rem]">
        <h2
          id="home-henny"
          className="rounded-2xl rounded-es-sm bg-inverse px-6 py-5 text-h1x text-balance text-inverse-foreground shadow-2 sm:px-7 sm:py-6"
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
