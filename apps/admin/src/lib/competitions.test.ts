import {
  competitionDates,
  eventLabel,
  RESULTS_STATUS_BADGES,
  resultCountLabel,
  resultsStatusDetail,
  shownCompetitionStatus,
  toCompetitionSummary,
  isHeld,
} from './competitions';

describe('competition helpers', () => {
  it('maps the API fields to a summary', () => {
    expect(
      toCompetitionSummary({
        id: 'c1',
        title: 'Open de Lyon',
        date: '2099-11-07T00:00:00.000Z',
        endDate: null,
        location: 'Gymnase Jean Jaurès',
        city: 'Lyon',
        status: 'UPCOMING',
      }),
    ).toEqual({
      id: 'c1',
      title: 'Open de Lyon',
      date: '2099-11-07T00:00:00.000Z',
      endDate: null,
      place: 'Gymnase Jean Jaurès, Lyon',
      status: 'UPCOMING',
    });
  });

  it('leaves the place empty without location nor city', () => {
    expect(
      toCompetitionSummary({
        id: 'c2',
        title: 'Coupe',
        date: '2026-01-02T00:00:00.000Z',
        endDate: '2026-01-03T00:00:00.000Z',
        location: ' ',
        city: null,
        status: 'PAST',
      }),
    ).toEqual({
      id: 'c2',
      title: 'Coupe',
      date: '2026-01-02T00:00:00.000Z',
      endDate: '2026-01-03T00:00:00.000Z',
      place: null,
      status: 'PAST',
    });
  });

  it('shows the status the dates give, whatever the stored one (#1464)', () => {
    const weekend = {
      date: '2026-11-07T08:00:00.000Z',
      endDate: '2026-11-08T18:00:00.000Z',
      status: 'UPCOMING' as const,
    };
    const on = (day: string) => shownCompetitionStatus(weekend, new Date(`${day}T12:00:00.000Z`));
    expect(on('2026-11-06')).toBe('UPCOMING');
    expect(on('2026-11-07')).toBe('LIVE');
    expect(on('2026-11-08')).toBe('LIVE');
    expect(on('2026-11-09')).toBe('PAST');
    const later = new Date('2027-01-01T12:00:00.000Z');
    expect(shownCompetitionStatus({ ...weekend, status: 'CANCELLED' }, later)).toBe('CANCELLED');
    expect(shownCompetitionStatus({ ...weekend, endDate: null }, later)).toBe('PAST');
  });

  it('formats one day or a range', () => {
    expect(competitionDates({ date: null, endDate: null })).toBe('—');
    expect(competitionDates({ date: '2026-11-07T10:00:00.000Z', endDate: null })).toBe(
      '07/11/2026',
    );
    expect(
      competitionDates({ date: '2026-11-07T10:00:00.000Z', endDate: '2026-11-07T18:00:00.000Z' }),
    ).toBe('07/11/2026');
    expect(
      competitionDates({ date: '2026-11-07T10:00:00.000Z', endDate: '2026-11-08T18:00:00.000Z' }),
    ).toBe('07/11/2026 → 08/11/2026');
  });

  it('names an event as the CSV accepts it', () => {
    expect(eventLabel({ category: 'Latin', ageGroup: 'Adultes', level: 'Avancé' })).toBe(
      'Latines Adultes Avancé',
    );
    expect(eventLabel({ category: 'Standard', ageGroup: 'Juniors', level: null })).toBe(
      'Standards Juniors',
    );
  });

  it('labels the results import status (#846), red kept for errors', () => {
    expect(RESULTS_STATUS_BADGES.COMPLETE.label).toBe('Importés');
    expect(RESULTS_STATUS_BADGES.PARTIAL.label).toBe('Partiels');
    expect(RESULTS_STATUS_BADGES.NONE.label).toBe('Aucun');
    expect(Object.values(RESULTS_STATUS_BADGES).map((b) => b.color)).not.toContain('red');
  });

  it('details how many events have results', () => {
    expect(resultsStatusDetail({ eventCount: 0, eventsWithResults: 0 })).toBe('Aucune épreuve');
    expect(resultsStatusDetail({ eventCount: 1, eventsWithResults: 1 })).toBe(
      '1 épreuve sur 1 avec résultats',
    );
    expect(resultsStatusDetail({ eventCount: 3, eventsWithResults: 0 })).toBe(
      '0 épreuve sur 3 avec résultats',
    );
    expect(resultsStatusDetail({ eventCount: 5, eventsWithResults: 2 })).toBe(
      '2 épreuves sur 5 avec résultats',
    );
  });

  it('counts the results of an event', () => {
    expect(resultCountLabel(0)).toBe('Aucun résultat');
    expect(resultCountLabel(1)).toBe('1 résultat');
    expect(resultCountLabel(12)).toBe('12 résultats');
  });
});

describe('isHeld', () => {
  const now = new Date('2026-12-27T08:00:00.000Z');
  const c = { date: '2026-12-26T00:00:00.000Z', endDate: null, status: 'PAST' as const };

  it('waits for the last day to be over', () => {
    expect(isHeld(c, now)).toBe(true);
    expect(isHeld({ ...c, endDate: '2026-12-27T00:00:00.000Z' }, now)).toBe(false);
  });

  it('leaves a cancelled competition out', () => {
    expect(isHeld({ ...c, status: 'CANCELLED' }, now)).toBe(false);
  });
});
