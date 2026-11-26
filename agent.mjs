// Lógica del agente: chat, revisión semanal, menú, check-in, predicción y estado.
import SYSTEM from "./system-prompt.mjs";
import {
  DIAS, nowMadrid, addDays, mondayOf, daysBetween,
  claude, splitOutput, sendMessage, typing,
  loadPlan, setJSON, getJSON, validatePlan, mergePlan, applyAjuste, guardarPlanConCopia, restaurarPlan,
  getLogs, addLog, weeklyWeights, getHistory, pushHistory, getState, saveState,
} from "./common.mjs";

export const VERSION = "2026-11-26 · registro por bloque, editor de sesiones y resultados v9";

// Parches del plan: cambios completos y deterministas, sin pasar por el modelo (se aplican con /aplicar <id>).
// Solo se tocan días que ya están en el plan y que no han pasado; los demás se omiten y se avisa.
const PARCHES = {
  semana23: {
    resumen: "semana del 23-nov: jueves en bici, viernes EMOM 20′ + farmer + wall balls, sábado skills con BBJ, geles (jue-dom)",
    motivo: "Semana 23-nov: bici el jueves, EMOM 20′, farmer y más wall balls el viernes, skills con BBJ el sábado y geles",
    dias: [
      {
        fecha: "2026-11-26",
        bloques: [
          { titulo: "A. Easy bike (o easy run)", texto: "45-60′ Easy Bike @R1 (113-142 lpm)\n\nSi prefieres correr: 35-45′ Easy Run @R1 (la semana sube de ~44 a ~51 km)" },
          { titulo: "B. Movilidad y prehab", texto: "2 ROUNDS:\n10/10 Knee-to-Wall\n12 Bent-Knee Calf Raise (3″ bajando)\n10/10 90/90 Hip Switch\n10 Cat Cow\n1′ Deep Squat Hold\n1′ Couch Stretch por lado" },
          { titulo: "C. Wall balls técnica · opcional", texto: "3 ROUNDS:\n15 Wall Ball Shot @PO (unbroken, RPE ≤ 5)\nREST 90″" },
        ],
        nota: "Hoy resta fatiga: bici en R1 y, si quieres, 3×15 wall balls de técnica (suman 45 y cierran la semana en ~400). Sin gel: agua y electrolitos. Omite las wall balls si el sóleo molesta (≥ 3/10) o si el semáforo no está en verde.",
      },
      {
        fecha: "2026-11-27",
        bloques: [
          { titulo: "A. Strength", texto: "APROXIMACIÓN\n1x8 Barbell Deadlift (barra vacía)\n2x3 Barbell Deadlift @aproximación\n\n5 ROUNDS:\n3 Barbell Deadlift @RIR 2\nREST 20″\n5 Broad Jump (aterriza estable)\nREST 2′30″" },
          { titulo: "B. Hyrox fuerza-resistencia", texto: "EMOM 20′ (5 rondas de 4′):\n1. 15 Wall Ball Shot @130% PO\n2. 25m Sandbag Walking Lunges @PO\n3. 15m Sled Push @PO\n4. 20m Burpee Broad Jump" },
          { titulo: "C. Accesorios y agarre", texto: "3 ROUNDS:\n10/10 Single Arm DB Row @RIR 2\n8 Strict Toes To Bar\nREST 60″\n\n3 ROUNDS:\n40m Farmer Carry @120% PO\nREST 60″" },
          { titulo: "D. Wall balls en fatiga", texto: "3 ROUNDS:\n15 Wall Ball Shot @PO (unbroken)\nREST 90″" },
          { titulo: "E. Easy aerobic", texto: "6 ROUNDS (30′) @R1:\n3′ RowErg\n2′ Easy Bike" },
        ],
        nota: "Peso muerto: 3 reps a RIR 2 (~160-165 kg), cada una desde parada. Si una ronda del EMOM no cabe en su minuto, baja la carga en la siguiente, no el ritmo. Wall balls unbroken. Si en la cuarta ronda ya vas fuera de tiempo, corta el EMOM en 16′ y salta el bloque D: mañana toca simulación completa y hoy no se busca el fallo. Gel de 25 g tras el peso muerto (~min 40) con 150-200 ml de agua. Anota los pesos.",
      },
      {
        fecha: "2026-11-28",
        bloques: [
          { titulo: "A. Skills", texto: "EMOM 12′ (4 rondas de 3′):\n1. 15 Wall Ball Shot @PO\n2. 20m Sandbag Walking Lunges @PO\n3. 15m Burpee Broad Jump" },
          { titulo: "B. Simulación Hyrox completa", texto: "CALENTAMIENTO\n10′ Easy Run @R1\n500m SkiErg progresivo\n\nFOR QUALITY (70-80′) · RPE 6-8:\n1000m Run @R2 alto\n1000m SkiErg @RP\n1000m Run @R2 alto\n50m Sled Push @PO\n1000m Run @R2 alto\n50m Sled Pull @PO\n1000m Run @R2 alto\n80m Burpee Broad Jump\n1000m Run @RP\n1000m RowErg @RP\n1000m Run @RP\n200m Farmer Carry @PO\n1000m Run @RP\n100m Sandbag Walking Lunges @PO\n1000m Run @RP\n100 Wall Ball Shot @PO\n\nScoring: tiempo total y el de cada mitad" },
        ],
        nota: "Hyrox completa en orden de carrera con negative split: primera mitad en R2 alto y segunda a RP (carrera 4:27/km, SkiErg 2:08 y remo 2:00 por 500m). RPE 6 al principio y 8 al final; no es una competición. Transiciones ≤ 20″. Si la segunda mitad no sale más rápida que la primera, saliste fuerte. Geles: 2 de 25 g, el primero hacia el min 30 de la sim y el segundo al empezar la segunda mitad (~min 60), cada uno con 150-250 ml de agua y en carrera o transición suave. Sin cafeína extra. Anota gramos, minuto y molestias digestivas de 0 a 5.",
      },
      {
        fecha: "2026-11-29",
        nota: "Los primeros 45′ en la mitad baja de R2 (4:46 a ~4:36/km, 144-152 lpm); los últimos 15′ suben hasta 4:27 sin perder la técnica. Al menos la mitad en terreno blando. Si el sóleo llega a 3/10, vuelve a R1 y termina. Gel de 25 g hacia el min 35, sin parar de correr, con 150-200 ml de agua; anota gramos, minuto y molestias digestivas de 0 a 5. Esta noche, tu feedback de la semana.",
      },
    ],
  },
};

export const FECHAS = { torrelavega: "2027-04-10", malaga: "2027-04-17" };
// Frases de interfaz (J.A.R.V.I.S.). Las aperturas y cierres del check-in rotan por día; las de las respuestas se eligen al azar sin repetir la última.
export const JARVIS = {
  aperturas: [
    "Buenos días, Señor. Todos los sistemas de la Torre están operativos y los satélites de S.H.I.E.L.D. han terminado el barrido matutino.",
    "Bienvenido de nuevo al taller, Señor. He preparado un café virtual y he compilado las últimas anomalías del multiverso.",
    "Buenos días, Señor. La telemetría de recuperación está compilada y lista para su revisión.",
    "Buenos días, Señor. He repasado la noche: sistemas en verde y a la espera de su parte de recuperación.",
    "Buenos días, Señor. Los protocolos de la mañana están listos; solo falta usted.",
    "Bienvenido, Señor. He calibrado los sensores del taller y el café virtual ya está servido.",
    "Buenos días, Señor. Reactor estable, agenda cargada y telemetría a su disposición.",
    "Buenos días, Señor. Escaneo matutino completado: sin amenazas a la vista y con el plan del día en pantalla.",
    "Buenos días, Señor. Armadura en reposo, cronómetro listo: el día es suyo.",
  ],
  proyectar: "Me temo que esa línea temporal es algo inestable, pero proyectaré los datos en pantalla de inmediato.",
  cierres: [
    "La simulación ha concluido, Señor. ¿Desea que ejecute algún otro protocolo o prefiere que sigamos revisando los archivos?",
    "Quedo a la espera de sus instrucciones.",
    "Sistemas en espera, Señor.",
    "A su disposición, Señor.",
    "Permanezco atento, Señor.",
    "¿Desea que profundice en algo más, Señor?",
  ],
  // Acuses con los que se abre una respuesta (los añade el código si el modelo no abre con uno propio).
  acuses: [
    "A la orden, Señor.",
    "Enseguida, Señor.",
    "Por supuesto, Señor.",
    "Como desee, Señor.",
    "Procesando su consulta, Señor.",
    "Accediendo a los archivos pertinentes, Señor.",
    "Cálculos en curso, Señor.",
    "Entendido, Señor.",
  ],
  acusesAnalisis: [
    "A la orden, Señor. Accediendo a los archivos encriptados de sus sesiones.",
    "Compilando la telemetría, Señor.",
    "Ejecutando el análisis, Señor.",
    "Proyectando los datos en pantalla, Señor.",
  ],
  // Solo se usan si de verdad se ha consultado la red en esa respuesta.
  acusesRed: [
    "He consultado la red, Señor.",
    "Fuentes externas contrastadas, Señor.",
    "Conexión a la red establecida, Señor; esto he encontrado.",
  ],
};

// Si Igor habla de dolor, malestar o de su relación con la comida, el código no añade frases de personaje.
const SENSIBLE = /(dolor|duele|duelen|lesi[oó]n|lesionad|molestia|mareo|ansiedad|agobi|estr[eé]s|deprim|tristeza|obsesi[oó]n|culpa|atrac[oó]n|v[oó]mit|purg|ayuno|castig|p[aá]nico|me\s+siento\s+(mal|fatal)|no\s+quiero\s+comer|odio\s+mi\s+cuerpo)/i;
const NEGADO = /\b(sin|ning[uú]n[ao]?|cero|nada\s+de)\s+(dolor(es)?|molestias?|lesi[oó]n(es)?)(\s*(,|ni|y|o)\s+(dolor(es)?|molestias?|lesi[oó]n(es)?))*/gi;
const YA_ABRE = /^(a la orden|enseguida|por supuesto|como desee|entendido|procesando|accediendo|compilando|ejecutando|proyectando|c[aá]lculos|un momento|he consultado|fuentes externas|conexi[oó]n|buenos d[ií]as|bienvenido|me temo|como siempre)/i;
const YA_CIERRA = /(a la espera de sus instrucciones|a su disposici[oó]n|permanezco atento|sistemas en espera|otro protocolo|simulaci[oó]n ha concluido|profundice)/i;

export function fuentesTexto(fs = []) {
  return fs.length ? `Fuentes:\n${fs.slice(0, 4).map((f) => `- ${String(f.title || f.url).slice(0, 80)}: ${f.url}`).join("\n")}` : "";
}

// Garantiza la voz de J.A.R.V.I.S. en las respuestas: abre con un acuse y cierra con una frase si el modelo no lo ha hecho.
// `pie` (fuentes, avisos) va antes del cierre. No añade nada si Igor habla de dolor, malestar o comida.
export function conVoz(visible, { texto = "", modo = "chat", red = false, previo = "", pie = "" } = {}) {
  const v = String(visible || "").trim();
  if (!v) return v;
  if (SENSIBLE.test(String(texto).replace(NEGADO, ""))) return [v, pie].filter(Boolean).join("\n\n");
  const elegir = (pool) => {
    const libres = pool.filter((f) => !previo.includes(f));
    const lista = libres.length ? libres : pool;
    return lista[Math.floor(Math.random() * lista.length)];
  };
  let abre = "";
  if (v.length >= 25 && !YA_ABRE.test(v) && !/Señor/.test(v.slice(0, 120))) {
    abre = elegir(red ? JARVIS.acusesRed : modo === "analisis" ? JARVIS.acusesAnalisis : JARVIS.acuses);
  }
  let cierra = "";
  if (v.length >= 120 && !/[?¿]\s*$/.test(v) && !YA_CIERRA.test(v.slice(-180))) cierra = elegir(JARVIS.cierres);
  return [abre, v, pie, cierra].filter(Boolean).join("\n\n");
}
export const pick = (arr, fecha) => arr[daysBetween("2026-01-01", fecha) % arr.length];

const SIN_PLAN = "No hay sesión planificada para esa fecha.";
const NOMBRES = {
  piz: "pizza de fajita", car: "pasta carbonara", bol: "pasta boloñesa",
  bur: "hamburguesa en pan brioche", pla: "plancha",
  mag: "Magnum de chocolate negro", gal: "galletas", cho: "chocolate negro",
};
const TOTALES = {
  Alta: "3.050 kcal · 180 P · 414 C · 75 G",
  Media: "2.805 kcal · 180 P · 351 C · 75 G",
  Baja: "2.550 kcal · 180 P · 277 C · 80 G",
};

const fechaLarga = (iso) => {
  const d = new Date(iso + "T12:00:00Z");
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};
const dayOf = (plan, fecha) => (plan.dias || []).find((d) => d.fecha === fecha);

// ───────── Texto de sesión (código, sin LLM) ─────────
export function sesionTexto(d, fecha) {
  if (!d) return `${fechaLarga(fecha)}: ${SIN_PLAN}`;
  const bl = d.bloques.map((b) => `${b.titulo}\n${b.texto}`).join("\n\n");
  return `${d.titulo} · día ${d.tipo}\n${d.subtitulo || ""}\n\n${bl}${d.nota ? `\n\nNota: ${d.nota}` : ""}`.trim();
}

// ───────── Estadísticas calculadas por código (para el modo análisis) ─────────
const avg = (a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null);
const nums = (arr) => arr.filter((v) => typeof v === "number" && Number.isFinite(v));

export function estadisticas(logs, hoy) {
  const semanas = {};
  for (const [f, r] of Object.entries(logs)) {
    const s = (semanas[mondayOf(f)] ||= { dias: 0, ok: 0, ko: 0, rpe: [], hrv: [], sue: [], peso: [], ham: [], adh: [], dolor: 0 });
    s.dias++;
    if (r.sesion_cumplida === true) s.ok++;
    else if (r.sesion_cumplida === false) s.ko++;
    s.rpe.push(r.rpe); s.hrv.push(r.hrv); s.sue.push(r.sueno_h); s.peso.push(r.peso_kg); s.ham.push(r.hambre_1_5); s.adh.push(r.adherencia_pct);
    if (Array.isArray(r.dolor) && r.dolor.some((d) => d?.intensidad_0_10 > 0)) s.dolor++;
  }
  const filas = Object.entries(semanas).sort().slice(-12).map(([semana, s]) => ({
    semana, dias_con_registro: s.dias, sesiones_cumplidas: s.ok, sesiones_no_cumplidas: s.ko,
    rpe_medio: avg(nums(s.rpe)), hrv_medio: avg(nums(s.hrv)), sueno_medio_h: avg(nums(s.sue)),
    peso_medio_kg: avg(nums(s.peso)), hambre_media: avg(nums(s.ham)), adherencia_media_pct: avg(nums(s.adh)), dias_con_dolor: s.dolor,
  }));
  const ventana = (dias, campo) =>
    avg(nums(Object.entries(logs).filter(([f]) => f >= addDays(hoy, -(dias - 1)) && f <= hoy).map(([, r]) => r[campo])));
  const pesos = weeklyWeights(logs);
  const metricas = {};
  for (const [f, r] of Object.entries(logs).sort(([a], [b]) => a.localeCompare(b))) {
    for (const [k, v] of Object.entries(r.metricas || {})) if (typeof v === "number") (metricas[k] ||= []).push([f, v]);
  }
  return {
    dias_con_registro_total: Object.keys(logs).length,
    semanas: filas,
    tendencias: {
      peso_media_ultima_semana_vs_anterior_kg: pesos.length >= 2 ? +(pesos.at(-1).media - pesos.at(-2).media).toFixed(2) : null,
      hrv_7d: ventana(7, "hrv"), hrv_28d: ventana(28, "hrv"),
      sueno_7d_h: ventana(7, "sueno_h"), sueno_28d_h: ventana(28, "sueno_h"),
      rpe_7d: ventana(7, "rpe"), rpe_28d: ventana(28, "rpe"),
    },
    metricas_de_rendimiento: metricas,
  };
}

// ───────── Contexto dinámico ─────────
// scope: "corto" (ayer a +2 días: menús), "futuro" (ayer en adelante: chat), "completo" (todo el plan: semana y análisis).
export async function buildContext(tipo, { scope = "corto", logsDias = 28 } = {}) {
  const now = nowMadrid();
  const [plan, logs] = await Promise.all([loadPlan(), getLogs()]);
  const desde = addDays(now.date, -logsDias);
  const analisis = tipo === "analisis";
  const recientes = Object.fromEntries(
    Object.entries(logs).filter(([f]) => f >= desde).sort().map(([f, r]) => {
      // Los textos originales solo se usan en el análisis; lo anotado en la app (sesion_resumen), en el análisis y en la revisión (14 días).
      const { textos, sesion_resumen, ...resto } = r;
      const conResumen = sesion_resumen && (analisis || (tipo === "revision_domingo" && f >= addDays(now.date, -14)));
      if (analisis) return [f, r];
      return [f, conResumen ? { ...resto, sesion_resumen } : resto];
    }),
  );
  const dias =
    scope === "completo" ? plan.dias
      : scope === "futuro" ? plan.dias.filter((d) => d.fecha >= addDays(now.date, -1))
        : plan.dias.filter((d) => d.fecha >= addDays(now.date, -1) && d.fecha <= addDays(now.date, 2));
  const compacto = dias.map((d) => ({
    fecha: d.fecha, titulo: d.titulo, subtitulo: d.subtitulo, tipo: d.tipo, menu: d.menu,
    bloques: d.bloques, nota: d.nota, clave: d.clave,
  }));
  const modificables = plan.dias.filter((d) => d.fecha >= now.date).map((d) => d.fecha);
  const L = [
    "=== CONTEXTO DINÁMICO ===",
    `TIPO: ${tipo}`,
    `AHORA (Europa/Madrid): ${DIAS[now.dow]} ${now.date} ${String(now.hour).padStart(2, "0")}:${String(now.minute).padStart(2, "0")}`,
    `Días hasta Torrelavega (10-abr-2027): ${daysBetween(now.date, FECHAS.torrelavega)} · hasta Málaga (17-abr-2027): ${daysBetween(now.date, FECHAS.malaga)}`,
    `PLAN VIGENTE (${scope === "completo" ? "completo" : scope === "futuro" ? "desde ayer hasta el final del plan" : "ayer, hoy y próximos 2 días"}; decisión última: ${plan.decision || "-"}):`,
    JSON.stringify(compacto),
    `FECHAS DEL PLAN QUE SE PUEDEN MODIFICAR (hoy en adelante): ${modificables.join(", ") || "ninguna"}`,
    plan.ultimo_ajuste ? `ÚLTIMO AJUSTE MANUAL DEL PLAN: ${JSON.stringify(plan.ultimo_ajuste)}` : "ÚLTIMO AJUSTE MANUAL DEL PLAN: ninguno",
    `REGISTROS DIARIOS (últimos ${logsDias} días${analisis ? ", con los textos originales de Igor en 'textos'" : ""}):`,
    JSON.stringify(recientes),
    "PESO MEDIO SEMANAL (semana que empieza el lunes):",
    JSON.stringify(weeklyWeights(logs).slice(-(analisis ? 16 : 8))),
  ];
  if (analisis) {
    const p = predecir(logs);
    L.push(
      "ESTADÍSTICAS CALCULADAS POR CÓDIGO (fiables; no las recalcules):",
      JSON.stringify(estadisticas(logs, now.date)),
      `PREDICCIÓN HYROX (calculada por código): central ${fmt(p.central)}, rango ${fmt(p.min)} a ${fmt(p.max)}; base: ${p.base}`,
    );
  }
  if (analisis || tipo === "revision_domingo") {
    const c = datosCarrera(logs, now.date);
    L.push(
      "ESTRATEGIA DE CARRERA (calculada por código; objetivo sub-1:00 en Málaga con pesos Open):",
      `Hoy por tramos ${fmt(c.actual.total)} · objetivo A ${fmt(c.objetivos.A.total)} (B ${fmt(c.objetivos.B.total)}, C ${fmt(c.objetivos.C.total)}) · previsión a abril: conservador ${fmt(c.proyecciones.conservador.total)}, esperado ${fmt(c.proyecciones.esperado.total)}, ambicioso ${fmt(c.proyecciones.ambicioso.total)}.`,
      `Objetivo A por tramo: carrera ${fmtPace(c.objetivos.A.split.runs)}/km de media; ${c.tramos.filter(([k]) => k !== "runs").map(([k, n]) => `${n} ${fmt(c.objetivos.A.split[k])}`).join("; ")}.`,
      `Mayores fugas frente a A: ${c.fugas.slice(0, 5).map((x) => `${x.n} ${fmt(x.gana)}${x.fuente === "medido" ? " (medido)" : " (estimado)"}`).join("; ")}.`,
      `HITOS DE CONTROL (la semana debe incluir los que caigan en ella): ${HITOS.filter((h) => h.f >= now.date).slice(0, 4).map((h) => `${h.f} ${h.n}`).join("; ")}.`,
    );
  }
  L.push("=== FIN DEL CONTEXTO ===");
  return L.join("\n");
}

// ───────── Chat libre y análisis ─────────
// Enrutado a modo análisis: peticiones de análisis, y también cualquier parte de sesión (resultados, ritmos, sensaciones).
const norm = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const ANALISIS_FUERTE = /(analiz|analisis|compar|tendencia|evoluci|como voy|como llevo|que tal voy|balance|sobreentren|estanc|empeor|progres)/;
const ANALISIS_DEBIL = /(estadistic|rendimiento|ultimas? (semanas|dias)|mes pasado|este mes|vengo mejorando)/;
const PARTE_SESION = /(he hecho|hice|hicimos|termine|acabe|complete|entrene|me salio|me ha salido|me ha ido|me fue|sesion|series|rondas?|compromised|simulacion|\brpe\b|\d:\d\d|\/km|pulsaciones|fc media|vatios|watts|piernas|sensaciones)/;
export function pideAnalisis(t) {
  const x = norm(t);
  if (ANALISIS_FUERTE.test(x) || ANALISIS_DEBIL.test(x)) return true;
  return x.length >= 25 && PARTE_SESION.test(x);
}

const ETIQUETAS = { titulo: "título", subtitulo: "subtítulo", tipo: "tipo de día", bloques: "sesión", nota: "nota", clave: "dato clave", menu: "menú" };

async function revisionEnCurso() {
  const lock = await getJSON("lock", {});
  return !!(lock.revision && Date.now() - lock.revision < LOCK_MS);
}

// Valida y guarda un <ajuste>. Si el JSON o los datos no valen, pide una corrección al modelo (una vez).
// Devuelve { ok:true, texto } o { ok:false, texto }. Nunca lanza por datos inválidos.
async function tramitarAjuste(out, raw, messages, opts) {
  if (await revisionEnCurso()) {
    return { ok: false, texto: "Estoy compilando la semana, Señor: no puedo tocar el plan hasta que termine (2-4 minutos). Repítamelo después." };
  }
  const hoy = nowMadrid().date;
  let cur = out;
  let curRaw = raw;
  let errores = [];
  for (let intento = 0; intento < 2; intento++) {
    let res = null;
    if (cur.ajuste) {
      res = applyAjuste(await loadPlan(), cur.ajuste, hoy);
      errores = res.err || [];
    } else {
      errores = [cur.ajusteError ? `JSON inválido: ${cur.ajusteError}` : "falta el bloque <ajuste>"];
    }
    if (!errores.length) {
      if (!res.cambios.length) return { ok: true, texto: "El plan ya estaba así, Señor: no hay nada que modificar." };
      await guardarPlanConCopia(res.plan, cur.ajuste.motivo);
      const lineas = res.cambios.map((c) => {
        const d = res.plan.dias.find((x) => x.fecha === c.fecha);
        const kcal = c.campos.includes("tipo") ? ` (día ${d.tipo}: ${TOTALES[d.tipo]})` : "";
        return `- ${fechaLarga(c.fecha)}: ${c.campos.map((k) => ETIQUETAS[k]).join(", ")}${kcal}`;
      });
      return { ok: true, texto: `Plan actualizado en la app, Señor:\n${lineas.join("\n")}\nSi no era lo que quería, /deshacer lo devuelve a como estaba.` };
    }
    if (intento === 1) break;
    messages = [
      ...messages,
      { role: "assistant", content: curRaw },
      { role: "user", content: `El bloque <ajuste> no es válido: ${errores.slice(0, 6).join("; ")}. Devuelve SOLO el bloque <ajuste> corregido, con JSON válido y sin texto adicional.` },
    ];
    curRaw = await claude({ system: SYSTEM, messages, maxTokens: opts.maxTokens, model: opts.model });
    cur = splitOutput(curRaw);
  }
  return {
    ok: false,
    texto: `No he podido aplicar el cambio (${errores.slice(0, 3).join("; ")}). El plan sigue igual, Señor. Pídamelo indicando día y cambio concretos.`,
  };
}

// modo: "chat" (respuesta del atleta) o "analisis".
export async function chat(texto, { modo = "chat", imagenes = [] } = {}) {
  await typing();
  // Mantiene el aviso "escribiendo…" mientras el modelo trabaja (Telegram lo apaga a los 5 s).
  const latido = setInterval(() => { typing(); }, 4500);
  try {
    await chatInterno(texto, modo, imagenes);
  } finally {
    clearInterval(latido);
  }
}

async function chatInterno(texto, modo, imagenes) {
  const now = nowMadrid();
  const analisis = modo === "analisis";
  const tipo = analisis ? "analisis" : "respuesta_atleta";
  const ctx = await buildContext(tipo, analisis ? { scope: "completo", logsDias: 120 } : { scope: "futuro" });
  const meta = { busquedas: 0, fuentes: [] };
  const opts = {
    maxTokens: analisis ? 3500 : 3000,
    model: analisis ? process.env.MODEL_ANALISIS || process.env.MODEL_PLAN || process.env.MODEL_CHAT : undefined,
    web: true, // puede buscar en la red cuando la pregunta lo necesita (WEB_SEARCH=off lo desactiva)
    meta,
  };
  const cuerpo = `${ctx}\n\nMENSAJE DE IGOR:\n${texto}${imagenes.length ? `\n(Adjunta ${imagenes.length} imagen${imagenes.length > 1 ? "es" : ""}: captura de su entrenamiento, reloj, ergómetro o báscula.)` : ""}`;
  const content = imagenes.length
    ? [...imagenes.map((i) => ({ type: "image", source: { type: "base64", media_type: i.media_type, data: i.data } })), { type: "text", text: cuerpo }]
    : cuerpo;
  const messages = [...(await getHistory()), { role: "user", content }];
  const textoGuardado = imagenes.length ? `${texto} [imagen adjunta]` : texto;
  const raw = await claude({ system: SYSTEM, messages, ...opts });
  const out = splitOutput(raw);
  console.log(`chat[${modo}]: respuesta=${raw.length} car., texto visible=${out.visible.length}, registro=${!!out.registro}, ajuste=${!!(out.ajuste || out.ajusteError)}`);
  if (!out.visible) console.log(`chat[${modo}]: SIN TEXTO VISIBLE. Inicio de la respuesta: ${JSON.stringify(raw.slice(0, 300))}`);
  if (out.registro) await addLog(out.registro, now.date, textoGuardado);

  let visible = out.visible;
  if (!visible) {
    // El modelo respondió solo con bloques de datos: se le pide el mensaje para Igor (nunca se envía un "Recibido" vacío).
    const raw2 = await claude({
      system: SYSTEM,
      messages: [
        ...messages,
        { role: "assistant", content: raw || "(sin texto)" },
        { role: "user", content: "Tu respuesta no traía mensaje para Igor. Escribe ahora SOLO el mensaje en texto plano que debe leer, respondiendo a lo que ha pedido o contado, sin bloques <registro>, <plan> ni <ajuste>." },
      ],
      ...opts,
    });
    visible = splitOutput(raw2).visible;
    console.log(`chat[${modo}]: reintento por falta de texto, ahora ${visible.length} car.`);
  }
  // Un acuse de recibo sin contenido no vale como respuesta a un parte de sesión: se exige el análisis (una vez).
  if (analisis && texto.length >= 20 && !out.ajuste && visible && visible.length < 100 && /(recibid|registrad|anotad|entendid)/i.test(visible)) {
    const raw3 = await claude({
      system: SYSTEM,
      messages: [
        ...messages,
        { role: "assistant", content: raw },
        { role: "user", content: "Eso es solo un acuse de recibo. Responde ahora con el análisis completo que Igor necesita, según el punto 5 de la sección 8: veredicto frente al plan de hoy, lectura con números, implicación para mañana. Solo el mensaje, sin bloques." },
      ],
      ...opts,
    });
    const v3 = splitOutput(raw3).visible;
    console.log(`chat[${modo}]: acuse sin contenido, reintento: ${v3.length} car.`);
    if (v3.length > visible.length) visible = v3;
  }
  if (!visible) visible = "No he conseguido elaborar la respuesta, Señor. Reenvíeme el mensaje o inténtelo de nuevo en un minuto.";
  // Voz de J.A.R.V.I.S. garantizada, aviso de red (una vez al día) y fuentes citadas.
  let aviso = "";
  if (meta.sinWeb) {
    const st = await getState();
    if (st.sin_web !== now.date) {
      st.sin_web = now.date;
      await saveState(st);
      aviso = "Nota: la búsqueda en la red no está activada en su cuenta de Anthropic, Señor, así que respondo sin conexión. Puede activarla en platform.claude.com/settings/capabilities (Web search).";
    }
  }
  const previo = messages.slice(0, -1).filter((h) => h.role === "assistant").slice(-2).map((h) => (typeof h.content === "string" ? h.content : "")).join("\n");
  visible = conVoz(visible, { texto, modo, red: meta.busquedas > 0, previo, pie: [aviso, fuentesTexto(meta.fuentes)].filter(Boolean).join("\n\n") });
  let sistema = "";
  if (out.ajuste || out.ajusteError) {
    const r = await tramitarAjuste(out, raw, messages, opts);
    if (r.ok) sistema = r.texto;
    else visible = r.texto;
  }
  await pushHistory(textoGuardado, sistema ? `${visible}\n[Sistema: ${sistema.replace(/\n/g, " ")}]` : visible);
  await sendMessage(visible);
  if (sistema) await sendMessage(sistema);
}

export async function deshacer() {
  if (await revisionEnCurso()) {
    await sendMessage("Estoy compilando la semana, Señor: espere a que termine para deshacer cambios.");
    return;
  }
  const prev = await restaurarPlan();
  if (!prev) {
    await sendMessage("No hay ningún cambio que deshacer, Señor.");
    return;
  }
  await sendMessage(
    `A la orden, Señor. He restaurado el plan a la versión anterior al cambio del ${String(prev.ts).slice(0, 10)}${prev.motivo ? ` (${prev.motivo})` : ""}. Si se arrepiente, /deshacer otra vez lo devuelve.`,
  );
}

// Aplica un cambio de plan ya preparado (PARCHES, arriba), sin pasar por el modelo.
// /aplicar → lista los pendientes · /aplicar semana23 → lo aplica · /aplicar semana23 forzar → lo repite.
export async function aplicarParche(arg = "") {
  const [idRaw = "", flag = ""] = String(arg).trim().split(/\s+/);
  const id = idRaw.toLowerCase();
  const estadoApp = await getState();
  const hechos = estadoApp.parches || {};
  if (!id) {
    const pend = Object.entries(PARCHES).filter(([k]) => !hechos[k]);
    await sendMessage(
      pend.length
        ? `Cambios preparados, Señor:\n${pend.map(([k, p]) => `- /aplicar ${k} · ${p.resumen}`).join("\n")}`
        : "No hay cambios preparados pendientes, Señor.",
    );
    return;
  }
  const parche = PARCHES[id];
  if (!parche) {
    await sendMessage(`No conozco el cambio «${id}», Señor. Escriba /aplicar para ver los disponibles.`);
    return;
  }
  if (hechos[id] && flag.toLowerCase() !== "forzar") {
    await sendMessage(`Ese cambio ya lo apliqué el ${String(hechos[id]).slice(0, 10)}, Señor. Si lo revirtió con /deshacer y quiere repetirlo: /aplicar ${id} forzar.`);
    return;
  }
  if (await revisionEnCurso()) {
    await sendMessage("Estoy compilando la semana, Señor: no puedo tocar el plan hasta que termine (2-4 minutos). Repítamelo después.");
    return;
  }
  const hoy = nowMadrid().date;
  const aplicables = parche.dias.filter((d) => d.fecha >= hoy);
  const omitidos = parche.dias.filter((d) => d.fecha < hoy).map((d) => fechaLarga(d.fecha));
  if (!aplicables.length) {
    await sendMessage("Todos los días de ese cambio ya han pasado, Señor: no hay nada que modificar.");
    return;
  }
  const res = applyAjuste(await loadPlan(), { motivo: parche.motivo, dias: aplicables }, hoy);
  if (res.err) {
    await sendMessage(`No he podido aplicar el cambio (${res.err.slice(0, 3).join("; ")}). El plan sigue igual, Señor.`);
    return;
  }
  if (!res.cambios.length) {
    await sendMessage("El plan ya estaba así, Señor: no hay nada que modificar.");
    return;
  }
  await guardarPlanConCopia(res.plan, parche.motivo);
  estadoApp.parches = { ...hechos, [id]: new Date().toISOString() };
  await saveState(estadoApp);
  const lineas = res.cambios.map((c) => `- ${fechaLarga(c.fecha)}: ${c.campos.map((k) => ETIQUETAS[k]).join(", ")}`);
  await sendMessage(
    `Plan actualizado en la app, Señor:\n${lineas.join("\n")}${omitidos.length ? `\nNo he tocado ${omitidos.join(", ")}: ya han pasado.` : ""}\nSi no era lo que quería, /deshacer lo devuelve a como estaba.`,
  );
}

// ───────── Revisión semanal (proceso largo, se ejecuta en segundo plano) ─────────
const LOCK_MS = 20 * 60 * 1000;

// Devuelve true si el plan nuevo se ha guardado.
export async function revisionSemanal(extra = "") {
  const lock = await getJSON("lock", {});
  if (lock.revision && Date.now() - lock.revision < LOCK_MS) {
    await sendMessage("Ya estoy compilando la semana, Señor. Le aviso en cuanto esté lista (unos 2-4 minutos).");
    return false;
  }
  await setJSON("lock", { revision: Date.now() });
  try {
    await sendMessage("A la orden, Señor. Accediendo a sus registros para compilar la semana nueva. Tardaré unos 2-4 minutos.");
    const now = nowMadrid();
    const lunes = addDays(mondayOf(now.date), 7);
    const logs = await getLogs();
    if (extra.trim()) {
      await addLog({ fecha: now.date, notas: `Feedback del domingo: ${extra.trim().slice(0, 900)}` }, now.date);
    }
    const ctx = await buildContext("revision_domingo", { scope: "completo" });
    const base =
      `${ctx}\n\nFEEDBACK DE IGOR:\n${extra.trim() || "(Sin feedback escrito: usa solo los registros y dilo en el resumen.)"}\n\n` +
      `Genera la revisión semanal y el plan nuevo. La semana empieza el lunes ${lunes} (7 días: ${lunes} a ${addDays(lunes, 6)}). ` +
      `Termina con el bloque <plan> en JSON válido. Los registros disponibles de las últimas semanas son ${Object.keys(logs).length} días.`;

    const messages = [{ role: "user", content: base }];
    let nuevo = null;
    let visible = "";
    let errores = [];
    for (let intento = 0; intento < 2 && !nuevo; intento++) {
      const raw = await claude({
        system: SYSTEM,
        messages,
        maxTokens: 16000,
        model: process.env.MODEL_PLAN || process.env.MODEL_CHAT,
      });
      const out = splitOutput(raw);
      visible = out.visible || visible;
      errores = out.plan ? validatePlan(out.plan) : [out.planError ? `JSON inválido: ${out.planError}` : "falta el bloque <plan>"];
      if (!errores.length) nuevo = out.plan;
      else {
        messages.push({ role: "assistant", content: raw });
        messages.push({
          role: "user",
          content: `El bloque <plan> no es válido: ${errores.slice(0, 6).join("; ")}. Devuelve SOLO el bloque <plan> corregido, completo, con JSON válido, sin texto adicional.`,
        });
      }
    }
    if (!nuevo) {
      if (visible) await sendMessage(visible);
      await sendMessage(`No he podido validar el plan nuevo (${errores.slice(0, 3).join("; ")}). Seguimos con el plan anterior, Señor. Escriba /semana para reintentar.`);
      return false;
    }
    const merged = mergePlan(await loadPlan(), nuevo); // plan fresco: conserva ajustes hechos durante la generación
    await guardarPlanConCopia(merged, "revisión semanal");
    await pushHistory("/semana", visible || "Semana generada.");
    if (visible) await sendMessage(visible);
    const url = process.env.SITE_URL || process.env.URL || "";
    await sendMessage(`Plan guardado: semana del ${lunes}. ${url ? `Puede abrirlo en la app: ${url}` : "Puede abrirlo en la app."} Quedo a la espera de sus instrucciones.`);
    return true;
  } finally {
    await setJSON("lock", {});
  }
}

// ───────── Menú ─────────
function menuCodigo(d, fecha) {
  if (!d) return `${fechaLarga(fecha)}: ${SIN_PLAN}`;
  const m = d.menu || {};
  return (
    `Menú de ${fechaLarga(fecha)} (día ${d.tipo})\n` +
    `Totales: ${TOTALES[d.tipo] || "-"}\n` +
    `Comida: ${NOMBRES[m.comida] || m.comida}\nCena: ${NOMBRES[m.cena] || m.cena}\nPostre: ${NOMBRES[m.postre] || m.postre}\n` +
    `Las cantidades exactas están en la app, pestaña del día.`
  );
}

export async function menuSoloCodigo(offset = 1) {
  const fecha = addDays(nowMadrid().date, offset);
  const plan = await loadPlan();
  await sendMessage(menuCodigo(dayOf(plan, fecha), fecha));
}

export async function menuMessage(offset = 1) {
  const now = nowMadrid();
  const fecha = addDays(now.date, offset);
  const plan = await loadPlan();
  const d = dayOf(plan, fecha);
  if (!d) {
    await sendMessage(menuCodigo(d, fecha));
    return;
  }
  try {
    await typing();
    const ctx = await buildContext("menu_noche");
    const raw = await claude({
      system: SYSTEM,
      messages: [{
        role: "user",
        content: `${ctx}\n\nGenera el menú de ${offset === 0 ? "hoy" : "mañana"} (${fecha}) con cantidades exactas del ANEXO, tipo de día ${d.tipo} y las claves ${JSON.stringify(d.menu)}. Si la nota del día (${JSON.stringify(d.nota || "")}) recoge un cambio de comida o cena acordado con Igor, respétalo con sus cantidades.`,
      }],
      maxTokens: 900,
    });
    const out = splitOutput(raw);
    await sendMessage(out.visible || menuCodigo(d, fecha));
  } catch (e) {
    console.error("menuMessage:", e.message);
    await sendMessage(menuCodigo(d, fecha));
  }
}

// ───────── Check-in de las 8:00 ─────────
function claveDefault(d) {
  const t = `${d.titulo} ${d.subtitulo} ${(d.bloques || []).map((b) => b.titulo).join(" ")}`.toLowerCase();
  if (/simulaci|hyrox completa|sim /.test(t)) return "tiempo total de la sim y ritmo medio de los km de carrera";
  if (/serie|umbral|vo2|fartlek/.test(t)) return "ritmo medio de las series y FC máxima";
  if (/long|largo|rodaje largo/.test(t)) return "km totales, ritmo medio y cómo fue el final";
  if (/compromised|run-to-station/.test(t)) return "tiempo total del compromised y cómo respondieron las piernas";
  if (/fuerza|strength|upper|lower|bisagra/.test(t)) return "cargas reales y RIR de las series principales";
  return "cómo has sentido las piernas y la FC en reposo";
}

export async function checkinText() {
  const now = nowMadrid();
  const plan = await loadPlan();
  const d = dayOf(plan, now.date);
  const cab = `${pick(JARVIS.aperturas, now.date)}\n${DIAS[now.dow][0].toUpperCase() + DIAS[now.dow].slice(1)} ${now.date}.`;
  const hoy = d ? `Hoy le tocaba: ${d.titulo} (${d.tipo}).` : "Hoy no tengo sesión planificada.";
  const clave = d ? d.clave || claveDefault(d) : "";
  const preguntas = [
    "1) ¿Qué tal ha ido el entrenamiento? ¿Cumplido? RPE de 1 a 10.",
    clave ? `2) Dato clave: ${clave}.` : "2) Cualquier dato relevante de la sesión.",
    "3) HRV y horas de sueño de esta noche.",
    "4) Peso en ayunas (si lo mide), hambre de 1 a 5 y adherencia a la dieta de ayer en %.",
    "5) Molestias o dolor (zona e intensidad de 0 a 10).",
  ];
  const domingo =
    now.dow === 0
      ? "\n\nHoy es domingo, Señor: cuando disponga de un rato, envíeme /semana seguido de su feedback (peso medio, fatiga, sensaciones, adherencia, eventos sociales próximos) y le preparo la semana."
      : "";
  return `${cab}\n${hoy}\n\n${preguntas.join("\n")}\n\nResponda en un solo mensaje, aunque sea telegráfico.${domingo}\n\n${pick(JARVIS.cierres, now.date)}`;
}

// ───────── Predicción Hyrox (heurística calculada en código) ─────────
export const MODELO = {
  rp: 267, // ritmo de referencia en s/km (4:27)
  fatiga: 1.05, // factor de fatiga de la carrera por defecto
  estaciones: { ski: 257, sledPush: 120, sledPull: 160, bbj: 270, remo: 245, farmers: 95, lunges: 270, wallBalls: 300 },
  roxzone: 240,
  factorSim: 0.94, // de tiempo de sim de entreno a tiempo de competición
};

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const fmt = (s) => {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};
export const fmtPace = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function predecir(logs) {
  const sims = Object.entries(logs)
    .filter(([, r]) => r.metricas && r.metricas.sim_tipo === "completa" && typeof r.metricas.sim_total_min === "number")
    .sort(([a], [b]) => a.localeCompare(b));
  const paces = Object.entries(logs)
    .filter(([, r]) => r.metricas && typeof r.metricas.sim_run_pace_s_km === "number")
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-3)
    .map(([, r]) => r.metricas.sim_run_pace_s_km);

  let fatiga = MODELO.fatiga;
  let fuenteFatiga = "valor por defecto (aún sin simulaciones con ritmo registrado)";
  if (paces.length) {
    const avg = paces.reduce((x, y) => x + y, 0) / paces.length;
    fatiga = clamp(avg / MODELO.rp + 0.02, 1.02, 1.1);
    fuenteFatiga = `${paces.length} sim(s) con ritmo medio de ${fmtPace(avg)}/km`;
  }
  const carrera = 8 * MODELO.rp * fatiga;
  const estaciones = Object.values(MODELO.estaciones).reduce((x, y) => x + y, 0);
  const modelo = carrera + estaciones + MODELO.roxzone;

  let central = modelo;
  let rango = 0.05;
  let base = "modelo teórico (sin simulación completa registrada)";
  let simInfo = null;
  if (sims.length) {
    const [f, r] = sims[sims.length - 1];
    const simS = r.metricas.sim_total_min * 60 * MODELO.factorSim;
    central = 0.5 * modelo + 0.5 * simS;
    rango = 0.03;
    base = `mezcla 50 % modelo + 50 % su última sim completa (${f}: ${fmt(r.metricas.sim_total_min * 60)} ajustada ×${MODELO.factorSim})`;
    simInfo = { fecha: f, total: r.metricas.sim_total_min * 60 };
  }
  return {
    central,
    min: central * (1 - rango),
    max: central * (1 + rango),
    carrera, estaciones, roxzone: MODELO.roxzone, fatiga, fuenteFatiga, base, simInfo, nSims: sims.length,
  };
}

export async function prediccion() {
  const logs = await getLogs();
  const p = predecir(logs);
  const now = nowMadrid();
  const lineas = [
    JARVIS.proyectar,
    ``,
    `Predicción HYROX Open (heurística calculada por código, no es una promesa)`,
    ``,
    `Tiempo central: ${fmt(p.central)}`,
    `Rango: ${fmt(p.min)} a ${fmt(p.max)}`,
    ``,
    `Desglose del modelo:`,
    `- Carrera 8 km a ${fmtPace(MODELO.rp * p.fatiga)}/km (RP ${fmtPace(MODELO.rp)} × ${p.fatiga.toFixed(2)}): ${fmt(p.carrera)}`,
    `- 8 estaciones: ${fmt(p.estaciones)}`,
    `- Roxzone: ${fmt(p.roxzone)}`,
    ``,
    `Base: ${p.base}.`,
    `Fatiga: ${p.fuenteFatiga}.`,
    ``,
    `Cada 1 % de ritmo en carrera = ${Math.round(8 * MODELO.rp * 0.01)} s. Mejorar los BBJ 30 s = 30 s directos.`,
    `Faltan ${daysBetween(now.date, FECHAS.malaga)} días para Málaga. Se recalibra con cada sim completa y con Torrelavega.`,
  ];
  lineas.push(``, pick(JARVIS.cierres, now.date));
  if (!p.nSims) lineas.push(`Para afinarla, Señor: tras su próxima simulación completa indíqueme tiempo total y ritmo medio de los km de carrera.`);
  await sendMessage(lineas.join("\n"));
}

// ───────── Estrategia de carrera (todo se calcula en código; /estrategia y la app leen de aquí) ─────────
// Un "split" es { runs: s/km medio de los 8 km, ski, sledPush, sledPull, bbj, remo, farmers, lunges, wallBalls, roxzone } en segundos.
export const TRAMOS = [
  ["runs", "Carrera 8 × 1 km"],
  ["ski", "SkiErg 1.000 m"],
  ["sledPush", "Sled push 50 m"],
  ["sledPull", "Sled pull 50 m"],
  ["bbj", "Burpee broad jumps 80 m"],
  ["remo", "Remo 1.000 m"],
  ["farmers", "Farmers 200 m"],
  ["lunges", "Lunges 100 m"],
  ["wallBalls", "Wall balls ×100"],
  ["roxzone", "Transiciones (Roxzone)"],
];
const ESTS = ["ski", "sledPush", "sledPull", "bbj", "remo", "farmers", "lunges", "wallBalls"];
export const segSeg = (s, k) => (k === "runs" ? 8 * s.runs : s[k]);
export const totalSplit = (s) => TRAMOS.reduce((a, [k]) => a + segSeg(s, k), 0);

// Repartos objetivo con pesos Open. A = sub-1:00 con margen de ~30 s; B y C son los planes si la trayectoria no llega.
export const OBJETIVOS = {
  A: { nombre: "Sub-1:00", runs: 252, ski: 235, sledPush: 110, sledPull: 135, bbj: 170, remo: 230, farmers: 85, lunges: 190, wallBalls: 225, roxzone: 170 },
  B: { nombre: "1:02-1:03", runs: 260, ski: 245, sledPush: 115, sledPull: 145, bbj: 200, remo: 235, farmers: 88, lunges: 215, wallBalls: 250, roxzone: 190 },
  C: { nombre: "~1:06", runs: 270, ski: 252, sledPush: 118, sledPull: 152, bbj: 225, remo: 240, farmers: 92, lunges: 240, wallBalls: 270, roxzone: 210 },
};

// Cómo puede estar en abril: mejora del 5K, ritmo de carrera como múltiplo del ritmo de 5K, factor de fatiga y mejora relativa por estación.
const BASE_5K = 240; // 5K en 20:01 ≈ 4:00/km
export const PROYECCION = {
  conservador: { nombre: "Conservador", m5k: 0.02, ratio: 1.09, fatiga: 1.04, est: { ski: 0.04, sledPush: 0.05, sledPull: 0.06, bbj: 0.15, remo: 0.03, farmers: 0.03, lunges: 0.1, wallBalls: 0.1 }, rox: 210 },
  esperado: { nombre: "Esperado", m5k: 0.04, ratio: 1.07, fatiga: 1.03, est: { ski: 0.06, sledPush: 0.08, sledPull: 0.12, bbj: 0.3, remo: 0.05, farmers: 0.06, lunges: 0.2, wallBalls: 0.2 }, rox: 190 },
  ambicioso: { nombre: "Ambicioso", m5k: 0.06, ratio: 1.05, fatiga: 1.02, est: { ski: 0.09, sledPush: 0.12, sledPull: 0.16, bbj: 0.38, remo: 0.07, farmers: 0.1, lunges: 0.3, wallBalls: 0.25 }, rox: 170 },
};
const mejoraRuns = (p) => 1 - (BASE_5K * (1 - p.m5k) * p.ratio * p.fatiga) / (MODELO.rp * MODELO.fatiga);

// Hitos de control: fechas en las que se mide y se decide. Van al contexto de la revisión semanal para que el plan los incluya.
export const HITOS = [
  { f: "2026-11-26", n: "Test de 2k de remo", t: "test", que: "2000 m a tope con splits regulares: tiempo, parciales por 500 m, FC media y máxima y damper (se registra en la app)" },
  { f: "2026-11-28", n: "Sim completa de línea base", que: "Tabla de parciales completa: 8 carreras, 8 estaciones y Roxzone" },
  { f: "2026-11-30", n: "Test de 2k de SkiErg", t: "test", que: "Filtro del lunes: HRV ≥ 57 ms, sueño ≥ 7 h y dorsales, tríceps y agarre ≤ 3/10; si falla, el jueves 3-dic. Mismo calentamiento, damper y desayuno que el remo" },
  { f: "2026-12-05", n: "Test de 80 m de BBJ en frío", t: "test", que: "Primer bloque de la sesión de skills, antes de cualquier fatiga; se compara con el BBJ de la sim del 28-nov" },
  { f: "2027-01-09", n: "Test de 5K en pista", t: "test", que: "Fin de la semana de descarga. Recalibra los ritmos de carrera" },
  { f: "2027-01-11", n: "Retest de 2k de SkiErg", t: "test", que: "Mismas condiciones que el test de noviembre" },
  { f: "2027-01-14", n: "Retest de 2k de remo", t: "test", que: "Mismas condiciones que el test de noviembre" },
  { f: "2027-02-13", n: "Sim completa de control", que: "Con los pesos Open: mide BBJ, wall balls y Roxzone" },
  { f: "2027-02-22", n: "Retest de 2k de SkiErg", t: "test", que: "Último bloque de tests: después no hay máximos hasta la carrera" },
  { f: "2027-02-25", n: "Retest de 2k de remo", t: "test", que: "Último bloque de tests: después no hay máximos hasta la carrera" },
  { f: "2027-03-13", n: "Sim completa, ensayo de ritmos y geles", que: "Los ritmos por kilómetro y los geles de la carrera" },
  { f: "2027-03-27", n: "Última sim completa", que: "Decide el objetivo: A, B o C" },
  { f: "2027-04-10", n: "H9 Torrelavega (ensayo general)", que: "A ~90 %, RPE 8. Sin récord: probar rutina, transiciones y geles" },
  { f: "2027-04-17", n: "HYROX Málaga", que: "Carrera" },
];

export const COMO = {
  runs: "La mayor fuga. Martes: series a R3-R4. Miércoles: compromised con estaciones reales. Sábado: segunda mitad de la sim a RP. 5K de control en enero. Cada 1 % de ritmo son unos 20 s.",
  bbj: "Su punto débil (~3,3 m por salto, unos 24 saltos). Dos exposiciones por semana: EMOM de 12′ con 15-20 m y 4×20 m a ritmo de carrera. Pecho al suelo rápido y sin pausa al levantarse. Objetivo: ≤ 7 s por salto.",
  wallBalls: "En carrera son 6 kg: entrene con 9 kg o al 130 % del PO. Objetivo: cuatro tandas de 25 con pausas de 5 s. La serie larga se entrena a ritmo, no a fallo.",
  lunges: "20 kg en carrera. Zancada larga y continua, sin parar al cambiar de pierna. 4×25 m a ritmo de carrera tras 500 m corriendo.",
  roxzone: "16 transiciones: cada 10 s ahorrados son 2:40. Entre andando rápido, sin pausa; beba en movimiento. Se entrena en el compromised con transición cronometrada de ≤ 12 s.",
  sledPull: "103 kg en carrera (entrena con 153). Manos rápidas, caderas atrás, sin sentarse. Mismo ritmo en los dos tramos de 25 m.",
  sledPush: "152 kg en carrera (entrena con 202). Cuerpo bajo, pasos cortos y continuos, sin parar a mitad de tramo. La fuga es técnica, no de fuerza.",
  ski: "A 1:57-1:58 por 500 m (su test de 2k es 1:56). Salga 2 s más lento de lo que le apetezca: cada segundo por 500 m son 2 s.",
  remo: "A 1:55 por 500 m (su test de 2k es 1:48): hay margen. Hágalo en negative split suave.",
  farmers: "24 kg por mano. Ya carga 32 kg sin soltar: sin soltar y sin correr con el peso. Objetivo 1:25.",
};

// Ritmos por kilómetro recomendados para una media dada: salida contenida, bloque central estable y último km a tope.
const PERFIL_RITMO = [0.992, 1, 1, 1.008, 1.008, 1.008, 1, 0.976];
export function ritmosCarrera(media) {
  const m = PERFIL_RITMO.reduce((a, b) => a + b, 0) / 8;
  return PERFIL_RITMO.map((f) => Math.round((media * f) / m));
}

const CLAVES_SIM = { sim_ski_s: "ski", sim_sledpush_s: "sledPush", sim_sledpull_s: "sledPull", sim_bbj_s: "bbj", sim_row_s: "remo", sim_farmers_s: "farmers", sim_lunges_s: "lunges", sim_wb_s: "wallBalls", sim_roxzone_s: "roxzone" };

// Dónde está hoy: el modelo por defecto, y los parciales medidos de la última sim (ajustados a competición) donde los haya.
export function splitActual(logs) {
  const p = predecir(logs);
  const split = { runs: MODELO.rp * p.fatiga, ...MODELO.estaciones, roxzone: MODELO.roxzone };
  const fuentes = Object.fromEntries(TRAMOS.map(([k]) => [k, "modelo"]));
  const sims = Object.entries(logs)
    .filter(([, r]) => r.metricas && (Object.keys(CLAVES_SIM).some((k) => typeof r.metricas[k] === "number") || typeof r.metricas.sim_run1_s === "number"))
    .sort(([a], [b]) => a.localeCompare(b));
  let fecha = null;
  if (sims.length) {
    const [f, r] = sims[sims.length - 1];
    fecha = f;
    const m = r.metricas;
    for (const [clave, k] of Object.entries(CLAVES_SIM)) {
      if (typeof m[clave] === "number" && m[clave] > 0) { split[k] = m[clave] * MODELO.factorSim; fuentes[k] = "medido"; }
    }
    const kms = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => m[`sim_run${i}_s`]).filter((x) => typeof x === "number" && x > 120);
    if (kms.length >= 4) { split.runs = (kms.reduce((a, b) => a + b, 0) / kms.length) * MODELO.factorSim; fuentes.runs = "medido"; }
  }
  return { split, fuentes, fecha };
}

export function proyectarDesde(actual, p) {
  const out = { runs: actual.runs * (1 - mejoraRuns(p)), roxzone: actual.roxzone * (p.rox / MODELO.roxzone) };
  for (const k of ESTS) out[k] = actual[k] * (1 - (p.est[k] || 0));
  return out;
}

export function fugas(actual, objetivo = OBJETIVOS.A) {
  return TRAMOS.map(([k, n]) => ({ k, n, actual: segSeg(actual, k), objetivo: segSeg(objetivo, k), gana: segSeg(actual, k) - segSeg(objetivo, k) }))
    .sort((a, b) => b.gana - a.gana);
}

// Trayectoria semanal hasta Málaga: mejora rápida al principio y más lenta al final (curva cóncava).
export function trayectoria(hoy, actual) {
  const total0 = totalSplit(actual);
  const dias = Math.max(1, daysBetween(hoy, FECHAS.malaga));
  const fin = Object.fromEntries(Object.entries(PROYECCION).map(([k, p]) => [k, totalSplit(proyectarDesde(actual, p))]));
  const pts = [];
  for (let d = 0; d <= dias + 6; d += 7) {
    const dd = Math.min(d, dias);
    const t = dd / dias;
    const pr = 1 - (1 - t) ** 1.25;
    pts.push({ f: addDays(hoy, dd), ...Object.fromEntries(Object.entries(fin).map(([k, v]) => [k, Math.round(total0 + (v - total0) * pr)])) });
    if (dd === dias) break;
  }
  return pts;
}

export function sigHito(hoy) {
  return HITOS.find((h) => h.f >= hoy) || null;
}

export function datosCarrera(logs, hoy) {
  const { split, fuentes, fecha } = splitActual(logs);
  const proyecciones = Object.fromEntries(Object.entries(PROYECCION).map(([k, p]) => {
    const sp = proyectarDesde(split, p);
    return [k, { nombre: p.nombre, split: sp, total: Math.round(totalSplit(sp)) }];
  }));
  const objetivos = Object.fromEntries(Object.entries(OBJETIVOS).map(([k, o]) => [k, { nombre: o.nombre, split: o, total: Math.round(totalSplit(o)), ritmos: ritmosCarrera(o.runs) }]));
  const sims = Object.entries(logs)
    .filter(([, r]) => r.metricas && r.metricas.sim_tipo === "completa" && typeof r.metricas.sim_total_min === "number")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([f, r]) => ({ f, total: Math.round(r.metricas.sim_total_min * 60), ajustada: Math.round(r.metricas.sim_total_min * 60 * MODELO.factorSim) }));
  return {
    tramos: TRAMOS,
    actual: { split, fuentes, total: Math.round(totalSplit(split)), fechaSim: fecha },
    objetivos,
    proyecciones,
    fugas: fugas(split).map((x) => ({ ...x, fuente: fuentes[x.k], como: COMO[x.k] })),
    fugasTrasEsperado: fugas(proyecciones.esperado.split).map((x) => ({ k: x.k, n: x.n, gana: Math.round(x.gana) })),
    trayectoria: trayectoria(hoy, split),
    sims,
    hitos: HITOS,
    siguiente: sigHito(hoy),
    diasMalaga: daysBetween(hoy, FECHAS.malaga),
  };
}

export function datosProgreso(logs, hoy, dias = 120) {
  const desde = addDays(hoy, -dias);
  const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const lista = Object.entries(logs).filter(([f]) => f >= desde && f <= hoy).sort(([a], [b]) => a.localeCompare(b)).map(([f, r]) => ({
    f, peso: num(r.peso_kg), hrv: num(r.hrv), sueno: num(r.sueno_h), rpe: num(r.rpe), fc: num(r.fc_reposo), hambre: num(r.hambre_1_5),
    cumplida: typeof r.sesion_cumplida === "boolean" ? r.sesion_cumplida : null,
  }));
  const por = {};
  for (const d of lista) (por[mondayOf(d.f)] ||= []).push(d);
  const media = (a, k) => { const v = a.map((x) => x[k]).filter((x) => x !== null); return v.length ? +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(2) : null; };
  const semanas = Object.entries(por).sort(([a], [b]) => a.localeCompare(b)).map(([semana, a]) => ({
    semana, n: a.length, peso: media(a, "peso"), hrv: media(a, "hrv"), sueno: media(a, "sueno"), rpe: media(a, "rpe"),
    cumplidas: a.filter((x) => x.cumplida === true).length, registradas: a.filter((x) => x.cumplida !== null).length,
  }));
  return { dias: lista, semanas, ref: { hrv: [57, 68], sueno: 7, pesoSuelo: 80.5, tasa: [0.25, 0.4] } };
}

// ───────── Registro de sesiones y editor de días (app) ─────────
const SES_DIAS = 70;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const lite = (v, n = 12) => String(v ?? "").replace(/[^0-9.,:/xX×+\- ]/g, "").trim().slice(0, n);
const numIn = (v, lo, hi) => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(String(v).replace(",", "."));
  return Number.isFinite(x) && x >= lo && x <= hi ? +x.toFixed(2) : null;
};
const intIn = (v, lo, hi) => { const x = numIn(v, lo, hi); return x === null ? null : Math.round(x); };

// Limpia lo que llega de la app: solo estos campos, con estos límites. Devuelve null si no es un objeto.
export function sanitizarSesion(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const bloques = {};
  const src = d.bloques && typeof d.bloques === "object" && !Array.isArray(d.bloques) ? d.bloques : {};
  for (const [k, b] of Object.entries(src).slice(0, 12)) {
    if (!/^\d{1,2}$/.test(k) || !b || typeof b !== "object") continue;
    const filas = (Array.isArray(b.filas) ? b.filas : []).slice(0, 40).map((r) => ({
      ej: txt(r?.ej, 40), kg: lite(r?.kg, 12), reps: lite(r?.reps, 10), t: lite(r?.t, 9), m: lite(r?.m, 6),
      fc: intIn(r?.fc, 40, 230), rpe: numIn(r?.rpe, 1, 10),
    })).filter((r) => r.ej || r.kg || r.reps || r.t || r.m || r.fc !== null || r.rpe !== null);
    bloques[k] = { ok: b.ok === true, filas, nota: txt(b.nota, 300) };
  }
  return {
    bloques,
    hecha: d.hecha === true ? true : d.hecha === false ? false : null,
    rpe: numIn(d.rpe, 1, 10),
    dur: intIn(d.dur, 1, 600),
    soleo: intIn(d.soleo, 0, 10),
    nota: txt(d.nota, 600),
    ts: Date.now(),
  };
}

// Resumen compacto de lo anotado (lo lee el bot en el análisis y en la revisión del domingo).
export function resumenSesion(s, dia) {
  const L = [];
  if (s.hecha === true) L.push("sesión cumplida");
  else if (s.hecha === false) L.push("sesión NO cumplida");
  if (s.rpe !== null) L.push(`RPE ${s.rpe}`);
  if (s.dur !== null) L.push(`${s.dur} min`);
  if (s.soleo !== null) L.push(`sóleo ${s.soleo}/10`);
  for (const k of Object.keys(s.bloques).sort((a, b) => a - b)) {
    const b = s.bloques[k];
    const t = txt(dia?.bloques?.[k]?.titulo || `Bloque ${+k + 1}`, 30);
    const filas = b.filas.map((f) => [f.ej, f.kg && `${f.kg}kg`, f.reps && `x${f.reps}`, f.t, f.m && `${f.m}m`, f.fc !== null && `FC${f.fc}`, f.rpe !== null && `RPE${f.rpe}`].filter(Boolean).join(" ")).join("; ");
    if (b.ok || filas || b.nota) L.push(`${b.ok ? "✓" : "·"} ${t}${filas ? `: ${filas}` : ""}${b.nota ? ` (${b.nota})` : ""}`);
  }
  if (s.nota) L.push(`nota: ${s.nota}`);
  return L.join(" | ").slice(0, 700);
}

const fechaOk = (f) => {
  if (!FECHA_RE.test(f || "")) return "fecha inválida";
  const hoy = nowMadrid().date;
  if (f > hoy) return "no se registra un día que aún no ha llegado";
  if (f < addDays(hoy, -45)) return "fecha demasiado antigua (máximo 45 días)";
  return null;
};

// Guarda lo anotado en un día y lo sincroniza con los registros diarios (RPE, cumplida, sóleo y resumen).
export async function guardarSesionApp(fecha, datos) {
  const e = fechaOk(fecha);
  if (e) return { ok: false, status: 400, error: e };
  const s = sanitizarSesion(datos);
  if (!s) return { ok: false, status: 400, error: "datos inválidos" };
  const todas = await getJSON("sesiones", {});
  const antes = todas[fecha];
  todas[fecha] = s;
  for (const f of Object.keys(todas).sort().slice(0, Math.max(0, Object.keys(todas).length - SES_DIAS))) delete todas[f];
  await setJSON("sesiones", todas);
  const [plan, logs] = await Promise.all([loadPlan(), getLogs()]);
  const next = { ...(logs[fecha] || {}) };
  if (s.rpe !== null) next.rpe = s.rpe; else if (antes?.rpe != null) delete next.rpe;
  if (s.hecha !== null) next.sesion_cumplida = s.hecha; else if (antes?.hecha != null) delete next.sesion_cumplida;
  if (s.soleo !== null) {
    const otros = (Array.isArray(next.dolor) ? next.dolor : []).filter((d) => !/s[oó]leo/i.test(d?.zona || ""));
    next.dolor = s.soleo > 0 ? [...otros, { zona: "sóleo", intensidad_0_10: s.soleo }] : otros;
  }
  const r = resumenSesion(s, dayOf(plan, fecha));
  if (r) next.sesion_resumen = r; else delete next.sesion_resumen;
  logs[fecha] = next;
  const keys = Object.keys(logs).sort();
  while (keys.length > 120) delete logs[keys.shift()];
  await setJSON("logs", logs);
  return { ok: true, sesion: s };
}

// Resultados de sims y tests: lista cerrada de claves con su rango.
const SIM_K = ["sim_run1_s", "sim_run2_s", "sim_run3_s", "sim_run4_s", "sim_run5_s", "sim_run6_s", "sim_run7_s", "sim_run8_s",
  "sim_ski_s", "sim_sledpush_s", "sim_sledpull_s", "sim_bbj_s", "sim_row_s", "sim_farmers_s", "sim_lunges_s", "sim_wb_s", "sim_roxzone_s"];
const TESTS = { row2k: [300, 900], ski2k: [300, 900], "5k": [600, 2400], bbj80: [120, 1500] };
function rangoMetrica(k) {
  if (/^sim_run[1-8]_s$/.test(k)) return [120, 1200];
  if (k === "sim_roxzone_s") return [20, 1500];
  if (SIM_K.includes(k)) return [30, 1500];
  const m = /^test_(row2k|ski2k|5k|bbj80)(_sp[1-8]_s|_s|_fcm|_fcmax|_damper)$/.exec(k);
  if (!m) return null;
  if (m[2] === "_s") return TESTS[m[1]];
  if (m[2] === "_fcm" || m[2] === "_fcmax") return [40, 230];
  if (m[2] === "_damper") return [1, 10];
  return [30, 1200];
}
export function sanitizarMetricas(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return { err: ["metricas debe ser un objeto"] };
  const set = {}, del = [], err = [];
  for (const [k, v] of Object.entries(m).slice(0, 60)) {
    const r = rangoMetrica(k);
    if (!r) { err.push(`${k}: clave no permitida`); continue; }
    if (v === null || v === "") { del.push(k); continue; }
    const x = numIn(v, r[0], r[1]);
    if (x === null) err.push(`${k}: fuera de rango (${r[0]}-${r[1]})`); else set[k] = x;
  }
  return err.length ? { err } : { set, del };
}
export async function guardarMetricasApp(fecha, m) {
  const e = fechaOk(fecha);
  if (e) return { ok: false, status: 400, error: e };
  const s = sanitizarMetricas(m);
  if (s.err) return { ok: false, status: 422, error: s.err.slice(0, 4).join("; ") };
  const logs = await getLogs();
  const prev = logs[fecha] || {};
  const met = { ...(prev.metricas || {}), ...s.set };
  for (const k of s.del) delete met[k];
  if (SIM_K.every((k) => typeof met[k] === "number")) {
    // Con las 17 partes, la sim queda completa y su total sale de la suma.
    met.sim_tipo = "completa";
    met.sim_total_min = +(SIM_K.reduce((a, k) => a + met[k], 0) / 60).toFixed(2);
    met.sim_auto = true;
  } else if (met.sim_auto) {
    delete met.sim_tipo; delete met.sim_total_min; delete met.sim_auto;
  }
  logs[fecha] = { ...prev, metricas: met };
  const keys = Object.keys(logs).sort();
  while (keys.length > 120) delete logs[keys.shift()];
  await setJSON("logs", logs);
  return { ok: true, resultados: Object.fromEntries(Object.entries(met).filter(([k]) => /^(sim_|test_)/.test(k))) };
}

// Edita un día completo desde la app con las mismas validaciones y la misma copia de seguridad que los cambios por chat.
export async function editarDiaApp(dia) {
  if (await revisionEnCurso()) return { ok: false, status: 409, error: "Estoy compilando la semana: espere 2-4 minutos para editar." };
  if (!dia || typeof dia !== "object" || Array.isArray(dia)) return { ok: false, status: 400, error: "datos inválidos" };
  const limpio = {
    fecha: txt(dia.fecha, 10),
    titulo: txt(dia.titulo, 80),
    subtitulo: txt(dia.subtitulo, 120),
    tipo: dia.tipo,
    bloques: (Array.isArray(dia.bloques) ? dia.bloques : []).slice(0, 12).map((b) => ({
      titulo: txt(b?.titulo, 80),
      texto: String(b?.texto ?? "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, 4000),
    })),
    nota: String(dia.nota ?? "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, 1500),
    clave: txt(dia.clave, 200),
    menu: { comida: dia.menu?.comida, cena: dia.menu?.cena, postre: dia.menu?.postre },
  };
  const res = applyAjuste(await loadPlan(), { motivo: `Editado en la app (${limpio.fecha})`, dias: [limpio] }, nowMadrid().date);
  if (res.err) return { ok: false, status: 422, error: res.err[0], errores: res.err.slice(0, 6) };
  if (!res.cambios.length) return { ok: true, sin_cambios: true, dia: res.plan.dias.find((d) => d.fecha === limpio.fecha) };
  await guardarPlanConCopia(res.plan, `Editado en la app (${limpio.fecha})`);
  return { ok: true, cambios: res.cambios, dia: res.plan.dias.find((d) => d.fecha === limpio.fecha) };
}

export async function deshacerApp() {
  if (await revisionEnCurso()) return { ok: false, status: 409, error: "Estoy compilando la semana: espere 2-4 minutos." };
  const prev = await restaurarPlan();
  if (!prev) return { ok: false, status: 404, error: "No hay ningún cambio que deshacer." };
  return { ok: true, ts: prev.ts, motivo: prev.motivo || "" };
}

// Lo que lee la app al abrirse: el plan, lo anotado en cada día y los resultados de sims y tests.
export async function planApp() {
  const [plan, sesiones, logs] = await Promise.all([loadPlan(), getJSON("sesiones", {}), getLogs()]);
  const resultados = {};
  for (const [f, r] of Object.entries(logs)) {
    const m = Object.fromEntries(Object.entries(r.metricas || {}).filter(([k]) => /^(sim_|test_)/.test(k)));
    if (Object.keys(m).length) resultados[f] = m;
  }
  return { ...plan, sesiones, resultados, hoy: nowMadrid().date };
}

export async function datosDashboard() {
  const now = nowMadrid();
  const logs = await getLogs();
  return { generado: new Date().toISOString(), hoy: now.date, carrera: datosCarrera(logs, now.date), progreso: datosProgreso(logs, now.date) };
}

export async function estrategia() {
  const now = nowMadrid();
  const logs = await getLogs();
  const c = datosCarrera(logs, now.date);
  const A = c.objetivos.A;
  const falta = c.actual.total - A.total;
  const L = [
    "Estrategia sub-1:00 en Málaga (calculada por código, no es una promesa)",
    "",
    `Hoy, por tramos: ${fmt(c.actual.total)}. Objetivo A: ${fmt(A.total)}. Faltan ${fmt(Math.max(0, falta))}.`,
    `Previsión a abril según su progresión: conservador ${fmt(c.proyecciones.conservador.total)} · esperado ${fmt(c.proyecciones.esperado.total)} · ambicioso ${fmt(c.proyecciones.ambicioso.total)}.`,
    `Planes B y C si no llega: ${fmt(c.objetivos.B.total)} y ${fmt(c.objetivos.C.total)}.`,
    "",
    "Mayores fugas frente al objetivo A:",
  ];
  c.fugas.slice(0, 4).forEach((x, i) => L.push(`${i + 1}. ${x.n}: ${fmt(x.gana)} (${fmt(x.actual)} → ${fmt(x.objetivo)})${x.fuente === "medido" ? " [medido]" : ""}`));
  L.push("", `Ritmos de carrera del plan A (km 1 a 8): ${A.ritmos.map(fmtPace).join(" · ")}.`);
  if (c.siguiente) L.push(`Siguiente control: ${c.siguiente.f.split("-").reverse().join("/")} · ${c.siguiente.n}.`);
  if (!c.sims.length && c.actual.fechaSim === null) L.push("Aún no hay parciales medidos: los tramos son estimaciones del modelo. Tras la próxima sim, envíeme la tabla de parciales (texto o captura) y la sustituyo.");
  L.push(`Faltan ${c.diasMalaga} días para Málaga. Gráficas y comparativas en la app, pestañas Carrera y Progreso.`, "", pick(JARVIS.cierres, now.date));
  await sendMessage(L.join("\n"));
}

// ───────── Estado ─────────
export async function estado() {
  const now = nowMadrid();
  const [plan, logs] = await Promise.all([loadPlan(), getLogs()]);
  const pesos = weeklyWeights(logs).slice(-4);
  const ult7 = Object.keys(logs).filter((f) => f >= addDays(now.date, -6)).length;
  const hoy = dayOf(plan, now.date);
  const L = [
    `Estado · ${DIAS[now.dow]} ${now.date}`,
    `Versión del agente: ${VERSION}`,
    `Málaga en ${daysBetween(now.date, FECHAS.malaga)} días · Torrelavega en ${daysBetween(now.date, FECHAS.torrelavega)} días`,
    `Plan: desde la semana del ${plan.semana_inicio}, actualizado ${String(plan.actualizado || "").slice(0, 10) || "-"}`,
    `Último día con plan: ${plan.dias.length ? plan.dias[plan.dias.length - 1].fecha : "-"}`,
    hoy ? `Hoy: ${hoy.titulo} (${hoy.tipo})` : "Hoy: sin sesión en el plan",
    `Registros de los últimos 7 días: ${ult7}/7`,
    pesos.length ? `Peso medio semanal: ${pesos.map((w) => `${w.semana.slice(5)}: ${w.media} kg (${w.n})`).join(" · ")}` : "Peso medio semanal: sin datos",
  ];
  await sendMessage(L.join("\n"));
}

export const AYUDA = [
  "Comandos:",
  "/hoy · sesión de hoy",
  "/manana · sesión de mañana",
  "/menu · menú de mañana (/menu hoy para el de hoy)",
  "/peso 83.4 · anota su peso de hoy",
  "/prediccion · tiempo estimado de su Hyrox",
  "/estrategia · plan sub-1:00: dónde pierde tiempo, objetivos A/B/C y siguiente control",
  "/analisis + pregunta · análisis a fondo de sus datos (sin pregunta: balance general)",
  "/semana + feedback · genero la semana siguiente",
  "/deshacer · devuelve el último cambio del plan",
  "/aplicar · cambios del plan ya preparados (sin argumento, los lista)",
  "/estado · resumen de plan y registros",
  "",
  "Cada mañana a las 8:00 le pregunto qué tal ha ido el entreno. Respóndame con texto libre (RPE, HRV, sueño, peso, hambre, molestias) y lo registro solo.",
  "Envíeme una captura del reloj, de la app o del ergómetro (con un pie de foto si quiere preguntar algo) y la analizo contra su plan. No leo audios.",
  "Pregúnteme lo que quiera de sus entrenamientos: «compara esta semana con la anterior», «cómo van mis series».",
  "Pregúnteme también cualquier otra cosa: tengo conexión a la red y, cuando hace falta, busco y le cito las fuentes.",
  "Pídame cambios del plan con claridad: «pasa el jueves a descanso activo», «cambia la cena del sábado a hamburguesa». Los guardo en la app y puede revertirlos con /deshacer.",
  "A las 20:00 recibe el menú de mañana.",
].join("\n");
