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
/** Tells when a dialog is open over the page. */
const OPEN_DIALOG = '[aria-modal="true"]';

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
  /** More records may match: link to the list that shows them all, if any. */
  more?: Entry;
  /** Said instead when no list can be searched. */
  hint?: string;
}

const details = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(', ');

function groupsOf(found: AdminSearchResultDto, search: string): EntryGroup[] {
  const listed = `?q=${encodeURIComponent(search)}`;
  const manyUsers = found.users.length >= API_TAKE;
  const manyClubs = found.clubs.length >= API_TAKE;
  const manyCompetitions = found.competitions.length >= API_TAKE;
  const groups: EntryGroup[] = [
    {
      label: 'Personnes',
      entries: found.users.map((u) => ({
        to: `/users/${u.id}`,
        label: `${u.firstName} ${u.lastName}`,
        detail: details(u.licenseNumber && `licence ${u.licenseNumber}`, u.clubName) || u.email,
        disabled: u.disabled,
      })),
      more: manyUsers
        ? { to: `/users${listed}`, label: 'Voir toutes les personnes trouvées' }
        : undefined,
    },
    {
      label: 'Clubs',
      entries: found.clubs.map((c) => ({
        to: `/clubs/${c.id}`,
        label: c.name,
        disabled: c.disabled,
      })),
      more: manyClubs ? { to: `/clubs${listed}`, label: 'Voir tous les clubs trouvés' } : undefined,
    },
    {
      label: 'Compétitions',
      entries: found.competitions.map((c) => ({
        to: `/competitions/${c.id}`,
        label: c.title,
        detail: details(competitionDates(c), c.city),
      })),
      hint: manyCompetitions
        ? 'Les cinq plus récentes. Précisez le titre ou la ville pour les autres.'
        : undefined,
    },
  ];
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
  const { dropdownOpened, selectFirstOption, resetSelectedOption } = combobox;
  // Enter opens the first answer without reaching for the arrows. The combobox
  // store changes on every render: it stays out of the dependencies.
  useEffect(() => {
    if (!dropdownOpened || count === 0) {
      resetSelectedOption();
      return undefined;
    }
    // The rows are in the page only once the dropdown has opened.
    const timer = setTimeout(selectFirstOption, 0);
    return () => clearTimeout(timer);
  }, [dropdownOpened, count, debounced]);

  // Not from a dialog: leaving the page would lose what is typed in it.
  useHotkeys(
    [
      [
        'mod+K',
        () => {
          if (!document.querySelector(OPEN_DIALOG)) inputRef.current?.focus();
        },
      ],
    ],
    [],
  );

  const openFor = (typed: string) => {
    if (typed.trim().length >= MIN_SEARCH) combobox.openDropdown();
    else combobox.closeDropdown();
  };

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
    // The first answer is selected without the arrows: say what Enter opens.
    status =
      count === 0
        ? 'Aucun résultat'
        : `${count} résultat${count > 1 ? 's' : ''}. Entrée ouvre ${groups[0].entries[0].label}`;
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
              openFor(e.currentTarget.value);
            }}
            onFocus={() => openFor(text)}
            onClick={() => openFor(text)}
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
                {[...group.entries, ...(group.more ? [group.more] : [])].map((entry) => (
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
                {group.hint && <Combobox.Empty>{group.hint}</Combobox.Empty>}
              </Combobox.Group>
            ))}
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      <VisuallyHidden role="status">{status}</VisuallyHidden>
    </Box>
  );
}
