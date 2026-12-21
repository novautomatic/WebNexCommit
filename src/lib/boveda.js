// Client-side crypto for the password vault (panel → Bóveda).
//
// Design: a random data key (DEK, AES-GCM 256) encrypts every entry. The DEK is stored
// wrapped by a key derived from the master password (PBKDF2-SHA256). Changing the
// master password re-wraps the DEK, so entries never need re-encrypting. Entries are
// only ever stored encrypted and the master password never leaves the browser. The
// DEK is also escrowed once at creation (see crearBoveda) for email-code recovery.

const enc = new TextEncoder();
const dec = new TextDecoder();

export const ITERACIONES = 600000;
export const MIN_PASSWORD = 10;

const aB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n));

async function derivarKek(password, sal, iteraciones) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: sal, iterations: iteraciones, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// "iv.ciphertext" in base64. A fresh random IV per message.
async function sellar(llave, bytes) {
  const iv = aleatorio(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, llave, bytes);
  return `${aB64(iv)}.${aB64(ct)}`;
}

async function abrir(llave, texto) {
  const [iv, ct] = texto.split('.');
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(iv) }, llave, deB64(ct));
}

const importarDek = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function desenvolver(password, config) {
  try {
    const kek = await derivarKek(password, deB64(config.sal), config.iteraciones);
    return new Uint8Array(await abrir(kek, config.clave_envuelta));
  } catch {
    // AES-GCM authentication fails when the password is wrong.
    throw new Error('Contraseña maestra incorrecta.');
  }
}

async function envolver(password, rawDek, iteraciones = ITERACIONES) {
  const sal = aleatorio(16);
  const kek = await derivarKek(password, sal, iteraciones);
  return { sal: aB64(sal), iteraciones, clave_envuelta: await sellar(kek, rawDek) };
}

// New vault: returns the wrapped key for `boveda_crear`, the in-memory data key and the
// raw data key (base64). The latter goes to the server once, over TLS, to be stored
// encrypted with the Vault secret so an owner can restore the master password by email.
export async function crearBoveda(password) {
  const raw = aleatorio(32);
  const config = await envolver(password, raw);
  const llave = await importarDek(raw);
  const respaldo = aB64(raw);
  raw.fill(0);
  return { config, llave, respaldo };
}

// Restore: wraps the recovered data key (base64) with a new master password.
export async function envolverConNuevaPassword(dekB64, nueva) {
  const raw = deB64(dekB64);
  const config = await envolver(nueva, raw);
  raw.fill(0);
  return config;
}

export async function abrirBoveda(password, config) {
  const raw = await desenvolver(password, config);
  const llave = await importarDek(raw);
  raw.fill(0);
  return llave;
}

// Returns the new `boveda_config` fields; entries stay untouched.
export async function cambiarPassword(config, actual, nueva) {
  const raw = await desenvolver(actual, config);
  const nuevo = await envolver(nueva, raw);
  raw.fill(0);
  return nuevo;
}

export async function cifrarDatos(llave, obj) {
  return sellar(llave, enc.encode(JSON.stringify(obj)));
}

export async function descifrarDatos(llave, texto) {
  return JSON.parse(dec.decode(await abrir(llave, texto)));
}

// ───────────────────────── Buzón de claves ─────────────────────────
// Dejar una clave SIN abrir la bóveda: se cifra con la llave pública de la bóveda (ECDH
// P-256 + HKDF-SHA256 + AES-GCM, un par efímero por mensaje). Solo quien abre la bóveda
// puede leerlo: la llave privada vive sellada con la llave de datos (DEK).
// Formato del «sobre»: `<llave efímera pública, base64>.<iv>.<texto cifrado>`.
// El back (conector de Claude) usa el mismo formato: ver docs/boveda-buzon.md.
const CURVA = { name: 'ECDH', namedCurve: 'P-256' };
const INFO_BUZON = enc.encode('nexcommit-boveda-buzon-v1');

async function llaveDeSobre(privada, publica) {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publica }, privada, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: INFO_BUZON },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// Par de llaves del buzón, para guardarlo una sola vez con `boveda_buzon_activar`.
export async function generarParBuzon(llave) {
  const par = await crypto.subtle.generateKey(CURVA, true, ['deriveBits']);
  const publica = aB64(await crypto.subtle.exportKey('raw', par.publicKey));
  const privada = new Uint8Array(await crypto.subtle.exportKey('pkcs8', par.privateKey));
  const sellada = await sellar(llave, privada);
  privada.fill(0);
  return { publica, privada_sellada: sellada };
}

// Cifra `obj` ({sitio, usuario, clave, notas}) para el buzón. No necesita la bóveda abierta.
export async function sellarParaBuzon(publicaB64, obj) {
  const publica = await crypto.subtle.importKey('raw', deB64(publicaB64), CURVA, false, []);
  const efimera = await crypto.subtle.generateKey(CURVA, true, ['deriveBits']);
  const llave = await llaveDeSobre(efimera.privateKey, publica);
  const efimeraPublica = aB64(await crypto.subtle.exportKey('raw', efimera.publicKey));
  return `${efimeraPublica}.${await sellar(llave, enc.encode(JSON.stringify(obj)))}`;
}

// Con la bóveda abierta: devuelve una función que abre sobres del buzón.
export async function prepararAperturaBuzon(llave, privadaSellada) {
  const pkcs8 = await abrir(llave, privadaSellada);
  const privada = await crypto.subtle.importKey('pkcs8', pkcs8, CURVA, false, ['deriveBits']);
  new Uint8Array(pkcs8).fill(0);
  return async (sobre) => {
    const [efimera, iv, ct] = sobre.split('.');
    const publica = await crypto.subtle.importKey('raw', deB64(efimera), CURVA, false, []);
    const k = await llaveDeSobre(privada, publica);
    return JSON.parse(dec.decode(await abrir(k, `${iv}.${ct}`)));
  };
}

const SIMBOLOS = '!#$%&*+-=?@^_';
const ALFABETO = `abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789${SIMBOLOS}`;

// Random password; rejection sampling avoids modulo bias.
export function generarClave(largo = 20) {
  const tope = 256 - (256 % ALFABETO.length);
  let out = '';
  while (out.length < largo) {
    for (const b of aleatorio(largo * 2)) {
      if (b < tope && out.length < largo) out += ALFABETO[b % ALFABETO.length];
    }
  }
  return out;
}
