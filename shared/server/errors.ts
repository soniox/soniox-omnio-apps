// The error the shared server code throws for a refusal from Soniox.
import type { SonioxHttpError } from "@soniox/node";

export class SonioxApiError extends Error {
  constructor(
    readonly status: number,
    readonly errorType: string,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
  }

  /**
   * The SDK's HTTP error as a SonioxApiError: its status (502 when the request never
   * got an answer), the API's `error_type`, and the SDK's message, which is the API's
   * `message` with its validation errors. `body` keeps the API's `message` and
   * `validation_errors` apart.
   */
  static fromHttpError(e: SonioxHttpError): SonioxApiError {
    return new SonioxApiError(e.statusCode ?? 502, e.errorType ?? e.code, e.message, {
      message: e.apiMessage ?? null,
      validation_errors: e.validationErrors ?? null,
    });
  }
}
