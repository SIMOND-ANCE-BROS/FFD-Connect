import { Table } from '@mantine/core';
import { PAYMENT_PROVIDER_LABELS, REGISTRATION_MODE_LABELS, ROLE_LABELS } from '../lib/labels';
import { CAPABILITY_LABELS } from '../lib/danceCapabilities';
import { formatDiscipline } from '@ffd-connect/shared';
import { formatTimecode } from '../lib/moderation';

const LABELS: Record<string, string> = {
  firstName: 'Prénom',
  lastName: 'Nom',
  clubId: 'Club',
  clubName: 'Club',
  category: 'Catégorie',
  ageGroup: "Classe d'âge",
  passportLevelLatin: 'Passeport Latine',
  passportLevelStandard: 'Passeport Standard',
  // Deprecated single level (#239): only in audit rows written before phase 1.
  competitionLevel: 'Niveau compétition (ancien)',
  competitionLevelLatin: 'Niveau Latines',
  competitionLevelStandard: 'Niveau Standards',
  nationalRanking: 'Classement national',
  role: 'Rôle',
  extraRoles: 'Rôles supplémentaires',
  email: 'Email',
  licenseNumber: 'N° de licence',
  name: 'Nom du club',
  registrationMode: "Mode d'inscription",
  paymentProvider: 'Paiement en ligne',
  disciplines: 'Disciplines',
  committeeName: 'Comité',
  parentCommittee: 'Comité régional',
  clubsAdded: 'Clubs ajoutés',
  clubsRemoved: 'Clubs retirés',
  label: 'Libellé',
  code: 'Code',
  domain: 'Domaine',
  position: "Rang d'affichage",
  capabilities: 'Capacités',
  active: 'Active',
  aliases: 'Autres saisies reconnues',
  title: 'Titre',
  artist: 'Artiste',
  style: 'Danse',
  bpm: 'MPM',
  clashTimecodes: 'Clashes paso',
  trackId: 'Musique',
  blacklisted: "Retirée de l'app",
  status: 'Statut',
  sourceKey: 'Source',
  filename: 'Fichier',
};

/** Retired fields still present in old audit rows (#560: title masking). */
const HIDDEN_KEYS = new Set(['titleMasked']);

const VALUE_LABELS: Record<string, Record<string, string>> = {
  role: ROLE_LABELS,
  extraRoles: ROLE_LABELS,
  registrationMode: REGISTRATION_MODE_LABELS,
  paymentProvider: PAYMENT_PROVIDER_LABELS,
  capabilities: CAPABILITY_LABELS,
  // Track status (audit rows of the track catalogue).
  status: { READY: 'Prête', PENDING: 'En attente', ERROR: 'En erreur' },
};

function display(key: string, value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (key === 'clashTimecodes' && Array.isArray(value)) {
    return value.length
      ? value.map((v) => (typeof v === 'number' ? formatTimecode(v) : String(v))).join(', ')
      : 'Aucun clash';
  }
  if (Array.isArray(value)) {
    return value.length
      ? value.map((v) => VALUE_LABELS[key]?.[String(v)] ?? String(v)).join(', ')
      : '—';
  }
  const text = String(value);
  if (key === 'category') return formatDiscipline(text);
  return VALUE_LABELS[key]?.[text] ?? text;
}

export function ChangeSummary({
  before,
  after,
  showClashes = true,
}: {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  /** False for a track that is not a paso doble: its clash row is hidden. */
  showClashes?: boolean;
}) {
  return (
    <Table>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Champ</Table.Th>
          <Table.Th>Avant</Table.Th>
          <Table.Th>Après</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {Object.keys(after)
          // Audit rows carry both clubId and clubName: show the name only.
          .filter((k) => !(k === 'clubId' && 'clubName' in after))
          .filter((k) => showClashes || k !== 'clashTimecodes')
          .filter((k) => !HIDDEN_KEYS.has(k))
          .map((k) => (
            <Table.Tr key={k}>
              <Table.Td>{LABELS[k] ?? k}</Table.Td>
              <Table.Td>{display(k, before[k])}</Table.Td>
              <Table.Td>{display(k, after[k])}</Table.Td>
            </Table.Tr>
          ))}
      </Table.Tbody>
    </Table>
  );
}
