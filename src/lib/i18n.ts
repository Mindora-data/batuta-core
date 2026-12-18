export type Locale = "es" | "en";

export const LANG_STORAGE_KEY = "batuta:core:lang";
export const LANG_COOKIE = "batuta-lang";

const ES = {
  brand: "Batuta",
  metaDescription: "Orquestación multi-IA en tu ordenador: una IA dirige y las demás trabajan y se revisan entre ellas. Código abierto, gratis y privado.",
  language: "Idioma",
  tabChat: "Chat",
  tabFiles: "Archivos",
  tabSettings: "Ajustes",
  localBadge: "100 % local · tus datos no salen de tu ordenador",
  pillNoAi: "Sin IA conectada",
  pillLocalReady: "IA local: {count}",
  pillReady: "Tus IA: {count}",
  chatPlaceholder: "Escribe tu encargo… Por ejemplo: «Analiza estos archivos, haz un plan y revísalo con otra IA».",
  send: "Enviar",
  stop: "Parar",
  newChat: "Limpiar chat",
  working: "Trabajando…",
  emptyChatTitle: "Proyectos complejos, en tu ordenador.",
  emptyChatSub: "Una IA dirige y las demás ejecutan y se revisan entre ellas. Con Ollama tus datos no salen de tu equipo.",
  setupNeededTitle: "Conecta tu primera IA",
  setupNeededBody: "Arranca Ollama en tu ordenador (gratis y privado) o añade tu propia clave en Ajustes.",
  goSettings: "Ir a Ajustes",
  instructionsTitle: "Instrucciones del proyecto",
  instructionsPlaceholder: "Reglas o contexto que todas las IA deben recordar…",
  filesEmpty: "Todavía no hay archivos en este proyecto.",
  addFile: "Nuevo archivo",
  uploadFiles: "Subir archivos",
  downloadZip: "Descargar .zip",
  preview: "Vista previa",
  closePreview: "Cerrar vista previa",
  deleteFile: "Borrar",
  saveFile: "Guardar",
  myAisTitle: "Tus IA",
  myAisSub: "Activa los modelos que quieres en tu equipo. Las IA locales corren en tu ordenador con Ollama, gratis y sin salir de tu equipo.",
  localSectionTitle: "IA gratis en tu ordenador (Ollama)",
  localRunning: "Ollama detectado en localhost:11434",
  localNotRunning: "Ollama no está arrancado en localhost:11434.",
  localInstallHint: "Instala Ollama en ollama.com y ejecuta: ollama pull qwen3.5:9b",
  localNoModels: "Ollama está encendido, pero no hay modelos instalados. Ejecuta: ollama pull qwen3.5:9b",
  refreshLocal: "Comprobar Ollama",
  recommended: "Recomendada",
  lightOption: "Ligera",
  directorTitle: "Dirige",
  directorSub: "Elige qué IA coordina el trabajo. Las demás IA activas trabajan y se revisan entre ellas.",
  reviewToggle: "Revisar cada entrega con una segunda IA",
  reviewHint: "Otra IA comprueba el resultado antes de dártelo por bueno.",
  ownKeysTitle: "Tus propias claves (opcional)",
  ownKeysSub: "Si quieres combinar tus modelos locales con OpenAI, Anthropic, Google u otros, pega tu clave aquí. Solo se guarda en tu navegador.",
  saveKey: "Guardar",
  clearKey: "Quitar",
  keySaved: "Guardada",
  serverKey: "Configurada en .env",
  confirmSpendTitle: "Antes de gastar",
  confirmSpendBody: "Esta tarea costará unos {amount}. ¿La envío?",
  confirmSpendSkip: "No volver a preguntar en este dispositivo",
  timelineEmpty: "Aún no ha trabajado nadie en esta tarea.",
  orchestraShowWho: "Ver quién hace qué",
  orchestraReviewRound: "Revisión {round} de {max}",
  orchestraStoppedNoChange: "Parado: sin cambios relevantes",
  orchestraStoppedLimit: "Parado: límite de pasos o de gasto",
  errKeyInvalid: "La clave de {name} no funciona. Revisa que esté copiada entera y sin espacios, o cámbiala en Ajustes.",
  errNoQuota: "{name} dice que no tienes saldo o que has llegado a tu límite. Añade saldo en su página o prueba con otra IA.",
  errRateLimit: "{name} está recibiendo demasiadas peticiones. Espera un minuto y vuelve a enviar.",
  errModelMissing: "{name} no encuentra el modelo elegido. Cámbialo en Ajustes.",
  errBusy: "{name} está saturada ahora mismo. Prueba de nuevo en un minuto.",
  orchestraStep: "paso {current} de {total}",
  reviewUnchecked: "Sin segunda revisión",
  ollamaDownloadLink: "Descargar Ollama",
  checkAgain: "Reintentar detección",
  installLocalTitle: "Instalar IA gratis en tu ordenador",
  installLocalSub: "Descarga un modelo abierto en un clic, sin usar la terminal.",
  downloadModel: "Descargar {model}",
  downloadingModel: "Descargando {model}…",
  modelInstalled: "Instalada",
  cancelDownload: "Cancelar",
  customModelPlaceholder: "Otro modelo (ej. llama3.2:3b)",
  downloadCustom: "Descargar",
  pullDone: "{model} lista para usar.",
  pullFailed: "No se pudo descargar {model}: {error}",
  localNotRunningGuide: "Instala y abre Ollama para usar IA gratis y en privado en tu ordenador.",
  localNoModelsOneClick: "Ollama está encendido. Descarga una IA gratis en un clic.",
  openSourceFooter: "Batuta Core · Código abierto (Apache-2.0)",
} as const;

export type MessageKey = keyof typeof ES;

const EN: Record<MessageKey, string> = {
  brand: "Batuta",
  metaDescription: "Multi-AI orchestration on your computer: one AI leads while the others work and check each other. Open source, free and private.",
  language: "Language",
  tabChat: "Chat",
  tabFiles: "Files",
  tabSettings: "Settings",
  localBadge: "100% local · your data stays on your machine",
  pillNoAi: "No AI connected",
  pillLocalReady: "Local AI: {count}",
  pillReady: "Your AIs: {count}",
  chatPlaceholder: "Describe your task… For example: “Analyze these files, write a plan, and check it with another AI.”",
  send: "Send",
  stop: "Stop",
  newChat: "Clear chat",
  working: "Working…",
  emptyChatTitle: "Complex projects, on your computer.",
  emptyChatSub: "One AI leads while the others work and check each other. With Ollama your data never leaves your machine.",
  setupNeededTitle: "Connect your first AI",
  setupNeededBody: "Start Ollama on your computer (free and private) or add your own API key in Settings.",
  goSettings: "Open Settings",
  instructionsTitle: "Project instructions",
  instructionsPlaceholder: "Rules or context every AI should keep in mind…",
  filesEmpty: "No files in this project yet.",
  addFile: "New file",
  uploadFiles: "Upload files",
  downloadZip: "Download .zip",
  preview: "Preview",
  closePreview: "Close preview",
  deleteFile: "Delete",
  saveFile: "Save",
  myAisTitle: "Your AIs",
  myAisSub: "Turn on the models you want on your team. Local AIs run on your computer with Ollama, free and private.",
  localSectionTitle: "Free AI on your computer (Ollama)",
  localRunning: "Ollama detected on localhost:11434",
  localNotRunning: "Ollama is not running on localhost:11434.",
  localInstallHint: "Install Ollama at ollama.com and run: ollama pull qwen3.5:9b",
  localNoModels: "Ollama is running, but no models are installed. Run: ollama pull qwen3.5:9b",
  refreshLocal: "Check Ollama",
  recommended: "Recommended",
  lightOption: "Light",
  directorTitle: "Leads",
  directorSub: "Pick which AI coordinates the work. The other active AIs execute and review each other.",
  reviewToggle: "Review every deliverable with a second AI",
  reviewHint: "Another AI checks the result before returning it to you.",
  ownKeysTitle: "Your own API keys (optional)",
  ownKeysSub: "If you want to mix local models with OpenAI, Anthropic, Google or others, paste your key here. Stored only in your browser.",
  saveKey: "Save",
  clearKey: "Remove",
  keySaved: "Saved",
  serverKey: "Set in .env",
  confirmSpendTitle: "Before spending",
  confirmSpendBody: "This task will cost about {amount}. Send it?",
  confirmSpendSkip: "Don't ask again on this device",
  timelineEmpty: "Nobody has worked on this task yet.",
  orchestraShowWho: "See who does what",
  orchestraReviewRound: "Review {round} of {max}",
  orchestraStoppedNoChange: "Stopped: no meaningful changes",
  orchestraStoppedLimit: "Stopped: step or spend limit reached",
  errKeyInvalid: "The {name} key doesn't work. Check it was copied whole and without spaces, or update it in Settings.",
  errNoQuota: "{name} says you have no balance or reached your limit. Add credit on its site or try another AI.",
  errRateLimit: "{name} is getting too many requests. Wait a minute and send again.",
  errModelMissing: "{name} can't find the chosen model. Change it in Settings.",
  errBusy: "{name} is overloaded right now. Try again in a minute.",
  orchestraStep: "step {current} of {total}",
  reviewUnchecked: "Not cross-checked",
  ollamaDownloadLink: "Download Ollama",
  checkAgain: "Check again",
  installLocalTitle: "Install free local AI",
  installLocalSub: "Download an open model in one click — no terminal needed.",
  downloadModel: "Download {model}",
  downloadingModel: "Downloading {model}…",
  modelInstalled: "Installed",
  cancelDownload: "Cancel",
  customModelPlaceholder: "Another model (e.g. llama3.2:3b)",
  downloadCustom: "Download",
  pullDone: "{model} is ready to use.",
  pullFailed: "Could not download {model}: {error}",
  localNotRunningGuide: "Install and open Ollama to run free, private AI on your computer.",
  localNoModelsOneClick: "Ollama is running. Download a free local AI in one click.",
  openSourceFooter: "Batuta Core · Open source (Apache-2.0)",
};

const API_ES = {
  badJson: "La petición no es JSON válido.",
  badShape: "Faltan datos en la petición.",
  unknownProvider: "Proveedor no reconocido.",
  missingKey: "Falta la clave de API para este proveedor.",
  missingModel: "Falta elegir un modelo.",
  unsafeUrl: "La URL del proveedor no es segura.",
  localAiDown: "No puedo conectar con Ollama en tu ordenador. Comprueba que está arrancado.",
  providerDown: "El proveedor no ha respondido.",
  providerRetries: "El proveedor falló tras varios intentos.",
  status: "El proveedor respondió con error {status}.",
  unknown: "Error desconocido.",
} as const;

export type ApiMessageKey = keyof typeof API_ES;

const API_EN: Record<ApiMessageKey, string> = {
  badJson: "The request is not valid JSON.",
  badShape: "Missing fields in request.",
  unknownProvider: "Unknown provider.",
  missingKey: "Missing API key for this provider.",
  missingModel: "Missing model.",
  unsafeUrl: "Unsafe provider URL.",
  localAiDown: "Could not connect to Ollama on your computer. Make sure it is running.",
  providerDown: "The provider did not respond.",
  providerRetries: "The provider failed after several retries.",
  status: "Provider responded with status {status}.",
  unknown: "Unknown error.",
};

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) => (key in vars ? String(vars[key]) : `{${key}}`));
}

export function parseLocale(value: unknown): Locale {
  return value === "en" ? "en" : "es";
}

export function translate(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  const dict = locale === "en" ? EN : ES;
  return interpolate(dict[key] ?? ES[key], vars);
}

export function localeFromHeader(value: string | null | undefined): Locale {
  if (!value) return "es";
  return /^en\b/i.test(value.trim()) ? "en" : "es";
}

export function apiMessage(locale: Locale, key: ApiMessageKey, vars?: Record<string, string | number>): string {
  const dict = locale === "en" ? API_EN : API_ES;
  return interpolate(dict[key] ?? API_ES[key], vars);
}

export function relTime(ts: number, now = Date.now(), locale: Locale = "es"): string {
  const diff = Math.max(0, Math.round((now - ts) / 1000));
  if (diff < 60) return locale === "en" ? "just now" : "ahora";
  const mins = Math.round(diff / 60);
  if (mins < 60) return locale === "en" ? `${mins}m ago` : `hace ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return locale === "en" ? `${hours}h ago` : `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return locale === "en" ? `${days}d ago` : `hace ${days} d`;
}
