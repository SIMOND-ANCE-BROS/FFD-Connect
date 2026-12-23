import { disciplineOptions } from './discipline';

describe('disciplineOptions', () => {
  it('keeps the raw value and shows the French label', () => {
    expect(disciplineOptions(['Latin', 'Ten Dance'])).toEqual([
      { value: 'Latin', label: 'Latines' },
      { value: 'Ten Dance', label: '10 danses' },
    ]);
  });
});
