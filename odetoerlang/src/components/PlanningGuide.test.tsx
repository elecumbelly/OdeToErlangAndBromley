import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import PlanningGuide from './PlanningGuide';

describe('PlanningGuide', () => {
  test('opens a contextual, non-blocking guide from the persistent button', () => {
    render(<PlanningGuide mode="simple" activeTab="dashboard" onNavigate={() => undefined} />);

    const trigger = screen.getByRole('button', { name: /open planning guide/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: /planning guide/i })).toBeInTheDocument();
    expect(screen.getByText(/Bring in your demand history/i)).toBeInTheDocument();
    expect(screen.getByText(/Map Date, Volume and AHT first/i)).toBeInTheDocument();
  });

  test('takes a beginner from the guide directly to import', () => {
    const onNavigate = vi.fn();
    render(<PlanningGuide mode="simple" activeTab="dashboard" onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole('button', { name: /open planning guide/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Import data$/i }));

    expect(onNavigate).toHaveBeenCalledWith('import');
    expect(screen.queryByRole('region', { name: /planning guide/i })).not.toBeInTheDocument();
  });

  test('changes its advice to the current planning stage', () => {
    render(<PlanningGuide mode="advanced" activeTab="historical" onNavigate={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: /open planning guide/i }));

    expect(screen.getByText(/Choose a forecast you can defend/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open staffing calculator$/i })).toBeInTheDocument();
  });
});

describe('PlanningGuide — advanced planner navigation', () => {
  const openGuide = (
    activeTab: 'dashboard' | 'charts' | 'import' | 'historical' | 'calculator',
  ) => {
    const onNavigate = vi.fn();

    render(
      <PlanningGuide
        mode="advanced"
        activeTab={activeTab}
        onNavigate={onNavigate}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /open planning guide/i }),
    );

    const guide = screen.getByRole('region', {
      name: /planning guide/i,
    });

    expect(guide).toBeVisible();

    return { guide, onNavigate };
  };

  for (const tab of ['dashboard', 'charts'] as const) {
    test(`G1: ${tab} shows the first step without marking any step done`, () => {
      const { guide, onNavigate } = openGuide(tab);

      expect(
        screen.getByText(/Bring in your demand history/i),
      ).toBeVisible();

      expect(
        screen.getByText(/Map Date, Volume and AHT first/i),
      ).toBeVisible();

      expect(
        guide.getElementsByClassName('border-green/30'),
      ).toHaveLength(0);

      expect(onNavigate).not.toHaveBeenCalled();
    });

    test(`G1: ${tab} offers Import data and navigates to import`, () => {
      const { onNavigate } = openGuide(tab);

      const action = screen.getByRole('button', {
        name: /^Import data$/i,
      });

      expect(action).toBeVisible();
      expect(action).toBeEnabled();

      fireEvent.click(action);

      expect(onNavigate.mock.calls).toEqual([['import']]);
    });
  }

  test('G2: import advances to historical', () => {
    const { onNavigate } = openGuide('import');

    expect(
      screen.getByText(/Bring in your demand history/i),
    ).toBeVisible();

    fireEvent.click(
      screen.getByRole('button', {
        name: /^Review forecast$/i,
      }),
    );

    expect(onNavigate.mock.calls).toEqual([['historical']]);
  });

  test('G2: historical advances to calculator', () => {
    const { onNavigate } = openGuide('historical');

    expect(
      screen.getByText(/Choose a forecast you can defend/i),
    ).toBeVisible();

    fireEvent.click(
      screen.getByRole('button', {
        name: /^Open staffing calculator$/i,
      }),
    );

    expect(onNavigate.mock.calls).toEqual([['calculator']]);
  });

  test('G2: calculator remains on calculator', () => {
    const { onNavigate } = openGuide('calculator');

    fireEvent.click(
      screen.getByRole('button', {
        name: /^Open staffing calculator$/i,
      }),
    );

    expect(onNavigate.mock.calls).toEqual([['calculator']]);
  });
});
