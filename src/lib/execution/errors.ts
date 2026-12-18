export class UnsafePathError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(path);
    this.name = "UnsafePathError";
    this.path = path;
  }
}

export class ExecutionUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExecutionUnavailableError";
  }
}

export function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

export function isUnavailableError(error: unknown): error is ExecutionUnavailableError {
  return error instanceof ExecutionUnavailableError || (error instanceof Error && error.name === "ExecutionUnavailableError");
}
