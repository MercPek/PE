from src.predict import PriceEstimate


def money(x: float) -> str:
    return f"${x:,.0f}"


def build_markdown_report(estimate: PriceEstimate, property_row) -> str:
    return f"""
# Mercer Island Property Estimate Report

## Property

- Address: {estimate.address}
- ParcelID: {estimate.parcelid}
- Valuation date: {estimate.valuation_month:02d}/{estimate.valuation_year}

## Estimated Value

**Estimated market value: {money(estimate.estimated_price)}**

Estimated range:

- Low: {money(estimate.low_estimate)}
- High: {money(estimate.high_estimate)}

## Model

- Model used: {estimate.model_name}

## Notes

This estimate is generated from available Mercer Island property, permit, spatial, and sale-history data.
The estimate should be treated as an analytical estimate, not a formal appraisal.

## Recommended Future Improvements

- Add comparable sales nearby.
- Add external market index data.
- Add residual-based confidence intervals.
- Add feature importance explanations.
"""
