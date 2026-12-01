import React, { useEffect } from 'react';
import { ChevronRight, CheckCircle2, ArrowRight, Clock, Phone, Download, ShieldCheck, Plus } from 'lucide-react';
import { servicesContent, ServiceContent, ServiceImage } from '../../data/servicesContent';
import { PublicNavbar } from '../../components/layout/PublicNavbar';
import './ServiceDetailPage.css';

interface ServiceDetailPageProps {
  slug: string;
  onNavigateHome: () => void;
  onNavigateService: (slug: string) => void;
  onAdminLogin?: () => void;
  onNavigateSection?: (sectionId: string) => void;
}

const DOWNLOAD_URL = 'https://drive.google.com/uc?export=download&id=1LhJ4mMGZG01RkQp0EtcE-4f2xOJh6gKe';
const HELPLINE_TEL = 'tel:+919392699963';
const HELPLINE_DISPLAY = '+91 93926 99963';

/** Responsive photo: the small file on phones and in narrow slots, the large one elsewhere. */
const Photo: React.FC<{
  image: ServiceImage;
  sizes: string;
  className?: string;
  eager?: boolean;
}> = ({ image, sizes, className, eager }) => (
  <img
    className={className}
    src={image.src}
    srcSet={`${image.srcSmall} 640w, ${image.src} 1200w`}
    sizes={sizes}
    alt={image.alt}
    width={1200}
    height={750}
    loading={eager ? 'eager' : 'lazy'}
    decoding="async"
    {...(eager ? { fetchpriority: 'high' } : {})}
  />
);

export const ServiceDetailPage: React.FC<ServiceDetailPageProps> = ({
  slug,
  onNavigateHome,
  onNavigateService,
  onAdminLogin,
  onNavigateSection,
}) => {
  const service: ServiceContent | undefined = servicesContent[slug];

  useEffect(() => {
    window.scrollTo(0, 0);
    if (!service) return;
    document.title = service.metaTitle;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'description';
      document.head.appendChild(meta);
    }
    meta.content = service.metaDescription;
  }, [slug, service]);

  if (!service) {
    return (
      <div className="service-not-found">
        <h2>Service not found</h2>
        <button className="btn-primary" onClick={onNavigateHome}>Back to Home</button>
      </div>
    );
  }

  const goToServices = () => {
    if (onNavigateSection) onNavigateSection('services');
    else onNavigateHome();
  };

  // Agri Bazaar lives on its own page; every other service is used through the app.
  const primaryHref = service.slug === 'crop-connect' ? '/agri-bazaar' : DOWNLOAD_URL;
  const primaryIsExternal = primaryHref === DOWNLOAD_URL;
  const onPrimaryClick = (e: React.MouseEvent) => {
    if (service.slug === 'crop-connect') {
      e.preventDefault();
      onNavigateService('crop-connect');
    }
  };

  const PrimaryButton = ({ large }: { large?: boolean }) => (
    <a
      href={primaryHref}
      className={`sd-btn sd-btn-primary${large ? ' sd-btn-large' : ''}`}
      onClick={onPrimaryClick}
      {...(primaryIsExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {primaryIsExternal && <Download size={18} />}
      {service.primaryCTA}
    </a>
  );

  const SecondaryButton = () => {
    if (!service.secondaryCTA) return null;
    if (service.secondaryTarget === 'call') {
      return (
        <a href={HELPLINE_TEL} className="sd-btn sd-btn-secondary">
          <Phone size={17} /> {service.secondaryCTA}
        </a>
      );
    }
    return (
      <button
        type="button"
        className="sd-btn sd-btn-secondary"
        onClick={() => service.secondaryTarget && onNavigateService(service.secondaryTarget)}
      >
        {service.secondaryCTA} <ArrowRight size={17} />
      </button>
    );
  };

  const [problemPhoto, outputsPhoto] = service.gallery;

  return (
    <div className="service-detail-page">
      <PublicNavbar
        onAdminLogin={onAdminLogin}
        transparent={false}
        onNavigateSection={onNavigateSection}
        activeBottomTab="services"
        onNavigateService={onNavigateService}
      />

      {/* Hero */}
      <section className="sd-hero">
        <div className="sd-wrap sd-hero-grid">
          <div className="sd-hero-copy">
            <nav className="sd-breadcrumb" aria-label="Breadcrumb">
              <button type="button" onClick={onNavigateHome}>Home</button>
              <ChevronRight size={14} aria-hidden="true" />
              <button type="button" onClick={goToServices}>Services</button>
              <ChevronRight size={14} aria-hidden="true" />
              <span aria-current="page">{service.title}</span>
            </nav>

            <p className="sd-hero-te" lang="te">{service.titleTe}</p>
            <h1 className="sd-hero-title">{service.title}</h1>
            <p className="sd-hero-proposition">{service.shortProposition}</p>
            <p className="sd-hero-explanation">{service.explanation}</p>

            <div className="sd-hero-ctas">
              <PrimaryButton />
              <SecondaryButton />
            </div>

            <dl className="sd-facts">
              {service.quickFacts.map((f) => (
                <div key={f.label} className="sd-fact">
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="sd-hero-media">
            <Photo
              image={service.hero}
              sizes="(max-width: 900px) 100vw, 560px"
              className="sd-hero-img"
              eager
            />
          </div>
        </div>
      </section>

      {/* The problem */}
      <section className="sd-section">
        <div className="sd-wrap sd-split">
          <div>
            <p className="sd-kicker">The problem</p>
            <h2 className="sd-h2">{service.problemHeading}</h2>
            <ul className="sd-problems">
              {service.problems.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </div>
          {problemPhoto && (
            <figure className="sd-figure">
              <Photo image={problemPhoto} sizes="(max-width: 900px) 100vw, 520px" />
              {problemPhoto.caption && <figcaption>{problemPhoto.caption}</figcaption>}
            </figure>
          )}
        </div>
      </section>

      {/* How it works */}
      <section className="sd-section sd-tint">
        <div className="sd-wrap">
          <p className="sd-kicker">How it works</p>
          <h2 className="sd-h2">From first step to result</h2>
          <ol className={`sd-steps sd-steps-${service.workflowSteps.length}`}>
            {service.workflowSteps.map((step, i) => (
              <li key={step.title} className="sd-step">
                <span className="sd-step-num">{i + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.detail}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* What you get / who / when */}
      <section className="sd-section">
        <div className="sd-wrap sd-split sd-split-reverse">
          {outputsPhoto && (
            <figure className="sd-figure">
              <Photo image={outputsPhoto} sizes="(max-width: 900px) 100vw, 520px" />
              {outputsPhoto.caption && <figcaption>{outputsPhoto.caption}</figcaption>}
            </figure>
          )}
          <div>
            <p className="sd-kicker">What you get</p>
            <ul className="sd-checks">
              {service.outputs.map((o) => (
                <li key={o}><CheckCircle2 size={19} aria-hidden="true" /> {o}</li>
              ))}
            </ul>

            <div className="sd-when">
              <Clock size={18} aria-hidden="true" />
              <div>
                <strong>Best time to use it</strong>
                <p>{service.timing}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="sd-wrap sd-audience">
          <h3>Who it is for</h3>
          <ul>
            {service.targetAudience.map((a) => <li key={a}>{a}</li>)}
          </ul>
        </div>
      </section>

      {/* Example */}
      <section className="sd-section sd-tint">
        <div className="sd-wrap">
          <p className="sd-kicker">An example</p>
          <h2 className="sd-h2">
            {service.example.name}
            <span className="sd-example-place">{service.example.place}</span>
          </h2>
          <ol className="sd-story">
            <li><span>Problem</span><p>{service.example.problem}</p></li>
            <li><span>What they did</span><p>{service.example.action}</p></li>
            <li><span>How Kissan Mithar helped</span><p>{service.example.assistance}</p></li>
            <li className="sd-story-result"><span>Result</span><p>{service.example.result}</p></li>
          </ol>
        </div>
      </section>

      {/* Before you start */}
      <section className="sd-section">
        <div className="sd-wrap sd-two">
          <div>
            <p className="sd-kicker">Before you start</p>
            <h2 className="sd-h2 sd-h2-sm">Keep these details ready</h2>
            <ul className="sd-reqs">
              {service.requirements.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </div>
          <div className="sd-provider">
            <ShieldCheck size={22} aria-hidden="true" />
            <h3>Who provides this</h3>
            <p>{service.provider}</p>
            <ul>
              {service.trustElements.map((t) => (
                <li key={t}><CheckCircle2 size={16} aria-hidden="true" /> {t}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="sd-section sd-tint">
        <div className="sd-wrap sd-faq-wrap">
          <h2 className="sd-h2">Common questions</h2>
          <div className="sd-faq">
            {service.faqs.map((faq, i) => (
              <details key={faq.q} open={i === 0}>
                <summary>
                  {faq.q}
                  <Plus size={18} aria-hidden="true" />
                </summary>
                <p>{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="sd-cta">
        <div className="sd-wrap sd-cta-inner">
          <div>
            <h2>Ready to try {service.title}?</h2>
            <p>
              Questions first? Call the farmer helpline on <a href={HELPLINE_TEL}>{HELPLINE_DISPLAY}</a>.
            </p>
          </div>
          <PrimaryButton large />
        </div>
      </section>

      {/* Related */}
      <section className="sd-section">
        <div className="sd-wrap">
          <h2 className="sd-h2 sd-h2-sm">Related services</h2>
          <div className="sd-related">
            {service.relatedServices.map((relSlug) => {
              const rel = servicesContent[relSlug];
              if (!rel) return null;
              return (
                <button
                  key={relSlug}
                  type="button"
                  className="sd-related-card"
                  onClick={() => onNavigateService(relSlug)}
                >
                  <img src={rel.hero.srcSmall} alt="" width={640} height={400} loading="lazy" decoding="async" />
                  <span className="sd-related-body">
                    <strong>{rel.title}</strong>
                    <span>{rel.shortProposition}</span>
                    <span className="sd-related-link">Learn more <ArrowRight size={15} /></span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
