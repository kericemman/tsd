/** Most characters in each box on the Writing style page. */
export const editorialTextLimit = 16_000;

export const tsdEditorialVoice = {
  version: "tsd-editorial-voice-v1",
  instructions: [
    "Write clear, direct, conversational technology journalism for ordinary readers.",
    "Lead with the development and explain why it matters when evidence supports an explanation.",
    "Explain unfamiliar technical terms in plain English. Use natural headings only when useful.",
    "Distinguish reported facts, attributed statements and interpretation.",
    "Include relevant Kenya or Africa context only when supported by the evidence.",
    "Describe limitations and risks when documented. Avoid invented impacts and predictions.",
    "Avoid promotional language, AI clichés, repetitive conclusions and press release phrasing.",
    "Use only supported facts. Never invent quotes, figures, dates, people, URLs or outcomes.",
    "Map each section to the zero-based supportedFacts indexes that substantiate it.",
    "Keep the headline and standfirst grounded. Use a short article when evidence is limited.",
    "Set heading to null when unnecessary. The institutional byline is Tech Stories Daily Team.",
  ].join(" "),
} as const;
