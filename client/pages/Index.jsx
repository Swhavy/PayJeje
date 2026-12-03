import React from "react";
import Navbar from "../components/Navbar";
import Hero from "../components/Hero";
import Partners from "../components/Partners";
import Stats from "../components/Stats";
import Features from "../components/Features";
import HowItWorks from "../components/HowItWorks";
import Pricing from "../components/Pricing";
import AppShowcase from "../components/AppShowcase";
import Testimonials from "../components/Testimonials";
import CTA from "../components/CTA";
import Footer from "../components/Footer";
import "../index.css";

export default function HomePage() {
  return (
    <div className="dark pw-app-canvas min-h-screen text-foreground selection:bg-brand-500 selection:text-brand-foreground">
      {/* 1. Navigation */}
      <Navbar />

      {/* 2. Hero viewport area */}
      <Hero />

      {/* 3. Supported Networks & Settlement Rails */}
      <Partners />

      {/* 4. Prelaunch Highlights */}
      <Stats />

      {/* 5. Features asymmetric bento grid */}
      <Features />

      {/* 6. Process timeline */}
      <HowItWorks />

      {/* 7. Transparent fees & KYC tier limits */}
      <Pricing />

      {/* 8. Interactive device preview */}
      <AppShowcase />

      {/* 8. Prelaunch Early Access Roadmap */}
      <Testimonials />

      {/* 9. Early Access CTA section */}
      <CTA />

      {/* 10. Brand footer */}
      <Footer />
    </div>
  );
}
