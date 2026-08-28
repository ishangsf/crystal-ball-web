/** Error codes that an HTTP or job-runner adapter can map without parsing text. */
export type PlatformDomainErrorCode =
  | 'INVALID_TASK_INPUT'
  | 'INVALID_TASK_PROGRESS'
  | 'INVALID_TASK_TRANSITION'
  | 'TASK_NOT_FOUND'
  | 'TASK_ALREADY_EXISTS'
  | 'RETRY_NOT_ALLOWED'
  | 'INVALID_AUDIT_EVENT'
  | 'DUPLICATE_AUDIT_EVENT'
  | 'INVALID_AUDIT_QUERY'
  | 'IDENTIFIER_GENERATION_FAILED'
  | 'PERMISSION_DENIED'
  | 'INVALID_QUEUE_INPUT'
  | 'QUEUE_JOB_NOT_FOUND'
  | 'QUEUE_LEASE_MISMATCH'
  | 'QUEUE_LEASE_EXPIRED'
  | 'INVALID_QUEUE_JOB_STATE';

/**
 * A deliberately small, serializable-friendly domain error. Its `message` is
 * user-facing and may be Chinese; callers should use `code` for branching.
 */
export class PlatformDomainError extends Error {
  readonly code: PlatformDomainErrorCode;

  constructor(code: PlatformDomainErrorCode, message: string) {
    super(message);
    this.name = 'PlatformDomainError';
    this.code = code;
  }
}
