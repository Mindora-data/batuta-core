import { aiName } from "@/lib/defaults";
import type { BudgetTier, Settings, Worker } from "@/lib/types";
import type { UsageLine } from "@/lib/usage";

export type TierModelSelection = {
  leader: { provider: string; model: string } | null;
  workers: { provider: string; model: string }[];
};

export type TierModelSelector = (tier: BudgetTier, managedProviders: readonly string[]) => TierModelSelection;

/** The Director plus at most four AIs in the Equipo. */
export const MAX_TEAM = 4;

/** Live-state key for whoever is directing right now. */
export const DIRECTOR_ID = "director";

export type MemberState = "idle" | "working" | "reviewing" | "waiting" | "done" | "disagree" | "offline";

export type MemberLive = { state: MemberState; task?: string };

export type DirectorChange = {
  /** Equipo member that now directs. */
  toWorkerId: string;
  toName: string;
  fromName: string;
  reason: string;
};

/** Optional hooks a run uses to show who is doing what. Nothing here changes the run. */
export type OrchestraObserver = {
  state?: (memberId: string, state: MemberState, task?: string) => void;
  usage?: (memberId: string, line: UsageLine) => void;
  directorChange?: (change: DirectorChange) => void;
  /** A review round is starting: "Review 1 of 1". */
  review?: (info: { round: number; max: number }) => void;
  /** The run stopped iterating on its own: nothing changed, or a step or spend limit was reached. */
  stopped?: (reason: "no_change" | "limit") => void;
};

export type OrchestraMember = {
  id: string;
  role: "director" | "team";
  name: string;
  provider: string;
  model: string;
  roleText: string;
  state: MemberState;
  task?: string;
};

/** Slider positions, left to right. The centre is the default. */
export const TIER_STEPS: readonly BudgetTier[] = ["economico", "equilibrado", "maxima"];

/** How many Equipo members a credits run may use at each level. */
export const TIER_TEAM_LIMIT: Record<BudgetTier, number> = {
  economico: 1,
  equilibrado: 2,
  maxima: MAX_TEAM,
};

export function tierFromSlider(value: number): BudgetTier {
  const index = Number.isFinite(value) ? Math.min(TIER_STEPS.length - 1, Math.max(0, Math.round(value))) : 1;
  return TIER_STEPS[index] ?? "equilibrado";
}

export function sliderFromTier(tier: BudgetTier): number {
  const index = TIER_STEPS.indexOf(tier);
  return index < 0 ? 1 : index;
}

export function directorName(provider: string, model?: string): string {
  return aiName(provider, model);
}

export function memberName(worker: Pick<Worker, "name" | "provider"> & { model?: string }): string {
  const name = worker.name.trim();
  return name || aiName(worker.provider, worker.model);
}

/** Enabled members that actually work: never more than four, fewer on cheaper credit levels. */
export function activeTeam(workers: Worker[], options: { credits?: boolean; tier?: BudgetTier } = {}): Worker[] {
  const cap = options.credits ? TIER_TEAM_LIMIT[options.tier ?? "equilibrado"] : MAX_TEAM;
  return workers.filter((worker) => worker.enabled).slice(0, Math.min(cap, MAX_TEAM));
}

export function canAddMember(workers: Worker[]): boolean {
  return workers.length < MAX_TEAM;
}

export function addMember(workers: Worker[], worker: Worker): Worker[] {
  if (!canAddMember(workers)) return workers;
  return [...workers, worker];
}

export function moveMember(workers: Worker[], id: string, delta: number): Worker[] {
  const from = workers.findIndex((worker) => worker.id === id);
  if (from < 0) return workers;
  const to = Math.min(workers.length - 1, Math.max(0, from + Math.trunc(delta)));
  if (to === from) return workers;
  const next = [...workers];
  const [item] = next.splice(from, 1);
  if (!item) return workers;
  next.splice(to, 0, item);
  return next;
}

const NAME_LIMIT = 60;
const ROLE_LIMIT = 400;

/** Equipo members can be renamed. An empty name keeps the old one. */
export function renameMember(workers: Worker[], id: string, patch: { name?: string; role?: string }): Worker[] {
  return workers.map((worker) => {
    if (worker.id !== id) return worker;
    const name = patch.name === undefined ? worker.name : patch.name.slice(0, NAME_LIMIT);
    const role = patch.role === undefined ? worker.role : patch.role.slice(0, ROLE_LIMIT);
    return { ...worker, name: name.trim() ? name : worker.name, role };
  });
}

/**
 * Promote an Equipo member. The old Director takes the member's place in the
 * list, so the order and the instructions stay as they were.
 */
export function makeDirector(
  settings: Settings,
  workerId: string,
  options: { newId: string; roleText?: string },
): { settings: Settings; demotedId: string } | null {
  const index = settings.workers.findIndex((worker) => worker.id === workerId);
  const promoted = settings.workers[index];
  if (!promoted) return null;
  const old = settings.leader;
  const demoted: Worker = {
    id: options.newId,
    name: directorName(old.provider, old.model),
    provider: old.provider,
    model: old.model,
    role: options.roleText ?? promoted.role,
    enabled: true,
  };
  const workers = [...settings.workers];
  workers.splice(index, 1, demoted);
  return {
    settings: {
      ...settings,
      leader: { ...old, provider: promoted.provider, model: promoted.model },
      workers,
    },
    demotedId: demoted.id,
  };
}

/** Changing the Director once the project has a conversation deserves a warning. */
export function directorChangeNeedsWarning(messageCount: number): boolean {
  return messageCount > 0;
}

/**
 * Who can take over if the Director stops answering: working Equipo members
 * that are ready, preferring another provider (a different company is less
 * likely to be down at the same time).
 */
export function failoverCandidates(
  leader: { provider: string; model: string },
  team: Worker[],
  isReady: (provider: string) => boolean,
): Worker[] {
  const usable = team.filter((worker) => worker.enabled && isReady(worker.provider) && worker.model.trim());
  const other = usable.filter((worker) => worker.provider !== leader.provider);
  const same = usable.filter((worker) => worker.provider === leader.provider && worker.model !== leader.model);
  return [...other, ...same];
}

/** Credits presets choose the models by level. Everything else uses what the person picked. */
export function shownModels(
  settings: Settings,
  managedProviders: readonly string[],
  selectTierModels?: TierModelSelector,
): { director: { provider: string; model: string }; worker?: { provider: string; model: string } } {
  if (settings.billingMode === "credits" && settings.teamMode !== "custom" && selectTierModels) {
    const selection = selectTierModels(settings.budgetTier, managedProviders);
    if (selection.leader) {
      return { director: selection.leader, ...(selection.workers[0] ? { worker: selection.workers[0] } : {}) };
    }
  }
  return { director: { provider: settings.leader.provider, model: settings.leader.model } };
}

export function orchestraMembers(input: {
  settings: Settings;
  live?: Record<string, MemberLive>;
  isReady?: (provider: string) => boolean;
  managedProviders?: readonly string[];
  selectTierModels?: TierModelSelector;
}): { director: OrchestraMember; team: OrchestraMember[]; idleTeam: Worker[] } {
  const { settings } = input;
  const credits = settings.billingMode === "credits";
  const preset = credits && settings.teamMode !== "custom";
  const shown = shownModels(settings, input.managedProviders ?? [], input.selectTierModels);
  const ready = (provider: string) => (credits ? true : input.isReady ? input.isReady(provider) : true);
  const live = input.live ?? {};
  const dirLive = live[DIRECTOR_ID];
  const director: OrchestraMember = {
    id: DIRECTOR_ID,
    role: "director",
    name: directorName(shown.director.provider, shown.director.model),
    provider: shown.director.provider,
    model: shown.director.model,
    roleText: "",
    state: dirLive?.state ?? (ready(settings.leader.provider) ? "idle" : "offline"),
    ...(dirLive?.task ? { task: dirLive.task } : {}),
  };
  const working = activeTeam(settings.workers, { credits, tier: settings.budgetTier });
  const team = working.map((worker): OrchestraMember => {
    const state = live[worker.id];
    const model = preset && shown.worker ? shown.worker : { provider: worker.provider, model: worker.model };
    return {
      id: worker.id,
      role: "team",
      name: memberName(worker),
      provider: model.provider,
      model: model.model,
      roleText: worker.role,
      state: state?.state ?? (ready(worker.provider) ? "waiting" : "offline"),
      ...(state?.task ? { task: state.task } : {}),
    };
  });
  const idleTeam = settings.workers.filter((worker) => worker.enabled && !working.some((item) => item.id === worker.id));
  return { director, team, idleTeam };
}

/** Starting picture for a run: the Director works, the Equipo waits. Offline stays offline. */
export function startLive(members: { director: OrchestraMember; team: OrchestraMember[] }): Record<string, MemberLive> {
  const live: Record<string, MemberLive> = { [DIRECTOR_ID]: { state: "working" } };
  for (const member of members.team) live[member.id] = { state: member.state === "offline" ? "offline" : "waiting" };
  return live;
}

/** When a run ends, whoever was still busy is done; offline and disagreement stay visible. */
export function settleLive(live: Record<string, MemberLive>, failed: boolean): Record<string, MemberLive> {
  const next: Record<string, MemberLive> = {};
  for (const [id, item] of Object.entries(live)) {
    if (item.state === "working" || item.state === "reviewing") next[id] = { state: failed && id === DIRECTOR_ID ? "offline" : "done" };
    else next[id] = item;
  }
  return next;
}

export function countWorking(team: OrchestraMember[]): number {
  return team.filter((member) => member.state === "working" || member.state === "reviewing").length;
}


export type MemberSpend = Record<string, number>;

export function addSpend(spend: MemberSpend, memberId: string, cents: number): MemberSpend {
  if (!(cents > 0)) return spend;
  return { ...spend, [memberId]: (spend[memberId] ?? 0) + cents };
}

/** Spend follows the AI, not the seat: after a swap the old Director's euros go with it. */
export function swapSpend(spend: MemberSpend, promotedId: string, demotedId: string): MemberSpend {
  const next = { ...spend };
  const directorCents = next[DIRECTOR_ID] ?? 0;
  const promotedCents = next[promotedId] ?? 0;
  delete next[promotedId];
  if (directorCents > 0) next[demotedId] = directorCents;
  else delete next[demotedId];
  if (promotedCents > 0) next[DIRECTOR_ID] = promotedCents;
  else delete next[DIRECTOR_ID];
  return next;
}

export function totalSpend(spend: MemberSpend): number {
  return Object.values(spend).reduce((sum, cents) => sum + (Number.isFinite(cents) ? cents : 0), 0);
}
