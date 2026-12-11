// Erzeugt Testfälle (Zufallspasswörter inkl. Unicode, Salze 0..64 Byte) und noble-Ergebnisse. Keine echten Geheimnisse.
import { scrypt } from '../../node_modules/@noble/hashes/scrypt.js';
import { pbkdf2 } from '../../node_modules/@noble/hashes/pbkdf2.js';
import { sha256 } from '../../node_modules/@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '../../node_modules/@noble/hashes/utils.js';
import { randomBytes, randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const chars = 'abcXYZ019 !"§$%&/()=?ßäöüÄÖÜ€😀中文\\\'\t';
const rpw = () => { const n = randomInt(0, 80); let s = ''; for (let i = 0; i < n; i++) s += [...chars][randomInt(0, [...chars].length)]; return s; };
const out = [];
const plan = [[10, 1500], [11, 600], [12, 300], [14, 150], [15, 120], [16, 10], [17, 4]];
for (const [log2n, n] of plan) for (let i = 0; i < n; i++) {
  const pw = utf8ToBytes(rpw()), salt = randomBytes(randomInt(0, 65)), dk = i % 7 === 0 ? 64 : 32;
  out.push(['s', bytesToHex(pw), bytesToHex(salt), log2n, dk, bytesToHex(scrypt(pw, salt, { N: 2 ** log2n, r: 8, p: 1, dkLen: dk }))]);
}
for (let i = 0; i < 3000; i++) {
  const pw = utf8ToBytes(rpw()), salt = randomBytes(randomInt(0, 65)), c = i < 60 ? 50000 : randomInt(1, 3000), dk = i % 5 === 0 ? 64 : 32;
  out.push(['p', bytesToHex(pw), bytesToHex(salt), c, dk, bytesToHex(pbkdf2(sha256, pw, salt, { c, dkLen: dk }))]);
}
writeFileSync('cases.tsv', out.map((r) => r.join('\t')).join('\n') + '\n');
console.log('Fälle', out.length);
