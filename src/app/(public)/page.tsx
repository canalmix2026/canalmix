import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Clapperboard,
  ChevronDown,
  Film,
  Gift,
  Heart,
  Layers3,
  Menu,
  Play,
  Radio,
  Smartphone,
  Tv,
  Trophy,
} from "lucide-react";
import { LandingSupportButton } from "@/components/landing-support-button";
import { BrandLogo } from "@/components/brand-logo";
import { getPublicAppDownloadLinks, type AppDownloadLink, type AppDownloadPlatform } from "@/lib/app-downloads";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "CanalMix | Canais, esportes e entretenimento no celular",
  description: "Explore canais e opções de acesso pelo site ou aplicativo para Android e iPhone. Gratuito e sem cadastro.",
};

const categoryCards = [
  { slug: "esporte", title: "Esportes", image: "/images/canalmix-home/esportes.webp", alt: "Partida de futebol em estádio" },
  { slug: "canais-abertos", title: "Canais Abertos", image: "/images/canalmix-home/canais-abertos.webp", alt: "Apresentadora em estúdio de televisão" },
  { slug: "filmes-e-series", title: "Filmes e Séries", image: "/images/canalmix-home/filmes-series.webp", alt: "Cena cinematográfica com duas pessoas conversando" },
  { slug: "desenhos", title: "Desenhos", image: "/images/canalmix-home/desenhos.webp", alt: "Criança brincando com um cachorro em um parque" },
  { slug: "documentarios", title: "Documentários", image: "/images/canalmix-home/documentarios.webp", alt: "Onça em uma floresta tropical com cachoeira" },
];

function FeaturedDownload({
  link,
  platform,
}: {
  link: AppDownloadLink | undefined;
  platform: AppDownloadPlatform;
}) {
  const platformLogo = platform === "android"
    ? "/images/canalmix-home/brands/android.svg"
    : platform === "ios"
      ? "/images/canalmix-home/brands/apple.svg"
      : null;
  const fallback = {
    android: "Baixar para Android",
    ios: "iOS",
    android_tv_box: "Android TV e TV Box",
  }[platform];

  if (!link) {
    return (
        <span className={`landing-download landing-download--${platform} is-disabled`} aria-label={`${fallback}, em breve`}>
        {platformLogo ? (
          <Image alt="" aria-hidden="true" className={`landing-download__platform-icon landing-download__platform-icon--${platform}`} height={38} src={platformLogo} width={38} />
        ) : (
          <Tv aria-hidden="true" className={`landing-download__platform-icon landing-download__platform-icon--${platform}`} size={38} />
        )}
        <span>{platform === "android" ? fallback : `${fallback} em breve`}</span>
      </span>
    );
  }

  return (
    <a
      className={`landing-download landing-download--${platform} landing-download-link`}
      data-canalmix-allow-download=""
      href={link.url}
      target="_self"
    >
      {platformLogo ? (
        <Image alt="" aria-hidden="true" className={`landing-download__platform-icon landing-download__platform-icon--${platform}`} height={38} src={platformLogo} width={38} />
      ) : (
        <Tv aria-hidden="true" className={`landing-download__platform-icon landing-download__platform-icon--${platform}`} size={38} />
      )}
      <span>{link.buttonText}</span>
    </a>
  );
}

function AdditionalAppVersions({ links }: { links: AppDownloadLink[] }) {
  if (links.length === 0) return null;

  return (
    <section aria-label="Mais versões de aplicativos" className="landing-app-versions">
      <h2>Mais versões para baixar</h2>
      <div className="landing-app-versions__list">
        {links.map((link) => (
          <a
            aria-label={`${link.name}: ${link.buttonText}${link.description ? `, ${link.description}` : ""}`}
            className="landing-app-version landing-download-link"
            data-canalmix-allow-download=""
            href={link.url}
            key={link.id}
            target="_self"
          >
            <span className="landing-app-version__platform">
              {{ android: "Android", ios: "iOS", android_tv_box: "Android TV e TV Box" }[link.platform]}
            </span>
            <span className="landing-app-version__details">
              <strong>{link.name}</strong>
              {link.description && <small>{link.description}</small>}
            </span>
            <span className="landing-app-version__action">
              {link.buttonText}<ArrowRight aria-hidden="true" size={15} />
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

function PhonePreview({ variant }: { variant: "android" | "ios" }) {
  return (
    <div className={`landing-phone landing-phone--${variant}`} aria-hidden="true">
      <div className="landing-phone__status"><span>10:24</span><span>◆ ◕ ▰</span></div>
      {variant === "ios" && <span className="landing-phone__notch" />}
      <div className="landing-phone__appbar">
        <Menu size={15} />
        <span><Play fill="currentColor" size={15} /> CanalMix</span>
        <span className="landing-phone__search">⌕</span>
      </div>
      {variant === "android" ? (
        <>
          <div className="landing-phone__featured">
            <Image src={categoryCards[0].image} alt="" width={960} height={600} />
            <span>Esportes</span>
          </div>
          <p className="landing-phone__label">Categorias</p>
          <div className="landing-phone__mini-categories">
            <span><Trophy size={14} />Esportes</span><span><Radio size={14} />Canais</span>
            <span><Film size={14} />Filmes</span><span><Clapperboard size={14} />Séries</span>
          </div>
          <p className="landing-phone__label">Destaques</p>
          <div className="landing-phone__mini-cards">
            {categoryCards.slice(1, 3).map((card) => <Image key={card.slug} src={card.image} alt="" width={220} height={140} />)}
          </div>
        </>
      ) : (
        <div className="landing-phone__category-list">
          {categoryCards.slice(1, 4).map((card) => (
            <div className="landing-phone__category-card" key={card.slug}>
              <Image src={card.image} alt="" width={420} height={230} />
              <span>{card.title}</span>
              <ArrowRight size={14} />
            </div>
          ))}
        </div>
      )}
      <div className="landing-phone__nav"><span><Play fill="currentColor" size={13} /></span><span>▦</span><span>⌕</span><span>◯</span></div>
      <span className="landing-phone__home-indicator" />
    </div>
  );
}

type HomePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const legacyCatalogParams = new URLSearchParams();
  for (const key of ["categoria", "foco", "busca", "favoritos"]) {
    const value = params[key];
    if (typeof value === "string") legacyCatalogParams.set(key, value);
    else if (Array.isArray(value)) value.forEach((entry) => legacyCatalogParams.append(key, entry));
  }
  if (legacyCatalogParams.size > 0) redirect(`/inicio?${legacyCatalogParams.toString()}`);

  const downloads = await getPublicAppDownloadLinks();
  const androidLinks = downloads.filter((link) => link.platform === "android");
  const iosLinks = downloads.filter((link) => link.platform === "ios");
  const androidTvBoxLinks = downloads.filter((link) => link.platform === "android_tv_box");
  const primaryAndroid = androidLinks[0];
  const primaryIos = iosLinks[0];
  const primaryAndroidTvBox = androidTvBoxLinks[0];
  const additionalAppVersions = [...androidLinks.slice(1), ...iosLinks.slice(1), ...androidTvBoxLinks.slice(1)];

  return (
    <main className="landing-page" data-canalmix-download-whitelist={JSON.stringify(downloads.map((link) => link.url))}>
      <header className="landing-header">
        <BrandLogo className="landing-brand" href="/" />
        <nav aria-label="Navegação principal" className="landing-nav">
          <a aria-current="page" className="landing-nav__active" href="#inicio">Início</a>
          <details className="landing-nav__categories">
            <summary>Categorias <ChevronDown aria-hidden="true" size={18} /></summary>
            <div>
              {categoryCards.map((card) => (
                <Link href={"/inicio?categoria=" + card.slug} key={card.slug}>{card.title}</Link>
              ))}
            </div>
          </details>
          <a href="#aplicativos">Aplicativos</a>
          <Link href="/sobre-nos">Sobre nós</Link>
        </nav>
        <details className="landing-menu-toggle">
          <summary aria-label="Abrir navegação"><Menu aria-hidden="true" size={22} /><span>Menu</span></summary>
          <nav aria-label="Navegação para celular">
            <a href="#inicio">Início</a>
            <details>
              <summary>Categorias <ChevronDown aria-hidden="true" size={16} /></summary>
              {categoryCards.map((card) => (
                <Link href={"/inicio?categoria=" + card.slug} key={card.slug}>{card.title}</Link>
              ))}
            </details>
            <a href="#aplicativos">Aplicativos</a><Link href="/sobre-nos">Sobre nós</Link>
          </nav>
        </details>
        <div className="landing-header__actions">
          <Link className="landing-header__access" href="/inicio">
            <span>Acessar o site</span>
            <ArrowRight aria-hidden="true" size={17} />
          </Link>
          <LandingSupportButton className="landing-support">
            <Heart aria-hidden="true" fill="currentColor" size={18} /> Apoie o CanalMix
          </LandingSupportButton>
        </div>
      </header>

      <section aria-labelledby="landing-title" className="landing-hero" id="inicio">
        <div className="landing-hero__copy">
          <h1 id="landing-title">Canais, esportes e entretenimento em um só lugar.</h1>
          <p className="landing-hero__lead">Acesse o CanalMix pelo site ou aplicativo para celular e explore as opções disponíveis.</p>
          <div aria-label="Downloads em destaque" className="landing-downloads" id="aplicativos">
            <FeaturedDownload link={primaryAndroid} platform="android" />
            <FeaturedDownload link={primaryIos} platform="ios" />
            <FeaturedDownload link={primaryAndroidTvBox} platform="android_tv_box" />
          </div>
          <p className="landing-hero__fineprint">Gratuito <span>•</span> Sem cadastro <span>•</span> Atualizações online</p>
          <AdditionalAppVersions links={additionalAppVersions} />
          <div aria-label="Acesso ao CanalMix" className="landing-downloads landing-access-container" role="group">
            <Link className="landing-download landing-access" href="/inicio">
              <span>Acessar o site</span>
              <ArrowRight aria-hidden="true" size={20} />
            </Link>
          </div>
        </div>
        <div aria-label="Prévia do CanalMix em celulares Android e iPhone" className="landing-hero__devices">
          <PhonePreview variant="android" />
          <PhonePreview variant="ios" />
        </div>
      </section>

      <section aria-labelledby="categories-title" className="landing-categories" id="categorias">
        <h2 id="categories-title"><span />Explore por categoria</h2>
        <div className="landing-category-grid">
          {categoryCards.map((card) => (
            <article className="landing-category-card" key={card.slug}>
              <Image alt={card.alt} className="landing-category-card__image" height={600} src={card.image} width={960} />
              <span className="landing-category-card__shade" />
              <span className="landing-category-card__title">{card.title}</span>
            </article>
          ))}
        </div>
      </section>

      <section aria-label="Vantagens do CanalMix" className="landing-benefits">
        <article><Layers3 aria-hidden="true" size={43} /><div><h2>Várias categorias</h2><p>Esportes, canais abertos, filmes, desenhos e mais.</p></div></article>
        <article><Gift aria-hidden="true" size={42} /><div><h2>Acesso gratuito</h2><p>Aproveite sem precisar de cadastro.</p></div></article>
        <article><Smartphone aria-hidden="true" size={42} /><div><h2>No celular Android e iPhone</h2><p>Acesse quando quiser, pelo aplicativo ou site.</p></div></article>
      </section>

      <section aria-label="Como funciona" className="landing-how" id="como-funciona">
        <div className="landing-how__title"><span><Play aria-hidden="true" fill="currentColor" size={23} /></span><h2>Como funciona</h2></div>
        <p>Escolha uma categoria, encontre um canal e selecione uma opção disponível.</p>
      </section>

      <footer className="landing-footer">
        <div className="landing-footer__inner">
          <BrandLogo className="landing-footer__brand" href="/" compact />
          <span aria-hidden="true" className="landing-footer__divider" />
          <Link href="/sobre-nos">Sobre o CanalMix</Link>
          <Link href="#como-funciona">Ajuda</Link>
          <Link href="/inicio">Acessar o site</Link>
          <p>O CanalMix organiza links disponíveis na internet e não hospeda transmissões.</p>
        </div>
      </footer>
    </main>
  );
}
