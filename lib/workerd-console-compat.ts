// React 19 optionally calls console.createTask for development tracing.
// Cloudflare Workers may expose a stub that throws; remove the optional hook
// before the OpenNext worker (and React) modules are evaluated.
const runtimeConsole = globalThis.console as Console & { createTask?: (...args: unknown[]) => unknown };
try {
  Object.defineProperty(runtimeConsole, "createTask", {
    configurable: true,
    writable: true,
    value: undefined,
  });
} catch {
  try {
    runtimeConsole.createTask = undefined;
  } catch {
    // Preserve the runtime implementation if it cannot be overridden.
  }
}
