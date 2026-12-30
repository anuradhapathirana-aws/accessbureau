/** An error whose message is safe to show to the user. */
export class AppError extends Error {}
export const fail = (message: string): never => { throw new AppError(message); };
/** Used for both "missing" and "belongs to another branch", so IDs cannot be probed. */
export const notFound = (): never => fail("Not found");
