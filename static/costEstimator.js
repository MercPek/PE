// Cost Estimator for ADU/DADU Construction
// Based on Mercer Island / Eastside market data

export const COST_CONSTANTS = {
  // Base costs (Mercer Island market)
  DADU_BASE: 500000,
  ADU_BASE: 250000,
  
  // Cost per sqft range
  COST_PER_SQFT_MIN: 500,
  COST_PER_SQFT_MAX: 700,
  
  // Slope multipliers
  SLOPE_MULTIPLIERS: [
    { max: 10, multiplier: 1.0, label: "Normal cost" },
    { max: 30, multiplier: 1.15, label: "+10-20% (moderate terrain)" },
    { max: 50, multiplier: 1.3, label: "+20-40% (significant terrain)" },
    { max: 100, multiplier: 1.5, label: "+40%+ (steep terrain or may be infeasible)" }
  ],
  
  // Lot size adjustments
  LOT_ADJUSTMENTS: [
    { min: 12000, factor: 1.1, label: "Large lot premium" },
    { min: 8000, factor: 1.0, label: "Standard" },
    { min: 0, factor: 0.95, label: "Compact lot discount" }
  ],
  
  // Timeline
  TIMELINE_MONTHS_MIN: 10,
  TIMELINE_MONTHS_MAX: 14,
  
  // Rental income (monthly)
  RENTAL_INCOME_MIN: 3000,
  RENTAL_INCOME_MAX: 3500,
  
  // Typical breakdown percentages (for display)
  BREAKDOWN: {
    DESIGN_PERMITS: { min: 0.03, max: 0.09, label: "Design + Permits" },
    FOUNDATION: { min: 0.11, max: 0.33, label: "Foundation/Site Work" },
    STRUCTURE: { min: 0.44, max: 0.67, label: "Structure Build" },
    UTILITIES: { min: 0.04, max: 0.11, label: "Utilities" },
    INTERIOR: { min: 0.11, max: 0.33, label: "Interior Finish" }
  }
};

function getSlopeMultiplier(steepSlopePct) {
  for (const band of COST_CONSTANTS.SLOPE_MULTIPLIERS) {
    if (steepSlopePct <= band.max) {
      return band;
    }
  }
  return COST_CONSTANTS.SLOPE_MULTIPLIERS[COST_CONSTANTS.SLOPE_MULTIPLIERS.length - 1];
}

function getLotAdjustment(lotSizeSqft) {
  for (const adj of COST_CONSTANTS.LOT_ADJUSTMENTS) {
    if (lotSizeSqft >= adj.min) {
      return adj;
    }
  }
  return COST_CONSTANTS.LOT_ADJUSTMENTS[COST_CONSTANTS.LOT_ADJUSTMENTS.length - 1];
}

export function estimateCost(parcel, unitType = 'DADU') {
  // Extract data
  const lotSize = Number(parcel.lotSizeSqft || parcel['Lot Size'] || 0);
  const steepSlope = Math.round(Number(parcel.steepSlopeOverlapPct || parcel.Slope || 0));
  
  // Base cost
  const baseCost = unitType === 'DADU' ? 
    COST_CONSTANTS.DADU_BASE : 
    COST_CONSTANTS.ADU_BASE;
  
  // Get multipliers
  const slopeData = getSlopeMultiplier(steepSlope);
  const lotData = getLotAdjustment(lotSize);
  
  // Calculate cost range
  const costLow = Math.round(baseCost * slopeData.multiplier * lotData.factor * 0.9);
  const costHigh = Math.round(baseCost * slopeData.multiplier * lotData.factor * 1.15);
  
  // Cost breakdown (example based on mid-point)
  const costMid = Math.round((costLow + costHigh) / 2);
  const breakdown = {
    designPermits: {
      min: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.DESIGN_PERMITS.min),
      max: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.DESIGN_PERMITS.max),
      label: COST_CONSTANTS.BREAKDOWN.DESIGN_PERMITS.label
    },
    foundation: {
      min: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.FOUNDATION.min),
      max: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.FOUNDATION.max),
      label: COST_CONSTANTS.BREAKDOWN.FOUNDATION.label
    },
    structure: {
      min: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.STRUCTURE.min),
      max: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.STRUCTURE.max),
      label: COST_CONSTANTS.BREAKDOWN.STRUCTURE.label
    },
    utilities: {
      min: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.UTILITIES.min),
      max: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.UTILITIES.max),
      label: COST_CONSTANTS.BREAKDOWN.UTILITIES.label
    },
    interior: {
      min: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.INTERIOR.min),
      max: Math.round(costMid * COST_CONSTANTS.BREAKDOWN.INTERIOR.max),
      label: COST_CONSTANTS.BREAKDOWN.INTERIOR.label
    }
  };
  
  // Rental income & ROI
  const rentalIncomeMid = Math.round((COST_CONSTANTS.RENTAL_INCOME_MIN + COST_CONSTANTS.RENTAL_INCOME_MAX) / 2);
  const annualIncome = rentalIncomeMid * 12;
  const paybackYears = Math.round(costMid / annualIncome);
  
  // Drivers (explain why this price)
  const drivers = [];
  
  if (lotSize >= 12000) {
    drivers.push({ type: 'positive', text: 'Large lot (premium design expectations)' });
  } else if (lotSize >= 8000) {
    drivers.push({ type: 'neutral', text: 'Standard lot size' });
  } else {
    drivers.push({ type: 'positive', text: 'Compact lot (potential cost savings)' });
  }
  
  if (steepSlope > 0) {
    drivers.push({ 
      type: 'warning', 
      text: `${steepSlope}% steep terrain → ${slopeData.label.toLowerCase()}` 
    });
  } else {
    drivers.push({ type: 'positive', text: 'Flat terrain (minimal site work)' });
  }
  
  drivers.push({ type: 'neutral', text: 'Mercer Island premium market pricing' });
  
  return {
    unitType,
    
    cost: {
      low: costLow,
      high: costHigh,
      mid: costMid
    },
    
    breakdown,
    
    timeline: {
      min: COST_CONSTANTS.TIMELINE_MONTHS_MIN,
      max: COST_CONSTANTS.TIMELINE_MONTHS_MAX
    },
    
    rental: {
      monthlyMin: COST_CONSTANTS.RENTAL_INCOME_MIN,
      monthlyMax: COST_CONSTANTS.RENTAL_INCOME_MAX,
      monthlyMid: rentalIncomeMid,
      annual: annualIncome
    },
    
    roi: {
      paybackYears,
      note: paybackYears >= 20 ? 
        'Long payback - consider appreciation & equity' :
        paybackYears >= 15 ?
        'Moderate payback - typical for this market' :
        'Good payback for this market'
    },
    
    drivers,
    
    slopeImpact: slopeData.label,
    lotImpact: lotData.label,
    
    disclaimer: 'Estimates only. Actual costs vary by design, permits, site conditions, and contractor. Obtain professional quotes before proceeding.'
  };
}
