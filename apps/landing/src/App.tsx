import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ClipboardCheck,
  Headphones,
  Heart,
  IdCard,
  Music2,
  ScanLine,
  Search,
  Smartphone,
  TabletSmartphone,
  Trophy,
  Users,
  UsersRound,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './components/ui/tabs';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from './components/ui/accordion';
import { Couple, Ribbon } from './components/couple';
import { Metronome } from './components/metronome';
import { AppDemo, type DemoView } from './components/ffd-demo';
import { SiteHeader, SiteFooter } from './components/site-chrome';
import { repository, betaUrl, sitePath } from './lib/ffd';
import { PublicRoadmap } from './RoadmapSection';
import { useHydrated } from './lib/use-hydrated';

interface Step {
  icon: LucideIcon;
  name: string;
  detail: string;
}

const modules: {
  id: DemoView;
  name: string;
  icon: LucideIcon;
  title: string;
  description: string;
  steps: Step[];
  tryIt: string;
  limit: string;
  guide: 'danseurs' | 'clubs';
}[] = [
  {
    id: 'competitions',
    name: 'Compétitions',
    icon: Trophy,
    title: 'Le programme de chaque compétition',
    description: 'Épreuves, horaires et inscription sur une même fiche.',
    steps: [
      { icon: Search, name: 'Trouver', detail: 'par nom ou par ville' },
      { icon: CalendarDays, name: 'Lire', detail: 'épreuves et timing' },
      { icon: ClipboardCheck, name: 'S’inscrire', detail: 'quand c’est ouvert' },
    ],
    tryIt: 'Recherchez « Lyon », ouvrez l’Open de Lyon, puis l’onglet Timing.',
    limit: 'Les données et les accès varient selon l’événement et votre profil.',
    guide: 'danseurs',
  },
  {
    id: 'licence',
    name: 'Licence',
    icon: IdCard,
    title: 'Votre licence, même sans réseau',
    description: 'FFD et WDSF côte à côte, avec leur date de validité.',
    steps: [
      { icon: IdCard, name: 'Charger', detail: 'une fois, avec du réseau' },
      { icon: WifiOff, name: 'Retrouver', detail: 'carte et QR code hors ligne' },
      { icon: Wallet, name: 'Ajouter', detail: 'à Apple Wallet, si proposé' },
    ],
    tryIt: 'Touchez le QR code, puis repliez la carte.',
    limit: 'Pas encore acceptée en compétition : gardez votre justificatif habituel.',
    guide: 'danseurs',
  },
  {
    id: 'audio',
    name: 'Musique',
    icon: Music2,
    title: 'La musique, danse par danse',
    description: 'Le mode compétition enchaîne les danses d’un tour, avec annonces vocales.',
    steps: [
      { icon: Music2, name: 'Choisir', detail: 'une danse ou un titre' },
      { icon: Heart, name: 'Garder', detail: 'vos favoris, téléchargés' },
      { icon: Headphones, name: 'Écouter', detail: 'même sans réseau' },
    ],
    tryIt: 'Ouvrez « Samba », touchez le cœur, puis l’onglet Favoris.',
    limit: 'Les titres dépendent de vos droits. Aucun morceau réel dans cet aperçu.',
    guide: 'danseurs',
  },
  {
    id: 'organisation',
    name: 'Club',
    icon: Users,
    title: 'Les membres et les inscriptions du club',
    description: 'Un espace réservé aux comptes Club habilités.',
    steps: [
      { icon: Users, name: 'Retrouver', detail: 'la fiche de chaque membre' },
      { icon: UsersRound, name: 'Composer', detail: 'couples et équipes solo' },
      { icon: ClipboardCheck, name: 'Valider', detail: 'les inscriptions en attente' },
    ],
    tryIt: 'Ouvrez « Gestion des Membres », puis Couples.',
    limit: 'La mise en attente dépend du mode choisi par votre club.',
    guide: 'clubs',
  },
];

const roles: {
  icon: LucideIcon;
  name: string;
  action: string;
  also: string;
  module: DemoView;
  link: string;
}[] = [
  {
    icon: Trophy,
    name: 'Le danseur',
    action: 'demande son inscription.',
    also: 'Il garde aussi sa licence, sa carrière et ses musiques.',
    module: 'competitions',
    link: 'Voir les compétitions',
  },
  {
    icon: Users,
    name: 'Le club',
    action: 'valide la demande.',
    also: 'Il suit aussi ses membres, ses couples et ses équipes solo.',
    module: 'organisation',
    link: 'Voir l’espace club',
  },
  {
    icon: ScanLine,
    name: 'L’organisateur',
    action: 'scanne la licence à l’accueil.',
    also: 'L’arrivée est enregistrée : validée, déjà faite ou refusée.',
    module: 'competitions',
    link: 'Voir le programme',
  },
];

const questions: { q: string; a: string; link?: { href: string; label: string } }[] = [
  {
    q: 'FFD Connect est-elle une application officielle ?',
    a: 'Non. C’est un projet indépendant de Gabin Simond. La Fédération Française de Danse n’en est ni l’éditrice ni l’hébergeuse.',
  },
  {
    q: 'Puis-je télécharger l’application ?',
    a: 'Oui, en bêta : une version de test, qui peut contenir des bugs. Elle n’est pas encore publiée sur l’App Store ni sur Google Play.',
    link: { href: betaUrl, label: 'Voir les étapes d’installation' },
  },
  {
    q: 'Ces écrans sont-ils ceux de l’application ?',
    a: 'Ce sont des adaptations web, faites à partir du code de l’app, avec des données fictives. Aucun compte ni service n’est connecté.',
    link: {
      href: repository + '/tree/0e257a11b8f9e052a042f1f58e53d0c706daef64/apps/client/src',
      label: 'Voir le code de l’app',
    },
  },
];

/** Draws the ribbons of a diagram once, when it scrolls into view. */
function useRibbonMotion() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.setAttribute('data-ribbons', 'drawn');
          observer.unobserve(entry.target);
        }),
      { threshold: 0.35 },
    );
    document.querySelectorAll('[data-ribbons]').forEach((target) => {
      target.setAttribute('data-ribbons', 'waiting');
      observer.observe(target);
    });
    return () => observer.disconnect();
  }, []);
}

export default function App() {
  useRibbonMotion();
  // The pre-rendered page holds every panel and answer, so it reads without
  // JavaScript (index.html shows them); React then mounts only the open ones.
  const hydrated = useHydrated();
  const forceMount = hydrated ? undefined : true;
  const [metronomeOpen, setMetronomeOpen] = useState(false);
  const [view, setView] = useState<DemoView>('competitions');
  const navigationFocus = useRef<DemoView | null>(null);

  function showModule(next: DemoView) {
    setView(next);
    const target = document.getElementById('modules');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start',
    });
  }

  return (
    <div className="home">
      <SiteHeader />
      <main id="contenu" tabIndex={-1}>
        <section className="home-hero section-width" aria-labelledby="hero-title">
          <div className="home-hero-copy">
            <h1 id="hero-title">
              Licence, compétitions <em>et musique.</em>
            </h1>
            <p>
              L’app des danseurs sportifs et de leurs clubs. Indépendante, en bêta ouverte sur
              iPhone et Android.
            </p>
            <div className="home-actions">
              <a className="button step-button" href={betaUrl}>
                Rejoindre la bêta
                <span className="step-head">
                  <ArrowRight size={18} />
                </span>
              </a>
              <a className="text-link" href="#modules">
                Essayer l’aperçu
              </a>
            </div>
          </div>
          <div className="home-duo">
            <Couple />
            <ul aria-label="Dans l’application">
              <li>
                <IdCard size={20} />
                <span>
                  <strong>Licence</strong> <small>même hors ligne</small>
                </span>
              </li>
              <li>
                <CalendarDays size={20} />
                <span>
                  <strong>Compétitions</strong> <small>épreuves et horaires</small>
                </span>
              </li>
              <li>
                <Headphones size={20} />
                <span>
                  <strong>Musique</strong> <small>danse par danse</small>
                </span>
              </li>
            </ul>
          </div>
        </section>

        <section
          className="home-section"
          id="modules"
          tabIndex={-1}
          aria-labelledby="modules-title"
        >
          <div className="section-width">
            <div className="home-heading">
              <h2 id="modules-title">Essayez l’app ici.</h2>
              <p>Quatre modules de la bêta, avec des données fictives.</p>
              <noscript>
                <p>L’aperçu interactif demande JavaScript. Voici ce que fait chaque module.</p>
              </noscript>
            </div>
            <Tabs value={view} onValueChange={(value) => setView(value as DemoView)}>
              <TabsList className="home-tabs" aria-label="Explorer les modules">
                {modules.map((module) => (
                  <TabsTrigger value={module.id} key={module.id}>
                    <span className="home-node">
                      <module.icon size={20} />
                    </span>
                    {module.name}
                  </TabsTrigger>
                ))}
              </TabsList>
              {modules.map((module) => (
                <TabsContent
                  value={module.id}
                  key={module.id}
                  className="home-module"
                  forceMount={forceMount}
                >
                  <div className="home-story">
                    <h3>{module.title}</h3>
                    <p>{module.description}</p>
                    <ol className="home-steps">
                      {module.steps.map((step, index) => (
                        <li key={step.name}>
                          {index > 0 && <Ribbon flip={index % 2 === 0} />}
                          <span className="home-node">
                            <step.icon size={22} />
                          </span>
                          <strong>{step.name}</strong>
                          <span>{step.detail}</span>
                        </li>
                      ))}
                    </ol>
                    <p className="home-try">
                      <strong>À essayer</strong> {module.tryIt}
                    </p>
                    <p className="home-limit">{module.limit}</p>
                    <div className="home-links">
                      <a
                        className="text-link"
                        href={sitePath(`documentation/utilisateurs/${module.guide}/`)}
                      >
                        Guide pas à pas
                      </a>
                      <a
                        className="text-link"
                        href={sitePath('documentation/utilisateurs/disponibilites/')}
                      >
                        Accès et limites
                      </a>
                    </div>
                    {module.id === 'audio' && (
                      <details
                        className="metronome-details"
                        onToggle={(event) => setMetronomeOpen(event.currentTarget.open)}
                      >
                        <summary>Essayer aussi le métronome du site</summary>
                        {metronomeOpen && <Metronome />}
                      </details>
                    )}
                  </div>
                  <div className="home-stage">
                    {/* Interactive, with dates set from the visitor's day: never pre-rendered. */}
                    {hydrated && (
                      <AppDemo
                        view={module.id}
                        focusNavigation={navigationFocus.current === module.id}
                        onNavigate={(next) => {
                          navigationFocus.current = next;
                          setView(next);
                        }}
                      />
                    )}
                  </div>
                </TabsContent>
              ))}
            </Tabs>
          </div>
        </section>

        <section
          className="home-section home-roles-section"
          id="profils"
          tabIndex={-1}
          aria-labelledby="profiles-title"
        >
          <div className="section-width">
            <div className="home-heading">
              <h2 id="profiles-title">Une inscription, trois rôles.</h2>
              <p>
                L’app affiche les onglets de votre rôle. Plusieurs rôles ? Changez d’espace dans
                Réglages.
              </p>
            </div>
            <ol className="home-roles" data-ribbons="">
              {roles.map((role, index) => (
                <li key={role.name}>
                  {index > 0 && <Ribbon flip={index % 2 === 0} />}
                  <span className="home-node">
                    <role.icon size={30} />
                  </span>
                  <h3>
                    {role.name} <span>{role.action}</span>
                  </h3>
                  <p>{role.also}</p>
                  <button
                    className="text-link"
                    type="button"
                    onClick={() => showModule(role.module)}
                  >
                    {role.link}
                  </button>
                </li>
              ))}
            </ol>
            <p className="home-limit">
              La validation dépend du réglage du club, et le scan des autorisations de l’événement.
            </p>
          </div>
        </section>

        <section
          className="home-section section-width home-split"
          id="roadmap"
          tabIndex={-1}
          aria-labelledby="project-title"
        >
          <div className="home-aside">
            <h2 id="project-title">La suite, étape par étape.</h2>
            <p>Les tickets publics du projet, sans garantie de date.</p>
            <div className="home-links">
              <a
                className="text-link"
                href={repository + '/milestones'}
                target="_blank"
                rel="noreferrer"
              >
                Voir les jalons sur GitHub
              </a>
            </div>
            <noscript>
              <p>Le détail des étapes demande JavaScript. Les jalons ci-dessus le remplacent.</p>
            </noscript>
          </div>
          <PublicRoadmap />
        </section>

        <section className="home-section section-width" aria-labelledby="join-title">
          <div className="home-heading home-heading-center">
            <h2 id="join-title">Entrez dans la danse.</h2>
            <p>Choisissez votre téléphone, les étapes suivent.</p>
          </div>
          <div className="home-join">
            <a href={betaUrl + '#installer-ios'}>
              <TabletSmartphone size={26} />
              <span>
                <strong>iPhone et iPad</strong>
                via TestFlight
              </span>
              <span className="step-head">
                <ArrowRight size={20} />
              </span>
            </a>
            <a href={betaUrl + '#installer-android'}>
              <Smartphone size={26} />
              <span>
                <strong>Android</strong>
                via le test fermé Google Play
              </span>
              <span className="step-head">
                <ArrowRight size={20} />
              </span>
            </a>
          </div>
          <p className="home-contact">
            Un bug, une idée ?{' '}
            <a
              className="text-link"
              href={repository + '/issues/new/choose'}
              target="_blank"
              rel="noreferrer"
            >
              Proposer une amélioration
              <ArrowUpRight size={16} />
            </a>
          </p>
        </section>

        <section className="home-section section-width home-split" aria-labelledby="faq-title">
          <div className="home-aside">
            <h2 id="faq-title">Questions fréquentes.</h2>
          </div>
          <Accordion type="single" collapsible className="home-accordion">
            {questions.map((item) => (
              <AccordionItem value={item.q} key={item.q}>
                <AccordionTrigger>{item.q}</AccordionTrigger>
                <AccordionContent forceMount={forceMount}>
                  <p>{item.a}</p>
                  {item.link && (
                    <a className="text-link" href={item.link.href}>
                      {item.link.label}
                    </a>
                  )}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
