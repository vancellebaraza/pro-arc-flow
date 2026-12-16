import { createFileRoute, Link } from "@tanstack/react-router";
import { SERVICES } from "@/lib/services";
import { Logo } from "@/components/Logo";
import { ArrowRight, Menu, ShieldCheck, ClipboardList, BarChart3 } from "lucide-react";
import Footer from "@/components/ui/footer";

import { useRef, useState } from "react";
import ClassicLanding from "@/components/classic/Landing";
import { renderedReleased, useReleased } from "@/lib/release";
import { useHeroDepth } from "@/lib/useHeroDepth";
import { UpdatePill } from "@/components/UpdatePill";
import { UpdateMenuItem } from "@/components/UpdateMenuItem";
import { useReveal } from "@/lib/useReveal";
import { HeroPicture, HERO_SIZES, heroSrcSet } from "@/components/HeroPicture";
import { warmLoginHero } from "@/lib/loginHero";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import WhatsAppButton from "@/components/WhatsAppButton2";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "FusionPro — Property Operations Platform" },
      { name: "author", content: "Vancelle Baraza" },
      {
        name: "description",
        content:
          "FusionPro property service operations platform by Vancelle Baraza: electrical, plumbing, landscaping, painting, property management, tank cleaning.",
      },
    ],
    links: renderedReleased()
      ? [
          {
            rel: "preload",
            as: "image",
            type: "image/avif",
            imageSrcSet: heroSrcSet("avif"),
            imageSizes: HERO_SIZES,
            fetchPriority: "high",
          },
        ]
      : [],
  }),
  component: LandingPage,
});

function LandingPage() {
  return useReleased() ? <Landing /> : <ClassicLanding />;
}

function Landing() {
  const heroRef = useRef<HTMLElement>(null);
  const heroBgRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  useHeroDepth({ hero: heroRef, photo: heroBgRef, dim: dimRef, copy: copyRef, shadow: shadowRef });
  useReveal(pageRef);

  const [selectedService, setSelectedService] = useState<(typeof SERVICES)[number] | null>(null);

  const [open, setOpen] = useState(false);
  const [inquiryService, setInquiryService] = useState<{ key: string; label: string } | null>(null);
  const [inquiryName, setInquiryName] = useState("");
  const [inquiryEmail, setInquiryEmail] = useState("");
  const [inquiryPhone, setInquiryPhone] = useState("");
  const [inquiryMessage, setInquiryMessage] = useState("");
  const [inquirySubmitting, setInquirySubmitting] = useState(false);

  async function submitInquiry() {
    if (!inquiryService) return;
    if (!inquiryName.trim() || (!inquiryEmail.trim() && !inquiryPhone.trim())) {
      toast.error("Please provide your name and at least an email or phone number.");
      return;
    }
    setInquirySubmitting(true);
    const { error } = await supabase.from("inquiries").insert({
      service_key: inquiryService.key,
      name: inquiryName.trim(),
      email: inquiryEmail.trim() || null,
      phone: inquiryPhone.trim() || null,
      message: inquiryMessage.trim() || null,
    });
    setInquirySubmitting(false);
    if (error) {
      toast.error("Could not send your inquiry. Please try again.");
      return;
    }
    const phoneNumber = "254106910483";
    const message = encodeURIComponent(
      `Hello FusionPro, I am ${inquiryName.trim()} and I would like to enquire about ${inquiryService.label}. Email: ${inquiryEmail.trim() || "not provided"}. Phone: ${inquiryPhone.trim() || "not provided"}. Message: ${inquiryMessage.trim() || "No additional details."}`,
    );

    toast.success("Thank you! We'll be in touch shortly.");
    setInquiryService(null);
    setInquiryName("");
    setInquiryEmail("");
    setInquiryPhone("");
    setInquiryMessage("");
    window.open(`https://wa.me/${phoneNumber}?text=${message}`, "_blank", "noopener,noreferrer");
  }

  const openService = (service: (typeof SERVICES)[number]) => {
    setSelectedService(service);
    setOpen(true);
  };
  return (
    <div ref={pageRef} className="public-type min-h-screen overflow-x-clip bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          {/* Logo */}
          <Link to="/" className="flex items-center">
            <Logo className="h-16 w-auto sm:h-20" />
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden items-center gap-6 text-sm md:flex">
            <UpdatePill publicSite />
            <a href="#services" className="text-muted-foreground transition hover:text-foreground">
              Services
            </a>

            <Link to="/gallery" className="text-muted-foreground transition hover:text-foreground">
              Gallery
            </Link>

            <Link to="/about" className="text-muted-foreground transition hover:text-foreground">
              About
            </Link>

            <Link
              to="/auth"
              onPointerEnter={warmLoginHero}
              onFocus={warmLoginHero}
              onTouchStart={warmLoginHero}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
            >
              Sign in
              <ArrowRight className="h-4 w-4" />
            </Link>
          </nav>

          {/* Mobile Navigation */}
          <div className="md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Open navigation menu">
                  <Menu className="h-6 w-6" />
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-48">
                <UpdateMenuItem />
                <DropdownMenuItem asChild>
                  <a href="#services" className="w-full">
                    Services
                  </a>
                </DropdownMenuItem>

                <DropdownMenuItem asChild>
                  <Link to="/gallery" className="w-full">
                    Gallery
                  </Link>
                </DropdownMenuItem>

                <DropdownMenuItem asChild>
                  <Link to="/about" className="w-full">
                    About
                  </Link>
                </DropdownMenuItem>

                <DropdownMenuItem asChild>
                  <Link
                    to="/auth"
                    onPointerEnter={warmLoginHero}
                    onFocus={warmLoginHero}
                    onTouchStart={warmLoginHero}
                    className="flex w-full items-center justify-between"
                  >
                    Sign in
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* The hero stays put while Services slides up over it; the wrapper ends that after Services. */}
      <div className="relative">
      {/* one screen tall, below the 4rem header */}
      <section ref={heroRef} className="hero-stack relative flex min-h-[calc(100svh-4rem)] items-center portrait:max-lg:items-start overflow-hidden bg-background">
        <div ref={heroBgRef} className="hero-depth-photo pointer-events-none absolute">
          <HeroPicture alt="Engineer on site" />
        </div>
        <div className="hero-scrim pointer-events-none absolute inset-0" />
        <div ref={dimRef} className="pointer-events-none absolute inset-0 bg-black opacity-0" />

        <div ref={copyRef} className="relative z-10 mx-auto w-full max-w-6xl px-6 pt-[clamp(1.25rem,6svh,5rem)] pb-[calc(clamp(1.25rem,6svh,5rem)+var(--sheet))]">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
            <div className="hero-rise relative">
              <p className="text-[clamp(0.7rem,0.6rem+0.4vw,0.8125rem)] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                FusionPro limited · Repairs & Renovations
              </p>
              <h1 className="mt-[clamp(0.5rem,2svh,1rem)] max-w-3xl text-[clamp(1.9rem,min(0.75rem+4.4vw,8svh),5rem)] leading-[1.02]">
                Your trusted partner for repairs, renovations, and property improvement.
              </h1>
              <p className="mt-[clamp(0.75rem,3svh,1.5rem)] max-w-2xl text-[clamp(0.9375rem,0.85rem+0.35vw,1.125rem)] leading-relaxed text-muted-foreground">
                FusionPro Limited delivers reliable repair, maintenance,renovation, and home
                improvement services for home owners,landlords,businesses, and property managers.
                From small fixes to complete renovations, we handle every project with quality
                craftsmanship and attention to detail.
              </p>
              <div className="mt-[clamp(1rem,5svh,2.5rem)] flex flex-wrap gap-3">
                <Link
                  to="/auth"
                  onPointerEnter={warmLoginHero}
                  onFocus={warmLoginHero}
                  onTouchStart={warmLoginHero}
                  className="inline-flex items-center gap-2 rounded-md bg-primary text-primary-foreground px-5 py-3 text-sm font-medium hover:opacity-90 transition"
                >
                  Get started <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#services"
                  className="inline-flex items-center rounded-md border border-border bg-background px-5 py-3 text-sm font-medium hover:bg-accent transition"
                >
                  View services
                </a>
              </div>
            </div>
            <div className="hidden lg:block" />
          </div>
        </div>
      </section>

      <section id="services" className="hero-sheet relative z-10 scroll-mt-16 bg-surface outline-none">
        <div ref={shadowRef} className="hero-sheet-shadow" aria-hidden />
        <div className="mx-auto max-w-7xl px-6 py-[clamp(2.5rem,7svh,5rem)]">
          <div className="flex items-end justify-between flex-wrap gap-4">
            <div>
              <h2 data-reveal data-scroll-anchor className="tracking-tight">Services</h2>
              <p data-reveal className="mt-2 text-muted-foreground">
                End-to-end coverage across property operations.
              </p>
            </div>
          </div>
          <div className="mt-[clamp(1.25rem,4svh,2.5rem)] grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {SERVICES.map((s) => (
              <div key={s.key} data-reveal className="grid">
              <article
                onClick={() => openService(s)}
                className="group min-w-0 cursor-pointer overflow-hidden rounded-xl border bg-card transition hover:border-foreground/30 hover:-translate-y-1 hover:shadow-xl"
              >
                <div className="relative aspect-[16/10] overflow-hidden lg:aspect-auto lg:h-[clamp(9rem,24svh,13rem)]">
                  <img
                    src={s.image}
                    alt={s.label}
                    width={1024}
                    height={640}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-3 flex items-center gap-2 text-background">
                    <div className="grid h-8 w-8 place-items-center rounded-md bg-background/15 backdrop-blur">
                      <s.icon className="h-4 w-4" />
                    </div>
                    <h3 className="font-medium drop-shadow">{s.label}</h3>
                  </div>
                </div>
                <div className="p-5">
                  <p className="text-sm text-muted-foreground leading-relaxed">{s.desc}</p>
                  <div className="mt-4 flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        setInquiryService({ key: s.key, label: s.label });
                      }}
                    >
                      Enquire Now
                    </Button>
                  </div>
                </div>
              </article>
              </div>
            ))}
          </div>
        </div>
      </section>
      </div>

      {/* <section id="about" className="border-t">
        <div className="mx-auto max-w-6xl px-6 py-20 grid md:grid-cols-3 gap-10">
          <div className="md:col-span-1">
            <h2 className="text-2xl md:text-3xl font-semibold tracking-tight">About</h2>
            <p className="mt-3 text-muted-foreground">
              Built for FusionPro Limited &apos; multi-trade operations team.
            </p>
          </div>
          <div className="md:col-span-2 grid sm:grid-cols-3 gap-6">
            {[
              {
                icon: ClipboardList,
                t: "Structured intake",
                d: "Clients submit requests with details and images. Engineers receive and inspect.",
              },
              {
                icon: ShieldCheck,
                t: "Quote & approve",
                d: "Excel-style quotation tables, client approval, admin scheduling.",
              },
              {
                icon: BarChart3,
                t: "Track & report",
                d: "Progress stages, quoted vs actual costs, PDF & CSV exports.",
              },
            ].map((x) => (
              <div key={x.t} className="rounded-xl border bg-card p-5">
                <x.icon className="h-5 w-5" />
                <h3 className="mt-3 font-medium">{x.t}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{x.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section> */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="public-type max-w-3xl p-0 overflow-hidden">
          {selectedService && (
            <>
              <img
                src={selectedService.image}
                alt={selectedService.label}
                className="h-72 w-full object-cover"
              />

              <div className="p-6">
                <DialogHeader>
                  <DialogTitle className="text-2xl">{selectedService.label}</DialogTitle>
                </DialogHeader>

                <p className="mt-4 text-muted-foreground leading-7">{selectedService.desc}</p>

                {/* Optional extra details */}
                <div className="mt-6 flex items-center gap-2">
                  <selectedService.icon className="h-5 w-5 text-primary" />
                  <span className="font-medium">FusionPro Services</span>
                </div>

                <div className="mt-8 flex justify-end">
                  <button
                    onClick={() => setOpen(false)}
                    className="rounded-md bg-primary px-5 py-2 text-primary-foreground hover:opacity-90"
                  >
                    ← Back
                  </button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={inquiryService !== null} onOpenChange={(o) => !o && setInquiryService(null)}>
        <DialogContent className="public-type">
          <DialogHeader>
            <DialogTitle>Enquire about {inquiryService?.label}</DialogTitle>
            <DialogDescription>
              Tell us a bit about what you need and we'll get back to you.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="inquiry-name">Name</Label>
              <Input
                id="inquiry-name"
                value={inquiryName}
                onChange={(e) => setInquiryName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inquiry-email">Email</Label>
              <Input
                id="inquiry-email"
                type="email"
                value={inquiryEmail}
                onChange={(e) => setInquiryEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inquiry-phone">Phone</Label>
              <Input
                id="inquiry-phone"
                value={inquiryPhone}
                onChange={(e) => setInquiryPhone(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inquiry-message">Message (optional)</Label>
              <Textarea
                id="inquiry-message"
                value={inquiryMessage}
                onChange={(e) => setInquiryMessage(e.target.value)}
                rows={3}
              />
            </div>
            <Button onClick={submitInquiry} disabled={inquirySubmitting} className="w-full">
              {inquirySubmitting ? "Sending…" : "Send Enquiry"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      

      <Footer />

      <WhatsAppButton />
    </div>
  );
}
