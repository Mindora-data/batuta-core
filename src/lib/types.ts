import type { AutonomyLevel } from "@/lib/autonomy";
import type { ProjectBrief } from "@/lib/project-brief";
import type { ProjectMemory } from "@/lib/project-memory";
import type { ActiveRunRef } from "@/lib/project-state";

export const CATALOG_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "qwen",
  "deepseek",
  "mistral",
  "xai",
  "groq",
  "openrouter",
] as const;

export type CatalogProviderId = (typeof CATALOG_IDS)[number];

export type ProviderId = CatalogProviderId | "custom" | "ollama" | "openai-compatible";

export const PROVIDERS: ProviderId[] = [...CATALOG_IDS, "custom", "ollama", "openai-compatible"];

export type JsonObject = Record<string, unknown>;

export type ToolCall = {
  id: string;
  name: string;
  arguments: JsonObject;
};

export type ToolDef = {
  name: string;
  description: string;
  parameters: JsonObject;
};

export type ModelMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type CompletionRequest = {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  messages: ModelMessage[];
  tools?: ToolDef[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
};

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
};

export type CompletionResult = {
  text: string;
  toolCalls: ToolCall[];
  usage?: TokenUsage;
  /** Provider stop signal, such as `length`, `max_tokens`, or `MAX_TOKENS`. */
  finishReason?: string;
  /** True when the provider stopped because the output hit its length limit. */
  truncated?: boolean;
  /** Set when the server picked the model (Batuta credits). */
  provider?: string;
  model?: string;
};

export type ProviderAccount = {
  id: string;
  provider: ProviderId;
  label?: string;
  baseUrl?: string;
  model?: string;
  verified?: boolean;
};

export type BillingMode = "byok" | "credits";

/** `auto` means the person has not picked a billing mode themselves. */
export type BillingChoice = "auto" | BillingMode;

export type BudgetTier = "economico" | "equilibrado" | "maxima";

/** Preset keeps the one-click team. Custom means the person chose the models. */
export type TeamMode = "preset" | "custom";

export type LeaderConfig = {
  provider: string;
  model: string;
  instructions: string;
};

export type Worker = {
  id: string;
  name: string;
  provider: string;
  model: string;
  role: string;
  enabled: boolean;
};

export type GithubRemoteFile = {
  path: string;
  size: number;
};

export type GithubSnapshotEntry = {
  path: string;
  hash: string;
};

export type GithubRepoLink = {
  owner: string;
  repo: string;
  branch: string;
  lastSyncedAt?: number;
  /** Text files that stayed on GitHub instead of the first snapshot. */
  remoteFiles?: GithubRemoteFile[];
  /** True when the listing itself was cut off, so nothing is dropped in silence. */
  treeTruncated?: boolean;
  /** Paths and content hashes from the import this project started from. */
  snapshot?: GithubSnapshotEntry[];
  /** Short name in a project with several repos, such as "servidor" or "app". */
  alias?: string;
};

export type LocalFolderLink = {
  id: string;
  name: string;
  path: string;
};

export type Settings = {
  leader: LeaderConfig;
  workers: Worker[];
  accounts: ProviderAccount[];
  publishEnabled: boolean;
  /** Own keys are free. Credits are optional. */
  billingMode: BillingMode;
  /** Set only when the person picks a mode. `auto` can still follow a welcome credit. */
  billingChoice: BillingChoice;
  budgetTier: BudgetTier;
  /** Credits presets ignore this until the person customizes the team. */
  teamMode: TeamMode;
  /** Optional second-model review. Off, so nothing extra is spent. */
  reviewWithSecondModel: boolean;
  /** Repos the person can attach to any project. */
  savedRepos: GithubRepoLink[];
  /** Named folders on the computer, used by the Mac runner. */
  localFolders: LocalFolderLink[];
  /** Set once «IA gratis en tu ordenador» picked its automatic team, so it never overrides the person's choice again. */
  localSetupDone?: boolean;
};

export type PublishFlags = {
  github: boolean;
  vercel: boolean;
};

export type PublishTokens = {
  githubToken: string;
  vercelToken: string;
};

export type SecretMap = Partial<Record<string, string>>;

export type ServerKeyFlags = Record<CatalogProviderId, boolean>;

export type FileEncoding = "utf8" | "base64";

export type FileVersion = {
  id: string;
  content: string;
  summary: string;
  createdAt: number;
  encoding?: FileEncoding;
  mimeType?: string;
  size?: number;
  extractedText?: string;
};

export type ProjectFile = {
  id: string;
  name: string;
  /** UTF-8 text, a base64 payload, or an image data URL. Older files are always UTF-8 text. */
  content: string;
  updatedAt: number;
  versions: FileVersion[];
  /** Absent on text files saved before binary uploads existed. */
  encoding?: FileEncoding;
  mimeType?: string;
  /** Original byte size, before base64 expansion. */
  size?: number;
  /** Readable text pulled from a PDF. Never the raw bytes. */
  extractedText?: string;
};

export type FileWriteMeta = {
  encoding?: FileEncoding;
  mimeType?: string;
  size?: number;
  extractedText?: string;
};

export type CostBucket = {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedInput: number;
  estimatedOutput: number;
  usd: number;
  calls: number;
};

export type ExecutionTarget = "chat-only" | "vercel-sandbox" | "local-mac";

export type ExecutionSettings = {
  target: ExecutionTarget;
  runnerId?: string;
  maxIterations: number;
  verifyCommand: string;
  budgetCapUsd?: number;
  autonomous: boolean;
  /** How much this project may do before it asks. Missing saved values mean Balanced. */
  autonomy: AutonomyLevel;
  /** "targeted" runs only the tests related to what changed, for large repos. Missing means the full check. */
  checkScope?: "targeted";
};

export type Project = {
  id: string;
  name: string;
  files: ProjectFile[];
  createdAt: number;
  instructions: string;
  costs: CostBucket[];
  repoName: string;
  /** Absent on projects saved before execution existed. Missing means chat only. */
  execution?: ExecutionSettings;
  /** Existing GitHub repository this project edits. Absent on scratch projects. */
  githubRepo?: GithubRepoLink;
  /** More repos edited together with githubRepo, each with a short name. Their files are stored as "alias:path". */
  extraRepos?: GithubRepoLink[];
  /** Folder on the computer bound to this project. */
  localFolder?: LocalFolderLink;
  /** What Batuta understood. Absent until the person states a goal. */
  brief?: ProjectBrief;
  /** Durable facts for this project. Absent on projects saved before memory existed. */
  memory?: ProjectMemory;
  /** A run that can continue after the tab closes. */
  activeRun?: ActiveRunRef;
};

export type ActivityKind = "list_files" | "read_file" | "delegate" | "revision" | "write_file" | "notice" | "decision";

/** Activities that the chat shows as a card instead of a row. */
export type ActivityCard = "director-change";

export type Activity = {
  id: string;
  kind: ActivityKind;
  label: string;
  filename?: string;
  detail?: string;
  card?: ActivityCard;
};

export type ChatMessage = {
  id: string;
  role: "user" | "leader";
  content: string;
  activities?: Activity[];
  createdAt: number;
  demo?: boolean;
  /** The Director saved files and no second model looked at them. */
  unchecked?: boolean;
};

export type ModelCaller = (input: {
  role: "leader" | "worker";
  worker?: Worker;
  messages: ModelMessage[];
  tools?: ToolDef[];
  temperature?: number;
  signal?: AbortSignal;
}) => Promise<CompletionResult>;

export type PublicState = {
  projects: Project[];
  activeId: string;
  chats: Record<string, ChatMessage[]>;
  settings: Settings;
};

export function isCatalogProvider(value: string): value is CatalogProviderId {
  return (CATALOG_IDS as readonly string[]).includes(value);
}

export function isProviderId(value: string): value is ProviderId {
  return value === "custom" || value === "ollama" || value === "openai-compatible" || isCatalogProvider(value);
}
