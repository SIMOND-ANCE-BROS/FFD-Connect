import { readBytes, readText } from './files';
import { csvLengthError } from './resultsImport';
import { archiveSizeError } from './topturnierImport';

/** What a file holding results turned out to be (#1421). */
export type ResultsFile =
  | { kind: 'csv'; name: string; text: string }
  | { kind: 'topturnier'; name: string; archive: File };

export type Recognition = { file: ResultsFile } | { error: string };

const SPREADSHEET = /\.(xlsx?|xlsm|ods|numbers)$/i;
const UNKNOWN =
  'Format non reconnu : il faut un tableau CSV ou l’archive .zip d’un export TopTurnier.';

const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/**
 * Tells a CSV table from a TopTurnier archive by the content, not the name: an
 * export keeps being recognised whatever it was renamed to. The API still
 * checks the whole file; this only picks which of its two imports to call.
 */
export async function recogniseResultsFile(file: File): Promise<Recognition> {
  // A spreadsheet is a zip archive too: its name is the only cheap clue.
  if (SPREADSHEET.test(file.name)) {
    return {
      error:
        'Ce fichier est un classeur : enregistrez la feuille au format CSV, puis déposez ce CSV.',
    };
  }
  if (file.size === 0) return { error: 'Ce fichier est vide.' };
  try {
    if (isZip(await readBytes(file.slice(0, 4)))) {
      const tooBig = archiveSizeError(file);
      return tooBig
        ? { error: tooBig }
        : { file: { kind: 'topturnier', name: file.name, archive: file } };
    }
    // Neither text nor an archive (PDF, picture): NUL bytes show up early.
    const head = await readBytes(file.slice(0, 4096));
    if (head.includes(0) || /\.(pdf|html?|rtf|docx?)$/i.test(file.name)) return { error: UNKNOWN };
    // UTF-8 takes at most 4 bytes a character: no need to read a huge file.
    const text = await readText(file.slice(0, 400_000));
    const tooLong = csvLengthError(text);
    if (tooLong) return { error: tooLong };
    if (text.trim() === '') return { error: 'Ce fichier est vide.' };
    return { file: { kind: 'csv', name: file.name, text } };
  } catch {
    return { error: 'Lecture du fichier impossible.' };
  }
}

/** The one file of a drop or a selection, or why it cannot be used. */
export async function recogniseDrop(files: readonly File[]): Promise<Recognition> {
  if (files.length === 1) return recogniseResultsFile(files[0]);
  if (files.some((f) => /^index\.html?$/i.test(f.name))) {
    return {
      error:
        'C’est le dossier d’un export TopTurnier : compressez-le en une archive .zip, puis déposez l’archive.',
    };
  }
  return { error: 'Déposez un seul fichier à la fois.' };
}
