// An app as /api/apps lists it, with the icon each shows on the launcher's cards and in the bar's app picker. The branded icons and logos are the soniox.com Omnio
// page's (its demo app gallery), except Soniox Air's, made for the airlines app (its
// wordmark is Inter ExtraBold, outlined); an app without one gets a glyph on a plain tile.
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import insurioxLogo from "./assets/apps/insuriox_logo.svg";
import insurioxShield from "./assets/apps/insuriox_shield.svg";
import mcsonioxBurger from "./assets/apps/mcsoniox_burger.svg";
import mcsonioxLogo from "./assets/apps/mcsoniox_logo.svg";
import sonioxAirLogo from "./assets/apps/sonioxair_logo.svg";
import sonioxAirMark from "./assets/apps/sonioxair_mark.svg";
import snxBroadbandLogo from "./assets/apps/snxbroadband_logo.svg";
import snxBroadbandStacked from "./assets/apps/snxbroadband_logo_stacked.svg";
import sonioxCarsLogo from "./assets/apps/sonioxcars_logo.svg";
import sonioxCarsMark from "./assets/apps/sonioxcars_mark.svg";
import sonisGarageIcon from "./assets/apps/sonis_garage_icon.webp";
import sonisGarageLogo from "./assets/apps/sonis_garage_logo.svg";

export type AppEntry = {
  path: string;
  title: string;
  /** Shown on the launcher and in the picker. False hides an app that isn't ready; its URL still works. */
  visible: boolean;
  tooltip?: string;
  thumbnail?: string | null;
};

type BrandIcon = {
  src: string;
  background: string;
  /** The glyph's width in a 62px icon. */
  glyph?: number;
  glow?: string;
  /** The card's background on hover, if not plain `background`. */
  hover?: string;
  /** The app's logo, shown on the card on hover, growing out of the icon's glyph. */
  logo?: string;
  /** A logo laid out on its own (its width in px), not grown out of the glyph. */
  logoWidth?: number;
  /** Where the glyph sits in the logo: its height over its width, and the logo's width over the glyph's. */
  glyphAspect?: number;
  logoScale?: number;
  /** The hover background is light: the title turns dark. */
  lightHover?: boolean;
};

const BRANDS: Record<string, BrandIcon> = {
  airlines: {
    src: sonioxAirMark,
    background: "#0C73FE",
    glyph: 40,
    glow: "radial-gradient(85% 75% at 100% 100%, #6CB0FF 0%, rgba(108, 176, 255, 0) 70%), linear-gradient(140deg, #0A5FD4 20%, #2F8BFF 100%)",
    hover: "radial-gradient(80% 90% at 100% 100%, rgba(108, 176, 255, 0.55) 0%, rgba(108, 176, 255, 0) 70%), linear-gradient(140deg, #0A5FD4 25%, #2F8BFF 100%)",
    logo: sonioxAirLogo,
    glyphAspect: 1,
    logoScale: 334.197 / 88.569,
  },
  "phone-support": {
    src: snxBroadbandStacked,
    background: "#FFFFFF",
    glyph: 52,
    glow: "radial-gradient(70% 45% at 5% 105%, #F54E50 0%, transparent 100%), radial-gradient(60% 40% at 50% 110%, #FF7A4D 0%, transparent 100%), radial-gradient(70% 45% at 95% 105%, #FF8A21 0%, transparent 100%)",
    hover:
      "radial-gradient(55% 75% at 0% 115%, rgba(245, 78, 80, 0.32) 0%, transparent 100%), radial-gradient(50% 65% at 50% 125%, rgba(255, 122, 77, 0.28) 0%, transparent 100%), radial-gradient(55% 75% at 100% 115%, rgba(255, 138, 33, 0.32) 0%, transparent 100%), #FFFFFF",
    logo: snxBroadbandLogo,
    logoWidth: 200,
    lightHover: true,
  },
  "car-dealer": {
    src: sonioxCarsMark,
    background: "#2A2D33",
    glyph: 46,
    glow: "radial-gradient(80% 70% at 100% 100%, rgba(201, 206, 214, 0.45) 0%, rgba(201, 206, 214, 0) 70%), radial-gradient(80% 70% at 0% 0%, rgba(201, 206, 214, 0.45) 0%, rgba(201, 206, 214, 0) 70%), linear-gradient(140deg, #3A3E45 0%, #15171B 50%, #3A3E45 100%)",
    hover: "radial-gradient(circle farthest-corner at 100% 100%, #6B717C 0%, rgba(107, 113, 124, 0) 75%), radial-gradient(circle farthest-corner at 0% 0%, #3E434B 0%, rgba(62, 67, 75, 0) 75%), #1A1C21",
    logo: sonioxCarsLogo,
    glyphAspect: 1660 / 3026,
    logoScale: 501 / 130,
  },
  insurance: {
    src: insurioxShield,
    background: "#1E3A5F",
    glyph: 36,
    glow: "radial-gradient(85% 75% at 100% 100%, #6AA6DC 0%, rgba(106, 166, 220, 0) 70%), linear-gradient(140deg, #1E3A5F 20%, #3B82C4 100%)",
    hover: "radial-gradient(80% 90% at 100% 100%, rgba(106, 166, 220, 0.5) 0%, rgba(106, 166, 220, 0) 70%), linear-gradient(140deg, #1E3A5F 25%, #3B82C4 100%)",
    logo: insurioxLogo,
    glyphAspect: 206.5 / 201.5,
    logoScale: 967 / 201.5,
  },
  "simple-garage": {
    src: sonisGarageIcon,
    background: "#14112A",
    glyph: 62,
    glow: "none",
    hover: "radial-gradient(circle farthest-corner at 100% 100%, #7A4FD8 0%, rgba(122, 79, 216, 0) 75%), radial-gradient(circle farthest-corner at 0% 0%, #2E6FD6 0%, rgba(46, 111, 214, 0) 75%), #1B1538",
    logo: sonisGarageLogo,
    logoWidth: 130,
  },
  "food-order": {
    src: mcsonioxBurger,
    background: "#2D1910",
    logo: mcsonioxLogo,
  },
};

/** The apps without a branded icon: a glyph on the plain tile. */
const GLYPHS: Record<string, LucideIcon> = {};

export function addGlyphs(glyphs: Record<string, LucideIcon>): void {
  Object.assign(GLYPHS, glyphs);
}

/** The app's icon: a rounded tile, `size` px; without it, the size its container sets as --icon-size (62px if none). */
export function AppIcon({ path, size }: { path: string; size?: number }) {
  const brand = BRANDS[path];
  const Glyph = GLYPHS[path];
  return (
    <span
      className={brand ? "sx-app-icon is-branded" : "sx-app-icon"}
      style={
        {
          "--icon-size": size && `${size}px`,
          "--app-color": brand?.background,
          "--glyph": brand?.glyph,
          "--icon-glow": brand?.glow,
        } as CSSProperties
      }
      aria-hidden
    >
      {brand ? <img src={brand.src} alt="" /> : Glyph && <Glyph />}
    </span>
  );
}

/** A card of the launcher, as on the Omnio page's demo app gallery. */
export function AppCard({ app, unavailable }: { app: AppEntry; unavailable?: string }) {
  const brand = BRANDS[app.path];
  const className = ["sx-app-card", brand && "is-branded", brand?.lightHover && "is-light-hover", unavailable && "is-unavailable"].filter(Boolean).join(" ");
  const style = { "--app-color": brand?.background, "--app-hover": brand?.hover } as CSSProperties;
  const content = (
    <>
      <span
        className="sx-app-card-icon"
        style={{ "--glyph": brand?.glyph, "--glyph-aspect": brand?.glyphAspect, "--hover-logo-scale": brand?.logoScale } as CSSProperties}
      >
        <AppIcon path={app.path} />
        {brand?.logo && (
          <img
            src={brand.logo}
            alt=""
            className={brand.logoWidth ? "sx-app-card-logo is-wide" : "sx-app-card-logo"}
            style={{ "--hover-logo-width": brand.logoWidth && `${brand.logoWidth}px` } as CSSProperties}
          />
        )}
      </span>
      {app.tooltip && <span className="sx-app-card-description">{app.tooltip}</span>}
      {unavailable && <em className="sx-app-card-unavailable">{unavailable.replaceAll("`", "")}</em>}
      <strong className="sx-app-card-title">{app.title}</strong>
    </>
  );
  return unavailable ? (
    <div className={className} style={style} aria-disabled="true">
      {content}
    </div>
  ) : (
    <a className={className} style={style} href={`/${app.path}/`}>
      {content}
    </a>
  );
}
