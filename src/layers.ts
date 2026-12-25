export type LayerId =
  | "market" | "icp" | "positioning" | "monetization" | "channels"
  | "demand" | "sales" | "retention" | "learning";

export type FieldSpec = {
  readonly asks: string;
  /** Must rest on measured or inferred claims before anything reaches a buyer. */
  readonly supportedFor?: "launch" | "launch-and-test";
};

export type LayerSpec = {
  readonly title: string;
  readonly dependsOn: readonly LayerId[];
  readonly fields: Readonly<Record<string, FieldSpec>>;
};

/** Listed in dependency order. The validator relies on that order. */
export const LAYERS: Readonly<Record<LayerId, LayerSpec>> = {
  market: {
    title: "Market",
    dependsOn: [],
    fields: {
      alternatives: { asks: "What do people use today, including doing nothing?", supportedFor: "launch" },
      size: { asks: "How many buyers are there, as a range?" },
      whyNow: { asks: "What changed that makes this the time?" },
    },
  },
  icp: {
    title: "Ideal customer",
    dependsOn: ["market"],
    fields: {
      buyer: { asks: "Who buys?" },
      problem: { asks: "Which real people have this problem and look for a fix?", supportedFor: "launch" },
      trigger: { asks: "What makes them look now?" },
      vetoes: { asks: "Who can say no, and why?" },
      excluded: { asks: "Who should not buy?" },
    },
  },
  positioning: {
    title: "Positioning",
    dependsOn: ["market", "icp"],
    fields: {
      against: { asks: "Which alternative is this compared with?" },
      category: { asks: "What kind of thing is it?" },
      value: { asks: "What does the buyer get that the alternative does not give?" },
      proof: { asks: "What shows the product does what the position says?", supportedFor: "launch" },
    },
  },
  monetization: {
    title: "Monetization",
    dependsOn: ["icp", "positioning"],
    fields: {
      offer: { asks: "What exactly is sold?" },
      price: { asks: "At what price, and on what terms?" },
      alternativePrices: { asks: "What do the main alternatives cost?", supportedFor: "launch" },
      costToServe: { asks: "What does one more customer cost us?", supportedFor: "launch" },
      guarantee: { asks: "What happens if it does not work for the buyer?" },
    },
  },
  channels: {
    title: "Channel strategy",
    dependsOn: ["icp", "positioning", "monetization"],
    fields: {
      order: { asks: "Which channels, in what order?" },
      reach: { asks: "What shows these buyers are there?", supportedFor: "launch" },
      newBuyers: { asks: "Where are people who do not know this yet, and how many were counted?", supportedFor: "launch" },
      allowed: { asks: "Does each channel allow this offer?", supportedFor: "launch-and-test" },
    },
  },
  demand: {
    title: "Demand generation",
    dependsOn: ["positioning", "channels"],
    fields: {
      content: { asks: "Which content answers which buyer question?" },
      search: { asks: "Which searches, and what evidence of demand?" },
      answerEngines: { asks: "Which questions should answer engines cite us for?" },
      paid: { asks: "Which paid tests, if any?" },
      earned: { asks: "Which communities, partners or press?" },
    },
  },
  sales: {
    title: "Sales enablement",
    dependsOn: ["icp", "positioning", "monetization"],
    fields: {
      objections: { asks: "Which objections, and what answers them?" },
      proof: { asks: "Which proof may be shown, with permission?", supportedFor: "launch-and-test" },
      path: { asks: "What does a buyer do from first look to purchase?" },
    },
  },
  retention: {
    title: "Retention",
    dependsOn: ["icp", "monetization"],
    fields: {
      activation: { asks: "Which measurable event shows the buyer got value?", supportedFor: "launch" },
      renewal: { asks: "What predicts that they stay?" },
      churn: { asks: "What predicts that they leave?" },
    },
  },
  learning: {
    title: "Closed-loop learning",
    dependsOn: ["channels", "demand", "sales", "retention"],
    fields: {
      signals: { asks: "Which signals come back, from where, already read once?", supportedFor: "launch" },
      changeOurMind: { asks: "Which result would change the plan?" },
    },
  },
};

export const LAYER_IDS = Object.keys(LAYERS) as LayerId[];
