// A known, safe-to-show error. The error middleware turns it into the 04 §1 envelope.
export class AppError extends Error {
  name = 'AppError';

  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
export const forbidden = () => new AppError(403, 'FORBIDDEN', "You don't have access to this.");
export const notFound = () => new AppError(404, 'NOT_FOUND', 'Not found.');
export const serviceUnavailable = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable. Please try again in a minute.');
