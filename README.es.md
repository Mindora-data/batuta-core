# Batuta Core

[Read in English](README.md) · [Versión web alojada](https://batuta.mindoralabs.net)

**Motor abierto de orquestación multi-IA y app web local.**
Una IA dirige y las demás ejecutan y se revisan entre ellas — corriendo en privado en tu propio ordenador con [Ollama](https://ollama.com), sin suscripciones, sin cuenta y sin depender de un único proveedor.

## ¿Por qué Batuta Core?

- **Pensado para personas que no saben de IA:** interfaz minimalista en blanco y negro, bilingüe (ES/EN), con interruptores sencillos (**Tus IA** + **Dirige**).
- **Privado por defecto:** funciona en local con Ollama en `localhost:11434`. Tus archivos y mensajes no salen de tu equipo.
- **Sin ataduras a un proveedor cerrado:** usa modelos abiertos locales gratis (`qwen3.5:9b` recomendada, `gemma4:e4b` ligera) o combina opcionalmente tus propias claves (OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, Groq, OpenRouter).
- **Revisión cruzada:** un Director reparte el trabajo entre modelos y una segunda IA revisa las entregas antes de darlas por buenas.

## Arranque rápido (3 comandos)

Necesitas Node.js 18+ y [Ollama](https://ollama.com).

```bash
# 1. Descarga un modelo abierto en tu ordenador
ollama pull qwen3.5:9b

# 2. Clona e instala Batuta Core
git clone https://github.com/Mindora-data/batuta-core.git
cd batuta-core
npm install

# 3. Arranca la interfaz web local (entra directo, sin login)
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000). Batuta detecta automáticamente tus modelos locales de Ollama.

> Consejo: instala también un modelo ligero (`ollama pull gemma4:e4b`) para que una segunda IA distinta revise el trabajo del Director.

## Modo terminal (CLI)

También puedes lanzar Director → Ejecutor → Revisión cruzada desde la terminal sobre cualquier carpeta local:

```bash
npm run cli -- "Resume estos archivos en informe.md y revísalo con otra IA" --dir .
```

Opciones: `--director <modelo>`, `--worker <modelo>`, `--reviewer <modelo>`, `--lang es|en`, `--no-review`, `--no-write`.

## Comprobaciones

```bash
npm test
npm run typecheck
npm run build
```

## Licencia

Publicado bajo licencia [Apache 2.0](LICENSE). Copyright 2026 Pablo Marín Soto / Mindora Labs.
