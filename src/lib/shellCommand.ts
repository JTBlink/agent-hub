/** POSIX shell text for display or copying. */
export const quotePosix = (value: string) =>
  `'${value.replaceAll("'", "'\\''")}'`;

export const formatPosixArgv = (values: readonly string[]) =>
  values.map(quotePosix).join(" ");
