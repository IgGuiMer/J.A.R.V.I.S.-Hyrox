// Infraestructura compartida: tiempo, almacenamiento, Telegram, Claude y plan.
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";
import SEED_PLAN, { SEED_LOGS } from "./seed.mjs";

export const TZ = "Europe/Madrid";
export const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

// ───────── Tiempo ─────────
// HYROX_NOW solo se usa en las pruebas locales.
export function nowMadrid(d) {
  const base = d || (process.env.HYROX_NOW ? new Date(process.env.HYROX_NOW) : new Date());
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const p = Object.fromEntries(fmt.formatToParts(base).map((x) => [x.type, x.value]));
  const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    dow,
  };
}
export function addDays(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function mondayOf(iso) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 86400000);
}

// ───────── Seguridad ─────────
export function safeEq(a, b) {
  if (!a || !b) return false;
  const ha = createHash("sha256").update(String(a)).digest();
  const hb = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

// ───────── Almacenamiento (Netlify Blobs) ─────────
// En pruebas locales (HYROX_TEST=1) se usa memoria.
const mem = new Map();
function store() {
  if (process.env.HYROX_TEST === "1") {
    return {
      get: async (k) => (mem.has(k) ? JSON.parse(mem.get(k)) : null),
      setJSON: async (k, v) => void mem.set(k, JSON.stringify(v)),
    };
  }
  return getStore({ name: "hyrox", consistency: "strong" });
}
export async function getJSON(key, fallback) {
  const v = await store().get(key, { type: "json" });
  return v ?? fallback;
}
export async function setJSON(key, value) {
  await store().setJSON(key, value);
}

export const getState = async () => {
  const s = await getJSON("state", {});
  s.sent ||= {};
  return s;
};
export const saveState = (s) => setJSON("state", s);

// ───────── Telegram ─────────
function splitText(text, max = 3800) {
  const out = [];
  let rest = String(text || "").trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
export async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`telegram ${method}: ${r.status} ${j.description || ""}`);
  return j.result;
}
export async function sendMessage(text) {
  for (const chunk of splitText(text)) {
    await tg("sendMessage", {
      chat_id: process.env.TELEGRAM_CHAT_ID,
      text: chunk,
      disable_web_page_preview: true,
    });
  }
}
// Descarga una imagen enviada a Telegram y la devuelve lista para Claude (base64). Máx. 4,5 MB.
const MAX_IMG = 4_500_000;
export async function descargarImagen(fileId) {
  const f = await tg("getFile", { file_id: fileId });
  if (!f?.file_path) throw new Error("Telegram no devolvió la ruta del archivo");
  if (f.file_size && f.file_size > MAX_IMG) throw new Error("la imagen pesa más de 4,5 MB");
  const r = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${f.file_path}`);
  if (!r.ok) throw new Error(`descarga de la imagen: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > MAX_IMG) throw new Error("imagen vacía o de más de 4,5 MB");
  const ext = f.file_path.split(".").pop().toLowerCase();
  const media_type = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" }[ext] || "image/jpeg";
  return { media_type, data: buf.toString("base64") };
}
export const typing = () =>
  tg("sendChatAction", { chat_id: process.env.TELEGRAM_CHAT_ID, action: "typing" }).catch(() => {});

// ───────── Claude (streaming para soportar respuestas largas) ─────────
// web: true añade la búsqueda en la red (herramienta de servidor de Anthropic: la ejecuta Anthropic, no este código).
// meta (opcional) recoge qué ha pasado: { busquedas, fuentes: [{ url, title }], sinWeb }.
const webTool = () => ({
  type: "web_search_20250305",
  name: "web_search",
  max_uses: Math.max(1, Math.min(10, Number(process.env.WEB_SEARCH_MAX) || 4)),
  user_location: { type: "approximate", country: "ES", timezone: TZ },
});

async function llamarClaude({ system, messages, maxTokens, model, tools }) {
  const body = {
    model: model || process.env.MODEL_CHAT || "claude-sonnet-5-5",
    max_tokens: maxTokens,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages,
    stream: true,
  };
  if (tools) body.tools = tools;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = (await res.text()).slice(0, 400);
    const e = new Error(`anthropic ${res.status}: ${t.slice(0, 300)}`);
    if (tools && res.status === 400 && /web.?search/i.test(t)) e.webNoDisponible = true;
    throw e;
  }
  const bloques = [];
  let stop = "";
  let buf = "";
  const dec = new TextDecoder();
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const ev = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = ev.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      let j;
      try { j = JSON.parse(line.slice(6)); } catch { continue; }
      if (j.type === "content_block_start") {
        const b = { ...(j.content_block || { type: "text", text: "" }) };
        if (b.type === "text") b.text = b.text || "";
        if (b.type === "server_tool_use") b._json = "";
        bloques[j.index ?? bloques.length] = b;
      } else if (j.type === "content_block_delta") {
        let b = bloques[j.index ?? 0];
        if (!b && j.delta?.type === "text_delta") b = bloques[j.index ?? 0] = { type: "text", text: "" };
        if (!b) continue;
        const d = j.delta || {};
        if (d.type === "text_delta") b.text += d.text;
        else if (d.type === "citations_delta" && d.citation) (b.citations ||= []).push(d.citation);
        else if (d.type === "input_json_delta" && typeof b._json === "string") b._json += d.partial_json || "";
      } else if (j.type === "content_block_stop") {
        const b = bloques[j.index ?? 0];
        if (b && typeof b._json === "string") {
          try { b.input = b._json ? JSON.parse(b._json) : {}; } catch { b.input = {}; }
          delete b._json;
        }
      } else if (j.type === "message_delta") {
        stop = j.delta?.stop_reason || stop;
      } else if (j.type === "error") {
        throw new Error(`anthropic stream: ${j.error?.message || "error"}`);
      }
    }
  }
  const lista = bloques.filter(Boolean);
  // El texto de respuesta es el último tramo de texto tras las búsquedas (antes de ellas el modelo solo anuncia que va a buscar).
  const tramos = [];
  let cur = "";
  for (const b of lista) {
    if (b.type === "text") cur += b.text;
    else if (cur) { tramos.push(cur); cur = ""; }
  }
  if (cur) tramos.push(cur);
  const util = tramos.filter((t) => t.trim());
  const busquedas = lista.filter((b) => b.type === "server_tool_use" && b.name === "web_search").length;
  const texto = (busquedas && util.length ? util[util.length - 1] : tramos.join("")).trim();
  const fuentes = [];
  for (const b of lista) for (const c of b.type === "text" ? b.citations || [] : []) {
    if (c?.url && !fuentes.some((f) => f.url === c.url)) fuentes.push({ url: c.url, title: String(c.title || "").trim() });
  }
  // Bloques tal como deben reenviarse si la API pausa el turno (pause_turn).
  const reenviar = lista
    .filter((b) => !(b.type === "text" && !b.text))
    .map((b) => { const { _json, ...limpio } = b; return limpio; });
  return { texto, stop, busquedas, fuentes, reenviar };
}

export async function claude({ system, messages, maxTokens = 1200, model, web = false, meta = null }) {
  const m = meta || {};
  m.busquedas ||= 0;
  m.fuentes ||= [];
  let usarWeb = web && String(process.env.WEB_SEARCH || "").toLowerCase() !== "off";
  let msgs = messages;
  let ultimo = "";
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    let r;
    try {
      r = await llamarClaude({ system, messages: msgs, maxTokens, model, tools: usarWeb ? [webTool()] : undefined });
    } catch (e) {
      if (!(usarWeb && e.webNoDisponible)) throw e;
      console.warn(`claude: búsqueda en la red no disponible, respondo sin ella (${e.message})`);
      usarWeb = false;
      m.sinWeb = true;
      r = await llamarClaude({ system, messages: msgs, maxTokens, model, tools: undefined });
    }
    m.busquedas += r.busquedas;
    for (const f of r.fuentes) if (!m.fuentes.some((x) => x.url === f.url)) m.fuentes.push(f);
    if (r.texto) ultimo = r.texto;
    // La API puede pausar un turno largo de búsqueda: se reenvía tal cual para que continúe.
    if (r.stop === "pause_turn" && vuelta < 3 && r.reenviar.length) {
      msgs = [...msgs, { role: "assistant", content: r.reenviar }];
      continue;
    }
    return r.texto || ultimo;
  }
  return ultimo;
}

// Separa el texto visible de los bloques <registro>, <plan> y <ajuste>.
const TAGS = ["registro", "plan", "ajuste"];
export function splitOutput(raw) {
  const grab = (tag) => {
    const m = raw.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
    if (!m) {
      return { obj: null, err: raw.includes(`<${tag}>`) ? "bloque sin cerrar (respuesta cortada)" : null };
    }
    const body = m[1].trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try { return { obj: JSON.parse(body), err: null }; } catch (e) { return { obj: null, err: e.message }; }
  };
  const reg = grab("registro");
  const plan = grab("plan");
  const aj = grab("ajuste");
  let visible = raw;
  for (const t of TAGS) visible = visible.replace(new RegExp(`<${t}>[\\s\\S]*?</${t}>`, "g"), "");
  visible = visible.replace(/<(registro|plan|ajuste)>[\s\S]*$/, "").replace(/<\/?(registro|plan|ajuste)>/g, "").trim();
  return { visible, registro: reg.obj, plan: plan.obj, planError: plan.err, ajuste: aj.obj, ajusteError: aj.err };
}

// ───────── Plan ─────────
const TIPOS = ["Alta", "Media", "Baja"];
const COM = ["piz", "car", "bol"];
const CEN = ["bur", "pla"];
const POS = ["mag", "gal", "cho"];

export const KCAL = { Alta: 3050, Media: 2805, Baja: 2550 };
export const KCAL_SUELO = 2600;
const WD = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const sinTildes = (x) => String(x).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function validateDia(d, t = "día") {
  const err = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d?.fecha || "")) err.push(`${t}: fecha inválida`);
  if (!d?.titulo || !d?.subtitulo) err.push(`${t}: falta titulo o subtitulo`);
  if (!TIPOS.includes(d?.tipo)) err.push(`${t}: tipo debe ser Alta, Media o Baja`);
  if (!Array.isArray(d?.bloques) || !d.bloques.length || d.bloques.some((b) => !b?.titulo || !b?.texto))
    err.push(`${t}: bloques inválidos`);
  const m = d?.menu || {};
  if (!COM.includes(m.comida) || !CEN.includes(m.cena) || !POS.includes(m.postre))
    err.push(`${t}: menu inválido (comida piz|car|bol, cena bur|pla, postre mag|gal|cho)`);
  // El título empieza por "Jueves 19 de noviembre": el día de la semana y el número deben cuadrar con la fecha.
  const mt = sinTildes(d?.titulo || "").match(/^(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\s+(\d{1,2})\b/);
  if (mt && /^\d{4}-\d{2}-\d{2}$/.test(d?.fecha || "")) {
    const dt = new Date(d.fecha + "T12:00:00Z");
    if (WD[dt.getUTCDay()] !== mt[1] || dt.getUTCDate() !== Number(mt[2]))
      err.push(`${t}: el titulo "${d.titulo}" no corresponde a la fecha ${d.fecha}`);
  }
  return err;
}

export function validatePlan(p) {
  if (!p || !Array.isArray(p.dias) || p.dias.length !== 7) return ["'dias' debe tener exactamente 7 elementos"];
  const err = [];
  p.dias.forEach((d, i) => err.push(...validateDia(d, `día ${i + 1}`)));
  if (!err.length) {
    const f0 = p.dias[0].fecha;
    p.dias.forEach((d, i) => { if (d.fecha !== addDays(f0, i)) err.push(`día ${i + 1}: las fechas deben ser consecutivas desde ${f0}`); });
  }
  return err;
}

// Aplica un <ajuste> (cambios parciales por día) sobre el plan vigente. Función pura.
// Devuelve { err:[...] } o { plan, cambios:[{fecha,campos}] } (cambios vacío = nada que modificar).
export const CAMPOS_AJUSTE = ["titulo", "subtitulo", "tipo", "bloques", "nota", "clave", "menu"];
export function applyAjuste(plan, ajuste, hoy) {
  if (!ajuste || !Array.isArray(ajuste.dias) || !ajuste.dias.length) return { err: ["'dias' debe ser una lista con al menos un día"] };
  if (ajuste.dias.length > 7) return { err: ["como máximo 7 días por ajuste"] };
  const err = [];
  const by = new Map((plan?.dias || []).map((d) => [d.fecha, d]));
  const next = new Map(by);
  const vistos = new Set();
  const cambios = [];
  let tipoCambiado = false;
  for (const p of ajuste.dias) {
    const f = p?.fecha;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f || "")) { err.push(`fecha inválida: ${JSON.stringify(f)}`); continue; }
    if (vistos.has(f)) { err.push(`${f}: aparece dos veces`); continue; }
    vistos.add(f);
    if (!by.has(f)) { err.push(`${f}: no existe en el plan vigente (solo se modifican días que ya están en el plan)`); continue; }
    if (f < hoy) { err.push(`${f}: ya ha pasado, no se modifica`); continue; }
    const pedidos = CAMPOS_AJUSTE.filter((k) => p[k] !== undefined && p[k] !== null);
    if (!pedidos.length) { err.push(`${f}: no trae ningún campo que cambiar`); continue; }
    if (p.menu !== undefined && (typeof p.menu !== "object" || Array.isArray(p.menu))) { err.push(`${f}: menu debe ser un objeto`); continue; }
    const actual = by.get(f);
    const fusion = { ...actual };
    for (const k of pedidos) fusion[k] = k === "menu" ? { ...(actual.menu || {}), ...p.menu } : p[k];
    const e = validateDia(fusion, f);
    if (e.length) { err.push(...e); continue; }
    const campos = pedidos.filter((k) => JSON.stringify(fusion[k]) !== JSON.stringify(actual[k]));
    if (!campos.length) continue;
    if (campos.includes("tipo")) tipoCambiado = true;
    next.set(f, fusion);
    cambios.push({ fecha: f, campos });
  }
  if (err.length) return { err };
  if (!cambios.length) return { plan, cambios: [] };

  // Suelo calórico: si cambia el tipo de día, la media de la semana (si está completa) no baja de 2.600 kcal.
  if (tipoCambiado) {
    for (const lunes of new Set(cambios.filter((c) => c.campos.includes("tipo")).map((c) => mondayOf(c.fecha)))) {
      const sem = Array.from({ length: 7 }, (_, i) => next.get(addDays(lunes, i)));
      if (sem.every(Boolean)) {
        const media = sem.reduce((x, d) => x + KCAL[d.tipo], 0) / 7;
        if (media < KCAL_SUELO) err.push(`la media de la semana del ${lunes} quedaría en ${Math.round(media)} kcal (mínimo ${KCAL_SUELO}); deja más días Alta o Media`);
      }
    }
    if (err.length) return { err };
  }
  const dias = [...next.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
  return {
    plan: {
      ...plan,
      dias,
      actualizado: new Date().toISOString(),
      ultimo_ajuste: { ts: new Date().toISOString(), motivo: String(ajuste.motivo || "").slice(0, 200), dias: cambios.map((c) => c.fecha) },
    },
    cambios,
  };
}

export function mergePlan(old, nuevo) {
  const by = new Map((old?.dias || []).map((d) => [d.fecha, d]));
  for (const d of nuevo.dias) by.set(d.fecha, d);
  const start = nuevo.semana_inicio || nuevo.dias[0].fecha;
  const keepFrom = addDays(start, -7);
  const dias = [...by.values()].filter((d) => d.fecha >= keepFrom).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { semana_inicio: start, decision: nuevo.decision || "", actualizado: new Date().toISOString(), dias };
}

export async function loadPlan() {
  let plan = await getJSON("plan", null);
  if (!plan) {
    plan = SEED_PLAN;
    await setJSON("plan", plan);
  }
  return plan;
}

// Copia de seguridad (un solo nivel) para poder deshacer el último cambio del plan.
export async function guardarPlanConCopia(planNuevo, motivo) {
  const actual = await loadPlan();
  await setJSON("plan_prev", { plan: actual, ts: new Date().toISOString(), motivo: String(motivo || "").slice(0, 200) });
  await setJSON("plan", planNuevo);
}
// Intercambia el plan vigente con la copia: un segundo /deshacer devuelve el cambio.
export async function restaurarPlan() {
  const prev = await getJSON("plan_prev", null);
  if (!prev?.plan?.dias) return null;
  const actual = await loadPlan();
  await setJSON("plan", prev.plan);
  await setJSON("plan_prev", { plan: actual, ts: new Date().toISOString(), motivo: "deshacer" });
  return prev;
}

// ───────── Registros ─────────
export const getLogs = () => getJSON("logs", {});
export async function seedLogsIfEmpty() {
  const l = await getJSON("logs", null);
  if (!l) await setJSON("logs", SEED_LOGS);
}
export async function addLog(reg, fallbackDate, textoOriginal) {
  if (!reg || typeof reg !== "object") return;
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(reg.fecha || "") ? reg.fecha : fallbackDate;
  const logs = await getLogs();
  const prev = logs[fecha] || {};
  const next = { ...prev };
  for (const [k, v] of Object.entries(reg)) {
    if (k === "fecha" || k === "textos" || v === null || v === undefined || v === "") continue;
    if (k === "metricas" && typeof v === "object") next.metricas = { ...(prev.metricas || {}), ...v };
    else if (k === "dolor" && Array.isArray(v) && !v.length) continue;
    else if (k === "notas" && typeof v === "string" && prev.notas && !String(prev.notas).includes(v)) next.notas = `${prev.notas} | ${v}`.slice(-700);
    else next[k] = v;
  }
  // Guarda el mensaje original (hasta 4 por día) para poder analizar los detalles de cada sesión.
  if (textoOriginal) next.textos = [...(prev.textos || []), String(textoOriginal).slice(0, 700)].slice(-4);
  logs[fecha] = next;
  const keys = Object.keys(logs).sort();
  while (keys.length > 120) delete logs[keys.shift()];
  await setJSON("logs", logs);
}

export function weeklyWeights(logs) {
  const by = {};
  for (const [f, r] of Object.entries(logs)) {
    if (typeof r.peso_kg === "number") (by[mondayOf(f)] ||= []).push(r.peso_kg);
  }
  return Object.entries(by)
    .sort()
    .map(([semana, a]) => ({ semana, media: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), n: a.length }));
}

// ───────── Historial de conversación ─────────
export const getHistory = () => getJSON("history", []);
export async function pushHistory(user, assistant) {
  const h = await getHistory();
  h.push({ role: "user", content: user }, { role: "assistant", content: assistant });
  await setJSON("history", h.slice(-20));
}
