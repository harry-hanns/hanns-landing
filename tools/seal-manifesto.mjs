// Seal the manifesto: encrypt private/manifesto-content.html into manifesto.html.
//
// The readable text and the password live in private/, which git ignores, so neither
// reaches the public repo. Only the encrypted copy in manifesto.html is committed.
//
//   node tools/seal-manifesto.mjs
//
// Password: MANIFESTO_PASSWORD if set, otherwise private/manifesto-password.txt.
// Change the password by editing that file (or setting the variable) and running this again.
// Uses Node's built-in Web Crypto, the same AES-GCM / PBKDF2 the page uses to open it.

import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const { subtle, getRandomValues } = webcrypto;
const at = (path) => new URL(`../${path}`, import.meta.url);
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

const content = readFileSync(at('private/manifesto-content.html'), 'utf8');
const password = (process.env.MANIFESTO_PASSWORD || readFileSync(at('private/manifesto-password.txt'), 'utf8')).trim();
if (password.length < 10) throw new Error('Use a password of at least 10 characters.');

const iter = 600000;
const salt = getRandomValues.call(webcrypto, new Uint8Array(16));
const iv = getRandomValues.call(webcrypto, new Uint8Array(12));
const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(content)));

const sealed = JSON.stringify({ iter, salt: b64(salt), iv: b64(iv), data: b64(data) });
const page = readFileSync(at('manifesto.html'), 'utf8');
const marker = /(<script id="sealed" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!marker.test(page)) throw new Error('No <script id="sealed"> in manifesto.html');
writeFileSync(at('manifesto.html'), page.replace(marker, `$1${sealed}$2`));
console.log(`Sealed ${content.length} characters into manifesto.html.`);
