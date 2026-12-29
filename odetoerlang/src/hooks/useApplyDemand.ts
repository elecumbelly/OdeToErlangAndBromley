import { useCalculatorStore } from '../store/calculatorStore';
import { useToast } from '../components/ui/Toast';
import type { IntervalPattern } from '../lib/forecasting/historicalAnalysis';

/**
 * Passes a day's contacts on to the calculator, which works with one interval.
 * Without interval data the day is spread evenly over the opening hours.
 */
export function useApplyDemand() {
  const setInput = useCalculatorStore((state) => state.setInput);
  const { addToast } = useToast();

  return (dailyVolume: number, averageAht: number, intervals: IntervalPattern | null) => {
    const { inputs, staffingModel, setUseAssumptions } = useCalculatorStore.getState();
    const aht = Math.round(averageAht) || 240;
    const hours = staffingModel.operatingHoursPerDay || 12;
    const minutes = intervals?.minutes ?? inputs.intervalMinutes;
    const average = Math.round(dailyVolume / (intervals?.perDay ?? (hours * 60) / minutes));
    // A few contacts a day still need someone.
    const volume = dailyVolume > 0 ? Math.max(1, average) : 0;

    // Otherwise the calculator would replace the handling time with the campaign's default.
    setUseAssumptions(false);
    setInput('volume', volume);
    setInput('aht', aht);
    setInput('intervalMinutes', minutes);

    const source = intervals
      ? 'This is an average interval'
      : `No 15, 30 or 60-minute intervals were recognised, so ${Math.round(dailyVolume).toLocaleString()} a day were spread evenly over the ${hours} opening hours set in the calculator`;
    addToast(
      `Applied: ${volume.toLocaleString()} contacts per ${minutes} minutes, ${aht}s AHT. ${source}; busier intervals need more people. "Sync with assumptions" is now off.`,
      'success',
      10000,
    );
  };
}
