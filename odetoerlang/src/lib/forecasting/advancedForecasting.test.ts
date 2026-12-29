import { afterAll, beforeAll, describe, test, expect } from 'vitest';
import { toLocalDateString } from '../dateUtils';
import {
  simpleMovingAverage,
  weightedMovingAverage,
  simpleExponentialSmoothing,
  doubleExponentialSmoothing,
  tripleExponentialSmoothing,
  decomposeSeasonality,
  forecastWithMovingAverage,
  forecastWithExponentialSmoothing,
  forecastWithRegression,
  calculateAccuracy,
  autoSelectMethod,
  backtestForecastMethods,
  forecastValues,
  forecastWithSelectedMethod,
  planDailyForecast,
} from './advancedForecasting';

// ============================================================================
// MOVING AVERAGE TESTS
// ============================================================================

describe('simpleMovingAverage', () => {
  test('calculates SMA correctly', () => {
    const values = [10, 20, 30, 40, 50];
    const sma = simpleMovingAverage(values, 3);

    // First values use available data
    expect(sma[0]).toBe(10); // Only one value
    expect(sma[1]).toBe(15); // (10+20)/2
    expect(sma[2]).toBe(20); // (10+20+30)/3
    expect(sma[3]).toBe(30); // (20+30+40)/3
    expect(sma[4]).toBe(40); // (30+40+50)/3
  });

  test('handles window larger than data', () => {
    const values = [10, 20, 30];
    const sma = simpleMovingAverage(values, 5);

    expect(sma).toHaveLength(3);
    expect(sma[2]).toBe(20); // Average of all
  });

  test('handles empty array', () => {
    const sma = simpleMovingAverage([], 3);
    expect(sma).toHaveLength(0);
  });
});

describe('weightedMovingAverage', () => {
  test('weights recent values more', () => {
    const values = [10, 20, 30, 40, 50];
    const wma = weightedMovingAverage(values, 3);
    const sma = simpleMovingAverage(values, 3);

    // WMA should be closer to recent values than SMA
    expect(wma[4]!).toBeGreaterThan(sma[4]!);
  });

  test('calculates correctly', () => {
    const values = [10, 20, 30];
    const wma = weightedMovingAverage(values, 3);

    // Weights: 1, 2, 3 (sum = 6)
    // (10*1 + 20*2 + 30*3) / 6 = (10 + 40 + 90) / 6 = 140/6 ≈ 23.33
    expect(wma[2]).toBeCloseTo(23.33, 1);
  });
});

// ============================================================================
// EXPONENTIAL SMOOTHING TESTS
// ============================================================================

describe('simpleExponentialSmoothing', () => {
  test('first value equals input', () => {
    const values = [100, 120, 110, 130];
    const ses = simpleExponentialSmoothing(values, 0.3);

    expect(ses[0]).toBe(100);
  });

  test('smooths values', () => {
    const values = [100, 200, 100, 200, 100];
    const ses = simpleExponentialSmoothing(values, 0.3);

    // Smoothed values should be less volatile
    const inputVariance = calculateVariance(values);
    const outputVariance = calculateVariance(ses);

    expect(outputVariance).toBeLessThan(inputVariance);
  });

  test('alpha=1 equals original values', () => {
    const values = [100, 120, 110];
    const ses = simpleExponentialSmoothing(values, 1);

    expect(ses).toEqual(values);
  });

  test('alpha=0 maintains first value', () => {
    const values = [100, 120, 110];
    const ses = simpleExponentialSmoothing(values, 0);

    expect(ses).toEqual([100, 100, 100]);
  });
});

describe('doubleExponentialSmoothing', () => {
  test('captures trend', () => {
    const values = [100, 110, 120, 130, 140, 150];
    const { trend } = doubleExponentialSmoothing(values, 0.5, 0.3);

    // All trend values should be positive for increasing data
    expect(trend.every(t => t > 0)).toBe(true);
  });

  test('returns level, trend, and fitted', () => {
    const values = [100, 120, 140];
    const result = doubleExponentialSmoothing(values, 0.3, 0.1);

    expect(result.level).toHaveLength(3);
    expect(result.trend).toHaveLength(3);
    expect(result.fitted).toHaveLength(3);
  });
});

describe('tripleExponentialSmoothing', () => {
  test('captures seasonality', () => {
    // Create seasonal data with period 4
    const values = [100, 120, 80, 90, 110, 130, 85, 95, 115, 135, 90, 100];
    const result = tripleExponentialSmoothing(values, 4, 0.3, 0.1, 0.1);

    expect(result.seasonal).toHaveLength(values.length);
    expect(result.fitted).toHaveLength(values.length);
  });

  test('falls back to double ES for short data', () => {
    const values = [100, 110, 120];
    const result = tripleExponentialSmoothing(values, 7, 0.3, 0.1, 0.1);

    // Should still return valid structure
    expect(result.level).toHaveLength(3);
    expect(result.fitted).toHaveLength(3);
  });
});

// ============================================================================
// SEASONAL DECOMPOSITION TESTS
// ============================================================================

describe('decomposeSeasonality', () => {
  test('extracts seasonal pattern', () => {
    // Create strongly seasonal data
    const period = 7;
    const seasonalPattern = [1.2, 1.1, 1.0, 0.9, 0.8, 0.5, 0.5];
    const values: number[] = [];
    for (let i = 0; i < 28; i++) {
      values.push(100 * seasonalPattern[i % period]!);
    }

    const decomp = decomposeSeasonality(values, period, true);

    expect(decomp.seasonalIndices).toHaveLength(period);
    expect(decomp.trend).toHaveLength(values.length);
    expect(decomp.seasonal).toHaveLength(values.length);
    expect(decomp.residual).toHaveLength(values.length);
  });

  test('seasonal indices sum to approximately zero (additive)', () => {
    const values = Array.from({ length: 28 }, (_, i) => 100 + Math.sin(i * Math.PI / 3.5) * 20);
    const decomp = decomposeSeasonality(values, 7, true);

    const sum = decomp.seasonalIndices.reduce((a, b) => a + b, 0);
    expect(Math.abs(sum)).toBeLessThan(0.01);
  });
});

// ============================================================================
// FORECAST GENERATION TESTS
// ============================================================================

describe('forecastWithMovingAverage', () => {
  test('generates correct number of forecasts', () => {
    const values = [100, 110, 120, 130, 140, 150, 160];
    const dates = values.map((_, i) => `2024-01-${String(i + 1).padStart(2, '0')}`);

    const result = forecastWithMovingAverage(values, dates, 14, 7);

    expect(result.forecasts).toHaveLength(14);
    expect(result.method).toBe('Simple Moving Average');
  });

  test('forecasts start from day after last date', () => {
    const values = [100, 110, 120];
    const dates = ['2024-01-01', '2024-01-02', '2024-01-03'];

    const result = forecastWithMovingAverage(values, dates, 7, 3);

    expect(result.forecasts[0]!.date).toBe('2024-01-04');
    expect(result.forecasts[6]!.date).toBe('2024-01-10');
  });

  test('includes confidence intervals', () => {
    const values = [100, 110, 120, 130, 140];
    const dates = values.map((_, i) => `2024-01-${String(i + 1).padStart(2, '0')}`);

    const result = forecastWithMovingAverage(values, dates, 7, 3);

    result.forecasts.forEach(point => {
      expect(point.lower).toBeDefined();
      expect(point.upper).toBeDefined();
      expect(point.lower!).toBeLessThanOrEqual(point.value);
      expect(point.upper!).toBeGreaterThanOrEqual(point.value);
    });
  });
});

describe('forecastWithExponentialSmoothing', () => {
  test('generates forecasts with trend (double)', () => {
    const values = [100, 120, 140, 160, 180, 200];
    const dates = values.map((_, i) => `2024-01-${String(i + 1).padStart(2, '0')}`);

    const result = forecastWithExponentialSmoothing(values, dates, 7, 7, 'double');

    expect(result.method).toBe('Double Exponential Smoothing (Holt)');
    // Forecasts should continue the upward trend
    expect(result.forecasts[0]!.value).toBeGreaterThan(values[values.length - 1]! - 50);
  });

  test('captures seasonality (triple)', () => {
    const values = Array.from({ length: 28 }, (_, i) => 100 + (i % 7) * 10);
    const dates = values.map((_, i) => {
      const d = new Date('2024-01-01T00:00:00');
      d.setDate(d.getDate() + i);
      return toLocalDateString(d);
    });

    const result = forecastWithExponentialSmoothing(values, dates, 14, 7, 'triple');

    expect(result.method).toBe('Triple Exponential Smoothing (Holt-Winters)');
    expect(result.parameters.seasonLength).toBe(7);
  });
});

describe('forecastWithRegression', () => {
  test('forecasts linear trend', () => {
    const values = [100, 110, 120, 130, 140];
    const dates = values.map((_, i) => `2024-01-${String(i + 1).padStart(2, '0')}`);

    const result = forecastWithRegression(values, dates, 5);

    expect(result.method).toBe('Linear Regression');
    expect(result.parameters.slope).toBeCloseTo(10, 0);
    // Next value should be around 150
    expect(result.forecasts[0]!.value).toBeCloseTo(150, -1);
  });

  test('includes r-squared in parameters', () => {
    const values = [100, 110, 120, 130, 140];
    const dates = values.map((_, i) => `2024-01-${String(i + 1).padStart(2, '0')}`);

    const result = forecastWithRegression(values, dates, 5);

    expect(result.parameters.rSquared).toBeCloseTo(1, 2);
  });
});

// ============================================================================
// ACCURACY METRICS TESTS
// ============================================================================

describe('calculateAccuracy', () => {
  test('perfect predictions have zero error', () => {
    const actual = [100, 110, 120];
    const predicted = [100, 110, 120];

    const accuracy = calculateAccuracy(actual, predicted);

    expect(accuracy.mae).toBe(0);
    expect(accuracy.mape).toBe(0);
    expect(accuracy.rmse).toBe(0);
  });

  test('calculates MAE correctly', () => {
    const actual = [100, 100, 100];
    const predicted = [90, 110, 100];

    const accuracy = calculateAccuracy(actual, predicted);

    // |100-90| + |100-110| + |100-100| = 10 + 10 + 0 = 20
    // MAE = 20/3 ≈ 6.67
    expect(accuracy.mae).toBeCloseTo(6.67, 1);
  });

  test('calculates MAPE correctly', () => {
    const actual = [100, 200];
    const predicted = [90, 180];

    const accuracy = calculateAccuracy(actual, predicted);

    // |100-90|/100 + |200-180|/200 = 0.1 + 0.1 = 0.2
    // MAPE = 0.2/2 * 100 = 10%
    expect(accuracy.mape).toBeCloseTo(10, 0);
  });

  test('calculates RMSE correctly', () => {
    const actual = [100, 100];
    const predicted = [90, 110];

    const accuracy = calculateAccuracy(actual, predicted);

    // MSE = ((100-90)^2 + (100-110)^2) / 2 = (100 + 100) / 2 = 100
    // RMSE = sqrt(100) = 10
    expect(accuracy.rmse).toBe(10);
  });

  test('handles zero actuals in MAPE', () => {
    const actual = [0, 100, 100];
    const predicted = [10, 90, 110];

    const accuracy = calculateAccuracy(actual, predicted);

    // Only non-zero actuals counted in MAPE
    expect(accuracy.mape).toBeGreaterThan(0);
  });
});

// ============================================================================
// AUTO-SELECT METHOD TESTS
// ============================================================================

describe('autoSelectMethod', () => {
  test('selects regression for strong linear trend', () => {
    const values = [100, 120, 140, 160, 180, 200, 220, 240, 260, 280];
    const method = autoSelectMethod(values);

    expect(method).toBe('regression');
  });

  test('selects WMA for stable data', () => {
    const values = [100, 102, 98, 101, 99, 100, 102, 98, 101, 99];
    const method = autoSelectMethod(values);

    expect(['wma', 'sma', 'ses']).toContain(method);
  });

  test('selects TES for seasonal data with trend', () => {
    // Create seasonal + trending data
    const values: number[] = [];
    for (let i = 0; i < 28; i++) {
      values.push(100 + i * 2 + Math.sin(i * Math.PI / 3.5) * 30);
    }
    const method = autoSelectMethod(values, 7);

    expect(['tes', 'des']).toContain(method);
  });
});

// ============================================================================
// BACKTESTED MODEL SELECTION TESTS
// ============================================================================

describe('backtestForecastMethods', () => {
  test('recommends seasonal naive from held-out weekly data', () => {
    const weeklyShape = [140, 165, 150, 145, 130, 90, 70];
    const values = Array.from({ length: 56 }, (_, index) => weeklyShape[index % 7]!);

    const result = backtestForecastMethods(values, { seasonLength: 7, horizon: 7 });

    expect(result).not.toBeNull();
    expect(result!.recommended).toBe('seasonal-naive');
    expect(result!.evaluations[0]!.wape).toBeCloseTo(0, 6);
    expect(result!.evaluations[0]!.folds).toBeGreaterThan(0);
  });

  test('uses only hold-out observations and returns null when history is insufficient', () => {
    expect(backtestForecastMethods(Array.from({ length: 20 }, (_, i) => i), {
      seasonLength: 7,
      horizon: 7,
    })).toBeNull();
  });

  test('returns finite, non-negative forecasts for every model', () => {
    const values = Array.from({ length: 35 }, (_, index) => 100 + (index % 7) * 12 + index);
    const methods = ['seasonal-naive', 'weighted-moving-average', 'holt', 'holt-winters', 'linear-regression'] as const;

    methods.forEach((method) => {
      const prediction = forecastValues(values, method, 14, 7);
      expect(prediction).toHaveLength(14);
      expect(prediction.every(value => Number.isFinite(value) && value >= 0)).toBe(true);
    });
  });

  test('turns the winning backtest into a chart-ready forecast with intervals', () => {
    const values = Array.from({ length: 42 }, (_, index) => [100, 130, 110, 90, 80, 60, 55][index % 7]!);
    const dates = values.map((_, index) => {
      const date = new Date('2025-01-01T00:00:00');
      date.setDate(date.getDate() + index);
      return toLocalDateString(date);
    });
    const selection = backtestForecastMethods(values, { seasonLength: 7, horizon: 7 });
    const result = forecastWithSelectedMethod(
      values,
      dates,
      14,
      selection!.recommended,
      7,
      selection!.evaluations[0],
    );

    expect(result.forecasts).toHaveLength(14);
    expect(result.forecasts[0]!.lower).toBeLessThanOrEqual(result.forecasts[0]!.value);
    expect(result.forecasts[0]!.upper).toBeGreaterThanOrEqual(result.forecasts[0]!.value);
    expect(result.parameters.wape).toBeCloseTo(selection!.evaluations[0]!.wape, 6);
  });
});

describe('Holt-Winters seasonal alignment', () => {
  const weekly = [120, 400, 480, 40, 440, 160, 80];
  const patterns = [weekly, [240, 80, 320, 160]];

  function series(pattern: number[], length: number, slope = 0): number[] {
    return Array.from(
      { length },
      (_, i) => pattern[i % pattern.length]! + slope * i,
    );
  }

  for (const pattern of patterns) {
    const seasonLength = pattern.length;
    const horizon = 3 * seasonLength + 2;

    // Every history length from two seasons up to, but excluding, thirteen.
    const lengths = Array.from(
      { length: 11 * seasonLength },
      (_, i) => 2 * seasonLength + i,
    );

    // R1
    test(`forecasts every position of a repeating ${seasonLength}-day season`, () => {
      for (const length of lengths) {
        const values = series(pattern, length);
        const predictions = forecastValues(
          values, 'holt-winters', horizon, seasonLength,
        );

        expect(predictions).toHaveLength(horizon);

        for (let h = 0; h < horizon; h++) {
          const expected = pattern[(length + h) % seasonLength]!;

          expect(
            Math.abs(predictions[h]! - expected),
            `History ${length}, forecast step ${h + 1}`,
          ).toBeLessThan(0.5);
        }
      }
    });

    // R2
    test(`follows a linear trend and a ${seasonLength}-day season together`, () => {
      for (const length of lengths) {
        const values = series(pattern, length, 1);
        const predictions = forecastValues(
          values, 'holt-winters', horizon, seasonLength,
        );

        // Allow more smoothing error during the first few seasons.
        const tolerance = length < 6 * seasonLength ? 18 : 6;

        expect(predictions).toHaveLength(horizon);

        for (let h = 0; h < horizon; h++) {
          const index = length + h;
          const expected = pattern[index % seasonLength]! + index;

          expect(
            Math.abs(predictions[h]! - expected),
            `History ${length}, forecast step ${h + 1}`,
          ).toBeLessThan(tolerance);
        }
      }
    });

    // R3
    test(`aligns seasonal factors with observations in a ${seasonLength}-day season`, () => {
      const values = series(pattern, 8 * seasonLength + 3);
      const { seasonal } = tripleExponentialSmoothing(values, seasonLength);

      expect(seasonal).toHaveLength(values.length);

      // The same position must retain the same seasonal factor.
      for (let i = seasonLength; i < values.length; i++) {
        expect(
          seasonal[i]!,
          `Observations ${i - seasonLength} and ${i}`,
        ).toBeCloseTo(seasonal[i - seasonLength]!, 6);
      }

      // Every pair of positions must have the same relative order
      // as the corresponding observations.
      for (let i = 0; i < seasonLength; i++) {
        for (let j = i + 1; j < seasonLength; j++) {
          expect(
            Math.sign(seasonal[i]! - seasonal[j]!),
            `Seasonal positions ${i} and ${j}`,
          ).toBe(Math.sign(pattern[i]! - pattern[j]!));
        }
      }
    });

    // R4
    test(`rounds correctly aligned triple forecasts for a ${seasonLength}-day season`, () => {
      // Exercise rounding in both directions.
      const fractionalPattern = pattern.map(
        (value, i) => value + (i % 2 === 0 ? 0.25 : 0.75),
      );

      for (const length of lengths) {
        const values = series(fractionalPattern, length);
        const dates = values.map((_, i) => {
          const date = new Date('2024-01-01T00:00:00');
          date.setDate(date.getDate() + i);
          return toLocalDateString(date);
        });

        const result = forecastWithExponentialSmoothing(
          values, dates, horizon, seasonLength, 'triple',
        );

        const expected = Array.from(
          { length: horizon },
          (_, h) => Math.round(fractionalPattern[(length + h) % seasonLength]!),
        );

        expect(
          result.forecasts.map(point => point.value),
          `History ${length}`,
        ).toEqual(expected);
      }
    });
  }

  // R5
  test('ranks Holt-Winters ahead of non-seasonal methods on a trending weekly pattern', () => {
    const values = series(weekly, 87, 1);
    const result = backtestForecastMethods(values, {
      seasonLength: 7,
      horizon: 7,
    });

    expect(result).not.toBeNull();

    const ranking = result!.evaluations.map(evaluation => evaluation.method);
    const holtWintersRank = ranking.indexOf('holt-winters');

    expect(holtWintersRank).toBeGreaterThanOrEqual(0);

    const nonSeasonalMethods = [
      'weighted-moving-average',
      'holt',
      'linear-regression',
    ] as const;

    for (const method of nonSeasonalMethods) {
      expect(ranking).toContain(method);
      expect(
        holtWintersRank,
        `Holt-Winters should rank ahead of ${method}`,
      ).toBeLessThan(ranking.indexOf(method));
    }
  });
});

// ============================================================================
// FORECAST BY CALENDAR DAY
// ============================================================================

const WEEKDAY_VOLUMES = [500, 100, 400, 200, 600, 300, 700];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];
const MONDAY_TO_SATURDAY = [1, 2, 3, 4, 5, 6];

// These helpers use UTC, so the expected dates don't depend on the time zone.
function calendarDates(first: string, last: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${first}T00:00:00Z`);
  const end = new Date(`${last}T00:00:00Z`);

  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function dailyHistory(
  first: string,
  last: string,
  openDays: number[],
  missing: string[] = [],
  extra: string[] = [],
) {
  const dates = calendarDates(first, last).filter(
    date =>
      (openDays.includes(weekday(date)) && !missing.includes(date)) ||
      extra.includes(date),
  );

  return { dates, values: dates.map(date => WEEKDAY_VOLUMES[weekday(date)]!) };
}

/** Each forecast is within 5% of its weekday, which rules out every other weekday. */
function expectForecast(
  result: ReturnType<typeof planDailyForecast>,
  filledDays: number,
  expectedDates: string[],
  expectedValues: number[],
) {
  expect(expectedValues).toHaveLength(expectedDates.length);
  expect(result).not.toBeNull();
  expect(result!.filledDays).toBe(filledDays);

  const { forecasts } = result!.forecast;
  expect(forecasts.map(point => point.date)).toEqual(expectedDates);

  forecasts.forEach((point, index) => {
    const expected = expectedValues[index]!;
    expect(Number.isFinite(point.value)).toBe(true);
    expect(point.value, point.date).toBeGreaterThanOrEqual(expected * 0.95);
    expect(point.value, point.date).toBeLessThanOrEqual(expected * 1.05);
  });
}

describe('planDailyForecast', () => {
  const timeZone = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'Europe/London';
    // Without the change of the clocks, A6 would prove nothing.
    expect(new Date(2024, 6, 1).getTimezoneOffset()).toBe(-60);
  });

  afterAll(() => {
    if (timeZone === undefined) delete process.env.TZ;
    else process.env.TZ = timeZone;
  });

  const springDates = [
    '2024-03-28', '2024-03-29', '2024-03-30', '2024-03-31', '2024-04-01', '2024-04-02',
    '2024-04-03', '2024-04-04', '2024-04-05', '2024-04-06', '2024-04-07', '2024-04-08',
  ];
  const springValues = [600, 300, 700, 500, 100, 400, 200, 600, 300, 700, 500, 100];

  test('A1, A6: forecasts every calendar day across the start of summer time and a month', () => {
    const { dates, values } = dailyHistory('2024-02-01', '2024-03-27', EVERY_DAY);
    expect(dates).toHaveLength(56);

    expectForecast(planDailyForecast(dates, values, 12), 0, springDates, springValues);
  });

  test('A1, A6: forecasts every calendar day across the end of summer time', () => {
    const { dates, values } = dailyHistory('2024-08-31', '2024-10-25', EVERY_DAY);
    expect(dates).toHaveLength(56);

    const result = planDailyForecast(dates, values, 10);

    expectForecast(
      result,
      0,
      [
        '2024-10-26', '2024-10-27', '2024-10-28', '2024-10-29', '2024-10-30',
        '2024-10-31', '2024-11-01', '2024-11-02', '2024-11-03', '2024-11-04',
      ],
      [700, 500, 100, 400, 200, 600, 300, 700, 500, 100],
    );
    expect(result!.forecast.forecasts.filter(point => point.date === '2024-10-27')).toHaveLength(1);
  });

  const workingDates = [
    '2024-10-28', '2024-10-29', '2024-10-30', '2024-10-31', '2024-11-01', '2024-11-04',
  ];
  const workingValues = [100, 400, 200, 600, 300, 100];

  test('A2: forecasts only Monday to Friday within the calendar horizon', () => {
    const { dates, values } = dailyHistory('2024-09-02', '2024-10-25', MONDAY_TO_FRIDAY);
    expect(dates).toHaveLength(40);

    expectForecast(planDailyForecast(dates, values, 10), 0, workingDates, workingValues);
  });

  test('A2: forecasts only Monday to Saturday within the calendar horizon', () => {
    const { dates, values } = dailyHistory('2024-08-31', '2024-10-25', MONDAY_TO_SATURDAY);
    expect(dates).toHaveLength(48);

    expectForecast(
      planDailyForecast(dates, values, 10),
      0,
      [
        '2024-10-26', '2024-10-28', '2024-10-29', '2024-10-30',
        '2024-10-31', '2024-11-01', '2024-11-02', '2024-11-04',
      ],
      [700, 100, 400, 200, 600, 300, 700, 100],
    );
  });

  test.each([
    { missing: ['2024-11-12', '2024-12-05', '2024-12-25'], observations: 37 },
    { missing: [], observations: 40 },
  ])('A3, A6: $missing.length missing working days keep the pattern across New Year', ({ missing, observations }) => {
    const { dates, values } = dailyHistory('2024-11-04', '2024-12-27', MONDAY_TO_FRIDAY, missing);
    expect(dates).toHaveLength(observations);

    expectForecast(
      planDailyForecast(dates, values, 12),
      missing.length,
      [
        '2024-12-30', '2024-12-31', '2025-01-01', '2025-01-02',
        '2025-01-03', '2025-01-06', '2025-01-07', '2025-01-08',
      ],
      [100, 400, 200, 600, 300, 100, 400, 200],
    );
  });

  test('A3: fills missing days in a seven-day history', () => {
    const { dates, values } = dailyHistory(
      '2024-02-01', '2024-03-27', EVERY_DAY, ['2024-02-13', '2024-03-03', '2024-03-21'],
    );
    expect(dates).toHaveLength(53);

    expectForecast(planDailyForecast(dates, values, 12), 3, springDates, springValues);
  });

  test.each(['2024-10-12', '2024-10-13'])('A4: a single weekend day (%s) does not open the weekend', (extra) => {
    const { dates, values } = dailyHistory('2024-08-31', '2024-10-25', MONDAY_TO_FRIDAY, [], [extra]);
    expect(dates).toHaveLength(41);

    expectForecast(planDailyForecast(dates, values, 10), 0, workingDates, workingValues);
  });

  test.each([
    { description: 'seven-day week', openDays: EVERY_DAY, twentieth: '2024-01-20', twentyFirst: '2024-01-21' },
    { description: 'Monday to Friday', openDays: MONDAY_TO_FRIDAY, twentieth: '2024-01-26', twentyFirst: '2024-01-29' },
  ])('A5: requires 21 observations for a $description', ({ openDays, twentieth, twentyFirst }) => {
    const short = dailyHistory('2024-01-01', twentieth, openDays);
    const enough = dailyHistory('2024-01-01', twentyFirst, openDays);
    expect(short.dates).toHaveLength(20);
    expect(enough.dates).toHaveLength(21);

    expect(planDailyForecast(short.dates, short.values, 7)).toBeNull();

    const result = planDailyForecast(enough.dates, enough.values, 7);
    expect(result).not.toBeNull();
    expect(result?.filledDays).toBe(0);
  });

  test('A5: filled days cannot bring 20 observations up to 21', () => {
    const { dates, values } = dailyHistory(
      '2024-01-01', '2024-01-29', MONDAY_TO_FRIDAY, ['2024-01-10'],
    );
    expect(dates).toHaveLength(20);
    expect(planDailyForecast(dates, values, 7)).toBeNull();
  });

  test('N5: old example data makes no difference to 60 recent days', () => {
    const old = dailyHistory('2023-01-01', '2023-01-28', EVERY_DAY);
    const recent = dailyHistory('2025-01-29', '2025-03-29', EVERY_DAY);

    expect(old.dates).toHaveLength(28);
    expect(recent.dates).toHaveLength(60);

    const alone = planDailyForecast(recent.dates, recent.values, 14);
    const combined = planDailyForecast(
      [...old.dates, ...recent.dates],
      [...old.values.map(value => value * 100), ...recent.values],
      14,
    );

    expect(alone).not.toBeNull();
    expect(alone!.startDate).toBe('2025-01-29');
    expect(alone!.filledDays).toBe(0);
    expect(combined).toEqual(alone);
  });

  test('N5: only the last long gap decides the start, open days and forecast', () => {
    const oldest = dailyHistory('2022-01-01', '2022-01-28', EVERY_DAY);
    const middle = dailyHistory('2024-06-10', '2024-07-07', EVERY_DAY);
    const recent = dailyHistory(
      '2024-08-05', '2024-10-25', MONDAY_TO_FRIDAY, ['2024-09-11'],
    );

    expect(recent.dates).toHaveLength(59);

    const alone = planDailyForecast(recent.dates, recent.values, 10);
    const combined = planDailyForecast(
      [...oldest.dates, ...middle.dates, ...recent.dates],
      [
        ...oldest.values.map(value => value * 100),
        ...middle.values.map(value => value * 10),
        ...recent.values,
      ],
      10,
    );

    expectForecast(alone, 1, workingDates, workingValues);
    expect(alone!.startDate).toBe('2024-08-05');

    // Includes method selection, backtesting results and all forecast points.
    expect(combined).toEqual(alone);
  });

  test('N5: dates exactly 28 days apart retain the earlier history', () => {
    const first = dailyHistory('2024-01-01', '2024-01-28', EVERY_DAY);
    const second = dailyHistory('2024-02-25', '2024-03-23', EVERY_DAY);

    const result = planDailyForecast(
      [...first.dates, ...second.dates],
      [...first.values, ...second.values],
      7,
    );

    expect(result).not.toBeNull();
    expect(result!.startDate).toBe('2024-01-01');

    // 28 days between observations leaves 27 unobserved calendar dates.
    expect(result!.filledDays).toBe(27);
  });

  test('N5: dates 29 days apart discard the earlier history', () => {
    const first = dailyHistory('2024-01-01', '2024-01-28', EVERY_DAY);
    const second = dailyHistory('2024-02-26', '2024-03-17', EVERY_DAY);

    expect(second.dates).toHaveLength(21);

    const alone = planDailyForecast(second.dates, second.values, 7);
    const combined = planDailyForecast(
      [...first.dates, ...second.dates],
      [...first.values, ...second.values],
      7,
    );

    expect(alone).not.toBeNull();
    expect(alone!.startDate).toBe('2024-02-26');
    expect(alone!.filledDays).toBe(0);
    expect(combined).toEqual(alone);
  });

  test('N5: 20 recent observations cannot borrow older observations', () => {
    const first = dailyHistory('2024-01-01', '2024-01-28', EVERY_DAY);
    const second = dailyHistory('2024-02-26', '2024-03-16', EVERY_DAY);

    expect(second.dates).toHaveLength(20);

    expect(planDailyForecast(
      [...first.dates, ...second.dates],
      [...first.values, ...second.values],
      7,
    )).toBeNull();
  });

  test('N5: filling a recent missing day cannot supply observation 21', () => {
    const first = dailyHistory('2024-01-01', '2024-01-28', EVERY_DAY);
    const second = dailyHistory(
      '2024-02-26', '2024-03-17', EVERY_DAY, ['2024-03-05'],
    );

    expect(second.dates).toHaveLength(20);

    expect(planDailyForecast(
      [...first.dates, ...second.dates],
      [...first.values, ...second.values],
      7,
    )).toBeNull();
  });

  test('N5: a single far-future observation leaves insufficient history', () => {
    const history = dailyHistory('2024-01-01', '2024-02-29', EVERY_DAY);

    expect(history.dates).toHaveLength(60);

    expect(planDailyForecast(
      [...history.dates, '9999-12-31'],
      [...history.values, 250],
      7,
    )).toBeNull();
  });
});

describe('backtestForecastMethods ranking', () => {
  test('B1: ranks the lowest mean absolute error first', () => {
    const { values } = dailyHistory('2024-01-01', '2024-04-21', EVERY_DAY);
    expect(values).toHaveLength(112);
    const doubled = values.map((value, index) => (index < 84 ? value : value * 2));

    const { evaluations } = backtestForecastMethods(doubled)!;
    expect(evaluations.length).toBeGreaterThan(1);

    const errors = evaluations.map(evaluation => evaluation.mae);
    for (const error of errors) {
      expect(Number.isFinite(error)).toBe(true);
      expect(error).toBeGreaterThanOrEqual(0);
    }

    expect(Math.max(...errors)).toBeGreaterThan(Math.min(...errors));
    expect(errors[0]).toBe(Math.min(...errors));
  });

  test('B1: ranks zero-MAE methods first when every test value is zero', () => {
    const history = Array.from({ length: 21 }, (_, i) => 205 - 10 * i)
    const values = [...history, ...Array<number>(7).fill(0)]

    const result = backtestForecastMethods(values, {
      seasonLength: 7,
      horizon: 7,
      minimumHistory: 21,
      maxFolds: 1,
    })

    expect(result).not.toBeNull()
    const { evaluations } = result!

    for (const { mae, wape } of evaluations) {
      expect(Number.isFinite(mae)).toBe(true)
      expect(mae).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(wape)).toBe(true)
      expect(wape).toBeGreaterThanOrEqual(0)
    }

    // Verify that the fixture distinguishes the two methods.
    expect(evaluations.find(e => e.method === 'seasonal-naive')?.mae)
      .toBe(35)
    expect(evaluations.find(e => e.method === 'linear-regression')?.mae)
      .toBe(0)

    expect(evaluations.some(e => e.mae === 0)).toBe(true)
    expect(evaluations.some(e => e.mae > 0)).toBe(true)

    // The first evaluation must have the lowest error.
    expect(evaluations[0]?.mae).toBe(0)

    // No positive-error evaluation may precede a zero-error evaluation.
    let seenPositive = false
    for (const { mae } of evaluations) {
      if (mae > 0) seenPositive = true
      if (mae === 0) expect(seenPositive).toBe(false)
    }
  })
});

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function calculateVariance(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
}
