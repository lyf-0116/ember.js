export const TREE_SHAPE = {
  sections: 2,
  panelsPerSection: 5,
  rowsPerPanel: 4,
  cellsPerRow: 5,
};

export const CELL_COUNT =
  TREE_SHAPE.sections *
  TREE_SHAPE.panelsPerSection *
  TREE_SHAPE.rowsPerPanel *
  TREE_SHAPE.cellsPerRow;

export const ALPHA_CELL_COUNT = Math.ceil(CELL_COUNT / 5);
export const ROUTE_SWITCH_COUNT = 100;
export const COMPUTED_CHANGE_ROUNDS = 500;
export const PERFORMANCE_LIMIT_MS = 8;
export const PERFORMANCE_WARMUP_ROUNDS = 10;

export const metrics = {
  generation: 0,
  renderCounts: new Map(),
  pulseRenderCounts: new Map(),
  evaluationCounts: new Map(),
  constructCounts: new Map(),
  destroyCounts: new Map(),
  activeComponents: 0,
  peakActiveComponents: 0,
  activeTimers: new Set(),
  activeSubscriptions: new Set(),
  timerTicks: new Map(),
  subscriptionEvents: new Map(),
  serviceConsumers: new Map(),
  rootRefs: [],
  timingSamples: [],
  selectiveTimingSamples: [],
};

export const eventBus = {
  listeners: new Set(),
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },
  emit() {
    for (const listener of [...this.listeners]) {
      listener();
    }
  },
};

export function noteRender(key) {
  metrics.renderCounts.set(key, (metrics.renderCounts.get(key) ?? 0) + 1);
}

export const markRender = noteRender;

export function notePulseRender(key) {
  metrics.pulseRenderCounts.set(key, (metrics.pulseRenderCounts.get(key) ?? 0) + 1);
}

export function noteEvaluation(key) {
  metrics.evaluationCounts.set(key, (metrics.evaluationCounts.get(key) ?? 0) + 1);
}

export function registerComponent(key, instance, kind) {
  metrics.constructCounts.set(key, (metrics.constructCounts.get(key) ?? 0) + 1);
  metrics.activeComponents += 1;
  metrics.peakActiveComponents = Math.max(metrics.peakActiveComponents, metrics.activeComponents);
  if (kind === 'bench-root') {
    metrics.rootRefs.push(new WeakRef(instance));
  }
}

export function unregisterComponent(key) {
  metrics.activeComponents -= 1;
  metrics.destroyCounts.set(key, (metrics.destroyCounts.get(key) ?? 0) + 1);
}

export function startCellTimer(key) {
  const handle = setInterval(() => {
    metrics.timerTicks.set(key, (metrics.timerTicks.get(key) ?? 0) + 1);
  }, 16);
  metrics.activeTimers.add(handle);
  return handle;
}

export function stopCellTimer(key, handle) {
  clearInterval(handle);
  metrics.activeTimers.delete(handle);
}

export function subscribeCell(key) {
  const subscriptionId = `${key}:subscription`;
  metrics.activeSubscriptions.add(subscriptionId);
  const unsubscribe = eventBus.subscribe(() => {
    metrics.subscriptionEvents.set(key, (metrics.subscriptionEvents.get(key) ?? 0) + 1);
  });
  return () => {
    unsubscribe();
    metrics.activeSubscriptions.delete(subscriptionId);
  };
}

export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitFor(predicate, timeoutMs = 15000, intervalMs = 25) {
  const startedAt = performance.now();
  while (!predicate()) {
    if (performance.now() - startedAt > timeoutMs) {
      throw new Error(`Timed out waiting for condition after ${timeoutMs}ms`);
    }
    await wait(intervalMs);
  }
}

export function countDelta(before, after) {
  const delta = new Map();
  for (const [key, afterCount] of after) {
    const beforeCount = before.get(key) ?? 0;
    if (afterCount > beforeCount) {
      delta.set(key, afterCount - beforeCount);
    }
  }
  return delta;
}

export function percentile(values, percentile) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil((percentile / 100) * sorted.length) - 1);
  return sorted[index];
}

export function timingSummary(values) {
  return {
    count: values.length,
    min: Number(Math.min(...values).toFixed(3)),
    median: Number(percentile(values, 50).toFixed(3)),
    p95: Number(percentile(values, 95).toFixed(3)),
    p99: Number(percentile(values, 99).toFixed(3)),
    max: Number(Math.max(...values).toFixed(3)),
    limitMs: PERFORMANCE_LIMIT_MS,
  };
}
