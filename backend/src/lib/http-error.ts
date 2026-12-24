/** Creates an Error carrying the HTTP status the global error handler should send. */
export function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}
