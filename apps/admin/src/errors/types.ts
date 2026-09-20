export interface HumanErrorDetails {
  readonly message: string;
  readonly code?: string | undefined;
  readonly reason?: string | undefined;
  readonly field?: string | undefined;
  readonly suggestion?: string | undefined;
  readonly fullMessage: string;
}

export interface SkippedRowInfo {
  readonly field?: string | undefined;
  readonly reason?: string | undefined;
  readonly message?: string | undefined;
}

export interface SkippedNoticeParams {
  readonly shown: number;
  readonly total?: number | undefined;
  readonly skippedCount: number;
  readonly skippedReasons?: readonly SkippedRowInfo[] | undefined;
}
