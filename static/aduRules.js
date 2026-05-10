export const MERCER_ISLAND_ADU_RULES = {
  allowedZones: ["R", "MF", "PBZ", "TC"],

  maxUnits: 2,
  minAduSqft: 220,
  maxAduSqft: 1000,

  steepSlopeBands: [
    { max: 10, label: "Minimal constraint", impact: 0 },
    { max: 30, label: "Moderate constraint", impact: -1 },
    { max: 50, label: "Significant constraint", impact: -2 },
    { max: 100, label: "High constraint", impact: -3 }
  ],

  lotSizeBands: [
    { min: 10000, score: 2, label: "Large lot" },
    { min: 8000, score: 1, label: "Good lot size" },
    { min: 0, score: 0, label: "Limited lot size" }
  ]
};
