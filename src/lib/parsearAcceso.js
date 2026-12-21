// Ordena un texto pegado o dictado («Shopify Dye Tales, usuario x@y.cl, clave abc123»)
// en los campos de una clave: sitio, usuario, clave y notas. Todo ocurre en el navegador.
// Es una ayuda, no una garantía: la persona revisa los campos antes de guardar.

const ETIQUETAS = {
  usuario: ['usuario', 'user', 'username', 'login', 'correo', 'email', 'e-mail', 'mail', 'cuenta'],
  clave: ['contraseña', 'contrasena', 'clave', 'password', 'passwd', 'pass', 'pwd', 'key'],
  sitio: ['sitio', 'web', 'url', 'link', 'enlace', 'página', 'pagina', 'servicio', 'plataforma'],
  notas: ['notas', 'nota', 'observación', 'observacion', 'observaciones', 'comentario', 'detalle'],
};
const CAMPO_DE = Object.fromEntries(
  Object.entries(ETIQUETAS).flatMap(([campo, lista]) => lista.map((l) => [l, campo])),
);
const ORDENADAS = Object.keys(CAMPO_DE).sort((a, b) => b.length - a.length);
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RE_ETIQUETA = new RegExp(`(^|[^\\p{L}\\p{N}@._-])(${ORDENADAS.map(escapar).join('|')})(?=$|[\\s:=,;-])[\\s:=-]*(?:es\\s+|es:\\s*)?`, 'giu');

// «juan arroba gmail punto com» → «juan@gmail.com» (típico al dictar).
function emailDictado(v) {
  if (!/\barroba\b/i.test(v)) return v;
  return v
    .replace(/\s+arroba\s+/gi, '@')
    .replace(/\s+punto\s+/gi, '.')
    .replace(/\s+/g, '');
}

const RE_URL = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s,;]*)?)/i;

export function parsearAcceso(texto) {
  const original = (texto || '').replace(/\r/g, '').trim();
  const out = { sitio: '', usuario: '', clave: '', notas: '' };
  if (!original) return out;

  const marcas = [];
  RE_ETIQUETA.lastIndex = 0;
  let m;
  while ((m = RE_ETIQUETA.exec(original))) {
    const inicio = m.index + m[1].length;
    marcas.push({ campo: CAMPO_DE[m[2].toLowerCase()], inicio, valorDesde: m.index + m[0].length });
  }

  const sobrante = [];
  const notasExplicitas = [];
  let cursor = 0;
  marcas.forEach((marca, i) => {
    if (marca.inicio > cursor) sobrante.push(original.slice(cursor, marca.inicio));
    const tope = i + 1 < marcas.length ? marcas[i + 1].inicio : original.length;
    let valor = original.slice(marca.valorDesde, tope);
    const salto = valor.indexOf('\n');
    let resto = '';
    if (salto >= 0) {
      resto = valor.slice(salto + 1);
      valor = valor.slice(0, salto);
    }
    valor = valor.trim().replace(/[,;]+$/, '').trim();
    if (marca.campo === 'usuario') valor = emailDictado(valor);
    if (marca.campo === 'notas') {
      if (valor) notasExplicitas.push(valor);
    } else if (valor && !out[marca.campo]) out[marca.campo] = valor;
    else if (valor) sobrante.push(valor);
    if (resto.trim()) sobrante.push(resto);
    cursor = tope;
  });
  if (cursor < original.length) sobrante.push(original.slice(cursor));

  let resto = sobrante.map((s) => s.trim()).filter(Boolean).join('\n');

  if (!out.sitio) {
    const url = resto.replace(/[\w.+-]+@[\w.-]+/g, ' ').match(RE_URL);
    if (url) {
      out.sitio = url[1];
      resto = resto.replace(url[1], '').trim();
    } else if (marcas.length) {
      // «Shopify Dye Tales usuario …»: lo que va antes de la primera etiqueta nombra el servicio.
      const primera = resto.split('\n')[0].trim().replace(/^(acceso|accesos|credenciales)\s+(de|del|a|para)\s+/i, '');
      if (primera && primera.length <= 80) {
        out.sitio = primera;
        resto = resto.split('\n').slice(1).join('\n').trim();
      }
    }
  }
  if (!out.usuario) {
    const correo = resto.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
    if (correo) {
      out.usuario = correo[0];
      resto = resto.replace(correo[0], '').trim();
    }
  }
  out.notas = [...notasExplicitas, resto]
    .map((t) => t.replace(/^[\s,;:-]+|[\s,;:-]+$/g, ''))
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return out;
}
