def blend_estimates(model_estimate, comp_estimate, model_weight=0.65):
    comp_weight = 1 - model_weight

    final_estimate = (
        model_weight * model_estimate
        + comp_weight * comp_estimate
    )

    return {
        "model_estimate": model_estimate,
        "comp_estimate": comp_estimate,
        "model_weight": model_weight,
        "comp_weight": comp_weight,
        "final_estimate": final_estimate,
        "low_estimate": final_estimate * 0.95,
        "high_estimate": final_estimate * 1.05,
    }
