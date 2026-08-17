export function screencastChannel(runId: string) {
  return `witness:screencast:${runId}`;
}

export function screencastLatestKey(runId: string) {
  return `witness:screencast:${runId}:latest`;
}
