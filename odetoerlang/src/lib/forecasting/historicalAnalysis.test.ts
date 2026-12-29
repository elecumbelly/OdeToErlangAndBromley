import { describe, test, expect } from 'vitest';
import { toLocalDateString, parseDateDow } from '../dateUtils';
import {
  calculateStats,
  linearRegression,
  aggregateByDay,
  analyzeDayOfWeek,
  analyzeMonthly,
  analyzeTrend,
  analyzeHistoricalData,
  describeIntervals,
  getForecastFromPatterns
} from './historicalAnalysis';
import type { HistoricalData } from '../database/dataAccess';

// ============================================================================
// TEST DATA
// ============================================================================

function createMockHistoricalData(
  dates: string[],
  volumes: number[],
  aht: number = 240
): HistoricalData[] {
  return dates.map((date, i) => ({
    campaign_id: 1,
    date,
    volume: volumes[i]!,
    aht,
    sla_achieved: 0.85,
    asa: 15,
    abandons: Math.round(volumes[i]! * 0.05)
  }));
}

// ============================================================================
// calculateStats Tests
// ============================================================================

describe('calculateStats', () => {
  test('calculates basic statistics correctly', () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const stats = calculateStats(values);

    expect(stats.count).toBe(10);
    expect(stats.mean).toBe(5.5);
    expect(stats.median).toBe(5.5);
    expect(stats.min).toBe(1);
    expect(stats.max).toBe(10);
  });

  test('handles empty array', () => {
    const stats = calculateStats([]);
    expect(stats.count).toBe(0);
    expect(stats.mean).toBe(0);
  });

  test('calculates percentiles correctly', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    const stats = calculateStats(values);

    expect(stats.p25).toBeCloseTo(25.75, 1);
    expect(stats.p75).toBeCloseTo(75.25, 1);
    expect(stats.p90).toBeCloseTo(90.1, 1);
  });

  test('calculates standard deviation', () => {
    const values = [2, 4, 4, 4, 5, 5, 7, 9];
    const stats = calculateStats(values);
    expect(stats.stdDev).toBeCloseTo(2, 0);
  });
});

// ============================================================================
// linearRegression Tests
// ============================================================================

describe('linearRegression', () => {
  test('fits perfect linear data', () => {
    const x = [1, 2, 3, 4, 5];
    const y = [2, 4, 6, 8, 10]; // y = 2x

    const { slope, intercept, rSquared } = linearRegression(x, y);

    expect(slope).toBeCloseTo(2, 5);
    expect(intercept).toBeCloseTo(0, 5);
    expect(rSquared).toBeCloseTo(1, 5);
  });

  test('handles single point', () => {
    const x = [1];
    const y = [5];

    const { slope, intercept, rSquared } = linearRegression(x, y);

    expect(slope).toBe(0);
    expect(intercept).toBe(5);
    expect(rSquared).toBe(0);
  });

  test('calculates with noise', () => {
    const x = [1, 2, 3, 4, 5];
    const y = [2.1, 3.9, 6.2, 7.8, 10.1];

    const { slope, rSquared } = linearRegression(x, y);

    expect(slope).toBeCloseTo(2, 0);
    expect(rSquared).toBeGreaterThan(0.99);
  });
});

// ============================================================================
// aggregateByDay Tests
// ============================================================================

describe('aggregateByDay', () => {
  test('aggregates multiple intervals per day', () => {
    const data: HistoricalData[] = [
      { campaign_id: 1, date: '2024-01-15', volume: 100, aht: 200 },
      { campaign_id: 1, date: '2024-01-15', volume: 150, aht: 250 },
      { campaign_id: 1, date: '2024-01-16', volume: 200, aht: 220 }
    ];

    const aggregates = aggregateByDay(data);

    expect(aggregates).toHaveLength(2);
    expect(aggregates[0]!.date).toBe('2024-01-15');
    expect(aggregates[0]!.totalVolume).toBe(250);
    expect(aggregates[0]!.avgAht).toBe(225);
    expect(aggregates[0]!.recordCount).toBe(2);
  });

  test('sorts by date', () => {
    const data: HistoricalData[] = [
      { campaign_id: 1, date: '2024-01-17', volume: 100 },
      { campaign_id: 1, date: '2024-01-15', volume: 100 },
      { campaign_id: 1, date: '2024-01-16', volume: 100 }
    ];

    const aggregates = aggregateByDay(data);

    expect(aggregates[0]!.date).toBe('2024-01-15');
    expect(aggregates[1]!.date).toBe('2024-01-16');
    expect(aggregates[2]!.date).toBe('2024-01-17');
  });

  test('calculates abandon rate', () => {
    const data: HistoricalData[] = [
      { campaign_id: 1, date: '2024-01-15', volume: 100, abandons: 10 }
    ];

    const aggregates = aggregateByDay(data);
    expect(aggregates[0]!.abandonRate).toBe(0.1);
  });
});

// ============================================================================
// analyzeDayOfWeek Tests
// ============================================================================

describe('analyzeDayOfWeek', () => {
  test('groups by day of week', () => {
    // Create data for a full week (Mon-Sun)
    const dates = [
      '2024-01-15', // Monday
      '2024-01-16', // Tuesday
      '2024-01-17', // Wednesday
      '2024-01-18', // Thursday
      '2024-01-19', // Friday
      '2024-01-20', // Saturday
      '2024-01-21', // Sunday
    ];
    const volumes = [1000, 900, 950, 920, 850, 400, 300];

    const data = createMockHistoricalData(dates, volumes);
    const aggregates = aggregateByDay(data);
    const patterns = analyzeDayOfWeek(aggregates);

    expect(patterns).toHaveLength(7);

    // Monday (day 1)
    const monday = patterns.find(p => p.dayOfWeek === 1);
    expect(monday?.avgVolume).toBe(1000);

    // Saturday (day 6)
    const saturday = patterns.find(p => p.dayOfWeek === 6);
    expect(saturday?.avgVolume).toBe(400);
  });

  test('averages across multiple weeks', () => {
    const dates = [
      '2024-01-15', // Monday week 1
      '2024-01-22', // Monday week 2
    ];
    const volumes = [1000, 1200];

    const data = createMockHistoricalData(dates, volumes);
    const aggregates = aggregateByDay(data);
    const patterns = analyzeDayOfWeek(aggregates);

    const monday = patterns.find(p => p.dayOfWeek === 1);
    expect(monday?.avgVolume).toBe(1100); // (1000 + 1200) / 2
    expect(monday?.sampleSize).toBe(2);
  });
});

// ============================================================================
// analyzeMonthly Tests
// ============================================================================

describe('analyzeMonthly', () => {
  test('groups by month', () => {
    const dates = [
      '2024-01-15',
      '2024-02-15',
      '2024-03-15'
    ];
    const volumes = [1000, 1200, 1100];

    const data = createMockHistoricalData(dates, volumes);
    const aggregates = aggregateByDay(data);
    const patterns = analyzeMonthly(aggregates);

    expect(patterns).toHaveLength(12);

    const january = patterns.find(p => p.month === 1);
    expect(january?.avgVolume).toBe(1000);
    expect(january?.monthName).toBe('January');

    const february = patterns.find(p => p.month === 2);
    expect(february?.avgVolume).toBe(1200);
  });

  test('handles months with no data', () => {
    const dates = ['2024-01-15'];
    const volumes = [1000];

    const data = createMockHistoricalData(dates, volumes);
    const aggregates = aggregateByDay(data);
    const patterns = analyzeMonthly(aggregates);

    const december = patterns.find(p => p.month === 12);
    expect(december?.sampleSize).toBe(0);
    expect(december?.avgVolume).toBe(0);
  });
});

// ============================================================================
// analyzeTrend Tests
// ============================================================================

describe('analyzeTrend', () => {
  test('detects increasing trend', () => {
    const values = [100, 110, 120, 130, 140, 150];
    const trend = analyzeTrend(values);

    expect(trend.direction).toBe('increasing');
    expect(trend.percentChange).toBeCloseTo(50, 0);
    expect(trend.rSquared).toBeGreaterThan(0.99);
  });

  test('detects decreasing trend', () => {
    const values = [150, 140, 130, 120, 110, 100];
    const trend = analyzeTrend(values);

    expect(trend.direction).toBe('decreasing');
    expect(trend.percentChange).toBeCloseTo(-33.3, 0);
  });

  test('detects stable pattern', () => {
    const values = [100, 102, 98, 101, 99, 100];
    const trend = analyzeTrend(values);

    expect(trend.direction).toBe('stable');
  });

  test('handles single value', () => {
    const trend = analyzeTrend([100]);

    expect(trend.direction).toBe('stable');
    expect(trend.startValue).toBe(100);
    expect(trend.endValue).toBe(100);
  });
});

// ============================================================================
// analyzeHistoricalData Tests
// ============================================================================

describe('analyzeHistoricalData', () => {
  test('returns null for empty data', () => {
    const result = analyzeHistoricalData([]);
    expect(result).toBeNull();
  });

  test('computes full insights', () => {
    const dates = Array.from({ length: 30 }, (_, i) => {
      const d = new Date('2024-01-01T00:00:00');
      d.setDate(d.getDate() + i);
      return toLocalDateString(d);
    });
    const volumes = dates.map((_, i) => 1000 + i * 10 + Math.random() * 50);

    const data = createMockHistoricalData(dates, volumes);
    const insights = analyzeHistoricalData(data);

    expect(insights).not.toBeNull();
    expect(insights!.totalRecords).toBe(30);
    expect(insights!.dateRange.start).toBe('2024-01-01');
    expect(insights!.dailyAggregates).toHaveLength(30);
    expect(insights!.dayOfWeekPatterns).toHaveLength(7);
    expect(insights!.monthlyPatterns).toHaveLength(12);
    expect(insights!.volumeStats.count).toBe(30);
  });

  test('reports total contact volume separately from the number of records', () => {
    const data = createMockHistoricalData(
      ['2024-01-01', '2024-01-01', '2024-01-02'],
      [950, 1000, 1050],
    );

    const insights = analyzeHistoricalData(data);

    expect(insights!.totalRecords).toBe(3);
    expect(insights!.totalVolume).toBe(3000);
  });
});

// ============================================================================
// getForecastFromPatterns Tests
// ============================================================================

describe('getForecastFromPatterns', () => {
  test('uses day of week pattern', () => {
    const dates = Array.from({ length: 28 }, (_, i) => {
      const d = new Date('2024-01-01T00:00:00'); // Monday
      d.setDate(d.getDate() + i);
      return toLocalDateString(d);
    });
    // Weekdays high, weekends low
    const volumes = dates.map(date => {
      const dow = parseDateDow(date);
      return dow === 0 || dow === 6 ? 500 : 1000;
    });

    const data = createMockHistoricalData(dates, volumes);
    const insights = analyzeHistoricalData(data);

    // Forecast for a Monday
    const mondayForecast = getForecastFromPatterns(insights!, '2024-02-05', false);
    // Forecast for a Saturday
    const saturdayForecast = getForecastFromPatterns(insights!, '2024-02-03', false);

    expect(mondayForecast).toBeGreaterThan(saturdayForecast);
  });
});

// ============================================================================
// describeIntervals Tests
// ============================================================================

describe('describeIntervals', () => {
  const rows = (starts: Record<string, Array<string | undefined>>, volume = 40): HistoricalData[] =>
    Object.entries(starts).flatMap(([date, times]) =>
      times.map((time): HistoricalData => ({
        campaign_id: 1,
        date,
        volume,
        aht: 300,
        ...(time === undefined ? {} : { interval_start: time }),
      })),
    );

  const quarterHours = ['09:00', '09:15', '09:30', '09:45'];
  const halfHours = ['9:00', '9:30', '10:00', '10:30'];
  const hours = ['09:00:00', '10:00:00', '11:00:00', '12:00:00'];

  test.each([
    { name: 'quarter-hour rows', times: quarterHours, minutes: 15 },
    { name: 'single-digit hours', times: halfHours, minutes: 30 },
    { name: 'seconds included', times: hours, minutes: 60 },
    { name: 'afternoon times', times: ['1:00 PM', '1:30 PM', '2:00 PM', '2:30 PM'], minutes: 30 },
    { name: 'mixed formats', times: ['13:00', '1:30 PM', '14:00', '2:30 PM'], minutes: 30 },
  ])('C1: $name', ({ times, minutes }) => {
    expect(describeIntervals(rows({ '2024-01-08': times, '2024-01-09': times })))
      .toEqual({ minutes, perDay: 4 });
  });

  test.each([
    { times: quarterHours, minutes: 15 },
    { times: ['09:00', '09:30', '10:00', '10:30'], minutes: 30 },
    { times: hours, minutes: 60 },
  ])('C1: a missing interval changes the daily average, not the $minutes minutes', ({ times, minutes }) => {
    const withoutThird = times.filter((_, index) => index !== 2);

    expect(describeIntervals(rows({ '2024-01-08': times, '2024-01-09': withoutThird })))
      .toEqual({ minutes, perDay: 3.5 });
  });

  test.each(['09:00', '9:00:00'])('C1: two queues in one interval (09:00 and %s) count as one', (second) => {
    const day = (date: string): HistoricalData[] => [
      { campaign_id: 1, date, interval_start: '09:00', volume: 20, aht: 300 },
      { campaign_id: 1, date, interval_start: second, volume: 40, aht: 300 },
      { campaign_id: 1, date, interval_start: '09:30', volume: 30, aht: 300 },
      { campaign_id: 1, date, interval_start: '10:00', volume: 30, aht: 300 },
    ];

    expect(describeIntervals([...day('2024-01-08'), ...day('2024-01-09')]))
      .toEqual({ minutes: 30, perDay: 3 });
  });

  test.each<{ name: string; starts: Record<string, Array<string | undefined>> }>([
    { name: 'no history', starts: {} },
    { name: 'no start times', starts: { '2024-01-08': [undefined], '2024-01-09': [undefined], '2024-01-10': [undefined] } },
    { name: 'midnight daily totals', starts: { '2024-01-08': ['00:00'], '2024-01-09': ['00:00'], '2024-01-10': ['00:00'] } },
    { name: 'differing daily timestamps', starts: { '2024-01-08': ['09:00'], '2024-01-09': ['09:30'], '2024-01-10': ['10:00'] } },
    { name: 'a repeated single interval', starts: { '2024-01-08': ['09:00', '09:00'], '2024-01-09': ['09:00', '09:00'], '2024-01-10': ['09:00', '09:00'] } },
    { name: 'an unsupported spacing', starts: { '2024-01-08': ['09:00', '09:20', '09:40', '10:00'] } },
    { name: 'invalid text', starts: { '2024-01-08': ['morning', 'afternoon'] } },
    { name: 'out-of-range hours', starts: { '2024-01-08': ['25:00', '25:30', '26:00'] } },
  ])('C2: null for $name', ({ starts }) => {
    expect(describeIntervals(rows(starts))).toBeNull();
  });

  test.each([
    { name: 'four-digit text', input: '0900', canonical: '09:00', next: '09:30' },
    { name: 'three-digit text', input: '900', canonical: '09:00', next: '09:30' },
    { name: 'numeric 900', input: 900, canonical: '09:00', next: '09:30' },
    { name: 'midnight text', input: '0000', canonical: '00:00', next: '00:30' },
    { name: 'numeric midnight', input: 0, canonical: '00:00', next: '00:30' },
    { name: 'numeric 30', input: 30, canonical: '00:30', next: '01:00' },
    {
      name: 'ISO timestamp',
      input: '2025-01-20T09:00:00Z',
      canonical: '09:00',
      next: '09:30',
    },
    {
      name: 'space-separated timestamp',
      input: '2025-01-20 09:00',
      canonical: '09:00',
      next: '09:30',
    },
    {
      name: 'day-first timestamp with PM',
      input: '20/01/2025 9:00 PM',
      canonical: '21:00',
      next: '21:30',
    },
    {
      name: 'colon-separated range',
      input: '09:00 - 09:30',
      canonical: '09:00',
      next: '09:30',
    },
    {
      name: 'compact range',
      input: '0900-0930',
      canonical: '09:00',
      next: '09:30',
    },
  ])('N6: $name represents $canonical', ({ input, canonical, next }) => {
    // SQLite can return a number despite the declared text type.
    const start = input as unknown as string;

    // The supplied value must be usable on its own with a known neighbour.
    expect(describeIntervals(rows({
      '2025-01-20': [start, next],
    }))).toEqual({ minutes: 30, perDay: 2 });

    // It must also coincide with the equivalent ordinary clock time.
    expect(describeIntervals(rows({
      '2025-01-20': [start, canonical, next],
    }))).toEqual({ minutes: 30, perDay: 2 });
  });

  test('N6: one stray quarter-hour does not shorten half-hourly history', () => {
    const times = [
      '09:00', '09:15', '09:30', '10:00', '10:30', '11:00', '11:30',
    ];

    // Two gaps of 15 minutes and four gaps of 30 minutes.
    expect(describeIntervals(rows({
      '2025-01-20': times,
    }))).toEqual({ minutes: 30, perDay: 7 });
  });

  test('N6: the most common spacing can be longer than both shorter spacings', () => {
    const times = [
      '08:00', '08:15', '08:45', '09:45',
      '10:00', '10:30', '11:30', '12:30',
    ];

    // Two gaps of 15, two of 30 and three of 60.
    // The minimum is 15, the median is 30 and the mode is 60.
    expect(describeIntervals(rows({
      '2025-01-20': times,
    }))).toEqual({ minutes: 60, perDay: 8 });
  });

  test('N6: neighbouring starts are compared within each day', () => {
    expect(describeIntervals(rows({
      '2025-01-20': ['23:00', '23:30'],
      '2025-01-21': ['00:00', '00:30'],
      '2025-01-22': ['09:00', '09:30'],
    }))).toEqual({ minutes: 30, perDay: 2 });
  });

  test.each([
    { name: 'hour above 23', times: ['25:00', '25:30', '26:00'] },
    { name: 'minute above 59', times: ['09:75', '10:75', '11:75'] },
    { name: 'non-time text', times: ['abc', 'def', 'ghi'] },
    { name: 'six-digit text', times: ['123456', '130456', '133456'] },
    {
      name: 'all four invalid examples',
      times: ['25:00', '09:75', 'abc', '123456'],
    },
  ])('N6: $name cannot establish intervals', ({ times }) => {
    expect(describeIntervals(rows({
      '2025-01-20': times,
    }))).toBeNull();
  });
});
