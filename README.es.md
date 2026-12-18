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

## Comprobaciones

```bash
npm test
npm run typecheck
npm run build
```

## Licencia

Publicado bajo licencia [Apache 2.0](LICENSE). Copyright 2026 Pablo Marín Soto / Mindora Labs.
