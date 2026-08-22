export function screencastChannel(runId: string) {
  return `witness:screencast:${runId}`;
}

export function screencastLatestKey(runId: string) {
  return `witness:screencast:${runId}:latest`;
}

export function runCancelKey(runId: string) {
  return `witness:run:${runId}:cancel`;
}

export function personaLockKey(targetId: string, persona: string) {
  return `witness:persona:${targetId}:${persona}`;
}
