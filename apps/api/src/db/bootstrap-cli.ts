export async function runBootstrapCli(): Promise<void> {
  throw new Error('не реализовано');
}

if (process.env.NODE_ENV !== 'test' && import.meta.url === `file://${process.argv[1]}`) {
  void runBootstrapCli();
}
