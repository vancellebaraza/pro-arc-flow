import { HERO } from "@/lib/heroImage";

/** On phones the photo is cropped to a tall box, so it is drawn wider than the screen. */
export const HERO_SIZES = "(max-width: 767px) 160vw, 100vw";
export const heroSrcSet = (type: "avif" | "webp") =>
  HERO.widths.map((w) => `${HERO.base}-${w}.${type} ${w}w`).join(", ");

// Runs while the server's HTML is parsed: fade the photo in over the placeholder,
// unless it is already there (cached).
const FADE = `(function(i){if(!i||i.complete)return;i.style.opacity='0';var s=function(){i.style.opacity=''};i.addEventListener('load',s);i.addEventListener('error',s)})(document.currentScript.previousElementSibling.querySelector('img'))`;

export function HeroPicture({ alt }: { alt: string }) {
  return (
    <div
      className="hero-photo absolute inset-0 bg-cover bg-[position:70%_center]"
      style={{ backgroundImage: `url(${HERO.placeholder})` }}
    >
      <picture>
        <source type="image/avif" srcSet={heroSrcSet("avif")} sizes={HERO_SIZES} />
        <source type="image/webp" srcSet={heroSrcSet("webp")} sizes={HERO_SIZES} />
        <img
          src={`${HERO.base}-${HERO.widths[HERO.widths.length - 1]}.webp`}
          alt={alt}
          width={HERO.width}
          height={HERO.height}
          fetchPriority="high"
          decoding="async"
          suppressHydrationWarning
          className="absolute inset-0 h-full w-full object-cover object-[70%_center] transition-opacity duration-500 [view-transition-name:hero-visual] motion-reduce:transition-none"
        />
      </picture>
      <script dangerouslySetInnerHTML={{ __html: FADE }} />
    </div>
  );
}
