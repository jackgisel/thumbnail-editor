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

type AiMeta = {
  status: string;
  source: string;
  gatewayId: string;
  reason?: string;
  model?: string;
};

async function postAi<T>(path: string, body: Record<string, unknown>): Promise<T & AiMeta> {
  const response = await fetch(`/api/ai/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `AI request failed (${response.status})`);
  }

  return (await response.json()) as T & AiMeta;
}

export function suggestCopy(input: {
  topic: string;
  currentText?: string;
}) {
  return postAi<{ suggestions: CopySuggestion[] }>("suggest-copy", input);
}

export function fetchLayoutIdeas(input: { topic: string }) {
  return postAi<{ ideas: LayoutIdea[] }>("layout-ideas", input);
}

export function fetchFillSuggestions(input: { mood: string }) {
  return postAi<{ fills: FillSuggestion[] }>("background", input);
}
