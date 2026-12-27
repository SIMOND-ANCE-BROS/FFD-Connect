import { recogniseDrop, recogniseResultsFile } from './resultsFile';

const ZIP = 'PK\x03\x04rest';
const file = (content: string, name: string) => new File([content], name);

describe('recogniseResultsFile (#1421)', () => {
  it('reads a CSV table, whatever its name', async () => {
    expect(await recogniseResultsFile(file('epreuve;tour\nA;B', 'liste.txt'))).toEqual({
      file: { kind: 'csv', name: 'liste.txt', text: 'epreuve;tour\nA;B' },
    });
  });

  it('recognises an archive by its content, even under a .csv name', async () => {
    const archive = file(ZIP, 'export.csv');
    expect(await recogniseResultsFile(archive)).toEqual({
      file: { kind: 'topturnier', name: 'export.csv', archive },
    });
  });

  it('reads the plain CSV of a French Excel (windows-1252) with its accents', async () => {
    const bytes = Uint8Array.from('epreuve;couple\nA;Léa / André', (c) => c.charCodeAt(0));
    expect(await recogniseResultsFile(new File([bytes], 'resultats.csv'))).toEqual({
      file: { kind: 'csv', name: 'resultats.csv', text: 'epreuve;couple\nA;Léa / André' },
    });
  });

  it('keeps UTF-8 accents and drops the byte order mark', async () => {
    expect(await recogniseResultsFile(file('\uFEFFcouple\nLéa', 'resultats.csv'))).toEqual({
      file: { kind: 'csv', name: 'resultats.csv', text: 'couple\nLéa' },
    });
  });

  it('never cuts a file too long to be sent', async () => {
    expect(await recogniseResultsFile(file('é'.repeat(200_000), 'resultats.csv'))).toEqual({
      error: expect.stringMatching(/Fichier trop volumineux/) as string,
    });
  });

  it.each([
    ['a spreadsheet, a zip archive too', ZIP, 'resultats.XLSX', /classeur/],
    ['a text document, a zip archive too', ZIP, 'resultats.docx', /non reconnu/],
    ['a PDF', '%PDF-1.7', 'resultats.pdf', /non reconnu/],
    ['a binary file', 'a\0b', 'resultats.csv', /non reconnu/],
    ['a page of the export', '<html>', 'index.htm', /non reconnu/],
    ['an empty file', '', 'resultats.csv', /vide/],
    ['a blank file', ' \n ', 'resultats.csv', /vide/],
  ])('refuses %s', async (_label, content, name, message) => {
    expect(await recogniseResultsFile(file(content, name))).toEqual({
      error: expect.stringMatching(message) as string,
    });
  });

  it('refuses an archive over 10 MB', async () => {
    const big = file(ZIP, 'gros.zip');
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    expect(await recogniseResultsFile(big)).toEqual({
      error: expect.stringMatching(/Archive trop volumineuse/) as string,
    });
  });
});

describe('recogniseDrop', () => {
  it('asks for one file at a time, or for the export folder to be zipped', async () => {
    expect(await recogniseDrop([])).toEqual({
      error: expect.stringMatching(/Aucun fichier/) as string,
    });
    expect(await recogniseDrop([file('a', 'a.csv'), file('b', 'b.csv')])).toEqual({
      error: 'Déposez un seul fichier à la fois.',
    });
    expect(await recogniseDrop([file('a', 'index.htm'), file('b', 'erg.htm')])).toEqual({
      error: expect.stringMatching(/compressez-le/) as string,
    });
  });
});
