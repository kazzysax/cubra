/** An error with an HTTP status, safe to show to the caller (never contains an address or a key). */
export class RelayerError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
