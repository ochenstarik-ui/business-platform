export interface HumanErrorDetails {
  readonly message: string;
  readonly code?: string;
  readonly reason?: string;
  readonly field?: string;
  readonly suggestion?: string;
  readonly fullMessage: string;
}

export interface SkippedRowInfo {
  readonly field?: string;
  readonly reason?: string;
  readonly message?: string;
}

export interface SkippedNoticeParams {
  readonly shown: number;
  readonly total?: number;
  readonly skippedCount: number;
  readonly skippedReasons?: readonly SkippedRowInfo[];
}
