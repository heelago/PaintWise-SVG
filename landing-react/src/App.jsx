import { useEffect, useRef, useState } from "react";

const navItems = [
  { label: "How It Works", href: "#workflow" },
  { label: "What You Get", href: "#what-you-get" },
  { label: "Demo", href: "#cta" },
];

const proofItems = [
  { label: "First-time painters", mark: "circle" },
  { label: "Weekend creatives", mark: "diamond" },
  { label: "Gift makers", mark: "pill" },
  { label: "Art therapy", mark: "frame" },
  { label: "Classroom projects", mark: "orbit" },
];

const featureItems = [
  {
    index: "01",
    title: "Find the colors",
    description:
      "Pull a real palette from the photograph - not generic paint colors, but the actual hues living in your image. Know exactly what to mix before you open a tube.",
    icon: GridIcon,
  },
  {
    index: "02",
    title: "See the shapes",
    description:
      "Every scene is just a few big shapes stacked together. Paintscape finds them and shows you the order - background first, details last, the way a painting teacher would walk you through it.",
    icon: TargetIcon,
  },
  {
    index: "03",
    title: "Know the layers",
    description:
      "Watercolor builds from light to dark. Paintscape maps out each pass so you know what to paint when - and more importantly, what to leave alone.",
    icon: BrushTrailIcon,
  },
  {
    index: "04",
    title: "Follow the strokes",
    description:
      "Get specific guidance for each layer: which brush to use, how wet, how much pressure. The kind of advice that's hard to Google and easy to forget.",
    icon: FrameSheetIcon,
  },
];

const workflowSteps = [
  {
    index: "01",
    title: "Drop in your photo",
    description:
      "A sunset, a flower, a street scene - anything you want to paint. Paintscape works with the photograph's actual colors and structure, not a generic template.",
  },
  {
    index: "02",
    title: "Study the breakdown",
    description:
      "Toggle layers on and off to see how the scene builds up. Understand which shapes come first, where the darks go, where to save your lightest highlights. Each layer has mixing notes, brush suggestions, and timing.",
  },
  {
    index: "03",
    title: "Paint with confidence",
    description:
      "Take the guide to your table. The palette is mixed, the order is clear, and you know what each pass is supposed to do. Your first painting looks like you meant it.",
  },
];

const footerGroups = [
  {
    title: "Navigate",
    items: [
      { label: "How It Works", href: "#workflow" },
      { label: "What You Get", href: "#what-you-get" },
      { label: "Demo", href: "#cta" },
    ],
  },
  {
    title: "What you get",
    items: [
      { label: "Color palette from your photo" },
      { label: "Layer-by-layer painting order" },
      { label: "Brush and mixing guidance" },
      { label: "Composition breakdown" },
    ],
  },
  {
    title: "Good to know",
    items: [
      { label: "No art experience needed" },
      { label: "Works with any photograph" },
      { label: "Designed for watercolor (more media coming)" },
      { label: "Made to remove guesswork, not creativity" },
    ],
  },
];

export default function App() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    const updateHeader = () => {
      setIsScrolled(window.scrollY > 12);
    };

    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });

    return () => {
      window.removeEventListener("scroll", updateHeader);
    };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = isMobileMenuOpen ? "hidden" : previousOverflow;

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isMobileMenuOpen]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 768px)");
    const handleChange = (event) => {
      if (event.matches) {
        setIsMobileMenuOpen(false);
      }
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleChange);
    } else {
      mediaQuery.addListener(handleChange);
    }

    return () => {
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener("change", handleChange);
      } else {
        mediaQuery.removeListener(handleChange);
      }
    };
  }, []);

  const closeMobileMenu = () => {
    setIsMobileMenuOpen(false);
  };

  return (
    <div className="relative overflow-x-clip bg-[#FCF9F6] text-[#4A3C39] selection:bg-[#B88A82] selection:text-white">
      <AmbientBackground />

      <header
        className={[
          "fixed inset-x-0 top-0 z-50 border-b border-dashed transition-all duration-300",
          isScrolled
            ? "border-[#EADFDD] bg-[#FCF9F6]/95 shadow-[0_12px_36px_rgba(74,60,57,0.07)] backdrop-blur-xl"
            : "border-[#EADFDD]/90 bg-[#FCF9F6]/82 backdrop-blur-lg",
        ].join(" ")}
      >
        <div className="mx-auto flex min-h-20 w-[min(1200px,calc(100%-2rem))] items-center justify-between gap-4 md:w-[min(1200px,calc(100%-3rem))]">
          <a href="#top" className="inline-flex items-center gap-3 font-extrabold tracking-[-0.04em]">
            <LogoMark />
            <span className="text-[1.2rem]">Paintscape</span>
          </a>

          <nav className="hidden items-center gap-8 text-[0.9rem] font-bold text-[#9C8B88] md:flex">
            {navItems.map((item) => (
              <a key={item.href} href={item.href} className="transition-colors hover:text-[#4A3C39]">
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-4 md:flex">
            <a
              href="#cta"
              className="inline-flex min-h-[2.85rem] items-center justify-center rounded-full bg-[#4A3C39] px-5 text-[0.88rem] font-extrabold text-[#FCF9F6] shadow-[0_14px_34px_rgba(74,60,57,0.06)] transition hover:scale-[1.02] hover:bg-[#322825]"
            >
              Try the demo
            </a>
          </div>

          <button
            type="button"
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-menu"
            onClick={() => setIsMobileMenuOpen((open) => !open)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#EADFDD] bg-[#FFF4F2] text-[#4A3C39] shadow-[0_14px_34px_rgba(74,60,57,0.06)] md:hidden"
          >
            {isMobileMenuOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </header>

      <MobileMenu open={isMobileMenuOpen} onClose={closeMobileMenu} />
      <MobileCtaDock open={isMobileMenuOpen} onMenuOpen={() => setIsMobileMenuOpen(true)} />

      <main id="top" className="relative z-10 pb-28 md:pb-0">
        <section className="relative px-0 pb-18 pt-30 md:pt-32">
          <div className="mx-auto grid min-h-[calc(100svh-7rem)] w-[min(1200px,calc(100%-2rem))] items-center gap-12 md:w-[min(1200px,calc(100%-3rem))] lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.95fr)] lg:gap-16">
            <Reveal className="max-w-[38rem]">
              <div className="mb-7 inline-flex min-h-[2.3rem] items-center gap-3 rounded-full border border-[#EADFDD] bg-[#FFF4F2]/90 px-4 text-[0.72rem] font-semibold tracking-[0.02em] text-[#B88A82]">
                <span className="h-[0.55rem] w-[0.55rem] rounded-full bg-[#B88A82] shadow-[0_0_0_0_rgba(184,138,130,0.5)] animate-[pulse-dot_1.8s_ease-in-out_infinite]" />
                <span className="font-mono-tech">Your painting guide, one layer at a time</span>
              </div>

              <h1 className="mb-6 text-[clamp(3.5rem,8vw,6.35rem)] font-medium leading-[0.95] tracking-[-0.06em]">
                Upload a photo.
                <span className="mt-1 block italic text-[#9C8B88]">Get a plan you can actually paint.</span>
              </h1>

              <p className="max-w-[34rem] text-[1.12rem] leading-[1.7] text-[#756562]">
                <strong className="text-[#4A3C39]">
                  Paintscape turns any photograph into a step-by-step painting guide.
                </strong>{" "}
                It reads the colors, finds the shapes, and breaks everything down into simple layers - so your first
                brushstroke isn't a guess. Think of it as a patient teacher who's already figured out what goes where.
              </p>

              <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:flex-wrap">
                <a
                  href="#workflow"
                  className="inline-flex min-h-[3.35rem] items-center justify-center gap-2 rounded-full bg-[#4A3C39] px-7 text-[0.96rem] font-extrabold tracking-[-0.02em] text-[#FCF9F6] shadow-[0_14px_34px_rgba(74,60,57,0.06)] transition hover:-translate-y-0.5 hover:scale-[1.02] hover:bg-[#322825]"
                >
                  How it works
                  <ArrowRightIcon />
                </a>
                <a
                  href="#cta"
                  className="inline-flex min-h-[3.35rem] items-center justify-center gap-2 rounded-full border border-[#EADFDD] bg-[#FCF9F6]/80 px-7 text-[0.96rem] font-extrabold tracking-[-0.02em] text-[#4A3C39] transition hover:-translate-y-0.5 hover:scale-[1.02] hover:bg-[#FFF4F2]"
                >
                  <PlayIcon />
                  See it in action
                </a>
              </div>

              <ul className="mt-8 flex flex-wrap gap-3">
                {["No experience needed", "Real colors from your photo", "Step-by-step layers"].map((item) => (
                  <li
                    key={item}
                    className="font-mono-tech inline-flex min-h-8 items-center rounded-full border border-dashed border-[#B88A82]/35 bg-[#FCF9F6]/75 px-3 text-[0.72rem] font-medium tracking-[0.02em] text-[#9C8B88]"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </Reveal>

            <Reveal delay={140} className="relative mx-auto w-full max-w-[36rem] lg:max-w-[40rem]">
              <div className="font-mono-tech absolute left-4 top-4 z-10 text-[0.63rem] font-bold uppercase tracking-[0.18em] text-[#B88A82] md:left-6 md:top-6">
                Branch Study / Layer Map
              </div>

              <FloatingNote
                className="right-0 top-[12%] hidden md:block"
                eyebrow="7 layers"
                title="From bare paper to finished painting"
              />
              <FloatingNote
                className="bottom-[10%] left-0 hidden md:block"
                eyebrow="Your photo, simplified"
                title="Palette + strokes + order"
                delayed
              />

              <div className="space-y-3 pb-3 md:hidden">
                <FloatingNote eyebrow="7 layers" title="From bare paper to finished painting" mobile />
                <FloatingNote eyebrow="Your photo, simplified" title="Palette + strokes + order" mobile />
              </div>

              <HeroArtwork />
            </Reveal>
          </div>
        </section>

        <Reveal as="section" id="use-cases" className="scroll-mt-28 border-y border-dashed border-[#EADFDD] bg-[#FFF4F2]/60 py-16">
          <div className="mx-auto w-[min(1200px,calc(100%-2rem))] md:w-[min(1200px,calc(100%-3rem))]">
            <p className="font-mono-tech mb-7 text-center text-[0.74rem] font-semibold tracking-[0.02em] text-[#B88A82]">
              Built for people picking up a brush for the first time
            </p>
            <div className="flex flex-wrap justify-center gap-x-8 gap-y-5">
              {proofItems.map((item) => (
                <div
                  key={item.label}
                  className="inline-flex items-center gap-3 text-[0.94rem] font-extrabold tracking-[-0.04em] text-[#4A3C39]/80 sm:text-[1.08rem]"
                >
                  <ProofMark type={item.mark} />
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        <section id="what-you-get" className="scroll-mt-28 px-0 py-24">
          <div className="mx-auto w-[min(1200px,calc(100%-2rem))] md:w-[min(1200px,calc(100%-3rem))]">
            <Reveal className="mb-12 grid max-w-[50rem] gap-4">
              <p className="font-mono-tech text-[0.74rem] font-semibold tracking-[0.02em] text-[#B88A82]">
                What Paintscape does
              </p>
              <h2 className="text-[clamp(2.5rem,5vw,4rem)] font-medium leading-[1.02] tracking-[-0.05em]">
                It looks at your photo so you don't have to figure it out alone.
              </h2>
              <p className="max-w-[38rem] text-[1.05rem] leading-[1.75] text-[#756562]">
                Instead of staring at a photograph and wondering where to start, Paintscape gives you a clear map:
                which colors to mix, which shapes to paint first, and when to stop.
              </p>
            </Reveal>

            <div className="grid gap-8 md:grid-cols-2 xl:grid-cols-4">
              {featureItems.map((feature, index) => {
                const Icon = feature.icon;

                return (
                  <Reveal
                    key={feature.index}
                    delay={index * 80}
                    className="relative rounded-[1.85rem] border border-dashed border-[#EADFDD] bg-[#FCF9F6]/85 px-6 pb-7 pt-15 transition duration-200 hover:-translate-y-1.5 hover:border-[#B88A82]/35 hover:bg-[#FFF4F2]/95 hover:shadow-[0_24px_60px_rgba(74,60,57,0.1)]"
                  >
                    <div className="font-mono-tech absolute left-1/2 top-0 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-[#EADFDD] bg-[#FFF4F2] text-[0.82rem] font-bold tracking-[0.12em] text-[#B88A82]">
                      {feature.index}
                    </div>
                    <div className="mb-6 h-7 w-7 text-[#B88A82]">
                      <Icon />
                    </div>
                    <h3 className="mb-3 text-[1.7rem] font-extrabold tracking-[-0.04em]">{feature.title}</h3>
                    <p className="text-[0.97rem] leading-[1.75] text-[#756562]">{feature.description}</p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="workflow" className="scroll-mt-28 border-t border-dashed border-[#EADFDD] bg-[#FFF4F2]/75 py-24">
          <div className="mx-auto grid w-[min(1200px,calc(100%-2rem))] gap-14 md:w-[min(1200px,calc(100%-3rem))] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
            <Reveal className="grid gap-4">
              <p className="font-mono-tech text-[0.74rem] font-semibold tracking-[0.02em] text-[#B88A82]">
                How it works
              </p>
              <h2 className="text-[clamp(2.5rem,5vw,4rem)] font-medium leading-[1.02] tracking-[-0.05em]">
                Three steps from photograph to painting plan.
              </h2>
              <p className="max-w-[38rem] text-[1.05rem] leading-[1.75] text-[#756562]">
                Upload any photo you want to paint. Paintscape reads the image, extracts the palette, maps the
                composition, and gives you a guide you can prop up next to your easel. No drawing skill required -
                the app does the analysis, you do the painting.
              </p>
              <div className="pt-2">
                <a
                  href="#output"
                  className="inline-flex min-h-[3.35rem] items-center justify-center gap-2 rounded-full bg-[#4A3C39] px-7 text-[0.96rem] font-extrabold tracking-[-0.02em] text-[#FCF9F6] shadow-[0_14px_34px_rgba(74,60,57,0.06)] transition hover:-translate-y-0.5 hover:scale-[1.02] hover:bg-[#322825]"
                >
                  See what you get
                  <ArrowRightIcon />
                </a>
              </div>
            </Reveal>

            <div className="grid gap-4">
              {workflowSteps.map((step, index) => (
                <Reveal
                  key={step.index}
                  delay={index * 90}
                  className="grid gap-4 rounded-[1.5rem] border border-[#EADFDD] bg-[#FCF9F6]/85 p-6 shadow-[0_14px_34px_rgba(74,60,57,0.06)] sm:grid-cols-[auto_1fr]"
                >
                  <div className="font-mono-tech grid h-10 w-10 place-items-center rounded-full bg-[#F5EBE9] text-[0.76rem] font-bold tracking-[0.12em] text-[#B88A82]">
                    {step.index}
                  </div>
                  <div>
                    <h3 className="mb-2 text-[1.18rem] font-extrabold tracking-[-0.03em]">{step.title}</h3>
                    <p className="text-[0.96rem] leading-[1.7] text-[#756562]">{step.description}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>

          <Reveal
            as="div"
            id="output"
            delay={180}
            className="mx-auto mt-18 grid w-[min(1200px,calc(100%-2rem))] gap-8 md:w-[min(1200px,calc(100%-3rem))] md:grid-cols-2 xl:grid-cols-3"
          >
            <StatCard value="7" label="Painting layers mapped from bare paper to final details" />
            <StatCard value="100%" label="Works on your device - your photos stay with you" />
            <StatCard value="1" label="Photo is all you need to start painting today" />
          </Reveal>
        </section>

        <Reveal as="section" id="cta" className="scroll-mt-28 px-0 py-24">
          <div className="mx-auto w-[min(1200px,calc(100%-2rem))] md:w-[min(1200px,calc(100%-3rem))]">
            <div className="rounded-[2rem] border border-dashed border-[#B88A82]/35 bg-[linear-gradient(180deg,rgba(255,244,242,0.92),rgba(252,249,246,0.98)),radial-gradient(circle_at_top_right,rgba(245,235,233,0.7),transparent_30%)] px-6 py-10 shadow-[0_24px_60px_rgba(74,60,57,0.1)] md:px-10">
              <p className="font-mono-tech mb-4 text-[0.74rem] font-semibold tracking-[0.02em] text-[#B88A82]">
                Ready to try
              </p>
              <h2 className="mb-4 max-w-[55rem] text-[clamp(2.5rem,5vw,4rem)] font-medium leading-[1.02] tracking-[-0.05em]">
                Your next painting already has a plan inside the photograph. Paintscape finds it for you.
              </h2>
              <p className="max-w-[38rem] text-[1.05rem] leading-[1.75] text-[#756562]">
                Start with any photo - a holiday sunset, a vase of flowers, the view from your window. Upload it and
                get a clear, layered guide that takes the guesswork out of your first brushstroke.
              </p>

              <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:flex-wrap">
                <a
                  href="#cta"
                  className="inline-flex min-h-[3.35rem] items-center justify-center gap-2 rounded-full bg-[#4A3C39] px-7 text-[0.96rem] font-extrabold tracking-[-0.02em] text-[#FCF9F6] shadow-[0_14px_34px_rgba(74,60,57,0.06)] transition hover:-translate-y-0.5 hover:scale-[1.02] hover:bg-[#322825]"
                >
                  Try the demo
                </a>
                <a
                  href="#top"
                  className="inline-flex min-h-[3.35rem] items-center justify-center rounded-full border border-[#EADFDD] bg-[#FCF9F6]/80 px-7 text-[0.96rem] font-extrabold tracking-[-0.02em] text-[#4A3C39] transition hover:-translate-y-0.5 hover:scale-[1.02] hover:bg-[#FFF4F2]"
                >
                  Back to top
                </a>
              </div>
            </div>
          </div>
        </Reveal>
      </main>

      <footer id="footer" className="bg-[linear-gradient(180deg,#4A3C39_0%,#3D302D_100%)] pt-22 text-[#FCF9F6]">
        <div className="mx-auto grid w-[min(1200px,calc(100%-2rem))] gap-12 pb-16 md:w-[min(1200px,calc(100%-3rem))] md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <div>
            <a href="#top" className="mb-6 inline-flex items-center gap-3 font-extrabold tracking-[-0.04em]">
              <LogoMark />
              <span className="text-[1.2rem]">Paintscape</span>
            </a>
            <p className="max-w-[19rem] text-[0.96rem] leading-[1.75] text-[#FCF9F6]/65">
              A painting companion for people who haven't painted before. Upload a photo, get a guide, pick up a
              brush.
            </p>
          </div>

          {footerGroups.map((group) => (
            <div key={group.title}>
              <h3 className="font-mono-tech mb-5 text-[0.74rem] font-semibold tracking-[0.02em] text-[#B88A82]">
                {group.title}
              </h3>
              <ul className="space-y-3.5 text-[0.95rem] text-[#FCF9F6]/72">
                {group.items.map((item) => (
                  <li key={item.label}>
                    {"href" in item ? (
                      <a href={item.href} className="transition-colors hover:text-white">
                        {item.label}
                      </a>
                    ) : (
                      <span>{item.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mx-auto flex w-[min(1200px,calc(100%-2rem))] flex-col gap-4 border-t border-white/12 py-6 text-[0.84rem] text-[#FCF9F6]/50 md:w-[min(1200px,calc(100%-3rem))] md:flex-row md:items-center md:justify-between">
          <p>&copy; {new Date().getFullYear()} Paintscape. All rights reserved.</p>
          <div className="flex items-center gap-3">
            <span className="h-4 w-4 rounded-[0.2rem] bg-[#FCF9F6]/35 transition hover:-translate-y-0.5 hover:bg-white" />
            <span className="h-4 w-4 rounded-full bg-[#FCF9F6]/35 transition hover:-translate-y-0.5 hover:bg-white" />
            <span className="h-4 w-4 rotate-45 bg-[#FCF9F6]/35 transition hover:-translate-y-0.5 hover:bg-white" />
          </div>
        </div>
      </footer>
    </div>
  );
}

function MobileMenu({ open, onClose }) {
  return (
    <div
      id="mobile-menu"
      className={[
        "fixed inset-0 z-40 md:hidden",
        open ? "pointer-events-auto" : "pointer-events-none",
      ].join(" ")}
    >
      <div
        onClick={onClose}
        className={[
          "absolute inset-0 bg-[#4A3C39]/25 backdrop-blur-sm transition-opacity duration-300",
          open ? "opacity-100" : "opacity-0",
        ].join(" ")}
      />

      <div
        className={[
          "absolute inset-x-3 top-20 rounded-[2rem] border border-[#EADFDD] bg-[#FCF9F6]/96 p-5 shadow-[0_24px_60px_rgba(74,60,57,0.14)] backdrop-blur-xl transition-all duration-300",
          open ? "translate-y-0 opacity-100" : "-translate-y-4 opacity-0",
        ].join(" ")}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="font-mono-tech mb-2 text-[0.7rem] font-bold uppercase tracking-[0.18em] text-[#B88A82]">
              Mobile navigation
            </p>
            <h2 className="text-[1.8rem] font-medium leading-[1.02] tracking-[-0.05em]">
              Everything you need is one scroll away.
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#EADFDD] bg-[#FFF4F2]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="grid gap-3">
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={onClose}
              className="flex items-center justify-between rounded-[1.25rem] border border-[#EADFDD] bg-[#FFF4F2]/75 px-4 py-4 text-[1.02rem] font-bold tracking-[-0.03em] transition hover:border-[#B88A82]/35 hover:bg-[#FFF4F2]"
            >
              <span>{item.label}</span>
              <ArrowRightIcon />
            </a>
          ))}
        </div>

        <div className="mt-4 rounded-[1.4rem] border border-dashed border-[#B88A82]/30 bg-[#FCF9F6] p-4">
          <p className="font-mono-tech mb-2 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-[#B88A82]">
            Quick actions
          </p>
          <div className="grid gap-3">
            <a
              href="#cta"
              onClick={onClose}
              className="inline-flex min-h-[3.15rem] items-center justify-center rounded-full bg-[#4A3C39] px-5 text-[0.94rem] font-extrabold tracking-[-0.02em] text-[#FCF9F6]"
            >
              Try the demo
            </a>
            <a
              href="#workflow"
              onClick={onClose}
              className="inline-flex min-h-[3.15rem] items-center justify-center rounded-full border border-[#EADFDD] bg-[#FFF4F2]/80 px-5 text-[0.94rem] font-extrabold tracking-[-0.02em] text-[#4A3C39]"
            >
              See how it works
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function MobileCtaDock({ open, onMenuOpen }) {
  return (
    <div
      className={[
        "pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-transform duration-300 md:hidden",
        open ? "translate-y-full" : "translate-y-0",
      ].join(" ")}
    >
      <div className="pointer-events-auto mx-auto flex max-w-md items-center gap-2 rounded-[1.5rem] border border-[#EADFDD] bg-[#FCF9F6]/92 p-2 shadow-[0_24px_60px_rgba(74,60,57,0.16)] backdrop-blur-xl">
        <button
          type="button"
          onClick={onMenuOpen}
          className="inline-flex min-h-[3.15rem] flex-1 items-center justify-center gap-2 rounded-full border border-[#EADFDD] bg-[#FFF4F2] px-4 text-[0.92rem] font-extrabold tracking-[-0.02em] text-[#4A3C39]"
        >
          <MenuIcon />
          Menu
        </button>
        <a
          href="#cta"
          className="inline-flex min-h-[3.15rem] flex-[1.35] items-center justify-center gap-2 rounded-full bg-[#4A3C39] px-4 text-[0.92rem] font-extrabold tracking-[-0.02em] text-[#FCF9F6]"
        >
          Try the demo
          <ArrowRightIcon />
        </a>
      </div>
    </div>
  );
}

function AmbientBackground() {
  return (
    <svg
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <rect width="100" height="100" fill="#FCF9F6" />
      <g opacity="0.22" style={{ mixBlendMode: "multiply" }}>
        <path d="M-20,120 L40,-20 L60,-20 L0,120 Z" fill="#F5EBE9" />
        <path d="M20,120 L80,-20 L90,-20 L30,120 Z" fill="#F0E3E0" opacity="0.82" />
        <line
          x1="10"
          y1="90"
          x2="90"
          y2="10"
          stroke="#B88A82"
          strokeWidth="0.1"
          opacity="0.42"
          strokeDasharray="0.5 0.5"
        />
        <circle cx="70" cy="30" r="1.5" fill="#B88A82" opacity="0.24" />
        <circle cx="75" cy="25" r="0.8" fill="#B88A82" opacity="0.18" />
      </g>
    </svg>
  );
}

function LogoMark() {
  return (
    <span className="inline-flex h-[2.4rem] w-[2.4rem] items-center justify-center overflow-hidden rounded-[0.95rem] border border-[#EADFDD] bg-white shadow-[0_14px_34px_rgba(74,60,57,0.06)]">
      <svg viewBox="0 0 40 40" aria-hidden="true" className="h-full w-full scale-[1.08]">
        <path
          d="M20 6 C20 6 8 22 8 30 C8 37 13 42 20 42 C27 42 32 37 32 30 C32 22 20 6 20 6 Z"
          fill="#B88A82"
          opacity="0.6"
          style={{ mixBlendMode: "multiply" }}
        />
        <circle cx="20" cy="25" r="8" fill="none" stroke="#FFF4F2" strokeWidth="1.5" opacity="0.9" />
        <polygon points="12,17 28,17 20,33" fill="none" stroke="#4A3C39" strokeWidth="1.5" opacity="0.8" />
        <line x1="14" y1="19" x2="26" y2="31" stroke="#4A3C39" strokeWidth="1" opacity="0.5" />
      </svg>
    </span>
  );
}

function HeroArtwork() {
  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] border border-dashed border-[#B88A82]/35 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.75),transparent_35%),linear-gradient(180deg,rgba(255,244,242,0.96),rgba(245,235,233,0.92))] shadow-[0_32px_90px_rgba(74,60,57,0.12)] md:aspect-square">
      <div className="scan-line absolute inset-x-0 top-0 z-20 h-[2px] bg-[#B88A82]/65 shadow-[0_0_18px_rgba(184,138,130,0.8)]" />

      <div className="absolute inset-9 z-10 rounded-2xl border border-dashed border-[#B88A82]/25 transition-all duration-700 md:inset-16">
        <span className="absolute -left-[0.3rem] -top-[0.3rem] h-[0.6rem] w-[0.6rem] border border-[#B88A82] bg-[#FFF4F2]" />
        <span className="absolute -right-[0.3rem] -top-[0.3rem] h-[0.6rem] w-[0.6rem] border border-[#B88A82] bg-[#FFF4F2]" />
        <span className="absolute -bottom-[0.3rem] -left-[0.3rem] h-[0.6rem] w-[0.6rem] border border-[#B88A82] bg-[#FFF4F2]" />
        <span className="absolute -bottom-[0.3rem] -right-[0.3rem] h-[0.6rem] w-[0.6rem] border border-[#B88A82] bg-[#FFF4F2]" />
      </div>

      <svg viewBox="0 0 800 600" aria-hidden="true" className="h-full w-full scale-110 transition-transform duration-700 hover:scale-[1.16]">
        <defs>
          <filter id="react-hero-heavy-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="30" />
          </filter>
          <filter id="react-hero-soft-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>

        <g style={{ mixBlendMode: "multiply" }} filter="url(#react-hero-heavy-blur)" opacity="0.85">
          <circle cx="450" cy="250" r="150" fill="#F0E3E0" />
          <path d="M 300 400 Q 500 200 600 500 Z" fill="#F5EBE9" />
        </g>

        <g style={{ mixBlendMode: "multiply" }} opacity="0.6" filter="url(#react-hero-soft-blur)">
          <path d="M 460 380 C 550 360 600 290 560 220 C 500 270 470 330 460 380 Z" fill="#EADFDD" />
          <path d="M 390 280 C 310 250 260 180 300 130 C 350 170 380 230 390 280 Z" fill="#F0E3E0" />
        </g>

        <g style={{ mixBlendMode: "multiply" }}>
          <path
            d="M 430 520 Q 420 380 480 180"
            fill="none"
            stroke="#9C8B88"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path d="M 425 430 C 490 420 540 460 550 520 C 500 530 440 480 425 430 Z" fill="#B88A82" opacity="0.9" />
          <path d="M 422 350 C 350 330 280 360 250 420 C 310 440 370 400 422 350 Z" fill="#9C8B88" opacity="0.85" />
          <path d="M 435 280 C 510 260 560 200 540 140 C 480 180 450 230 435 280 Z" fill="#EADFDD" opacity="0.95" />
          <path d="M 478 185 C 480 110 520 60 560 70 C 550 130 510 160 478 185 Z" fill="#B88A82" opacity="0.8" />
        </g>
      </svg>
    </div>
  );
}

function FloatingNote({ eyebrow, title, className = "", delayed = false, mobile = false }) {
  return (
    <div
      className={[
        mobile
          ? "rounded-[1.25rem] border border-[#EADFDD]/90 bg-[#FCF9F6]/92 p-4 shadow-[0_14px_34px_rgba(74,60,57,0.06)]"
          : "note-float absolute min-w-44 rounded-[1.25rem] border border-[#EADFDD]/90 bg-[#FCF9F6]/88 p-4 shadow-[0_14px_34px_rgba(74,60,57,0.06)] backdrop-blur-xl",
        delayed ? "note-float-delayed" : "",
        className,
      ].join(" ")}
    >
      <span className="font-mono-tech mb-1 block text-[0.68rem] font-semibold tracking-[0.02em] text-[#B88A82]">
        {eyebrow}
      </span>
      <strong className="block text-[0.95rem] leading-[1.3] tracking-[-0.03em]">{title}</strong>
    </div>
  );
}

function ProofMark({ type }) {
  if (type === "circle") {
    return <span className="inline-block h-5 w-5 rounded-full bg-[#4A3C39]" aria-hidden="true" />;
  }

  if (type === "diamond") {
    return <span className="inline-block h-[1.1rem] w-[1.1rem] rotate-45 bg-[#4A3C39]" aria-hidden="true" />;
  }

  if (type === "pill") {
    return <span className="inline-block h-4 w-8 rounded-full bg-[#4A3C39]" aria-hidden="true" />;
  }

  if (type === "frame") {
    return <span className="inline-block h-5 w-5 rounded-[0.15rem] border-[3px] border-[#4A3C39]" aria-hidden="true" />;
  }

  return (
    <span className="relative inline-block h-4 w-7" aria-hidden="true">
      <span className="absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-[#4A3C39]" />
      <span className="absolute right-0 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-[#4A3C39]" />
    </span>
  );
}

function StatCard({ value, label }) {
  return (
    <div>
      <div className="text-[clamp(4rem,7vw,5.6rem)] font-medium leading-[0.95] tracking-[-0.07em]">{value}</div>
      <div className="my-5 h-px w-full max-w-48 bg-[#B88A82]/25" />
      <p className="font-mono-tech max-w-64 text-[0.74rem] font-medium tracking-[0.02em] leading-[1.7] text-[#9C8B88]">
        {label}
      </p>
    </div>
  );
}

function Reveal({ as: Component = "div", children, className = "", delay = 0, ...props }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;

    if (!node) {
      return undefined;
    }

    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) {
            return;
          }

          setVisible(true);
          observer.unobserve(entry.target);
        });
      },
      {
        rootMargin: "0px 0px -12% 0px",
        threshold: 0.18,
      }
    );

    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <Component
      ref={ref}
      className={["reveal", visible ? "is-visible" : "", className].join(" ").trim()}
      style={delay ? { "--reveal-delay": `${delay}ms` } : undefined}
      {...props}
    >
      {children}
    </Component>
  );
}

function IconBase({ children }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <span className="h-[1.05rem] w-[1.05rem]">
      <IconBase>
        <path d="M5 12h14" />
        <path d="m12 5 7 7-7 7" />
      </IconBase>
    </span>
  );
}

function PlayIcon() {
  return (
    <span className="h-[1.05rem] w-[1.05rem] text-[#B88A82]">
      <IconBase>
        <circle cx="12" cy="12" r="9" />
        <path d="m10 8 6 4-6 4z" fill="currentColor" stroke="none" />
      </IconBase>
    </span>
  );
}

function MenuIcon() {
  return (
    <span className="h-[1.05rem] w-[1.05rem]">
      <IconBase>
        <path d="M4 7h16" />
        <path d="M4 12h16" />
        <path d="M4 17h16" />
      </IconBase>
    </span>
  );
}

function CloseIcon() {
  return (
    <span className="h-[1.05rem] w-[1.05rem]">
      <IconBase>
        <path d="m6 6 12 12" />
        <path d="M18 6 6 18" />
      </IconBase>
    </span>
  );
}

function GridIcon() {
  return (
    <IconBase>
      <path d="M4 8h16M4 12h16M4 16h16M8 4v16M16 4v16" />
    </IconBase>
  );
}

function TargetIcon() {
  return (
    <IconBase>
      <path d="M12 3c4.2 0 7.5 3.1 7.5 7s-3.3 7-7.5 7-7.5-3.1-7.5-7 3.3-7 7.5-7Z" />
      <path d="M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z" />
      <path d="M12 17v4M8 19h8" />
    </IconBase>
  );
}

function BrushTrailIcon() {
  return (
    <IconBase>
      <path d="M5 18 9 8l4 6 3-7 3 11" />
    </IconBase>
  );
}

function FrameSheetIcon() {
  return (
    <IconBase>
      <path d="M5 6h14v12H5z" />
      <path d="M9 10h6M9 14h4" />
    </IconBase>
  );
}
