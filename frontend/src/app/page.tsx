import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { LandingHeader } from "@/components/landing/header";
import { Pricing } from "@/components/landing/pricing";
import { RevealOnScroll } from "@/components/landing/reveal";
import { SourceTabs } from "@/components/landing/source-tabs";
import { Benefits, CtaBand, Faq, Features, Footer, LibraryBand, Profiles, SourcesStrip } from "@/components/landing/sections";
import { HowItWorks } from "@/components/landing/how-it-works";
import { TeamShowcase } from "@/components/landing/team-showcase";
import { ScrollProgress } from "@/components/landing/scroll-progress";

export const metadata: Metadata = {
  title: "ResearchMind AI : comprendre vos sources de recherche",
  description: "Importez vos articles, vidéos et documents, posez vos questions, et retrouvez chaque réponse avec sa source exacte.",
};

// Page d'accueil publique. Les personnes connectées sont redirigées vers leurs projets (middleware).
export default function Home() {
  return (
    <main className="min-h-screen overflow-x-clip bg-white dark:bg-dark-primary">
      <ScrollProgress />
      <LandingHeader />
      <Hero />
      <SourcesStrip />
      <HowItWorks />
      <Features />
      <SourceTabs />
      <Benefits />
      <TeamShowcase />
      <LibraryBand />
      <Profiles />
      <Pricing />
      <Faq />
      <CtaBand />
      <Footer />
      <RevealOnScroll />
    </main>
  );
}
