# Product plan: forecast to staffing

## Product promise

**Import operational history, receive a forecast that has beaten alternatives on your own data, and turn it into an explainable staffing plan.**

The product is not an all-in-one WFM suite on first use. It is a fast, local-first decision tool with advanced planning tools available when needed.

## The core journey

1. **Import** a CSV or pasted spreadsheet. Map date, interval, volume and AHT.
2. **Validate** the series: identify missing periods, duplicates, outliers, available history and its resolution.
3. **Forecast** demand. Test a suitable model pool using rolling hold-out periods and recommend the winner with WAPE, bias and an uncertainty range.
4. **Staff** each forecast interval with Erlang C by default; select Erlang A when abandonment is material.
5. **Decide**: compare a baseline, conservative and stretch scenario, then export a sharable staffing plan.

## What is shipped now

- The simple landing page starts the import-to-forecast flow instead of leading with the full advanced suite.
- Imported data has a direct **Backtest and build a forecast** next action.
- The forecast goes to the staffing calculator as an average interval: measured when the data has 15, 30 or 60-minute intervals, else the day spread evenly over the opening hours.
- Forecast selection uses rolling hold-out backtests, rather than an in-sample metric or shape heuristic. It works with daily totals, leaves out closed weekdays and fills in missing days.
- The forecasting view shows one recommended model, WAPE, bias, confidence range and an expandable model tournament.
- The model pool is interpretable and operationally appropriate: same weekday, weighted average, Holt, Holt-Winters and linear trend.

## Delivery roadmap

### Phase 1 — Make each forecast trustworthy

- Preserve imported interval granularity rather than aggregating only to days.
- Add validation for missing intervals, time-zone shifts, duplicate rows and unreasonable AHT/volume values.
- Backtest at the user's planning horizon and use WAPE, bias and interval coverage as model gates.
- Store forecast runs, inputs, chosen model and accuracy so plans are reproducible.

**Done when:** every recommended forecast says what data it used, what it beat, how it was tested and how uncertain it is.

### Phase 2 — Make staffing actionable

- Convert the entire interval forecast into required agents, FTE and a coverage curve.
- Separate workload forecast, service target and shrinkage assumptions clearly.
- Provide a baseline/conservative/stretch scenario with a clear effect on headcount and service level.
- Export an interval-level CSV and an executive one-page summary.

**Done when:** a manager can make and explain a staffing decision without opening Advanced mode.

### Phase 3 — Add richer data only where it helps

- Support known future features: public holidays, campaigns, opening hours and planned closures.
- Add intermittent-demand methods for sparse queues and multiple-seasonality methods for long intraday history.
- Add a lag-feature gradient-boosted model only for data sets large enough to validate it fairly.
- Allow forecast overrides with a reason and retain the original model forecast.

**Done when:** the system improves with relevant context without making the ordinary flow harder.

### Phase 4 — Reintroduce advanced tools by consequence

- Scheduling consumes approved coverage requirements.
- Workforce and recruitment consume forecasted FTE gaps.
- Scenarios compare saved forecast/staffing runs, not disconnected calculator snapshots.
- Keep BPO, simulation and educational tools under **More tools** until a user asks for them.

**Done when:** each advanced tool is a natural next step from an approved plan.

## Guardrails

- Keep the product local-first; imported operational data stays in the browser by default.
- Never call a model “recommended” without out-of-sample evidence.
- Always benchmark sophisticated models against a same-period seasonal baseline.
- Do not add deep learning or foundation models unless they beat the simple pool on representative customer data and remain explainable enough for workforce decisions.

## Success measures

- A new user reaches a staffing result from import in under five minutes.
- Forecast recommendation displays a backtest result for every eligible data set.
- Approved forecasts have recorded WAPE, bias and the assumptions used for staffing.
- The default path uses no more than four primary screens.
