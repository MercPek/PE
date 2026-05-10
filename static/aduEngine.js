import { MERCER_ISLAND_ADU_RULES as RULES } from "./aduRules.js";

function getZoneBase(zone) {
  if (!zone) return null;

  // Handles values like "R-8.4", "MF-2", "TC", "Mercer Island-R-9.6"
  const parts = String(zone).split("-");
  
  // If starts with "Mercer Island", take the second part (the actual zone)
  if (parts[0].trim().toLowerCase() === "mercer island" && parts.length > 1) {
    return parts[1].trim().toUpperCase();
  }
  
  // Otherwise take the first part
  return parts[0].trim().toUpperCase();
}

function getLotSizeScore(lotSizeSqft) {
  for (const band of RULES.lotSizeBands) {
    if (lotSizeSqft >= band.min) {
      return band;
    }
  }

  return RULES.lotSizeBands[RULES.lotSizeBands.length - 1];
}

function getSteepSlopeBand(steepSlopeOverlapPct = 0) {
  return RULES.steepSlopeBands.find(
    band => steepSlopeOverlapPct <= band.max
  );
}

export function assessAduDadu(parcel) {
  const zoneBase = getZoneBase(parcel.zoning);
  const lotSizeSqft = Number(parcel.lotSizeSqft || 0);
  const steepSlopePct = Number(parcel.steepSlopeOverlapPct || 0);

  const cityEligible = RULES.allowedZones.includes(zoneBase);

  const reasons = [];
  const flags = [];

  if (cityEligible) {
    reasons.push(`Zone ${parcel.zoning} appears eligible for ADU/DADU review.`);
  } else {
    flags.push(`Zone ${parcel.zoning || "unknown"} may not be eligible.`);
  }

  const lotBand = getLotSizeScore(lotSizeSqft);
  reasons.push(lotBand.label);

  const slopeBand = getSteepSlopeBand(steepSlopePct);
  if (steepSlopePct > 0) {
    flags.push(`${Math.round(steepSlopePct)}% of parcel overlaps steep-slope area.`);
  }
  reasons.push(slopeBand.label);

  let score = 0;

  if (cityEligible) score += 2;
  score += lotBand.score;
  score += slopeBand.impact;

  if (parcel.permits?.permit_count > 0) {
    score += 0.5;
    reasons.push("Permit activity found.");
  }

  let potential = "Low";
  if (!cityEligible) {
    potential = "Needs Review";
  } else if (score >= 4) {
    potential = "High";
  } else if (score >= 2) {
    potential = "Medium";
  }

  const canADU = cityEligible;
  const canDADU = cityEligible && lotSizeSqft >= 8000 && steepSlopePct < 50;

  return {
    parcelId: parcel.ParcelID,

    cityEligibility: cityEligible ? "Allowed" : "Needs Review",

    adu: {
      allowed: canADU,
      maxSizeSqft: RULES.maxAduSqft,
      minSizeSqft: RULES.minAduSqft
    },

    dadu: {
      allowed: canDADU,
      note: canDADU
        ? "DADU appears feasible for screening purposes."
        : "DADU may be constrained by zoning, lot size, or steep-slope area."
    },

    maxUnits: RULES.maxUnits,

    potential,
    score,

    constraints: {
      zoning: parcel.zoning,
      lotSizeSqft,
      steepSlopeOverlapPct: steepSlopePct,
      steepSlopeCategory: slopeBand.label
    },

    reasons,
    flags,

    disclaimer:
      "Advisory screening only. Not a permit approval or legal determination."
  };
}
