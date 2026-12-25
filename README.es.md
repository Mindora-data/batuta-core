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
