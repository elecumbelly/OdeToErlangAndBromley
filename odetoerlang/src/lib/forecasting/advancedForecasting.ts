/**
 * Advanced Forecasting Algorithms
 *
 * Implements time-series forecasting methods for contact center volume prediction:
 * - Simple Moving Average (SMA)
 * - Weighted Moving Average (WMA)
 * - Exponential Smoothing (Single, Double, Triple/Holt-Winters)
 * - Seasonal decomposition
 * - Linear regression with trend
 */

import { toLocalDateString } from '../dateUtils';

import { linearRegression, calculateStats } from './historicalAnalysis';

// ============================================================================
// TYPES
// ============================================================================

export interface ForecastPoint {
  date: string;
  value: number;
  lower?: number; // Confidence interval lower bound
  upper?: number; // Confidence interval upper bound
}

export interface ForecastResult {
  method: string;
  forecasts: ForecastPoint[];
  accuracy?: {
    mae: number;  // Mean Absolute Error
    mape: number; // Mean Absolute Percentage Error
    rmse: number; // Root Mean Square Error
  };
  parameters: Record<string, number>;
}

/**
 * The small, interpretable model pool used by the product's automatic
 * selection. These are deliberately dependable baselines for operational
 * volume data; a model only becomes "recommended" after it has predicted
 * held-out history.
 */
export type ForecastMethodId =
  | 'seasonal-naive'
  | 'weighted-moving-average'
  | 'holt'
  | 'holt-winters'
  | 'linear-regression';

export interface ForecastBacktest {
  method: ForecastMethodId;
  label: string;
  folds: number;
  mae: number;
  wape: number;
  bias: number;
}

export interface ForecastSelection {
  recommended: ForecastMethodId;
  evaluations: ForecastBacktest[];
  /** The number of observations needed before the result should be trusted. */
  minimumHistory: number;
}

export interface SeasonalDecomposition {
  trend: number[];
  seasonal: number[];
  residual: number[];
  seasonalIndices: number[]; // For each period in the cycle
}

// ============================================================================
// MOVING AVERAGE METHODS
// ============================================================================

/**
 * Simple Moving Average (SMA)
 * Best for: Smoothing out noise, short-term forecasts
 */
export function simpleMovingAverage(
  values: number[],
  windowSize: number
): number[] {
  if (values.length < windowSize) {
    return values.map(() => values.reduce((a, b) => a + b, 0) / values.length);
  }

  const result: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < windowSize - 1) {
      // Not enough data yet, use available average
      const slice = values.slice(0, i + 1);
      result.push(slice.reduce((a, b) => a + b, 0) / slice.length);
    } else {
      const slice = values.slice(i - windowSize + 1, i + 1);
      result.push(slice.reduce((a, b) => a + b, 0) / windowSize);
    }
  }
  return result;
}

/**
 * Weighted Moving Average (WMA)
 * More recent values get higher weights
 */
export function weightedMovingAverage(
  values: number[],
  windowSize: number
): number[] {
  if (values.length < windowSize) {
    return simpleMovingAverage(values, values.length);
  }

  // Generate linearly increasing weights
  const weights: number[] = [];
  for (let i = 1; i <= windowSize; i++) {
    weights.push(i);
  }
  const weightSum = weights.reduce((a, b) => a + b, 0);

  const result: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < windowSize - 1) {
      const slice = values.slice(0, i + 1);
      const w = weights.slice(windowSize - i - 1);
      const ws = w.reduce((a, b) => a + b, 0);
      const weighted = slice.reduce((sum, v, j) => sum + v * (w[j] ?? 0), 0);
      result.push(weighted / ws);
    } else {
      const slice = values.slice(i - windowSize + 1, i + 1);
      const weighted = slice.reduce((sum, v, j) => sum + v * (weights[j] ?? 0), 0);
      result.push(weighted / weightSum);
    }
  }
  return result;
}

// ============================================================================
// EXPONENTIAL SMOOTHING
// ============================================================================

/**
 * Simple Exponential Smoothing (SES)
 * Best for: Data without trend or seasonality
 * @param alpha Smoothing factor (0-1), higher = more weight on recent values
 */
export function simpleExponentialSmoothing(
  values: number[],
  alpha: number = 0.3
): number[] {
  if (values.length === 0) return [];

  const result: number[] = [values[0]!];
  for (let i = 1; i < values.length; i++) {
    const smoothed = alpha * values[i]! + (1 - alpha) * result[i - 1]!;
    result.push(smoothed);
  }
  return result;
}

/**
 * Double Exponential Smoothing (Holt's Linear Trend)
 * Best for: Data with trend but no seasonality
 * @param alpha Level smoothing (0-1)
 * @param beta Trend smoothing (0-1)
 */
export function doubleExponentialSmoothing(
  values: number[],
  alpha: number = 0.3,
  beta: number = 0.1
): { level: number[]; trend: number[]; fitted: number[] } {
  if (values.length < 2) {
    return {
      level: [...values],
      trend: values.map(() => 0),
      fitted: [...values]
    };
  }

  // Initialize
  const level: number[] = [values[0]!];
  const trend: number[] = [values[1]! - values[0]!];
  const fitted: number[] = [values[0]!];

  for (let i = 1; i < values.length; i++) {
    const prevLevel = level[i - 1]!;
    const prevTrend = trend[i - 1]!;

    // Update level
    const newLevel = alpha * values[i]! + (1 - alpha) * (prevLevel + prevTrend);
    level.push(newLevel);

    // Update trend
    const newTrend = beta * (newLevel - prevLevel) + (1 - beta) * prevTrend;
    trend.push(newTrend);

    // Fitted value
    fitted.push(newLevel + newTrend);
  }

  return { level, trend, fitted };
}

/**
 * Triple Exponential Smoothing (Holt-Winters)
 * Best for: Data with both trend and seasonality
 * @param alpha Level smoothing (0-1)
 * @param beta Trend smoothing (0-1)
 * @param gamma Seasonal smoothing (0-1)
 * @param seasonLength Period length (e.g., 7 for weekly, 12 for monthly)
 * @param additive Use additive (true) or multiplicative (false) seasonality
 */
export function tripleExponentialSmoothing(
  values: number[],
  seasonLength: number,
  alpha: number = 0.3,
  beta: number = 0.1,
  gamma: number = 0.1,
  additive: boolean = true
): { level: number[]; trend: number[]; seasonal: number[]; fitted: number[] } {
  if (values.length < seasonLength * 2) {
    // Not enough data for seasonal model, fall back to double ES
    const des = doubleExponentialSmoothing(values, alpha, beta);
    return {
      ...des,
      seasonal: values.map(() => additive ? 0 : 1)
    };
  }

  // Initialize seasonal indices from first season
  const firstSeasonAvg = values.slice(0, seasonLength).reduce((a, b) => a + b, 0) / seasonLength;
  const initialSeasonal: number[] = [];
  for (let i = 0; i < seasonLength; i++) {
    if (additive) {
      initialSeasonal.push(values[i]! - firstSeasonAvg);
    } else {
      initialSeasonal.push(values[i]! / firstSeasonAvg);
    }
  }

  // Initialize level and trend
  const level: number[] = [firstSeasonAvg];
  const trend: number[] = [(values[seasonLength]! - values[0]!) / seasonLength];
  const seasonal: number[] = [...initialSeasonal];
  const fitted: number[] = [];
  const level0 = level[0]!;
  const trend0 = trend[0]!;

  // First season uses initial values
  for (let i = 0; i < seasonLength; i++) {
    if (additive) {
      fitted.push(level0 + trend0 * i + seasonal[i]!);
    } else {
      fitted.push((level0 + trend0 * i) * seasonal[i]!);
    }
  }

  // Process remaining values
  for (let i = seasonLength; i < values.length; i++) {
    const prevLevel = level[level.length - 1]!;
    const prevTrend = trend[trend.length - 1]!;
    // seasonal[i] belongs to observation i, so the same position one season ago
    // is seasonal[i - seasonLength].
    const prevSeasonal = seasonal[i - seasonLength] || initialSeasonal[i % seasonLength]!;

    let newLevel: number;
    let newSeasonal: number;

    if (additive) {
      newLevel = alpha * (values[i]! - prevSeasonal) + (1 - alpha) * (prevLevel + prevTrend);
      newSeasonal = gamma * (values[i]! - newLevel) + (1 - gamma) * prevSeasonal;
    } else {
      newLevel = alpha * (values[i]! / prevSeasonal) + (1 - alpha) * (prevLevel + prevTrend);
      newSeasonal = gamma * (values[i]! / newLevel) + (1 - gamma) * prevSeasonal;
    }

    const newTrend = beta * (newLevel - prevLevel) + (1 - beta) * prevTrend;

    level.push(newLevel);
    trend.push(newTrend);
    seasonal.push(newSeasonal);

    if (additive) {
      fitted.push(newLevel + newTrend + newSeasonal);
    } else {
      fitted.push((newLevel + newTrend) * newSeasonal);
    }
  }

  return { level, trend, seasonal, fitted };
}

// ============================================================================
// SEASONAL DECOMPOSITION
// ============================================================================

/**
 * Classical seasonal decomposition
 * Separates time series into trend, seasonal, and residual components
 */
export function decomposeSeasonality(
  values: number[],
  seasonLength: number,
  additive: boolean = true
): SeasonalDecomposition {
  const n = values.length;

  // Step 1: Estimate trend using centered moving average
  const trend = simpleMovingAverage(values, seasonLength);

  // Step 2: Remove trend to get seasonal + residual
  const detrended: number[] = values.map((v, i) => {
    const t = trend[i]!;
    if (additive) {
      return v - t;
    } else {
      return t !== 0 ? v / t : 1;
    }
  });

  // Step 3: Calculate seasonal indices
  const seasonalSums: number[] = new Array(seasonLength).fill(0);
  const seasonalCounts: number[] = new Array(seasonLength).fill(0);

  for (let i = 0; i < n; i++) {
    const idx = i % seasonLength;
    seasonalSums[idx] = seasonalSums[idx]! + detrended[i]!;
    seasonalCounts[idx] = seasonalCounts[idx]! + 1;
  }

  const seasonalIndices = seasonalSums.map((sum, i) => {
    const count = seasonalCounts[i]!;
    return count > 0 ? sum / count : (additive ? 0 : 1);
  });

  // Normalize seasonal indices (for additive: sum to 0, for multiplicative: average to 1)
  if (additive) {
    const seasonalMean = seasonalIndices.reduce((a, b) => a + b, 0) / seasonLength;
    for (let i = 0; i < seasonLength; i++) {
      seasonalIndices[i] = seasonalIndices[i]! - seasonalMean;
    }
  } else {
    const seasonalMean = seasonalIndices.reduce((a, b) => a + b, 0) / seasonLength;
    for (let i = 0; i < seasonLength; i++) {
      seasonalIndices[i] = seasonalIndices[i]! / seasonalMean;
    }
  }

  // Step 4: Apply seasonal pattern to all observations
  const seasonal: number[] = values.map((_, i) => seasonalIndices[i % seasonLength]!);

  // Step 5: Calculate residuals
  const residual: number[] = values.map((v, i) => {
    const t = trend[i]!;
    const s = seasonal[i]!;
    if (additive) {
      return v - t - s;
    } else {
      return t * s !== 0 ? v / (t * s) : 1;
    }
  });

  return { trend, seasonal, residual, seasonalIndices };
}

// ============================================================================
// FORECAST GENERATION
// ============================================================================

/**
 * Generate forecasts using moving average
 */
export function forecastWithMovingAverage(
  values: number[],
  dates: string[],
  horizonDays: number,
  windowSize: number = 7,
  weighted: boolean = false
): ForecastResult {
  const smoothed = weighted
    ? weightedMovingAverage(values, windowSize)
    : simpleMovingAverage(values, windowSize);

  // Last smoothed value is our base forecast
  const baseValue = smoothed[smoothed.length - 1] ?? 0;
  const stats = calculateStats(values.slice(-windowSize * 2));
  const margin = stats.stdDev * 1.96; // 95% confidence

  // Generate future dates
  const lastDate = new Date(`${dates[dates.length - 1]}T00:00:00`);
  const forecasts: ForecastPoint[] = [];

  for (let i = 1; i <= horizonDays; i++) {
    const futureDate = new Date(lastDate);
    futureDate.setDate(futureDate.getDate() + i);
    forecasts.push({
      date: toLocalDateString(futureDate),
      value: Math.round(baseValue),
      lower: Math.round(Math.max(0, baseValue - margin)),
      upper: Math.round(baseValue + margin)
    });
  }

  // Calculate accuracy on historical data
  const accuracy = calculateAccuracy(values, smoothed);

  return {
    method: weighted ? 'Weighted Moving Average' : 'Simple Moving Average',
    forecasts,
    accuracy,
    parameters: { windowSize }
  };
}

/**
 * Generate forecasts using exponential smoothing
 */
export function forecastWithExponentialSmoothing(
  values: number[],
  dates: string[],
  horizonDays: number,
  seasonLength: number = 7,
  method: 'single' | 'double' | 'triple' = 'double'
): ForecastResult {
  let fitted: number[];
  let lastLevel: number;
  let lastTrend: number = 0;
  let seasonalIndices: number[] = [];

  if (method === 'single') {
    fitted = simpleExponentialSmoothing(values, 0.3);
    lastLevel = fitted[fitted.length - 1] ?? 0;
  } else if (method === 'double') {
    const des = doubleExponentialSmoothing(values, 0.3, 0.1);
    fitted = des.fitted;
    lastLevel = des.level[des.level.length - 1] ?? 0;
    lastTrend = des.trend[des.trend.length - 1] ?? 0;
  } else {
    const tes = tripleExponentialSmoothing(values, seasonLength, 0.3, 0.1, 0.1);
    fitted = tes.fitted;
    lastLevel = tes.level[tes.level.length - 1] ?? 0;
    lastTrend = tes.trend[tes.trend.length - 1] ?? 0;
    seasonalIndices = tes.seasonal.slice(-seasonLength);
  }

  const stats = calculateStats(values.slice(-14));
  const margin = stats.stdDev * 1.96;

  const lastDate = new Date(`${dates[dates.length - 1]}T00:00:00`);
  const forecasts: ForecastPoint[] = [];

  for (let i = 1; i <= horizonDays; i++) {
    const futureDate = new Date(lastDate);
    futureDate.setDate(futureDate.getDate() + i);

    let forecast = lastLevel + lastTrend * i;

    if (method === 'triple' && seasonalIndices.length > 0) {
      forecast += seasonalIndices[(i - 1) % seasonLength] ?? 0;
    }

    forecasts.push({
      date: toLocalDateString(futureDate),
      value: Math.round(Math.max(0, forecast)),
      lower: Math.round(Math.max(0, forecast - margin * Math.sqrt(i))),
      upper: Math.round(forecast + margin * Math.sqrt(i))
    });
  }

  const accuracy = calculateAccuracy(values, fitted);

  const methodNames = {
    single: 'Simple Exponential Smoothing',
    double: 'Double Exponential Smoothing (Holt)',
    triple: 'Triple Exponential Smoothing (Holt-Winters)'
  };

  return {
    method: methodNames[method],
    forecasts,
    accuracy,
    parameters: {
      alpha: 0.3,
      beta: method !== 'single' ? 0.1 : 0,
      gamma: method === 'triple' ? 0.1 : 0,
      seasonLength: method === 'triple' ? seasonLength : 0
    }
  };
}

/**
 * Generate forecasts using linear regression with trend
 */
export function forecastWithRegression(
  values: number[],
  dates: string[],
  horizonDays: number
): ForecastResult {
  const xValues = values.map((_, i) => i);
  const { slope, intercept, rSquared } = linearRegression(xValues, values);

  const fitted = xValues.map(x => slope * x + intercept);
  const stats = calculateStats(values.map((v, i) => v - fitted[i]!));
  const margin = stats.stdDev * 1.96;

  const lastDate = new Date(`${dates[dates.length - 1]}T00:00:00`);
  const forecasts: ForecastPoint[] = [];
  const n = values.length;

  for (let i = 1; i <= horizonDays; i++) {
    const futureDate = new Date(lastDate);
    futureDate.setDate(futureDate.getDate() + i);
    const forecast = slope * (n + i - 1) + intercept;

    forecasts.push({
      date: toLocalDateString(futureDate),
      value: Math.round(Math.max(0, forecast)),
      lower: Math.round(Math.max(0, forecast - margin)),
      upper: Math.round(forecast + margin)
    });
  }

  const accuracy = calculateAccuracy(values, fitted);

  return {
    method: 'Linear Regression',
    forecasts,
    accuracy,
    parameters: { slope, intercept, rSquared }
  };
}

// ============================================================================
// BACKTESTED MODEL SELECTION
// ============================================================================

const FORECAST_METHOD_LABELS: Record<ForecastMethodId, string> = {
  'seasonal-naive': 'Same weekday / interval',
  'weighted-moving-average': 'Recent weighted average',
  holt: 'Trend smoothing (Holt)',
  'holt-winters': 'Trend + seasonality (Holt-Winters)',
  'linear-regression': 'Linear trend',
};

/** Predict a horizon without dates so it can be used both in the UI and in backtests. */
export function forecastValues(
  values: number[],
  method: ForecastMethodId,
  horizon: number,
  seasonLength: number = 7,
): number[] {
  if (values.length === 0 || horizon <= 0) return [];

  const safeHorizon = Math.max(1, Math.floor(horizon));
  const clamp = (value: number) => Math.max(0, Number.isFinite(value) ? value : 0);

  if (method === 'seasonal-naive') {
    const history = [...values];
    const fallback = weightedMovingAverage(values, Math.min(7, values.length)).at(-1) ?? 0;
    return Array.from({ length: safeHorizon }, () => {
      const next = history.length >= seasonLength
        ? history[history.length - seasonLength]!
        : fallback;
      history.push(next);
      return clamp(next);
    });
  }

  if (method === 'weighted-moving-average') {
    const base = weightedMovingAverage(values, Math.min(7, values.length)).at(-1) ?? 0;
    return Array.from({ length: safeHorizon }, () => clamp(base));
  }

  if (method === 'linear-regression') {
    const { slope, intercept } = linearRegression(values.map((_, index) => index), values);
    return Array.from({ length: safeHorizon }, (_, index) =>
      clamp(slope * (values.length + index) + intercept)
    );
  }

  if (method === 'holt-winters' && values.length >= seasonLength * 2) {
    const fitted = tripleExponentialSmoothing(values, seasonLength, 0.3, 0.1, 0.1);
    const level = fitted.level.at(-1) ?? 0;
    const trend = fitted.trend.at(-1) ?? 0;
    const seasonal = fitted.seasonal.slice(-seasonLength);
    return Array.from({ length: safeHorizon }, (_, index) => {
      return clamp(level + trend * (index + 1) + (seasonal[index % seasonLength] ?? 0));
    });
  }

  // Holt is also the safe fallback when there is too little seasonal history.
  const fitted = doubleExponentialSmoothing(values, 0.3, 0.1);
  const level = fitted.level.at(-1) ?? 0;
  const trend = fitted.trend.at(-1) ?? 0;
  return Array.from({ length: safeHorizon }, (_, index) => clamp(level + trend * (index + 1)));
}

/**
 * Compare every candidate on rolling, genuinely unseen portions of the series.
 * WAPE is resilient to low-volume intervals, while bias exposes systematic
 * over- or under-forecasting. This must be used for a recommendation instead
 * of comparing in-sample fit.
 */
export function backtestForecastMethods(
  values: number[],
  options: {
    seasonLength?: number;
    horizon?: number;
    minimumHistory?: number;
    maxFolds?: number;
  } = {},
): ForecastSelection | null {
  const seasonLength = Math.max(1, Math.floor(options.seasonLength ?? 7));
  const horizon = Math.max(1, Math.floor(options.horizon ?? 7));
  const minimumHistory = Math.max(seasonLength * 2, options.minimumHistory ?? 14);
  const maxFolds = Math.max(1, Math.floor(options.maxFolds ?? 12));
  if (values.length < minimumHistory + horizon) return null;

  const methods: ForecastMethodId[] = [
    'seasonal-naive',
    'weighted-moving-average',
    'holt',
    'linear-regression',
  ];
  if (values.length >= seasonLength * 3) methods.push('holt-winters');

  const possibleOrigins: number[] = [];
  for (let origin = minimumHistory; origin + horizon <= values.length; origin++) {
    possibleOrigins.push(origin);
  }
  const stride = Math.max(1, Math.ceil(possibleOrigins.length / maxFolds));
  const origins = possibleOrigins.filter((_, index) => index % stride === 0).slice(-maxFolds);

  const evaluations = methods.map((method): ForecastBacktest => {
    const actual: number[] = [];
    const predicted: number[] = [];
    for (const origin of origins) {
      predicted.push(...forecastValues(values.slice(0, origin), method, horizon, seasonLength));
      actual.push(...values.slice(origin, origin + horizon));
    }
    const totalActual = actual.reduce((sum, value) => sum + Math.abs(value), 0);
    const totalError = actual.reduce((sum, value, index) => sum + Math.abs(value - (predicted[index] ?? 0)), 0);
    const signedError = actual.reduce((sum, value, index) => sum + ((predicted[index] ?? 0) - value), 0);
    return {
      method,
      label: FORECAST_METHOD_LABELS[method],
      folds: origins.length,
      mae: actual.length === 0 ? 0 : totalError / actual.length,
      wape: totalActual === 0 ? 0 : (totalError / totalActual) * 100,
      bias: totalActual === 0 ? 0 : (signedError / totalActual) * 100,
    };
  }).sort((a, b) => a.mae - b.mae || Math.abs(a.bias) - Math.abs(b.bias));

  return { recommended: evaluations[0]!.method, evaluations, minimumHistory };
}

/** Build a chart-ready forecast from a selected method and calibrated intervals. */
export function forecastWithSelectedMethod(
  values: number[],
  dates: string[],
  horizonDays: number,
  method: ForecastMethodId,
  seasonLength: number = 7,
  backtest?: ForecastBacktest,
): ForecastResult {
  const forecastValuesForMethod = forecastValues(values, method, horizonDays, seasonLength);
  const recentStdDev = calculateStats(values.slice(-Math.max(14, seasonLength * 2))).stdDev;
  // Backtest MAE makes the uncertainty range reflect this series/model, not
  // merely the historical spread. Keep spread as a fallback for short data.
  const uncertainty = Math.max(backtest?.mae ?? 0, recentStdDev * 0.35);
  const lastDate = new Date(`${dates.at(-1)}T00:00:00`);
  const forecasts = forecastValuesForMethod.map((value, index) => {
    const futureDate = new Date(lastDate);
    futureDate.setDate(futureDate.getDate() + index + 1);
    const margin = uncertainty * 1.96 * Math.sqrt(index + 1);
    return {
      date: toLocalDateString(futureDate),
      value: Math.round(value),
      lower: Math.round(Math.max(0, value - margin)),
      upper: Math.round(value + margin),
    };
  });

  return {
    method: FORECAST_METHOD_LABELS[method],
    forecasts,
    parameters: { seasonLength, horizonDays, wape: backtest?.wape ?? 0, bias: backtest?.bias ?? 0 },
  };
}

/** Two weeks to train on and one to test on. */
const MINIMUM_DAYS = 21;

/** Filled in, a longer gap would make the tests compare made-up days with each other. */
const LONGEST_GAP_DAYS = 28;

function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00`).getDay();
}

function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00`);
  result.setDate(result.getDate() + days);
  return toLocalDateString(result);
}

/**
 * Forecast daily totals by calendar day. `dates` are in order and hold only the
 * days with data: the season is one week of open days, open days without data are
 * filled in, and closed weekdays get no forecast. Days before the last long gap are
 * left out; `startDate` is the first one used. Null if there is too little history.
 */
export function planDailyForecast(
  allDates: string[],
  allValues: number[],
  horizonDays: number,
): { selection: ForecastSelection; forecast: ForecastResult; filledDays: number; startDate: string } | null {
  let first = 0;
  allDates.forEach((date, index) => {
    if (index > 0 && date > addDays(allDates[index - 1]!, LONGEST_GAP_DAYS)) first = index;
  });
  const dates = allDates.slice(first);
  const values = allValues.slice(first);
  if (dates.length < MINIMUM_DAYS) return null;

  // Open means at least half as many days of data as the weekday that has most,
  // so a single Saturday doesn't count and a few bank holidays do no harm.
  const daysOfData = new Array<number>(7).fill(0);
  for (const date of dates) daysOfData[weekdayOf(date)]!++;
  const most = Math.max(...daysOfData);
  const isOpen = (date: string) => daysOfData[weekdayOf(date)]! * 2 >= most;
  const seasonLength = daysOfData.filter(days => days * 2 >= most).length;

  const recorded = new Map(dates.map((date, index) => [date, values[index]!]));
  const lastDate = dates.at(-1)!;
  const series: number[] = [];
  let filledDays = 0;
  for (let date = dates.find(isOpen)!; date <= lastDate; date = addDays(date, 1)) {
    if (!isOpen(date)) continue;
    const value = recorded.get(date);
    if (value === undefined) filledDays++;
    // The same weekday one week earlier stands in for a missing day.
    series.push(value ?? series.at(-seasonLength) ?? series.at(-1)!);
  }

  const selection = backtestForecastMethods(series, { seasonLength, horizon: 7 });
  if (!selection) return null;

  const openDays = Array.from({ length: horizonDays }, (_, index) => addDays(lastDate, index + 1))
    .filter(isOpen);
  const forecast = forecastWithSelectedMethod(
    series,
    dates,
    openDays.length,
    selection.recommended,
    seasonLength,
    selection.evaluations[0],
  );
  forecast.forecasts = forecast.forecasts.map((point, index) => ({ ...point, date: openDays[index]! }));

  return { selection, forecast, filledDays, startDate: dates[0]! };
}

// ============================================================================
// ACCURACY METRICS
// ============================================================================

/**
 * Calculate forecast accuracy metrics
 */
export function calculateAccuracy(
  actual: number[],
  predicted: number[]
): { mae: number; mape: number; rmse: number } {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return { mae: 0, mape: 0, rmse: 0 };

  let sumAbsError = 0;
  let sumAbsPercentError = 0;
  let sumSquaredError = 0;
  let countMape = 0;

  for (let i = 0; i < n; i++) {
    const a = actual[i]!;
    const p = predicted[i]!;
    const error = a - p;
    sumAbsError += Math.abs(error);
    sumSquaredError += error * error;

    if (a !== 0) {
      sumAbsPercentError += Math.abs(error / a);
      countMape++;
    }
  }

  return {
    mae: sumAbsError / n,
    mape: countMape > 0 ? (sumAbsPercentError / countMape) * 100 : 0,
    rmse: Math.sqrt(sumSquaredError / n)
  };
}

/**
 * Auto-select best forecasting method based on data characteristics
 */
export function autoSelectMethod(
  values: number[],
  seasonLength: number = 7
): 'sma' | 'wma' | 'ses' | 'des' | 'tes' | 'regression' {
  const n = values.length;

  // Check for trend
  const xValues = values.map((_, i) => i);
  const { rSquared: trendR2 } = linearRegression(xValues, values);
  const hasTrend = trendR2 > 0.3;

  // Check for seasonality (simple variance ratio test)
  if (n >= seasonLength * 2) {
    const decomp = decomposeSeasonality(values, seasonLength);
    const seasonalVar = calculateStats(decomp.seasonalIndices).stdDev;
    const overallVar = calculateStats(values).stdDev;
    const hasSeasonality = seasonalVar / overallVar > 0.1;

    if (hasSeasonality && hasTrend) return 'tes';
    if (hasSeasonality) return 'tes';
  }

  if (hasTrend) {
    return trendR2 > 0.7 ? 'regression' : 'des';
  }

  // Default to weighted moving average for stable data
  return 'wma';
}
