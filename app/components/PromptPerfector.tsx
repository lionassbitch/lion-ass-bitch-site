"use client";

import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  EXAMPLE_DRAFTS,
  PROMPT_TARGETS,
  perfectPrompt,
  type PerfectResult,
  type PromptTarget,
} from "../lib/prompt-perfector";

const TARGET_LABELS: Record<PromptTarget, string> = {
  auto: "Auto-detect",
  general: "General",
  image: "Image",
  video: "Video",
  code: "Code",
  writing: "Writing",
  analysis: "Analysis",
};

const SCORE_LABELS: { key: keyof PerfectResult["scoreBefore"]; label: string }[] = [
  { key: "goal", label: "Goal" },
  { key: "specificity", label: "Specificity" },
  { key: "constraints", label: "Constraints" },
  { key: "format", label: "Format" },
  { key: "audience", label: "Audience" },
  { key: "success", label: "Finish line" },
  { key: "context", label: "Context" },
];

export default function PromptPerfector() {
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState<PromptTarget>("auto");
  const [audience, setAudience] = useState("");
  const [constraints, setConstraints] = useState("");
  const [tone, setTone] = useState("");
  const [error, setError] = useState("");
  const [copyError, setCopyError] = useState("");
  const [result, setResult] = useState<PerfectResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const canSubmit = draft.trim().length >= 8;

  const scoreDelta = useMemo(() => {
    if (!result) return 0;
    return result.scoreAfter.total - result.scoreBefore.total;
  }, [result]);

  function runEngine(nextDraft = draft) {
    setCopied(false);
    try {
      const next = perfectPrompt({
        draft: nextDraft,
        target,
        audience,
        constraints,
        tone,
      });
      setResult(next);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The engine could not read that draft.");
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    runEngine();
  }

  function onDraftKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      runEngine();
    }
  }

  async function copyPerfected() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.perfected);
      setCopied(true);
      setCopyError("");
    } catch {
      setCopied(false);
      setCopyError("Copy failed. Select the perfected prompt and copy it yourself.");
    }
  }

  function iterate() {
    if (!result) return;
    setDraft(result.perfected);
    runEngine(result.perfected);
  }

  return (
    <div className="perfector">
      <form className="perfectorForm" onSubmit={onSubmit}>
        <div className="perfectorField">
          <label htmlFor="pp-draft">Draft prompt</label>
          <textarea
            id="pp-draft"
            name="draft"
            rows={8}
            value={draft}
            placeholder="Paste the rough brief. The engine will name what is missing and write a prompt a model can follow."
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError("");
            }}
            onKeyDown={onDraftKey}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? "pp-error" : "pp-hint"}
          />
          <p className="perfectorHint" id="pp-hint">
            Ctrl or ⌘ + Enter runs the engine. Nothing leaves this page.
          </p>
        </div>

        <div className="perfectorExamples" role="group" aria-label="Example drafts">
          {EXAMPLE_DRAFTS.map((example) => (
            <button
              key={example.id}
              type="button"
              className="perfectorChip"
              onClick={() => {
                setDraft(example.draft);
                setTarget(example.target);
                setResult(null);
                setError("");
                setCopyError("");
                setCopied(false);
              }}
            >
              {example.label}
            </button>
          ))}
        </div>

        <div className="perfectorGrid">
          <div className="perfectorField">
            <label htmlFor="pp-target">Target</label>
            <select
              id="pp-target"
              value={target}
              onChange={(event) => setTarget(event.target.value as PromptTarget)}
            >
              {PROMPT_TARGETS.map((value) => (
                <option key={value} value={value}>
                  {TARGET_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="perfectorField">
            <label htmlFor="pp-audience">Audience</label>
            <input
              id="pp-audience"
              value={audience}
              placeholder="Who is this for?"
              onChange={(event) => setAudience(event.target.value)}
            />
          </div>
          <div className="perfectorField">
            <label htmlFor="pp-tone">Tone</label>
            <input
              id="pp-tone"
              value={tone}
              placeholder="Voice, mood, or style"
              onChange={(event) => setTone(event.target.value)}
            />
          </div>
        </div>

        <div className="perfectorField">
          <label htmlFor="pp-constraints">Constraints</label>
          <input
            id="pp-constraints"
            value={constraints}
            placeholder="Limits, required facts, what to leave out"
            onChange={(event) => setConstraints(event.target.value)}
          />
        </div>

        {error ? (
          <p className="perfectorError" id="pp-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="perfectorActions">
          <button className="btn btn--solid" type="submit" disabled={!canSubmit}>
            Perfect the prompt
          </button>
          <button
            className="btn btn--ghost"
            type="button"
            onClick={() => {
              setDraft("");
              setAudience("");
              setConstraints("");
              setTone("");
              setTarget("auto");
              setResult(null);
              setError("");
              setCopyError("");
              setCopied(false);
            }}
          >
            Clear
          </button>
        </div>
      </form>

      <section className="perfectorResult" aria-live="polite" aria-labelledby="pp-result-title">
        <h2 id="pp-result-title" className="sectionTitle">
          {result ? "The perfected brief" : "Waiting on a draft"}
        </h2>

        {!result ? (
          <p className="sectionKicker">
            Run a draft to see the score, the findings, and the rewritten prompt.
          </p>
        ) : (
          <>
            <div className="perfectorScores">
              <article>
                <p className="eyebrow">Before</p>
                <strong>{result.scoreBefore.total}</strong>
              </article>
              <article>
                <p className="eyebrow">After</p>
                <strong>{result.scoreAfter.total}</strong>
              </article>
              <article>
                <p className="eyebrow">Lift</p>
                <strong>{scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}</strong>
              </article>
              <article>
                <p className="eyebrow">Target</p>
                <strong className="perfectorTarget">{TARGET_LABELS[result.target]}</strong>
              </article>
            </div>

            <ul className="perfectorMeters">
              {SCORE_LABELS.map((item) => (
                <li key={item.key}>
                  <span>{item.label}</span>
                  <meter
                    min={0}
                    max={100}
                    value={result.scoreAfter[item.key]}
                    aria-label={`${item.label} after`}
                  />
                  <b>
                    {result.scoreBefore[item.key]} → {result.scoreAfter[item.key]}
                  </b>
                </li>
              ))}
            </ul>

            {result.findings.length > 0 ? (
              <ol className="perfectorFindings">
                {result.findings.map((finding) => (
                  <li key={finding.id} data-severity={finding.severity}>
                    <span>{finding.severity}</span>
                    <strong>{finding.title}</strong>
                    <p>{finding.detail}</p>
                  </li>
                ))}
              </ol>
            ) : null}

            <div className="perfectorOutput">
              <div className="perfectorOutput__head">
                <p className="eyebrow">Perfected prompt</p>
                <div className="perfectorActions">
                  <button className="btn btn--solid" type="button" onClick={copyPerfected}>
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button className="btn btn--ghost" type="button" onClick={iterate}>
                    Perfect again
                  </button>
                </div>
              </div>
              {copyError ? (
                <p className="perfectorError" role="alert">
                  {copyError}
                </p>
              ) : null}
              <pre tabIndex={0}>{result.perfected}</pre>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
