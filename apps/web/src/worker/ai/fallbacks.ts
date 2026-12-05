export type CopySuggestion = {
  text: string;
  tone: string;
};

export type LayoutIdea = {
  id: string;
  name: string;
  description: string;
  confidence: number;
  patches: {
    background?: string;
    text?: Partial<{
      x: number;
      y: number;
      width: number;
      height: number;
      fontSize: number;
      align: "left" | "center" | "right";
      fill: string;
    }>;
    accent?: Partial<{
      x: number;
      y: number;
      width: number;
      height: number;
      fill: string;
    }>;
  };
};

export type FillSuggestion = {
  id: string;
  name: string;
  description: string;
  background: string;
  textFill: string;
  accentFill: string;
};

export function fallbackCopy(topic: string): CopySuggestion[] {
  const label = topic.trim() || "this";
  return [
    {
      text: `Stop scrolling — ${label} changes everything`,
      tone: "urgent",
    },
    {
      text: `I tested ${label} so you don't have to`,
      tone: "personal",
    },
    {
      text: `The ${label} setup nobody talks about`,
      tone: "curiosity",
    },
    {
      text: `${capitalize(label)} in 60 seconds`,
      tone: "fast",
    },
  ];
}

export function fallbackLayouts(): LayoutIdea[] {
  return [
    {
      id: "left-stack",
      name: "Left text / right subject",
      description: "Headline and accent on the left third; keep subject space open on the right.",
      confidence: 0.82,
      patches: {
        background: "#0f172a",
        text: {
          x: 64,
          y: 220,
          width: 620,
          height: 180,
          fontSize: 68,
          align: "left",
          fill: "#f8fafc",
        },
        accent: { x: 64, y: 430, width: 180, height: 14, fill: "#f97316" },
      },
    },
    {
      id: "center-stack",
      name: "Bold center stack",
      description: "Centered headline with a short accent bar underneath for punch.",
      confidence: 0.74,
      patches: {
        background: "#020617",
        text: {
          x: 160,
          y: 250,
          width: 960,
          height: 160,
          fontSize: 76,
          align: "center",
          fill: "#ffffff",
        },
        accent: { x: 540, y: 440, width: 200, height: 12, fill: "#38bdf8" },
      },
    },
    {
      id: "bottom-bar",
      name: "Bottom bar caption",
      description: "Lower-third caption bar with compact type for reaction / clip thumbnails.",
      confidence: 0.69,
      patches: {
        background: "#111827",
        text: {
          x: 80,
          y: 520,
          width: 1120,
          height: 120,
          fontSize: 56,
          align: "left",
          fill: "#f8fafc",
        },
        accent: { x: 0, y: 500, width: 1280, height: 220, fill: "#0f172acc" },
      },
    },
  ];
}

export function fallbackFills(mood: string): FillSuggestion[] {
  const key = mood.toLowerCase();
  if (key.includes("warm") || key.includes("energy") || key.includes("fire")) {
    return [
      {
        id: "ember",
        name: "Ember night",
        description: "Warm orange accent on near-black for high energy CTAs.",
        background: "#1c0a00",
        textFill: "#fff7ed",
        accentFill: "#f97316",
      },
      {
        id: "sunset",
        name: "Sunset punch",
        description: "Deep plum canvas with coral accent.",
        background: "#2a0f1f",
        textFill: "#ffe4e6",
        accentFill: "#fb7185",
      },
    ];
  }
  if (key.includes("calm") || key.includes("cool") || key.includes("tech")) {
    return [
      {
        id: "glacier",
        name: "Glacier tech",
        description: "Cool slate with sky accent for product / tutorial thumbs.",
        background: "#0b1220",
        textFill: "#e2e8f0",
        accentFill: "#38bdf8",
      },
      {
        id: "midnight",
        name: "Midnight mint",
        description: "Dark navy with soft teal highlight.",
        background: "#020617",
        textFill: "#f0fdfa",
        accentFill: "#2dd4bf",
      },
    ];
  }
  return [
    {
      id: "studio",
      name: "Studio slate",
      description: "Neutral dark canvas with sky accent — safe YouTube default.",
      background: "#0f172a",
      textFill: "#f8fafc",
      accentFill: "#38bdf8",
    },
    {
      id: "contrast",
      name: "High contrast",
      description: "Near-black background with bright white type and orange pop.",
      background: "#020617",
      textFill: "#ffffff",
      accentFill: "#f97316",
    },
    {
      id: "berry",
      name: "Berry pop",
      description: "Rich dark violet with pink accent for lifestyle / opinion clips.",
      background: "#1e1033",
      textFill: "#f5f3ff",
      accentFill: "#e879f9",
    },
  ];
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}
