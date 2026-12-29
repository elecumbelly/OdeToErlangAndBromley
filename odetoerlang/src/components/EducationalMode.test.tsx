import { afterEach, describe, expect, test } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import EducationalMode from './EducationalMode';
import { useCalculatorStore } from '../store/calculatorStore';

const original = useCalculatorStore.getState();

afterEach(() => {
  useCalculatorStore.setState(original, true);
});

function show(serviceLevel: number, occupancy: number) {
  useCalculatorStore.setState({
    results: {
      trafficIntensity: 13.33,
      requiredAgents: 17,
      totalFTE: 22.67,
      asa: 12,
      canAchieveTarget: true,
      serviceLevel,
      occupancy,
    },
  });
  render(<EducationalMode />);
}

function percentage(text: string | null): number {
  const match = /([\d.,]+)%/.exec(text ?? '');
  expect(match).not.toBeNull();
  return Number(match![1]!.replaceAll(',', ''));
}

describe('F1: EducationalMode shows the stored percentages', () => {
  test.each([
    { serviceLevel: 82.3, occupancy: 67.4 },
    { serviceLevel: 100, occupancy: 99.9 },
    { serviceLevel: 0.5, occupancy: 1 },
  ])('service level $serviceLevel and occupancy $occupancy', ({ serviceLevel, occupancy }) => {
    show(serviceLevel, occupancy);

    fireEvent.click(screen.getByRole('button', { name: /Step 2/ }));
    expect(percentage(screen.getByText(/Achieves .* service level/).textContent)).toBe(serviceLevel);

    fireEvent.click(screen.getByRole('button', { name: /Step 4/ }));
    const occupancySection = screen.getByText('Agent Occupancy').parentElement!;
    const displayed = occupancySection.querySelector('.text-lg')!;
    expect(percentage(displayed.textContent)).toBe(occupancy);
  });
});
