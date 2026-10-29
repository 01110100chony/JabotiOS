export type E2eProviderPreparation = Readonly<{
  temporaryRoot: string;
  runId: string;
  attempt: string;
  configPath: string;
  environmentFile: string;
}>;

export function prepareE2eProvider(
  options: E2eProviderPreparation,
): Promise<{ workdir: string; project: string }>;
