export interface BarzQueryMeta extends Record<string, unknown> {
  readonly refreshFailedMessage?: string;
}

export interface BarzMutationMeta extends Record<string, unknown> {
  readonly errorsShownInline?: boolean;
}

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: BarzQueryMeta;
    mutationMeta: BarzMutationMeta;
  }
}
