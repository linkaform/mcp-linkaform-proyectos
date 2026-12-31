// MCP de solo lectura: entrega a Claude los avances del formulario "Descripcion de Proyecto" de Linkaform.
// No guarda datos y no tiene ninguna llamada que escriba en Linkaform.
import { createHmac, createHash, timingSafeEqual, randomUUID } from 'node:crypto';

const E = process.env;
const LKF = (E.LKF_BASE || 'https://app.linkaform.com') + '/api/infosync/';
const FORMA = E.LKF_FORM_ID || '64047';
const REGRESOS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const VERSIONES = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const HORA = 3600, DIA = 86400;

/* ---------- Linkaform ---------- */
let jwt = '';
async function entra() {
  const r = await fetch(LKF + 'user_admin/login/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: E.LKF_USERNAME, api_key: E.LKF_API_KEY }), signal: AbortSignal.timeout(20000)
  });
  const d = await r.json().catch(() => ({}));
  const t = d.jwt || d.token || d.json?.jwt || d.data?.jwt;
  if (!r.ok || !t) throw new Error(`Linkaform no aceptó el usuario o la API key (respuesta ${r.status})`);
  jwt = 'jwt ' + String(t).replace(/^(jwt|bearer)\s+/i, '');
}
async function lee(ruta, reintento = true) {
  if (!jwt) await entra();
  const r = await fetch(LKF + ruta, { headers: { Authorization: jwt }, signal: AbortSignal.timeout(30000) });
  if ([401, 403, 440].includes(r.status) && reintento) { jwt = ''; return lee(ruta, false); }
  if (!r.ok) throw new Error(`Linkaform respondió ${r.status} al leer el formulario`);
  return r.json();
}
const AREAS = { otros: 'Otros', configuracion: 'Configuración', scripts: 'Scripts', reportes: 'Reportes', pdf: 'PDF’s', filtros: 'Filtros', catalogos: 'Catálogos', formularios: 'Formulario', desarrollo_de_formatos: 'Desarrollo de formatos', datos_del_cliente: 'Datos del cliente' };
const fecha = v => { if (v && typeof v === 'object') v = v.$date ?? ''; if (!v) return ''; if (typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v)) return v.slice(0, 10); const n = +v; const d = new Date(n ? (n < 1e11 ? n * 1000 : n) : v); return isNaN(d) ? '' : d.toISOString().slice(0, 10); };
const texto = v => Array.isArray(v) ? v.join(', ') : v == null ? '' : String(v);

export async function proyectos({ todos = false } = {}) {
  const f = await lee('get_form/?form_id=' + FORMA), forma = f.objects?.[0] || f.objects || f, et = {};
  for (const p of forma.form_pages || []) for (const c of p.page_fields || []) et[c.field_id] = c.label;
  const id = l => Object.keys(et).find(k => et[k] === l);
  const falta = ['Seguimiento', 'Status de Proyecto', 'Nombre del Proyecto', 'Datos de Cliente'].filter(l => !id(l));
  if (falta.length) throw new Error('Cambió el formulario: no encuentro ' + falta.join(', '));
  const filas = [];
  for (let o = 0; o < 5000; o += 100) {
    const d = await lee(`form_answer/?form_id=${FORMA}&deleted=false&limit=100&offset=${o}`), l = d.objects || [];
    filas.push(...l); if (l.length < 100) break;
  }
  const dentro = (o, l) => { if (!o || typeof o !== 'object') return ''; for (const k in o) if (et[k] === l) return texto(o[k]); return ''; };
  return filas.map(r => {
    const a = r.answers || {}, por = l => a[id(l)];
    return {
      registro: r.folio, cliente: dentro(por('Datos de Cliente'), 'Nombre Comercial'), proyecto: texto(por('Nombre del Proyecto')),
      estatus: texto(por('Status de Proyecto')), lider: dentro(por('Lider de Proyecto'), 'Nombre completo'),
      alta: fecha(r.created_at), actualizado: fecha(r.updated_at),
      inicio: fecha(por('Fecha en que inicia ejecución del proyecto')), cierre: fecha(por('Fecha de cierre de Proyecto')),
      avances: (Array.isArray(por('Seguimiento')) ? por('Seguimiento') : []).map((s, i) => {
        const g = {}; for (const k in s) g[et[k]] = s[k];
        return { set: i + 1, fecha: fecha(g['Fecha']), area: [].concat(g['Se esta trabajando en:'] || 'otros').map(x => AREAS[x] || texto(x)).join(', '), comentario: texto(g['Comentarios']), problema: texto(g['Problemas']), cierre: fecha(g['Fecha Cierre de Actividad']) };
      })
    };
  }).filter(p => todos || !/cerrado|perdido|cancelado/i.test(p.estatus));
}

/* ---------- Inicio de sesión (OAuth con PKCE, sin base de datos) ---------- */
// Al cambiar SECRETO o CLAVE_EQUIPO dejan de servir todos los accesos ya dados.
const firma = s => createHmac('sha256', E.SECRETO + '|' + E.CLAVE_EQUIPO).update(s).digest('base64url');
const igual = (a, b) => { const x = createHash('sha256').update(String(a)).digest(), y = createHash('sha256').update(String(b)).digest(); return timingSafeEqual(x, y); };
const sella = (tipo, datos, seg) => { const c = Buffer.from(JSON.stringify({ ...datos, tipo, exp: Math.floor(Date.now() / 1000) + seg })).toString('base64url'); return c + '.' + firma(c); };
const abre = (t, tipo) => { const [c, f, x] = String(t || '').split('.'); if (!c || !f || x !== undefined || !igual(f, firma(c))) return null; try { const d = JSON.parse(Buffer.from(c, 'base64url')); return d.tipo === tipo && d.exp > Date.now() / 1000 ? d : null; } catch { return null; } };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const accesos = () => ({ access_token: sella('acceso', { j: randomUUID() }, HORA), token_type: 'Bearer', expires_in: HORA, refresh_token: sella('renueva', { j: randomUUID() }, 60 * DIA), scope: 'proyectos:leer' });
const pagina = (q, error) => `<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Conectar proyectos</title><style>body{font:16px/1.5 system-ui,sans-serif;background:#122752;color:#122752;margin:0;display:grid;place-items:center;min-height:100vh}form{background:#fff;border-radius:10px;padding:28px;width:min(400px,calc(100vw - 32px));box-sizing:border-box}h1{font-size:22px;margin:0 0 8px}input,button{font:inherit;width:100%;box-sizing:border-box;padding:12px;border-radius:6px;border:1px solid #aab4c8;margin-top:8px}button{background:#ffcd05;border:0;font-weight:700;margin-top:16px}p{margin:0 0 12px}.e{color:#b9261c}</style><form method="post" action="/authorize"><h1>Conectar proyectos con Claude</h1><p>Claude podrá leer los avances del formulario Descripción de Proyecto. No puede modificar nada.</p>${error ? `<p class="e">${esc(error)}</p>` : ''}<label>Clave del equipo<input type="password" name="clave" required autofocus autocomplete="off"></label>${['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'response_type'].map(k => `<input type="hidden" name="${k}" value="${esc(q[k])}">`).join('')}<button>Conectar</button></form></html>`;

/* ---------- MCP ---------- */
const HERRAMIENTA = {
  name: 'avances_proyectos', title: 'Avances de proyectos',
  description: 'Lee los proyectos del formulario Descripcion de Proyecto de Linkaform con todos sus avances (Seguimiento). Solo lectura. Sin argumentos devuelve los proyectos abiertos.',
  inputSchema: { type: 'object', properties: { todos: { type: 'boolean', description: 'true para incluir también cerrados, perdidos y cancelados' } }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
};
async function mcp(m) {
  const ok = result => ({ jsonrpc: '2.0', id: m.id, result }), mal = (code, message) => ({ jsonrpc: '2.0', id: m.id ?? null, error: { code, message } });
  if (m?.jsonrpc !== '2.0' || typeof m.method !== 'string') return mal(-32600, 'Solicitud inválida');
  if (m.id === undefined) return null;
  if (m.method === 'initialize') return ok({ protocolVersion: VERSIONES.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONES[1], capabilities: { tools: {} }, serverInfo: { name: 'Linkaform Proyectos', version: '1.0.0' } });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: [HERRAMIENTA] });
  if (m.method === 'tools/call') {
    if (m.params?.name !== HERRAMIENTA.name) return mal(-32602, 'Esa herramienta no existe');
    try { const p = await proyectos({ todos: m.params.arguments?.todos === true }); return ok({ content: [{ type: 'text', text: JSON.stringify({ leido: new Date().toISOString(), proyectos: p }) }] }); }
    catch (e) { console.error(e.message); return ok({ isError: true, content: [{ type: 'text', text: e.name === 'TimeoutError' ? 'Linkaform tardó demasiado en responder' : e.message }] }); }
  }
  return mal(-32601, 'Método no disponible');
}

/* ---------- Entrada ---------- */
async function cuerpo(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? descifra(req.body, req) : req.body || {};
  let s = ''; for await (const c of req) { s += c; if (s.length > 1e5) throw new Error('Solicitud muy grande'); } return descifra(s, req);
}
const descifra = (s, req) => /json/.test(req.headers['content-type'] || '') ? JSON.parse(s || '{}') : Object.fromEntries(new URLSearchParams(s));

export default async function (req, res) {
  const u = new URL(req.url, 'http://x'), q = Object.fromEntries(u.searchParams), ruta = '/' + (q.ruta ?? u.pathname).replace(/^\/+|\/+$/g, '');
  const base = E.URL_PUBLICA?.replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const da = (st, d, h = {}) => { res.writeHead(st, { 'Content-Type': typeof d === 'string' ? 'text/html; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', ...h }); res.end(d == null ? '' : typeof d === 'string' ? d : JSON.stringify(d)); };
  try {
    const sin = ['LKF_USERNAME', 'LKF_API_KEY', 'CLAVE_EQUIPO', 'SECRETO'].filter(k => !E[k]);
    if (sin.length) return da(500, { error: 'Falta configurar: ' + sin.join(', ') });
    if (E.CLAVE_EQUIPO.length < 16 || E.SECRETO.length < 32) return da(500, { error: 'CLAVE_EQUIPO necesita 16 caracteres o más y SECRETO 32 o más' });

    if (ruta === '/') return da(200, { servicio: 'MCP Linkaform Proyectos', listo: true, conector: base + '/mcp' });
    if (ruta.startsWith('/.well-known/oauth-protected-resource')) return da(200, { resource: base + '/mcp', authorization_servers: [base], scopes_supported: ['proyectos:leer'], bearer_methods_supported: ['header'] });
    if (ruta.startsWith('/.well-known/oauth-authorization-server')) return da(200, { issuer: base, authorization_endpoint: base + '/authorize', token_endpoint: base + '/token', registration_endpoint: base + '/register', response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['proyectos:leer'] });
    if (ruta === '/register' && req.method === 'POST') {
      const b = await cuerpo(req), r = b.redirect_uris || [];
      if (!Array.isArray(r) || !r.length || !r.every(x => REGRESOS.includes(x))) return da(400, { error: 'invalid_redirect_uri' });
      return da(201, { client_id: 'claude', redirect_uris: r, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
    }
    if (ruta === '/authorize') {
      const b = req.method === 'POST' ? await cuerpo(req) : q;
      if (!REGRESOS.includes(b.redirect_uri) || b.response_type !== 'code' || b.code_challenge_method !== 'S256' || !b.code_challenge) return da(400, 'Solicitud inválida. Inicia la conexión desde Claude.');
      if (req.method !== 'POST') return da(200, pagina(b));
      if (!igual(b.clave || '', E.CLAVE_EQUIPO)) { await new Promise(r => setTimeout(r, 1500)); return da(401, pagina(b, 'Esa no es la clave del equipo.')); }
      const d = new URL(b.redirect_uri); d.searchParams.set('code', sella('codigo', { r: b.redirect_uri, c: b.code_challenge }, 60)); if (b.state) d.searchParams.set('state', b.state);
      return da(302, null, { Location: d.href });
    }
    if (ruta === '/token' && req.method === 'POST') {
      const b = await cuerpo(req);
      if (b.grant_type === 'refresh_token') return abre(b.refresh_token, 'renueva') ? da(200, accesos()) : da(400, { error: 'invalid_grant' });
      const c = b.grant_type === 'authorization_code' && abre(b.code, 'codigo');
      if (!c || c.r !== b.redirect_uri || !igual(createHash('sha256').update(b.code_verifier || '').digest('base64url'), c.c)) return da(400, { error: 'invalid_grant' });
      return da(200, accesos());
    }
    if (ruta === '/mcp') {
      if (!abre((req.headers.authorization || '').replace(/^Bearer\s+/i, ''), 'acceso')) return da(401, { error: 'invalid_token' }, { 'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
      if (req.method !== 'POST') return da(405, { error: 'Usa POST' }, { Allow: 'POST' });
      const m = await cuerpo(req);
      if (Array.isArray(m)) { const l = (await Promise.all(m.slice(0, 10).map(mcp))).filter(Boolean); return l.length ? da(200, l) : da(202, null); }
      const r = await mcp(m); return r ? da(200, r) : da(202, null);
    }
    return da(404, { error: 'No existe' });
  } catch (e) { console.error(e.message); return da(e instanceof SyntaxError ? 400 : 500, { error: 'No se pudo procesar la solicitud' }); }
}
