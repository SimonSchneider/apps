/** An error whose text is for whoever made the request. */
export class Refusal extends Error {
  readonly status: number;

  constructor(status: number, text: string) {
    super(text);
    this.status = status;
  }
}

export class NotFound extends Refusal {
  constructor() {
    super(404, "not found");
  }
}

export class Invalid extends Refusal {
  constructor(why = "") {
    super(400, `invalid request${why && `: ${why}`}`);
  }
}

export const forbidden = (): Refusal => new Refusal(403, "not allowed");
export const signedOut = (): Refusal => new Refusal(401, "not signed in");
export const lastOwner = (): Refusal => new Refusal(409, "a scope needs at least one owner");

/** What f returns, or undefined if it finds nothing. */
export function found<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch (err) {
    if (err instanceof NotFound) return undefined;
    throw err;
  }
}
