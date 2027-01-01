import type { Metadata } from "next";
import PromptPerfector from "../components/PromptPerfector";
import "./perfector.css";

export const metadata: Metadata = {
  title: "Prompt Perfector",
  description:
    "A local prompt engine that scores a rough brief, names what is missing, and rewrites it into a prompt a model can follow.",
  alternates: { canonical: "/perfector" },
};

export default function PerfectorPage() {
  return (
    <div className="page">
      <header className="masthead">
        <span className="eyebrow">LABrynth / Prompt Perfector Engine</span>
        <h1>
          Rough brief in.<br />
          <i>Working prompt out.</i>
        </h1>
        <p className="lede">
          Paste a draft. The engine scores the goal, the specifics, the constraints,
          and the finish line, then writes a structured prompt. It runs on this page.
          Your words stay here.
        </p>
        <div className="masthead__meta">
          <span>Local engine</span>
          <span>No account</span>
          <span>Image · video · code · writing · analysis</span>
        </div>
      </header>

      <section className="section wrap">
        <PromptPerfector />
      </section>
    </div>
  );
}
