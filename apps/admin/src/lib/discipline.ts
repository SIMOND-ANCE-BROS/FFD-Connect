import { formatDiscipline } from '@ffd-connect/shared';

/** Select options that keep the raw value and show the French label. */
export function disciplineOptions(values: readonly string[]): { value: string; label: string }[] {
  return values.map((value) => ({ value, label: formatDiscipline(value) }));
}
