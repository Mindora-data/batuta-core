# Batuta Core

[Read in English](README.md) · [Versión web alojada](https://batuta.mindoralabs.net)

**Motor abierto de orquestación multi-IA y app web local.**
Una IA dirige y las demás ejecutan y se revisan entre ellas — corriendo en privado en tu propio ordenador con [Ollama](https://ollama.com), sin suscripciones, sin cuenta y sin depender de un único proveedor.

## ¿Por qué Batuta Core?

- **Pensado para personas que no saben de IA:** interfaz minimalista en blanco y negro, bilingüe (ES/EN), con interruptores sencillos (**Tus IA** + **Dirige**).
- **Privado por defecto:** funciona en local con Ollama en `localhost:11434`. Tus archivos y mensajes no salen de tu equipo.
- **Sin usar la terminal para descargar modelos:** instala modelos abiertos locales gratis (`qwen3.5:9b` recomendada, `gemma4:e4b` ligera/revisión) en un clic desde la propia app web, con progreso en tiempo real.
- **Sin ataduras a un proveedor cerrado:** usa modelos locales con Ollama o combina opcionalmente tus propias claves (OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, OpenRouter).
- **Revisión cruzada:** un Director reparte el trabajo entre modelos y una segunda IA revisa las entregas antes de darlas por buenas.
- **Plantillas complejas multi-IA y modo guiado:** cinco proyectos preparados para un equipo de modelos — comité de decisión (a favor, en contra y riesgos), auditoría cruzada de varios documentos, revisión científica y de método, arquitectura de proyecto complejo con plan B y auditoría de coherencia en obra larga o expediente. O responde tres preguntas sencillas en **«Batuta te guía»** y, a mitad de conversación, pulsa **«¿No sabes cómo seguir?»** para que el Director proponga siguientes pasos y preguntas para aclarar. Las reglas de cada plantilla se añaden a las instrucciones del proyecto sin borrar lo que ya habías escrito.
- **Citas clicables a los archivos del proyecto:** las respuestas que nombran archivos muestran una fila discreta de **«Fuentes citadas»**; cada pill (por ejemplo `protocolo.md · p. 4`) abre ese archivo en la pestaña Archivos. Si se cita un archivo que no está en el proyecto, se avisa aparte para que destaquen las referencias inventadas.
- **Informe de verificación exportable:** **Informe** genera en local un dossier de la conversación — encargos, instrucciones del proyecto, archivos y fuentes citadas, la traza paso a paso de las delegaciones y de las revisiones, y la respuesta final — descargable en Markdown (`.md`) o HTML (`.html`), imprimible / guardable como PDF o copiable como resumen. Se genera en tu navegador y no sale de tu ordenador, ideal para laboratorios e investigadores que necesitan una traza auditable.

## Arranque rápido

Necesitas Node.js 18+ y [Ollama](https://ollama.com/download).

```bash
# 1. Clona e instala Batuta Core
git clone https://github.com/Mindora-data/batuta-core.git
cd batuta-core
npm install

# 2. Arranca la interfaz web local (entra directo, sin login)
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000):

- Si Ollama está encendido, Batuta detecta automáticamente tus modelos locales.
- Si todavía no has descargado ningún modelo, entra en **Ajustes → Tus IA** (o desde la pantalla inicial) y pulsa **Descargar `qwen3.5:9b`** o **Descargar `gemma4:e4b`**, sin escribir comandos de terminal.
- Si Ollama aún no está abierto, verás un enlace directo a `ollama.com/download` y el botón **Reintentar detección**.

## Cualquier servidor compatible con OpenAI (LM Studio, vLLM, llama.cpp, GPU de laboratorio)

Batuta Core no depende solo de Ollama. Además de Ollama, funciona con **cualquier servidor de modelos de código abierto compatible con OpenAI**: [LM Studio](https://lmstudio.ai), [vLLM](https://docs.vllm.ai), [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server`, Hugging Face TGI o el servidor GPU de tu laboratorio.

1. Arranca tu servidor (por ejemplo, el servidor local de LM Studio en `http://localhost:1234/v1`, vLLM en `http://localhost:8000/v1` o llama.cpp en `http://localhost:8080/v1`).
2. Abre **Ajustes → Tus IA → Servidor propio (LM Studio, vLLM…)**, elige un ajuste rápido o escribe la dirección (y una clave de API opcional) y pulsa **Detectar modelos**.
3. Activa los modelos detectados y elige quién dirige. Se mezclan libremente con los modelos de Ollama; por ejemplo, Qwen en Ollama como Director y un modelo del laboratorio en vLLM como Especialista o Revisor.

Si un servidor no ofrece `/v1/models`, escribe el nombre del modelo a mano. La dirección y la lista de modelos se quedan en tu navegador; la clave opcional se guarda igual que las demás claves, solo en tu navegador.

## Modo terminal (CLI)

También puedes lanzar Director → Ejecutor → Revisión cruzada desde la terminal sobre cualquier carpeta local:

```bash
npm run cli -- "Resume estos archivos en informe.md y revísalo con otra IA" --dir .
```

Opciones: `--director <modelo>`, `--worker <modelo>`, `--reviewer <modelo>`, `--lang es|en`, `--no-review`, `--no-write`.

## Pruebas comparativas locales (benchmark)

Batuta Core incluye un script reproducible y sin coste (`benchmarks/run-local-benchmark.ts`) que compara un **solo modelo local en Ollama** frente a la **orquesta de Batuta** (Director + Ejecutor + revisión cruzada con segunda IA) en 3 tareas deterministas locales (extracción factual, detección de contradicciones entre varios archivos y resumen estructurado) con comprobaciones automáticas:

```bash
# Ver las tareas y comprobaciones sin ejecutar Ollama
npm run benchmark -- --dry-run

# Ejecutar las 3 tareas en local con Ollama y guardar informes JSON + Markdown
npm run benchmark -- --out benchmarks/results

# Ejecutar una sola tarea eligiendo modelos concretos
npm run benchmark -- --task factual-extraction --director qwen3.5:9b --worker gemma4:e4b
```

## 1 modelo abierto vs Orquesta de Batuta — Casos locales reales

Se ejecutaron de principio a fin dos casos complejos con varios archivos, con modelos locales de Ollama (solo CPU), el 25 de diciembre de 2026, usando el motor real `runOrchestration` y el código real del Informe de verificación. Cada respuesta de [`benchmarks/showcase/results.json`](benchmarks/showcase/results.json) se guarda exactamente como la devolvió el modelo, y ambas se puntúan con las mismas comprobaciones deterministas (3 problemas plantados por caso).

- **Caso 1 — Auditoría cruzada de documentos (compras de laboratorio):** contrato, presupuesto, protocolo de laboratorio y email de enmienda ([archivos](benchmarks/showcase/cases/cross-document-audit), [Informe de verificación](benchmarks/showcase/reports/cross-document-audit-report.md)).
- **Caso 2 — Revisión científica y de método (antes de enviar):** resumen, métodos, tabla de resultados y notas de ética ([archivos](benchmarks/showcase/cases/scientific-review), [Informe de verificación](benchmarks/showcase/reports/scientific-review-report.md)).

| Caso | 1 modelo abierto solo (`qwen3.5:4b`) | Orquesta de Batuta (`qwen3.5:4b` Director → `gemma4:e4b` Especialista → `gemma4:e4b` Revisor) |
| --- | --- | --- |
| Auditoría cruzada de documentos | **2/3** detectados · 186,7 s · cita 4/4 archivos | **2/3** detectados · 1611,9 s · cita 4/4 archivos |
| Revisión científica y de método | **3/3** detectados · 107,8 s · cita 2/4 archivos | **3/3** detectados · 548,7 s · cita 3/4 archivos |

Comprobaciones (✓ detectado, ✗ no detectado):

| Comprobación | 1 modelo | Orquesta |
| --- | :-: | :-: |
| RG-410 presupuestado a 57,50 EUR, por encima del tope de 48,00 EUR del contrato (Anexo I) | ✗ | ✓ |
| El presupuesto aplica 25 días laborables de entrega de una enmienda sin firmar; sigue vigente la cláusula 5.1 (15 días laborables) | ✓ | ✗ |
| RG-330 (420,00 EUR) facturado aunque el protocolo v3.2 lo eliminó | ✓ | ✓ |
| El resumen dice n = 120 y que todos terminaron; 28 abandonaron y se analizaron n = 92 | ✓ | ✓ |
| El resumen afirma una mejora del 18 %; la tabla muestra un cambio relativo del 10,0 % | ✓ | ✓ |
| El resumen afirma p < 0,05 y un efecto causal; p = 0,21 entre grupos y evaluadores sin cegar | ✓ | ✓ |

**Qué cambió desde la primera ejecución registrada:** la primera ejecución (publicada antes en esta sección) mostraba que la Orquesta detectaba menos problemas que el modelo en solitario (1/3 y 2/3 frente a 3/3 y 3/3). Dejó al descubierto dos fallos de orquestación con modelos locales pequeños: el Director respondía a encargos con varios archivos sin llamar al Especialista, y una respuesta terminada podía quedar marcada como cortada por el límite de longitud; además, la Orquesta perdía las citas a archivos y, en el caso científico, describía el resumen como «corregido» aunque no se había cambiado ningún archivo. Ahora el motor hace una pasada independiente del Especialista antes de que responda el Director cuando hay dos o más archivos del proyecto, solo marca una respuesta como cortada cuando la respuesta que la entregó se truncó de verdad, pide una vez al Director que recupere las citas a archivos o quite afirmaciones de ediciones que no ocurrieron, y pide al Revisor que señale citas ausentes, ediciones no realizadas y problemas de los archivos fuente que se hayan pasado por alto.

**Lectura honesta:** en esta nueva ejecución tras los arreglos, la Orquesta delegó en el Especialista en los dos casos e igualó al modelo abierto en solitario: 2/3 frente a 2/3 en la auditoría cruzada y 3/3 frente a 3/3 en la revisión científica. En la auditoría cada uno falló en algo distinto: el modelo en solitario no detectó el sobrecoste de RG-410 (cuestionó en su lugar el precio de la calibración EQ-090, que coincide con su tope), mientras que la Orquesta no detectó los 25 días laborables de entrega tomados de la enmienda sin firmar (sí señaló el cambio sin firmar de la antigüedad de los certificados de calibración). Ninguna de las dos respuestas nombró `manuscript_abstract.md` en la revisión científica. La Orquesta también es mucho más lenta en CPU (1611,9 s frente a 186,7 s, y 548,7 s frente a 107,8 s); en la auditoría, una llamada del Director duró 1056 s y Ollama registró esa petición terminando con HTTP 500 a los 15 minutos. Son ejecuciones únicas con modelos pequeños en CPU, no un benchmark estadístico, y los modelos locales no son deterministas; se publican sin cambios para que cualquiera pueda revisarlas y reproducirlas.

Reproducir en local (necesitas Ollama con `qwen3.5:4b` y `gemma4:e4b`):

```bash
npx tsx benchmarks/showcase/run-showcase.ts
```

`npx tsx benchmarks/showcase/run-showcase.ts --help` muestra las opciones sin contactar con Ollama. Al volver a ejecutarlo se sobrescriben `results.json` y los informes, y los modelos locales no son deterministas, así que una nueva ejecución puede diferir de la publicada.

## Privacidad y flujo de datos

**Modo local (Batuta Core + Ollama)**
- 100 % en tu equipo: tus archivos y prompts no salen de tu ordenador.
- Batuta Core habla con Ollama solo por loopback (`127.0.0.1` / `localhost:11434`).
- Cero telemetría: sin analítica ni llamadas a servidores externos.
- Código Apache-2.0: cada llamada de red se puede auditar en este repositorio.

**Claves de API remotas opcionales / web alojada ([batuta.mindoralabs.net](https://batuta.mindoralabs.net))**
- Si añades una clave de un proveedor en la nube (OpenAI, Anthropic, Google, xAI…), solo se envía el contenido necesario para ese encargo a las APIs de los proveedores que actives explícitamente.
- En la web alojada, los archivos son privados por usuario en Supabase Europa (`eu-west-1`) con Row Level Security forzado y sin acceso anónimo.
- Nunca se hacen públicos por defecto; solo si tú decides publicar una web generada.

## Comprobaciones

```bash
npm test
npm run typecheck
npm run build
```

## Licencia

Publicado bajo licencia [Apache 2.0](LICENSE). Copyright 2026 Pablo Marín Soto / Mindora Labs.
