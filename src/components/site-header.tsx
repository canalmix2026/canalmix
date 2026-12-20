import Link from "next/link";
import { ArrowLeft, CircleHelp } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { PublicInspectionShortcutGuard } from "@/components/public-inspection-shortcut-guard";

export function SiteHeader({ tv = false }: { tv?: boolean }) {
  return (
    <>
      <PublicInspectionShortcutGuard />
      <header className="site-header">
        <div className="site-header__inner">
          <BrandLogo href={tv ? "/tv" : "/inicio"} />
          <p className="site-header__tagline">Canais da internet em um só lugar.</p>
          <Link aria-label="Ajuda" className="site-header__help-link" href="/ajuda">
            <CircleHelp aria-hidden="true" size={18} />
            <span>Ajuda</span>
          </Link>
          {tv && (
            <Link className="mode-button mode-button--active" href="/inicio">
              <ArrowLeft aria-hidden="true" size={18} />
              <span>Sair do Modo TV</span>
            </Link>
          )}
        </div>
      </header>
    </>
  );
}
