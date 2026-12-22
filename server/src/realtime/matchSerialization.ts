const pendingOperations = new Map<string, Promise<void>>();

export async function withMatchSerialization<T>(
  matchId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = pendingOperations.get(matchId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });

  pendingOperations.set(matchId, current);
  await previous;

  try {
    return await operation();
  } finally {
    release();
    if (pendingOperations.get(matchId) === current) {
      pendingOperations.delete(matchId);
    }
  }
}
