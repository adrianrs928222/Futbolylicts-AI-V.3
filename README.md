# Pronósticos activos — V6.2.0

Interfaz en español de España, adaptable a móvil. Tres modalidades: general, ambos marcan y especializada. Cada pronóstico incluye mercado, condición de acierto, cuota, estimación de probabilidad y muestra histórica. No hay promesas de ganancias ni apuestas automáticas.

## Instalación / actualización en el mismo repositorio

Descomprimir el ZIP conservando los directorios. Sustituir el contenido del repositorio (no la carpeta `.git`), en una rama de pruebas. No subir `.env.local` ni datos privados. En Render, conservar el servicio actual y las variables de entorno. Requisitos: Node 20 o superior. Build: `npm install && npm run build`. Start: `npm start`. Pruebas: `npm test` y `npm run typecheck`. Para desarrollo local, el programador automático solo se inicia en producción (`npm run build && npm start`).

### Variables de entorno

- `API_FOOTBALL_KEY`: clave existente (obligatoria, nunca pública).
- `API_DAILY_BUDGET`: máximo de solicitudes externas iniciadas por día de Madrid. 300 por defecto; ajustar al límite real contratado (otros consumidores de la misma clave no están incluidos).
- `API_REQUEST_BUDGET`: máximo por escaneo, 300 por defecto.
- `MAX_FIXTURES=1000`, `MAX_ODDS_PAGES=100`, `MAX_ADVANCED_FIXTURES=20`: límites de cobertura por escaneo. No garantizan cobertura integral. El modelo omite encuentros sin datos o precios compatibles.
- `REFRESH_MINUTES=60`: intervalo mínimo entre escaneos (mínimo 30).
- `DATA_DIR`: directorio de datos escribible. Para persistencia entre despliegues/reinicios en Render, montar un disco persistente y señalar una ruta dentro de él, p. ej. `/var/data/pronosticos`. Sin disco se reutilizan archivos durante la vida del contenedor, pero pueden perderse al reiniciar o desplegar. La persistencia depende del plan y configuración.
- `DISABLE_AUTO_REFRESH=1`: desactivar trabajo automático.

## Funcionamiento

Un único proceso Node de producción y una única instancia de Render: el programador inicia el análisis de hoy al arrancar, si no hay uno reciente, y comprueba cada minuto si toca actualizarlo. La página consulta solo `/api/analyze`, que lee el archivo guardado y recalcula las combinaciones con candidatos vigentes sin consultar al proveedor. No hay botón que dispare un escaneo. Varias visitas no multiplican las solicitudes de datos. Se excluyen partidos desde su inicio programado (no desde el final), y se reutilizan candidatos de partidos que aún no empiezan. Las cuotas de más de seis horas no se muestran. Las nuevas cuotas y partidos se buscan en el siguiente escaneo programado si queda presupuesto. Si un encuentro se retrasa, puede quedar excluido hasta nuevo análisis. No hay pronósticos en directo ni confirmación de contratación con una casa. Si Render suspende el proceso, el programador no se ejecuta; requiere un servicio activo. No desplegar en múltiples instancias sin un bloqueo y presupuesto centralizados.

Caché de respuestas en disco: partidos 15 minutos, cuotas 30 minutos, historial 12 horas, estadísticas históricas 30 días. Los datos se escriben de forma atómica; el contador diario se guarda antes de cada solicitud. Una solicitud fallida también consume presupuesto local. El coste real dependerá del proveedor y del plan. El archivo de resultados de cada escaneo se conserva para futuras evaluaciones; hay que establecer una política de retención según el espacio del disco. V6 registra una predicción por partido y mercado antes del inicio, incluso si no supera el filtro de selección. La primera predicción queda congelada. El proceso de evaluación recupera resultados finalizados y calcula el acierto del evento; no calcula liquidaciones monetarias ni confirma reglas de una casa. Los datos incompletos no se cuentan como fallos; partidos aplazados, cancelados o con prórroga se excluyen de la evaluación por prudencia.

## Modelo y límites

Poisson con ponderación reciente moderada y contraste con frecuencias históricas observadas. Se requieren al menos ocho observaciones relevantes por lado. Se usan resultados anteriores al encuentro, local/visitante, misma liga y temporada. Para tiros/córners se requieren estadísticas reales. No se sustituyen datos nulos por cero. El mapeo de mercados depende del catálogo de API-Football. No se inventan cuotas ni se aceptan mercados ambiguos.

Rango preferente de cuota conjunta 7–10, máximo 20, 2–5 partidos distintos y una única casa por combinación. Umbrales experimentales V6.2.0: probabilidad individual mínima 58%, estimación prudente mínima 48%, valor esperado conservador mínimo 2%, estimación conjunta prudente mínima 10%. La búsqueda es aproximada, no garantiza el óptimo global. No se rellena una combinación si no hay candidatos válidos. La probabilidad conjunta presupone independencia entre partidos. No es evidencia de rentabilidad. Las tres modalidades pueden compartir selecciones entre sí. Las cuotas son observadas, no confirmadas como combinable por la casa.

## Aprendizaje y evaluación de la V6

El motor compara las probabilidades originales con resultados de partidos finalizados. Por mercado exacto, entrena un ajuste regularizado de log-odds sobre observaciones anteriores y lo evalúa sobre un tramo posterior, con separación temporal mínima. Solo lo aplica si reduce tanto Brier como log loss al menos un 1% en ese tramo, con al menos 100 partidos de entrenamiento, 50 de evaluación, 10 fechas de entrenamiento y 5 fechas de evaluación. En caso contrario conserva el modelo original. No usa los resultados futuros al registrar una predicción. Se requiere acumular datos reales: no hay un historial precargado y no se puede afirmar eficacia del modelo a partir de las pruebas sintéticas. La validación periódica reutiliza el historial, por lo que no equivale a una prueba prospectiva independiente definitiva. La evaluación pública muestra observaciones de todos los mercados registrados, no solo selecciones publicadas; varias observaciones de un mismo partido no son independientes. No es una tasa de aciertos de combinadas.

`EVALUATION_REQUEST_BUDGET=15` limita la evaluación por escaneo (máximo 30). `EVALUATION_DAILY_BUDGET=30` limita sus consultas externas diarias, como máximo al 20% del presupuesto global. Ambos procesos comparten el contador diario. El presupuesto, los datos de las mitades, la cobertura de cuotas y el número de partidos evaluables dependen del plan real. Se conservan archivos por jornada para el aprendizaje; revisar espacio y establecer retención y copia de seguridad. Una única instancia Node con almacenamiento persistente es requisito. No se incluye una base de datos Supabase ni entrenamiento histórico masivo independiente.

## Validación

Pruebas sintéticas: interpretación de mercados, separación de mitades, datos faltantes, separación por partido/casa, exclusión de partidos iniciados y cuotas antiguas, caché y presupuesto diario. Núcleo comprobado mediante TypeScript estricto. Falta compilación completa de Next.js y prueba con clave real; ejecutar el build en una rama antes de actualizar `main`. Se han superado 11 pruebas sintéticas, incluidas comprobaciones de evaluación, deduplicación, separación cronológica, rechazo de correcciones peores y conservación de la primera predicción. La validación real sigue pendiente. La configuración de GitHub Actions incluida ejecuta pruebas, TypeScript y compilación en cada push o pull request. Para afirmar efectividad se necesita una evaluación prospectiva independiente y una comparación con las probabilidades de mercado sin margen. No garantiza aciertos ni ganancias.

## 6.0.1 — Diagnóstico de ambos anotan
La tarjeta vacía muestra un desglose de partidos con mercado reconocido, cuotas recientes, cuota mínima, predicción disponible, filtro de valor y candidatos activos en una misma casa. Se calcula usando el análisis guardado, sin consultas adicionales al proveedor. Los datos del último análisis y los candidatos activos se distinguen. Los umbrales de selección no cambian. El desglose aparece después de una nueva actualización del servidor; los archivos anteriores siguen siendo compatibles.

## V6.0.2 — disponibilidad sin forzar resultados

- BTTS Sí admite el mismo mínimo técnico de cuota 1,20 que los otros mercados (antes 1,66).
- Cuota conjunta 7–20 sigue siendo objetivo preferente, pero si no existe, se muestra una combinación inferior a 7 que conserve todos los filtros de valor.
- Sin combinación válida, se muestran hasta tres estimaciones individuales por modalidad, indicando si superan el filtro de valor. No se combinan ni se presentan como rentabilidad demostrada.
- Se conserva el requisito de historial, las cuotas recientes, la misma casa y los partidos distintos. Sin datos fiables, no se fabrican resultados.
- Los candidatos modelados se guardan aunque no superen el filtro de valor; la combinación continúa exigiéndolo. No se añaden consultas externas por visitante. El primer análisis tras desplegar la nueva versión es necesario para recuperar candidatos antes excluidos.


## V6.1.0 — Contexto previo al partido

- Recopila forma reciente de equipos (cinco encuentros), estadísticas individuales, tiros a puerta, bajas/dudas, alineaciones próximas al inicio, clasificación y muestra de partidos del árbitro en la misma competición cuando se dispone de esos datos. Los penaltis registrados provienen de eventos; no constituyen una medición completa de todas las decisiones arbitrales. Los nombres de árbitros se comparan por texto, no por identificador estable. Las bajas sin información se muestran como desconocidas, no como ausencia de bajas.
- Consulta detalles históricos por lotes de hasta 20 identificadores y guarda los resultados por partido durante 30 días. Usa un máximo de 24 consultas de contexto por análisis (o el 20% del presupuesto restante si es menor), dentro del límite diario existente, y hasta 12 partidos por defecto, priorizando los próximos a empezar de los ya analizados. La cobertura puede ser parcial; no analiza todos los jugadores de todas las ligas.
- La página muestra «Claves del partido» sin llamar al proveedor. La capa de contexto no modifica probabilidades hasta que un ajuste por mercado supera tanto el modelo original como una calibración de referencia en un bloque cronológico de evaluación (mínimo 300 pronósticos contextuales, 200 entrenamiento, 80 evaluación, regularización). El primer contexto previo al inicio se conserva. No constituye una validación independiente de rentabilidad.
- Rango de cuota preferente 7–10, máximo experimental 20; sigue permitiendo combinadas inferiores o estimaciones individuales cuando no hay una válida en el rango.
- Configuración opcional: CONTEXT_REQUEST_BUDGET=24, MAX_CONTEXT_FIXTURES=12. Aumentarlas consume parte del presupuesto de consultas que se destina a otros mercados. Requiere almacenamiento permanente para acumular historial.
- Sin confirmación de cobertura de la API real ni compilación integral de Next.js en este entorno.

## V6.2.0 — Margen de seguridad y prioridad de ligas

- Compara líneas anidadas del mismo mercado, lado y periodo en la misma casa. Si la línea menos exigente aporta al menos seis puntos de probabilidad prudente adicional y conserva al menos el 80% de la cuota, y supera todos los filtros, se evita la línea más exigente. No equivale a garantía.
- La frecuencia histórica se calcula con muestras de local y visitante, incluyendo lo concedido por el rival; se penaliza si el modelo es más optimista que la frecuencia observada o si la línea queda fuera de la media. La referencia de precios, cuando existe, elimina el margen de cuotas complementarias o del 1X2 completo; no equivale a la probabilidad real. No se fabrican referencias si faltan cuotas.
- Prioridad de las grandes ligas europeas, Primera y Segunda españolas, Eredivisie y Eerste Divisie, y otras competiciones indicadas en `src/lib/leagues.ts`. Se intercalan hasta tres encuentros prioritarios por uno de otras ligas mientras haya candidatos en ambos grupos, para aprovechar el presupuesto sin cerrar la búsqueda al resto. Dentro de cada rango, las combinaciones con ligas prioritarias solo ganan preferencia si están a menos del 5% relativo de la mejor estimación prudente encontrada. Búsqueda aproximada.
- Se mantiene la cuota 7–10 como objetivo preferente, con alternativas inferiores cuando no hay combinación válida y opciones superiores solo cuando no empeoran demasiado la estimación prudente. Los candidatos individuales informativos pueden aparecer aunque no superen los filtros.
- Los cambios reutilizan las cuotas y las estadísticas ya consultadas, sin nuevas solicitudes externas por este ajuste. Las instantáneas de V6.1 se reemplazan en el siguiente análisis automático; el historial de evaluación se conserva. Si se agotó el presupuesto, puede ser necesario esperar a su renovación.
- Umbrales y penalizaciones son heurísticos experimentales. No se ha demostrado una mejora de acierto con datos fuera de muestra; las estimaciones conjuntas suponen independencia. El sistema puede dejar un apartado sin combinación cuando no hay datos suficientes.
