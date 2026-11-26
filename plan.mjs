// GET  /api/plan?k=PLAN_KEY → plan vigente + lo anotado en la app (sesiones) + resultados de sims y tests.
// GET  /api/plan?k=PLAN_KEY&datos=1 → datos de progreso y de la estrategia de carrera para las gráficas.
// POST /api/plan?k=PLAN_KEY  { op: "sesion" | "metricas" | "editar" | "deshacer", ... } → lo que la app guarda.
import { safeEq } from "../lib/common.mjs";
import { datosDashboard, planApp, guardarSesionApp, guardarMetricasApp, editarDiaApp, deshacerApp } from "../lib/agent.mjs";

const H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const out = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: H });
const MAX_BODY = 120_000;

async function post(req) {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BODY) return out({ error: "mensaje demasiado grande" }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return out({ error: "mensaje demasiado grande" }, 413);
  let b;
  try { b = JSON.parse(raw); } catch { return out({ error: "JSON inválido" }, 400); }
  if (!b || typeof b !== "object") return out({ error: "JSON inválido" }, 400);
  let r;
  if (b.op === "sesion") r = await guardarSesionApp(b.fecha, b.datos);
  else if (b.op === "metricas") r = await guardarMetricasApp(b.fecha, b.metricas);
  else if (b.op === "editar") r = await editarDiaApp(b.dia);
  else if (b.op === "deshacer") r = await deshacerApp();
  else return out({ error: "operación desconocida" }, 400);
  const { status, ...resto } = r;
  return out(resto, r.ok ? 200 : status || 400);
}

export default async (req) => {
  try {
    const expected = process.env.PLAN_KEY;
    if (!expected) return out({ error: "PLAN_KEY no configurada" }, 500);
    const url = new URL(req.url);
    if (!safeEq(url.searchParams.get("k"), expected)) return out({ error: "clave incorrecta" }, 401);
    if (req.method === "POST") return await post(req);
    if (req.method !== "GET" && req.method !== "HEAD") return out({ error: "método no permitido" }, 405);
    if (url.searchParams.get("datos")) return out(await datosDashboard());
    return out(await planApp());
  } catch (e) {
    console.error("plan:", e?.stack || e);
    return out({ error: "error interno" }, 500);
  }
};

export const config = { path: "/api/plan" };
