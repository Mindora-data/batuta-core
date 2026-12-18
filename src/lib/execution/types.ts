import type { UsageLine } from "@/lib/usage";

export type RunnerType = "vercel-sandbox" | "local-mac";

export type ExecutionFile = {
  path: string;
  content: string;
};

export type ExecutionRunnerRequest = {
  projectId: string;
  files: ExecutionFile[];
  command: string;
  timeoutMs: number;
  env?: Record<string, string>;
  /** Absolute or ~/ path of a folder registered for this project. The Mac runner checks it stays inside an allowed root. */
  workspace?: string;
};

export type ExecutionRunnerResult = {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  updatedFiles?: ExecutionFile[];
  truncated?: boolean;
  runnerType: RunnerType;
};

export type ExecutionRunner = {
  type: RunnerType;
  run(request: ExecutionRunnerRequest, signal?: AbortSignal): Promise<ExecutionRunnerResult>;
};

export type FailureLog = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type AutonomousPlan = {
  files: ExecutionFile[];
  summary: string;
  costUsd: number;
  usage?: UsageLine[];
};

export type AutonomousPlanner = (input: {
  goal: string;
  instructions: string;
  files: ExecutionFile[];
  iteration: number;
  previous?: FailureLog;
  signal?: AbortSignal;
  history?: { role: "user" | "assistant"; content: string }[];
}) => Promise<AutonomousPlan>;

export type AutonomousPhase = "editing" | "verifying" | "retrying" | "completed";

export type AutonomousStopReason = "max_iterations" | "budget" | "aborted" | "error" | "insufficient_credits" | "awaiting_approval";

export type AutonomousEvent =
  | { type: "iteration"; iteration: number; maxIterations: number; phase: AutonomousPhase; files?: ExecutionFile[] }
  | {
      type: "iteration_failed";
      iteration: number;
      maxIterations: number;
      exitCode: number;
      stdout: string;
      stderr: string;
      costUsd: number;
      files: ExecutionFile[];
    }
  | {
      type: "completed";
      iteration: number;
      summary: string;
      files: ExecutionFile[];
      costUsd: number;
      usage?: UsageLine[];
    }
  | {
      type: "stopped";
      reason: AutonomousStopReason;
      iteration: number;
      summary: string;
      message: string;
      files: ExecutionFile[];
      costUsd: number;
      usage?: UsageLine[];
    };

export type AutonomousLoopResult = {
  ok: boolean;
  reason: "completed" | AutonomousStopReason;
  iteration: number;
  files: ExecutionFile[];
  summary: string;
  costUsd: number;
  usage: UsageLine[];
};

export type { ExecutionSettings, ExecutionTarget } from "@/lib/types";
