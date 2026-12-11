/** r2: Adressbuch und Seed-Kontrolle (reine Funktionen). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, findByAddress, parseContacts, removeContact, sortContacts, upsertContact, validateContact } from '../src/services/addressbook';
import { checkQuiz, pickQuizPositions } from '../src/services/seedQuiz';
import { ADDRESS_BOOK_MAX } from '../src/config/wallet';

const A = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA';
const B = '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6';

test('Adressbuch: Prüfen, Doppelte, Löschen, Grenze', () => {
  assert.equal(cleanName('  Max\u0000\u202e Muster  '), 'Max Muster');
  assert.throws(() => validateContact('', A), /NAME_EMPTY/);
  assert.throws(() => validateContact('X', 'keine-adresse'), /ADDRESS_INVALID/);
  let l = upsertContact([], 'Max', A, 'id1', 1);
  l = upsertContact(l, 'Max neu', A, 'id2', 2);
  assert.equal(l.length, 1);
  assert.equal(l[0].name, 'Max neu');
  l = upsertContact(l, 'anna', B, 'id3', 3);
  assert.deepEqual(sortContacts(l).map((c) => c.name), ['anna', 'Max neu']);
  assert.equal(findByAddress(l, B)?.name, 'anna');
  assert.equal(removeContact(l, l[0].id).length, 1);
  assert.deepEqual(parseContacts('{kaputt'), []);
  assert.deepEqual(parseContacts(JSON.stringify([{ id: 'x', name: 'n', address: 'falsch', createdAt: 1 }])), []);
  let big: any[] = [];
  for (let i = 0; i < ADDRESS_BOOK_MAX; i++) big.push({ id: 'i' + i, name: 'n' + i, address: 'x' + i, createdAt: i });
  assert.throws(() => upsertContact(big, 'neu', A, 'z'), /BOOK_FULL/);
});

test('Seed-Kontrolle: 3 verschiedene Positionen, Prüfung', () => {
  const pos = pickQuizPositions(12);
  assert.equal(new Set(pos).size, 3);
  assert.ok(pos.every((p) => p >= 0 && p < 12));
  const fixed = pickQuizPositions(12, 3, (() => { const s = [5, 5, 0, 11]; return () => s.shift()!; })());
  assert.deepEqual(fixed, [0, 5, 11]);
  const m = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  assert.deepEqual(checkQuiz(m, { 0: 'abandon', 5: ' ABANDON ', 11: 'about' }), []);
  assert.deepEqual(checkQuiz(m, { 0: 'abandon', 5: 'falsch', 11: '' }), [5, 11]);
  assert.deepEqual(checkQuiz(m, { 0: 'about', 5: 'abandon', 11: 'abandon' }), [0, 11]);
});
