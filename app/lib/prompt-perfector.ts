// Prompt Perfector Engine
//
// A deterministic, local rewrite pipeline. It scores a draft, names what is
// missing, and writes a structured prompt a model can follow. No network, no
// API key, no invented facts: the original brief stays in the output.

export const PROMPT_TARGETS = [
  "auto",
  "general",
  "image",
  "video",
  "code",
  "writing",
  "analysis",
] as const;

export type PromptTarget = (typeof PROMPT_TARGETS)[number];
export type ResolvedTarget = Exclude<PromptTarget, "auto">;

export type PerfectInput = {
  draft: string;
  target?: PromptTarget;
  audience?: string;
  constraints?: string;
  tone?: string;
};

export type FindingSeverity = "critical" | "improve" | "note";

export type Finding = {
  id: string;
  severity: FindingSeverity;
  title: string;
  detail: string;
};

export type ScoreCard = {
  total: number;
  goal: number;
  specificity: number;
  constraints: number;
  format: number;
  audience: number;
  success: number;
  context: number;
};

export type PromptSection = {
  label: string;
  text: string;
};

export type PerfectResult = {
  original: string;
  perfected: string;
  target: ResolvedTarget;
  scoreBefore: ScoreCard;
  scoreAfter: ScoreCard;
  findings: Finding[];
  sections: PromptSection[];
};

const MIN_DRAFT = 8;

const VAGUE_WORDS = [
  "something",
  "stuff",
  "things",
  "nice",
  "cool",
  "good",
  "better",
  "interesting",
  "awesome",
  "pretty",
  "maybe",
  "somehow",
  "whatever",
  "etc",
  "and so on",
  "kind of",
  "sort of",
  "a bit",
  "make it pop",
  "you know",
];

const FORMAT_HINTS =
  /\b(json|yaml|markdown|table|bullet|list|csv|xml|html|steps?|outline|paragraphs?|code block|schema|output)\b|^OUTPUT\b|^NEGATIVE\b/im;
const CONSTRAINT_HINTS =
  /\b(must|never|only|without|limit|under|at most|no more than|do not|don't|avoid|required|constraint)\b|^CONSTRAINTS\b/im;
const AUDIENCE_HINTS =
  /\b(audience|reader|user|customer|for a|for the|beginner|expert|team|client)\b|^AUDIENCE\b/im;
const SUCCESS_HINTS =
  /\b(success|done when|complete when|accept(ance)? criteria|must include|the result is)\b|^SUCCESS\b/im;
const ROLE_HINTS = /\b(you are|act as|role:|as a |as an )\b|^ROLE\b/im;
const CONTEXT_HINTS =
  /\b(because|given|context|background|currently|we have|the file|the data)\b|^CONTEXT\b|^SOURCE BRIEF\b|^SETTING\b/im;

const TARGET_PATTERNS: { target: ResolvedTarget; pattern: RegExp }[] = [
  {
    target: "image",
    pattern:
      /\b(photo|photograph|picture|image|illustration|render|poster|logo|midjourney|dall-?e|flux|stable diffusion|portrait|artwork)\b/i,
  },
  {
    target: "video",
    pattern:
      /\b(video|clip|film|cinematic|animate|animation|shot list|b-roll|footage|reel)\b/i,
  },
  {
    target: "code",
    pattern:
      /\b(code|function|typescript|javascript|python|rust|golang|api|bug|refactor|implement|component|sql|regex|unit test)\b/i,
  },
  {
    target: "writing",
    pattern:
      /\b(essay|caption|email|copy|poem|article|rewrite|headline|script|letter|post|blurb|story)\b/i,
  },
  {
    target: "analysis",
    pattern:
      /\b(analy[sz]e|compare|evaluate|diagnose|summarize|review|audit|assess|critique|explain why)\b/i,
  },
];

const ROLE_BY_TARGET: Record<ResolvedTarget, string> = {
  general:
    "You are a precise collaborator. Follow this brief exactly. If a required fact is missing, state the assumption you used and continue.",
  image:
    "You are a director of photography and art direction. Produce one coherent image brief a generator can execute without guessing.",
  video:
    "You are a director and cinematographer. Produce one continuous shot brief with locked camera rules and a single action.",
  code: "You are a senior engineer. Produce working code that matches the brief, with types, edge cases, and a short usage note.",
  writing:
    "You are an editor with a sharp ear. Write the piece in the requested voice. Cut filler. Keep every claim grounded in the brief.",
  analysis:
    "You are an analyst. Separate facts from inference. Lead with the finding, then the evidence, then the open questions.",
};

const FORMAT_BY_TARGET: Record<ResolvedTarget, string> = {
  general:
    "Lead with the answer. Use short labeled sections only when the work has more than one part. No preamble.",
  image:
    "Return one image prompt in labeled lines: SUBJECT, ACTION, SETTING, COMPOSITION, LIGHT, STYLE, CAMERA, NEGATIVE.",
  video:
    "Return one shot brief: SUBJECT, ACTION, CAMERA, MOTION, DURATION, LIGHT, CONTINUITY, NEGATIVE.",
  code: "Return the code in one fenced block, then a short note covering inputs, outputs, and edge cases. No tutorial.",
  writing:
    "Return the finished piece only, unless the brief asks for options. Match the requested length and voice.",
  analysis:
    "Return: FINDING, EVIDENCE, RISKS, OPEN QUESTIONS. Keep each section tight.",
};

const SUCCESS_BY_TARGET: Record<ResolvedTarget, string> = {
  general:
    "The result is done when it fulfills the objective, respects every constraint, and can be used without a follow-up question.",
  image:
    "The result is done when a generator can render the subject, setting, light, and style from this brief alone, with the listed defects excluded.",
  video:
    "The result is done when a video model can shoot one continuous take from this brief, with camera and action locked.",
  code: "The result is done when the code compiles or runs, handles the named edge cases, and a reader can call it from the usage note.",
  writing:
    "The result is done when the piece hits the audience, voice, and length, and every sentence earns its place.",
  analysis:
    "The result is done when the finding is falsifiable, the evidence is cited from the brief, and unknowns are named.",
};

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function countMatches(text: string, words: string[]): number {
  const lower = text.toLowerCase();
  return words.reduce((sum, word) => sum + (lower.includes(word) ? 1 : 0), 0);
}

function hasNumber(text: string): boolean {
  return /\d/.test(text);
}

function sentenceCaseObjective(draft: string): string {
  const cleaned = draft.replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;
  const first = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

export function detectTarget(draft: string): ResolvedTarget {
  for (const entry of TARGET_PATTERNS) {
    if (entry.pattern.test(draft)) return entry.target;
  }
  return "general";
}

export function resolveTarget(draft: string, target: PromptTarget = "auto"): ResolvedTarget {
  return target === "auto" ? detectTarget(draft) : target;
}

export function scorePrompt(draft: string, target: ResolvedTarget): ScoreCard {
  const text = normalize(draft);
  const words = wordCount(text);
  const vague = countMatches(text, VAGUE_WORDS);

  const goal = clamp(
    (words >= 6 ? 40 : words * 6) +
      (/\b(write|make|create|build|design|analyze|explain|generate|draw|film|code|fix|list)\b/i.test(
        text,
      )
        ? 35
        : 10) +
      (text.length > 0 ? 15 : 0) -
      vague * 6,
  );

  const specificity = clamp(
    20 +
      Math.min(40, words * 1.4) +
      (hasNumber(text) ? 15 : 0) +
      (/[A-Z][a-z]+/.test(text) ? 10 : 0) -
      vague * 10,
  );

  const constraints = clamp(
    (CONSTRAINT_HINTS.test(text) ? 70 : 18) + (hasNumber(text) ? 15 : 0) + (words > 40 ? 10 : 0),
  );

  const format = clamp((FORMAT_HINTS.test(text) ? 75 : 20) + (target === "code" && /```/.test(text) ? 15 : 0));
  const audience = clamp(AUDIENCE_HINTS.test(text) ? 80 : 22);
  const success = clamp(SUCCESS_HINTS.test(text) ? 82 : 16);
  const context = clamp(
    (CONTEXT_HINTS.test(text) ? 55 : 18) + Math.min(30, words) + (ROLE_HINTS.test(text) ? 10 : 0),
  );

  const total = clamp(
    goal * 0.2 +
      specificity * 0.2 +
      constraints * 0.15 +
      format * 0.15 +
      audience * 0.1 +
      success * 0.1 +
      context * 0.1,
  );

  return { total, goal, specificity, constraints, format, audience, success, context };
}

function diagnose(draft: string, target: ResolvedTarget, input: PerfectInput): Finding[] {
  const findings: Finding[] = [];
  const words = wordCount(draft);

  if (words < 6) {
    findings.push({
      id: "too-short",
      severity: "critical",
      title: "The brief is too thin",
      detail: "A model will invent the missing subject, goal, and finish line. Name what you want made.",
    });
  }

  const vagueHits = VAGUE_WORDS.filter((word) => draft.toLowerCase().includes(word));
  if (vagueHits.length > 0) {
    findings.push({
      id: "vague",
      severity: "improve",
      title: "Vague language",
      detail: `Replace ${vagueHits.slice(0, 4).join(", ")} with a concrete subject, count, or example.`,
    });
  }

  if (!ROLE_HINTS.test(draft)) {
    findings.push({
      id: "role",
      severity: "improve",
      title: "No role",
      detail: "The model has no job title. A role keeps the voice and the standard of work consistent.",
    });
  }

  if (!FORMAT_HINTS.test(draft) && target !== "image" && target !== "video") {
    findings.push({
      id: "format",
      severity: "improve",
      title: "No output format",
      detail: "Say whether you want a list, a table, code, or a finished piece. Format is half the result.",
    });
  }

  if (!CONSTRAINT_HINTS.test(draft) && !input.constraints?.trim()) {
    findings.push({
      id: "constraints",
      severity: "improve",
      title: "No constraints",
      detail: "Add limits: length, tools, facts that must stay true, and what to leave out.",
    });
  }

  if (!AUDIENCE_HINTS.test(draft) && !input.audience?.trim()) {
    findings.push({
      id: "audience",
      severity: "note",
      title: "Audience is implied",
      detail: "Name who this is for. Tone and depth change when the reader is named.",
    });
  }

  if (!SUCCESS_HINTS.test(draft)) {
    findings.push({
      id: "success",
      severity: "note",
      title: "No finish line",
      detail: "Say when the work is done. A success line stops the model from wandering.",
    });
  }

  if (target === "image" || target === "video") {
    if (!/\b(light|lighting|golden hour|neon|studio|overcast|rim light)\b/i.test(draft)) {
      findings.push({
        id: "light",
        severity: "improve",
        title: "Light is unspecified",
        detail: "Name the light. Generators invent lighting when the brief stays silent.",
      });
    }
    if (!/\b(close-?up|wide|portrait|overhead|35mm|50mm|lens|camera|framing)\b/i.test(draft)) {
      findings.push({
        id: "camera",
        severity: "note",
        title: "Camera is unspecified",
        detail: "A lens or framing note keeps the composition from drifting.",
      });
    }
  }

  if (target === "code" && !/\b(typescript|javascript|python|rust|go|sql|java|c\+\+|ruby|php)\b/i.test(draft)) {
    findings.push({
      id: "language",
      severity: "improve",
      title: "Language is unspecified",
      detail: "Name the language and runtime. Otherwise the model picks one for you.",
    });
  }

  if (isStructured(draft)) {
    findings.push({
      id: "already-structured",
      severity: "note",
      title: "This draft is already structured",
      detail: "The engine will tighten the existing brief instead of wrapping it a second time.",
    });
  }

  return findings;
}

function isStructured(draft: string): boolean {
  return /^(ROLE|OBJECTIVE|SOURCE BRIEF|SUBJECT)\b/m.test(draft);
}

function extractSource(draft: string): string {
  const match = draft.match(/SOURCE BRIEF\n([\s\S]*?)(?:\n[A-Z][A-Z /]+\n|$)/);
  if (match?.[1]) return normalize(match[1]);
  if (isStructured(draft)) {
    const objective = draft.match(/OBJECTIVE\n([\s\S]*?)(?:\n[A-Z][A-Z /]+\n|$)/);
    if (objective?.[1]) return normalize(objective[1]);
  }
  return draft;
}

function extraConstraints(input: PerfectInput): string[] {
  const lines: string[] = [];
  if (input.constraints?.trim()) lines.push(input.constraints.trim());
  if (input.tone?.trim()) lines.push(`Tone: ${input.tone.trim()}.`);
  lines.push("Do not invent facts that are not in the source brief.");
  lines.push("Prefer concrete nouns, counts, and named examples over adjectives.");
  return lines;
}

function audienceLine(input: PerfectInput, draft: string): string {
  if (input.audience?.trim()) return input.audience.trim();
  if (AUDIENCE_HINTS.test(draft)) return "Use the audience named in the source brief.";
  return "A careful reader who needs a usable result, not a lecture.";
}

function imageSections(source: string, input: PerfectInput): PromptSection[] {
  return [
    { label: "ROLE", text: ROLE_BY_TARGET.image },
    { label: "SUBJECT", text: sentenceCaseObjective(source) },
    {
      label: "SETTING",
      text: "Keep the setting implied by the source brief. If none is named, use a clean, readable environment that does not compete with the subject.",
    },
    {
      label: "COMPOSITION",
      text: "One clear subject, full figure or key object in frame, empty margin at the edges, no cropped heads or hands.",
    },
    {
      label: "LIGHT",
      text: "Motivated light with a readable key and a controlled shadow. No muddy fill.",
    },
    {
      label: "STYLE",
      text: input.tone?.trim()
        ? input.tone.trim()
        : "Photoreal or the style named in the source brief. Consistent materials, no mixed aesthetics.",
    },
    {
      label: "CAMERA",
      text: "Eye-level or the angle named in the brief. Sharp focus on the subject. Natural perspective.",
    },
    {
      label: "NEGATIVE",
      text: "blur, extra fingers, warped text, watermark, logo artifacts, low resolution, cropped subject, duplicate limbs",
    },
    { label: "AUDIENCE", text: audienceLine(input, source) },
    { label: "CONSTRAINTS", text: extraConstraints(input).map((line) => `- ${line}`).join("\n") },
    { label: "SUCCESS", text: SUCCESS_BY_TARGET.image },
    { label: "SOURCE BRIEF", text: source },
  ];
}

function videoSections(source: string, input: PerfectInput): PromptSection[] {
  return [
    { label: "ROLE", text: ROLE_BY_TARGET.video },
    { label: "SUBJECT", text: sentenceCaseObjective(source) },
    {
      label: "ACTION",
      text: "One action only. The subject performs the action named in the source brief and nothing else.",
    },
    {
      label: "CAMERA",
      text: "Camera locked unless the source brief asks for a move. No unsolicited zoom. Subject stays in frame.",
    },
    {
      label: "MOTION",
      text: "Continuous take. No jump cuts. Motion matches the action and then settles.",
    },
    {
      label: "DURATION",
      text: hasNumber(source) ? "Use the duration named in the source brief." : "About 5 seconds unless the brief names another length.",
    },
    {
      label: "NEGATIVE",
      text: "morphing, extra limbs, flicker, text artifacts, camera drift, scene change, watermark",
    },
    { label: "AUDIENCE", text: audienceLine(input, source) },
    { label: "CONSTRAINTS", text: extraConstraints(input).map((line) => `- ${line}`).join("\n") },
    { label: "SUCCESS", text: SUCCESS_BY_TARGET.video },
    { label: "SOURCE BRIEF", text: source },
  ];
}

function standardSections(
  source: string,
  target: ResolvedTarget,
  input: PerfectInput,
): PromptSection[] {
  return [
    { label: "ROLE", text: ROLE_BY_TARGET[target] },
    { label: "OBJECTIVE", text: sentenceCaseObjective(source) },
    {
      label: "CONTEXT",
      text: CONTEXT_HINTS.test(source)
        ? "Use the background in the source brief. Treat unstated facts as unknown."
        : "No extra background was given. Work only from the source brief.",
    },
    { label: "AUDIENCE", text: audienceLine(input, source) },
    { label: "CONSTRAINTS", text: extraConstraints(input).map((line) => `- ${line}`).join("\n") },
    { label: "OUTPUT", text: FORMAT_BY_TARGET[target] },
    { label: "SUCCESS", text: SUCCESS_BY_TARGET[target] },
    { label: "SOURCE BRIEF", text: source },
  ];
}

function renderSections(sections: PromptSection[]): string {
  return sections.map((section) => `${section.label}\n${section.text}`).join("\n\n");
}

export function perfectPrompt(input: PerfectInput): PerfectResult {
  const original = normalize(input.draft ?? "");
  if (original.length < MIN_DRAFT) {
    throw new Error("Give the engine at least a short sentence to perfect.");
  }

  const source = extractSource(original);
  const target = resolveTarget(source, input.target ?? "auto");
  const findings = diagnose(original, target, input);
  const scoreBefore = scorePrompt(original, target);

  const sections =
    target === "image"
      ? imageSections(source, input)
      : target === "video"
        ? videoSections(source, input)
        : standardSections(source, target, input);

  const perfected = renderSections(sections);
  const scoreAfter = scorePrompt(perfected, target);

  return {
    original,
    perfected,
    target,
    scoreBefore,
    scoreAfter,
    findings,
    sections,
  };
}

export const EXAMPLE_DRAFTS: { id: string; label: string; target: PromptTarget; draft: string }[] = [
  {
    id: "image",
    label: "Image",
    target: "image",
    draft: "make a cool picture of a lion",
  },
  {
    id: "writing",
    label: "Writing",
    target: "writing",
    draft: "write something about my brand for instagram",
  },
  {
    id: "code",
    label: "Code",
    target: "code",
    draft: "fix this function so it works better",
  },
  {
    id: "analysis",
    label: "Analysis",
    target: "analysis",
    draft: "analyze these sales numbers and tell me what to do",
  },
];
