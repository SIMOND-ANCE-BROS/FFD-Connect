import {
  Badge,
  Box,
  Combobox,
  Group,
  Kbd,
  Loader,
  Text,
  TextInput,
  useCombobox,
  VisuallyHidden,
} from '@mantine/core';
import { useDebouncedValue, useHotkeys } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { AdminSearchResultDto } from '../api/generated/types.gen';
import { globalSearchQuery } from '../api/queries';
import { competitionDates } from '../lib/competitions';

/** Same minimum as the API, which refuses shorter searches. */
const MIN_SEARCH = 2;
/** Rows of each kind returned by the API: that many may hide others. */
const API_TAKE = 5;
const RETRY = 'retry';

interface Entry {
  /** Path of the page it opens; also the option value. */
  to: string;
  label: string;
  detail?: string;
  disabled?: boolean;
}

interface EntryGroup {
  label: string;
  entries: Entry[];
}

const details = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(', ');

function groupsOf(found: AdminSearchResultDto, search: string): EntryGroup[] {
  const listed = `?q=${encodeURIComponent(search)}`;
  const groups: EntryGroup[] = [
    {
      label: 'Personnes',
      entries: found.users.map((u) => ({
        to: `/users/${u.id}`,
        label: `${u.firstName} ${u.lastName}`,
        detail: details(u.licenseNumber && `licence ${u.licenseNumber}`, u.clubName) || u.email,
        disabled: u.disabled,
      })),
    },
    {
      label: 'Clubs',
      entries: found.clubs.map((c) => ({
        to: `/clubs/${c.id}`,
        label: c.name,
        disabled: c.disabled,
      })),
    },
    {
      label: 'Compétitions',
      entries: found.competitions.map((c) => ({
        to: `/competitions/${c.id}`,
        label: c.title,
        detail: details(competitionDates(c), c.city),
      })),
    },
  ];
  if (found.users.length >= API_TAKE) {
    groups[0].entries.push({ to: `/users${listed}`, label: 'Voir toutes les personnes trouvées' });
  }
  if (found.clubs.length >= API_TAKE) {
    groups[1].entries.push({ to: `/clubs${listed}`, label: 'Voir tous les clubs trouvés' });
  }
  return groups.filter((g) => g.entries.length > 0);
}

/**
 * Search field at the top of every page (#1423): opens the record of a person,
 * a club or a competition. One request per typed search, none below two
 * characters: every request wakes the scale-to-zero backend.
 */
export function GlobalSearch() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const search = text.trim();
  const [debounced] = useDebouncedValue(search, 300);
  const longEnough = search.length >= MIN_SEARCH;
  // Only the answer to what is typed right now is offered: Enter must never
  // open a record found for the previous text.
  const settled = longEnough && debounced === search;
  const found = useQuery({
    ...globalSearchQuery(debounced),
    enabled: settled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const searching = longEnough && (!settled || found.isFetching);
  const failed = settled && found.isError && !found.isFetching;
  const groups = settled && found.data && !searching ? groupsOf(found.data, debounced) : [];
  const count = groups.reduce((sum, g) => sum + g.entries.length, 0);

  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const { selectFirstOption, resetSelectedOption } = combobox;
  // Enter opens the first answer without reaching for the arrows. The combobox
  // store changes on every render: it stays out of the dependencies.
  useEffect(() => {
    if (count > 0) selectFirstOption();
    else resetSelectedOption();
  }, [count, debounced]);

  useHotkeys([['mod+K', () => inputRef.current?.focus()]], []);

  const pick = (value: string) => {
    if (value === RETRY) {
      void found.refetch();
      return;
    }
    setText('');
    combobox.closeDropdown();
    inputRef.current?.blur();
    navigate(value);
  };

  let status = '';
  if (searching) status = 'Recherche en cours';
  else if (failed) status = 'La recherche n’a pas abouti';
  else if (settled && found.data) {
    status = count === 0 ? 'Aucun résultat' : `${count} résultat${count > 1 ? 's' : ''}`;
  }

  return (
    <Box role="search" maw={560} mb="md">
      <Combobox store={combobox} onOptionSubmit={pick} shadow="md">
        <Combobox.Target withExpandedAttribute>
          <TextInput
            ref={inputRef}
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-label="Rechercher partout"
            placeholder="Personne, club, compétition, licence"
            autoComplete="off"
            maxLength={100}
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value);
              combobox.openDropdown();
            }}
            onFocus={() => combobox.openDropdown()}
            onClick={() => combobox.openDropdown()}
            onBlur={() => combobox.closeDropdown()}
            rightSectionWidth={72}
            rightSectionPointerEvents="none"
            rightSection={
              searching ? (
                <Loader size="xs" />
              ) : (
                text === '' && (
                  <Kbd visibleFrom="sm" aria-hidden="true">
                    Ctrl K
                  </Kbd>
                )
              )
            }
          />
        </Combobox.Target>
        <Combobox.Dropdown hidden={!longEnough}>
          <Combobox.Options mah="min(70vh, 38rem)" style={{ overflowY: 'auto' }}>
            {searching && <Combobox.Empty>Recherche…</Combobox.Empty>}
            {failed && (
              <Combobox.Option value={RETRY}>
                La recherche n’a pas abouti. Réessayer
              </Combobox.Option>
            )}
            {!searching && !failed && count === 0 && (
              <Combobox.Empty>Aucune personne, aucun club, aucune compétition</Combobox.Empty>
            )}
            {groups.map((group) => (
              <Combobox.Group key={group.label} label={group.label}>
                {group.entries.map((entry) => (
                  <Combobox.Option key={entry.to} value={entry.to}>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                      <Box miw={0}>
                        <Text size="sm" fw={500} truncate>
                          {entry.label}
                        </Text>
                        {entry.detail && (
                          <Text size="sm" className="app-search-detail" truncate>
                            {entry.detail}
                          </Text>
                        )}
                      </Box>
                      {entry.disabled && (
                        <Badge color="gray" variant="light" flex="none">
                          Désactivé
                        </Badge>
                      )}
                    </Group>
                  </Combobox.Option>
                ))}
              </Combobox.Group>
            ))}
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      <VisuallyHidden role="status">{status}</VisuallyHidden>
    </Box>
  );
}
