import type { UlidString } from '@business-platform/core';

export interface Task {
  readonly id: UlidString;
  readonly tenantId: UlidString;
  readonly title: string;
  readonly isCompleted: boolean;
}

export class TaskService {
  findTaskById(_id: UlidString): Task | null {
    return null;
  }
}
