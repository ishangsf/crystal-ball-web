import { PlatformDomainError } from './errors';
import type { IsoTimestamp, TaskId } from './task';

export type QueueJobStatus = 'queued' | 'leased' | 'completed' | 'cancelled';

export type QueueJob = {
  taskId: TaskId;
  status: QueueJobStatus;
  enqueuedAt: IsoTimestamp;
  availableAt: IsoTimestamp;
  lease?: {
    workerId: string;
    token: string;
    acquiredAt: IsoTimestamp;
    expiresAt: IsoTimestamp;
  };
  completedAt?: IsoTimestamp;
  cancelledAt?: IsoTimestamp;
};

export type QueueLease = {
  taskId: TaskId;
  workerId: string;
  token: string;
  acquiredAt: IsoTimestamp;
  expiresAt: IsoTimestamp;
};

export interface TaskQueuePort {
  enqueue(taskId: TaskId, options?: { availableAt?: IsoTimestamp }): Promise<QueueJob>;
  acquire(workerId: string, leaseDurationMs: number): Promise<QueueLease | undefined>;
  heartbeat(lease: QueueLease, leaseDurationMs: number): Promise<QueueLease>;
  complete(lease: QueueLease): Promise<QueueJob>;
  release(lease: QueueLease, options?: { availableAt?: IsoTimestamp }): Promise<QueueJob>;
  cancel(taskId: TaskId): Promise<QueueJob>;
  get(taskId: TaskId): Promise<QueueJob | undefined>;
}

export type InMemoryTaskQueueOptions = {
  clock?: () => IsoTimestamp;
  leaseTokenGenerator?: () => string;
};

export class InMemoryTaskQueue implements TaskQueuePort {
  private readonly jobs = new Map<TaskId, QueueJob>();
  private readonly order: TaskId[] = [];
  private readonly clock: () => IsoTimestamp;
  private readonly leaseTokenGenerator: () => string;

  constructor(options: InMemoryTaskQueueOptions = {}) {
    this.clock = options.clock ?? (() => new Date().toISOString());
    this.leaseTokenGenerator = options.leaseTokenGenerator ?? (() => crypto.randomUUID());
  }

  async enqueue(taskId: TaskId, options: { availableAt?: IsoTimestamp } = {}): Promise<QueueJob> {
    assertText(taskId, 'taskId');
    const existing = this.jobs.get(taskId);
    if (existing) return cloneJob(existing);
    const now = this.now();
    const availableAt = options.availableAt ?? now;
    assertTimestamp(availableAt, 'availableAt');
    const job: QueueJob = { taskId, status: 'queued', enqueuedAt: now, availableAt };
    this.jobs.set(taskId, job);
    this.order.push(taskId);
    return cloneJob(job);
  }

  async acquire(workerId: string, leaseDurationMs: number): Promise<QueueLease | undefined> {
    assertText(workerId, 'workerId');
    assertLeaseDuration(leaseDurationMs);
    const now = this.now();
    this.recoverExpiredLeases(now);
    const job = this.order.map((taskId) => this.jobs.get(taskId)).find((candidate) =>
      candidate?.status === 'queued' && Date.parse(candidate.availableAt) <= Date.parse(now),
    );
    if (!job) return undefined;
    const lease: QueueLease = {
      taskId: job.taskId,
      workerId,
      token: this.nextLeaseToken(),
      acquiredAt: now,
      expiresAt: new Date(Date.parse(now) + leaseDurationMs).toISOString(),
    };
    job.status = 'leased';
    job.lease = { ...lease };
    return { ...lease };
  }

  async heartbeat(lease: QueueLease, leaseDurationMs: number): Promise<QueueLease> {
    assertLeaseDuration(leaseDurationMs);
    const job = this.requireLease(lease);
    const now = this.now();
    if (Date.parse(job.lease!.expiresAt) <= Date.parse(now)) {
      this.recoverExpiredLeases(now);
      throw new PlatformDomainError('QUEUE_LEASE_EXPIRED', `任务“${lease.taskId}”的队列租约已过期。`);
    }
    job.lease!.expiresAt = new Date(Date.parse(now) + leaseDurationMs).toISOString();
    return { taskId: job.taskId, ...job.lease! };
  }

  async complete(lease: QueueLease): Promise<QueueJob> {
    const job = this.requireLease(lease);
    const now = this.now();
    if (Date.parse(job.lease!.expiresAt) <= Date.parse(now)) {
      this.recoverExpiredLeases(now);
      throw new PlatformDomainError('QUEUE_LEASE_EXPIRED', `任务“${lease.taskId}”的队列租约已过期。`);
    }
    job.status = 'completed';
    job.completedAt = now;
    delete job.lease;
    return cloneJob(job);
  }

  async release(lease: QueueLease, options: { availableAt?: IsoTimestamp } = {}): Promise<QueueJob> {
    const job = this.requireLease(lease);
    const availableAt = options.availableAt ?? this.now();
    assertTimestamp(availableAt, 'availableAt');
    job.status = 'queued';
    job.availableAt = availableAt;
    delete job.lease;
    return cloneJob(job);
  }

  async cancel(taskId: TaskId): Promise<QueueJob> {
    const job = this.requireJob(taskId);
    if (job.status === 'completed') throw new PlatformDomainError('INVALID_QUEUE_JOB_STATE', '已完成的队列任务不能取消。');
    job.status = 'cancelled';
    job.cancelledAt = this.now();
    delete job.lease;
    return cloneJob(job);
  }

  async get(taskId: TaskId): Promise<QueueJob | undefined> {
    const job = this.jobs.get(taskId);
    return job ? cloneJob(job) : undefined;
  }

  private recoverExpiredLeases(now: IsoTimestamp) {
    for (const job of this.jobs.values()) {
      if (job.status === 'leased' && job.lease && Date.parse(job.lease.expiresAt) <= Date.parse(now)) {
        job.status = 'queued';
        job.availableAt = now;
        delete job.lease;
      }
    }
  }

  private requireJob(taskId: TaskId): QueueJob {
    const job = this.jobs.get(taskId);
    if (!job) throw new PlatformDomainError('QUEUE_JOB_NOT_FOUND', `队列任务“${taskId}”不存在。`);
    return job;
  }

  private requireLease(lease: QueueLease): QueueJob {
    const job = this.requireJob(lease.taskId);
    if (job.status !== 'leased' || !job.lease || job.lease.workerId !== lease.workerId || job.lease.token !== lease.token) {
      throw new PlatformDomainError('QUEUE_LEASE_MISMATCH', `任务“${lease.taskId}”的队列租约不匹配。`);
    }
    return job;
  }

  private now(): IsoTimestamp {
    const value = this.clock();
    assertTimestamp(value, 'clock');
    return value;
  }

  private nextLeaseToken() {
    const value = this.leaseTokenGenerator();
    assertText(value, 'leaseToken');
    return value;
  }
}

function cloneJob(job: QueueJob): QueueJob {
  return structuredClone(job);
}

function assertText(value: string, field: string) {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_QUEUE_INPUT', `${field} 不能为空。`);
}

function assertTimestamp(value: IsoTimestamp, field: string) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw new PlatformDomainError('INVALID_QUEUE_INPUT', `${field} 必须是有效的 ISO 时间戳。`);
}

function assertLeaseDuration(value: number) {
  if (!Number.isSafeInteger(value) || value < 1) throw new PlatformDomainError('INVALID_QUEUE_INPUT', 'leaseDurationMs 必须是大于 0 的安全整数。');
}
