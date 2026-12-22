/** The decoded contract error name, if viem found one anywhere in the cause chain (the exported ABIs carry the errors). */
export function contractErrorName(e: unknown): string | undefined {
  for (let c = e as { cause?: unknown; data?: { errorName?: string }; errorName?: string } | undefined, i = 0; c && i < 8; i++) {
    const name = c.data?.errorName ?? c.errorName;
    if (name) return name;
    c = c.cause as typeof c;
  }
  return undefined;
}
