import Application from '@ember/application';
import Route from '@ember/routing/route';
import Router from '@ember/routing/router';
import { renderSettled } from '@ember/-internals/glimmer';
import { ModuleBasedResolver } from 'internal-test-helpers/lib/test-resolver';

import HarnessService from './harness-service.js';
import BenchPage from './bench-page.gjs';
import EmptyPage from './empty-page.gjs';
import {
  ALPHA_CELL_COUNT,
  CELL_COUNT,
  COMPUTED_CHANGE_ROUNDS,
  PERFORMANCE_LIMIT_MS,
  PERFORMANCE_WARMUP_ROUNDS,
  ROUTE_SWITCH_COUNT,
  countDelta,
  eventBus,
  metrics,
  timingSummary,
  wait,
  waitFor,
} from './metrics.js';

const urlParams = new URLSearchParams(window.location.search);
const limitMs = Number(urlParams.get('limit') ?? PERFORMANCE_LIMIT_MS);

const result = {
  status: 'running',
  ok: false,
  limitMs,
  startedAt: new Date().toISOString(),
  checks: [],
  stats: {},
};

window.__reactiveLifecycleResult = result;
window.__reactiveLifecycleMetrics = metrics;

function publishResult() {
  const output = document.getElementById('acceptance-output');
  if (output) {
    output.textContent = JSON.stringify(result, null, 2);
  }
}

function check(condition, name, details = {}) {
  const passed = Boolean(condition);
  result.checks.push({
    name,
    pass: passed,
    ...(Object.keys(details).length > 0 ? { details } : {}),
  });
  if (!passed) {
    result.ok = false;
  }
  return passed;
}

function fail(error) {
  result.status = 'failed';
  result.ok = false;
  result.finishedAt = new Date().toISOString();
  result.error = {
    message: error?.message ?? String(error),
    stack: error?.stack ?? null,
  };
  publishResult();
}

window.addEventListener('error', (event) => {
  fail(event.error ?? new Error(event.message));
});

window.addEventListener('unhandledrejection', (event) => {
  fail(event.reason instanceof Error ? event.reason : new Error(String(event.reason)));
});

async function flushRender() {
  await renderSettled();
}

function cellElements() {
  return [...document.querySelectorAll('[data-cell-id]')];
}

function verifyComputedValues(label, calcA, calcB) {
  const mismatches = [];
  for (const element of cellElements()) {
    const base = Number(element.dataset.base);
    const expectedPlain = `${base}:${calcA}:${calcB}`;
    const expectedCached = `${base}@${calcA}+${calcB}`;
    if (element.dataset.derived !== expectedPlain) {
      mismatches.push({
        cellId: element.dataset.cellId,
        property: 'plain',
        expected: expectedPlain,
        actual: element.dataset.derived,
      });
    }
    if (element.dataset.cachedDerived !== expectedCached) {
      mismatches.push({
        cellId: element.dataset.cellId,
        property: 'cached',
        expected: expectedCached,
        actual: element.dataset.cachedDerived,
      });
    }
  }
  check(mismatches.length === 0, `${label}: every computed value is current`, {
    cells: CELL_COUNT,
    firstMismatches: mismatches.slice(0, 5),
  });
  return mismatches.length === 0;
}

async function run() {
  const root = document.getElementById('acceptance-root');

  class HarnessRouter extends Router {
    location = 'none';
  }

  HarnessRouter.map(function () {
    this.route('bench');
    this.route('empty');
  });

  const application = Application.create({
    rootElement: root,
    autoboot: false,
    Resolver: ModuleBasedResolver,
  });

  const resolver = application.__registry__.resolver;
  resolver.add('router:main', HarnessRouter);
  resolver.add('service:harness', HarnessService);
  resolver.add('route:application', class extends Route {});
  resolver.add('route:bench', class extends Route {});
  resolver.add('route:empty', class extends Route {});
  resolver.add('template:bench', BenchPage);
  resolver.add('template:empty', EmptyPage);

  await application.boot();
  const instance = application.buildInstance();
  await instance.boot({ rootElement: root });
  await instance.visit('/bench');
  const router = instance.lookup('router:main');
  const service = instance.lookup('service:harness');

  await waitFor(() => cellElements().length === CELL_COUNT);
  await flushRender();
  await wait(80);

  const initialActiveComponents = metrics.activeComponents;
  const alphaKeys = cellElements()
    .filter((element) => element.dataset.cohort === 'alpha')
    .map((element) => `cell:${element.dataset.cellId}`);

  check(cellElements().length === CELL_COUNT, 'renders exactly 200 leaf cells', {
    actual: cellElements().length,
    expected: CELL_COUNT,
  });
  check(
    document.querySelectorAll('.section.level-one').length === 2,
    'four-level tree has two sections'
  );
  check(
    document.querySelectorAll('.panel.level-two').length === 10,
    'four-level tree has ten panels'
  );
  check(
    document.querySelectorAll('.row.level-three').length === 40,
    'four-level tree has forty rows'
  );
  check(
    document.querySelectorAll('.cell.level-four').length === 200,
    'four-level tree has two hundred cells'
  );
  check(alphaKeys.length === ALPHA_CELL_COUNT, 'selective cohort has forty cells', {
    actual: alphaKeys.length,
    expected: ALPHA_CELL_COUNT,
  });
  check(metrics.activeTimers.size === CELL_COUNT, 'every cell owns one interval timer', {
    active: metrics.activeTimers.size,
  });
  check(metrics.activeSubscriptions.size === CELL_COUNT, 'every cell owns one event subscription', {
    active: metrics.activeSubscriptions.size,
  });

  await wait(120);
  const tickingTimerKeys = [...metrics.timerTicks.values()].filter((count) => count > 0).length;
  check(tickingTimerKeys >= CELL_COUNT * 0.9, 'cell timers run while their components are alive', {
    ticking: tickingTimerKeys,
  });

  eventBus.emit();
  await wait(20);
  const subscribedKeys = [...metrics.subscriptionEvents.values()].filter(
    (count) => count === 1
  ).length;
  check(subscribedKeys === CELL_COUNT, 'cell subscriptions receive service-bus events', {
    subscribed: subscribedKeys,
  });

  const consumerA = metrics.serviceConsumers.get('a')?.deref();
  const consumerB = metrics.serviceConsumers.get('b')?.deref();
  check(
    consumerA?.harness === service && consumerB?.harness === service,
    'two injected components receive the same service singleton'
  );
  service.sharedState = 'shared-by-the-test';
  await flushRender();
  await wait(20);
  const consumerAElement = document.querySelector('[data-service-consumer="a"]');
  const consumerBElement = document.querySelector('[data-service-consumer="b"]');
  check(
    consumerAElement?.textContent.trim() === 'shared-by-the-test' &&
      consumerBElement?.textContent.trim() === 'shared-by-the-test',
    'one service state change is visible to both injected components',
    {
      a: consumerAElement?.textContent.trim(),
      b: consumerBElement?.textContent.trim(),
    }
  );
  metrics.serviceConsumers.clear();

  for (let warmup = 0; warmup < PERFORMANCE_WARMUP_ROUNDS; warmup += 1) {
    service.pulse = warmup + 1;
    await flushRender();
  }

  const selectiveSamples = [];
  for (let round = 0; round < 20; round += 1) {
    const beforePulseRenders = new Map(metrics.pulseRenderCounts);
    const startedAt = performance.now();
    service.pulse = 1000 + round;
    await flushRender();
    selectiveSamples.push(performance.now() - startedAt);

    const pulseDelta = countDelta(beforePulseRenders, metrics.pulseRenderCounts);
    const affectedKeys = [...pulseDelta.keys()].filter((key) => pulseDelta.get(key) === 1);
    const expectedKeys = new Set(alphaKeys);
    const exactlyCohort =
      affectedKeys.length === alphaKeys.length &&
      affectedKeys.every((key) => expectedKeys.has(key));
    check(exactlyCohort, `pulse change rebuilds only the cells that read it (round ${round + 1})`, {
      affected: affectedKeys.length,
      expected: alphaKeys.length,
      unexpected: affectedKeys.filter((key) => !expectedKeys.has(key)).slice(0, 10),
      missing: alphaKeys.filter((key) => !affectedKeys.includes(key)).slice(0, 10),
    });

    const pulseValues = [...document.querySelectorAll('.cell-pulse')].map((element) =>
      element.textContent.trim()
    );
    check(
      pulseValues.length === ALPHA_CELL_COUNT &&
        pulseValues.every((value) => value === String(1000 + round)),
      `alpha cohort DOM receives the pulse value (round ${round + 1})`,
      { actual: pulseValues.slice(0, 5), count: pulseValues.length }
    );
  }
  result.stats.selectiveUpdate = timingSummary(selectiveSamples);
  check(
    result.stats.selectiveUpdate.p95 <= limitMs,
    `selective update p95 is within ${limitMs}ms`,
    result.stats.selectiveUpdate
  );

  service.calcA = 101;
  service.calcB = 20;
  await flushRender();
  await wait(10);
  verifyComputedValues('changing calcA alone', 101, 20);

  service.calcA = 101;
  service.calcB = 202;
  await flushRender();
  await wait(10);
  verifyComputedValues('changing calcB alone', 101, 202);

  const broadSamples = [];
  const computedFailures = [];
  for (let round = 0; round < COMPUTED_CHANGE_ROUNDS; round += 1) {
    const calcA = 1 + ((round * 37) % 97);
    const calcB = 1 + ((round * 53) % 89);
    const beforeEvaluations = round < 5 ? new Map(metrics.evaluationCounts) : null;
    const startedAt = performance.now();
    service.calcA = calcA;
    service.calcB = calcB;
    await flushRender();
    broadSamples.push(performance.now() - startedAt);

    if (beforeEvaluations) {
      const delta = countDelta(beforeEvaluations, metrics.evaluationCounts);
      const plainKeys = cellElements().map((element) => `cell:${element.dataset.cellId}:plain`);
      const exactAllCells = plainKeys.every((key) => delta.get(key) === 1);
      if (!exactAllCells) {
        computedFailures.push({ round, kind: 'render-count', deltaSize: delta.size });
      }
    }

    const mismatches = [];
    for (const element of cellElements()) {
      const base = Number(element.dataset.base);
      if (element.dataset.derived !== `${base}:${calcA}:${calcB}`) {
        mismatches.push({ cellId: element.dataset.cellId, actual: element.dataset.derived });
        break;
      }
      if (element.dataset.cachedDerived !== `${base}@${calcA}+${calcB}`) {
        mismatches.push({ cellId: element.dataset.cellId, actual: element.dataset.cachedDerived });
        break;
      }
    }
    if (mismatches.length > 0) {
      computedFailures.push({ round, calcA, calcB, mismatch: mismatches[0] });
    }
  }
  result.stats.broadComputedUpdate = timingSummary(broadSamples);
  check(
    computedFailures.length === 0,
    `all ${COMPUTED_CHANGE_ROUNDS} computed updates are correct`,
    {
      failures: computedFailures.slice(0, 10),
    }
  );

  if (typeof globalThis.gc === 'function') {
    globalThis.gc();
    await wait(80);
  }
  const performanceSamples = [];
  for (let warmup = 0; warmup < 30; warmup += 1) {
    service.calcA = 1000 + warmup;
    service.calcB = 2000 + warmup;
    await flushRender();
  }
  for (let round = 0; round < 120; round += 1) {
    const calcA = 3000 + round;
    const calcB = 4000 + round;
    const startedAt = performance.now();
    service.calcA = calcA;
    service.calcB = calcB;
    await flushRender();
    performanceSamples.push(performance.now() - startedAt);
  }
  result.stats.performanceBenchmark = timingSummary(performanceSamples);
  check(
    result.stats.performanceBenchmark.median <= limitMs,
    `warmed 200-cell update median is within ${limitMs}ms`,
    result.stats.performanceBenchmark
  );

  const benchActiveCount = metrics.activeComponents;
  let emptyActiveCount = null;
  const switchFailures = [];

  for (let switchIndex = 1; switchIndex <= ROUTE_SWITCH_COUNT; switchIndex += 1) {
    const targetRoute = switchIndex % 2 === 1 ? 'empty' : 'bench';
    await router.transitionTo(targetRoute);
    if (targetRoute === 'bench') {
      await waitFor(() => cellElements().length === CELL_COUNT);
    } else {
      await waitFor(() => document.querySelector('[data-route="empty"]'));
    }
    await flushRender();
    await wait(35);

    if (targetRoute === 'empty' && emptyActiveCount === null) {
      emptyActiveCount = metrics.activeComponents;
    }

    const expectedActive = targetRoute === 'bench' ? benchActiveCount : emptyActiveCount;
    const expectedTimers = targetRoute === 'bench' ? CELL_COUNT : 0;
    const expectedSubscriptions = targetRoute === 'bench' ? CELL_COUNT : 0;

    if (metrics.activeComponents !== expectedActive) {
      switchFailures.push({
        switchIndex,
        route: targetRoute,
        metric: 'active-components',
        expected: expectedActive,
        actual: metrics.activeComponents,
      });
    }
    if (metrics.activeTimers.size !== expectedTimers) {
      switchFailures.push({
        switchIndex,
        route: targetRoute,
        metric: 'active-timers',
        expected: expectedTimers,
        actual: metrics.activeTimers.size,
      });
    }
    if (metrics.activeSubscriptions.size !== expectedSubscriptions) {
      switchFailures.push({
        switchIndex,
        route: targetRoute,
        metric: 'active-subscriptions',
        expected: expectedSubscriptions,
        actual: metrics.activeSubscriptions.size,
      });
    }

    if (switchIndex === 1) {
      const generationOneKeys = [...metrics.timerTicks.keys()].filter((key) =>
        key.startsWith('cell:g1-')
      );
      const timerTicksBefore = new Map(
        generationOneKeys.map((key) => [key, metrics.timerTicks.get(key) ?? 0])
      );
      const evaluationsBefore = new Map(
        [...metrics.evaluationCounts].filter(([key]) => key.startsWith('cell:g1-'))
      );
      await wait(120);
      const resumedTimers = generationOneKeys.filter(
        (key) => (metrics.timerTicks.get(key) ?? 0) > (timerTicksBefore.get(key) ?? 0)
      ).length;
      let evaluatedAfterDestroy = 0;
      for (const [key, count] of metrics.evaluationCounts) {
        if (key.startsWith('cell:g1-') && count > (evaluationsBefore.get(key) ?? 0)) {
          evaluatedAfterDestroy += 1;
        }
      }
      check(resumedTimers === 0, 'generation-one timers stop after their route tree is destroyed', {
        resumedTimers,
      });
      check(
        evaluatedAfterDestroy === 0,
        'generation-one computed properties are not evaluated after destruction',
        {
          evaluatedKeys: evaluatedAfterDestroy,
        }
      );
    }
  }

  check(
    switchFailures.length === 0,
    `${ROUTE_SWITCH_COUNT} route switches leave no component, timer, or subscription accumulation`,
    {
      failures: switchFailures.slice(0, 10),
      totalFailures: switchFailures.length,
    }
  );

  await router.transitionTo('empty');
  await waitFor(() => document.querySelector('[data-route="empty"]'));
  await flushRender();
  await wait(120);

  const evaluationSnapshot = new Map(metrics.evaluationCounts);
  const timerSnapshot = new Map(metrics.timerTicks);
  await wait(150);
  let evaluationGrowth = 0;
  for (const [key, count] of metrics.evaluationCounts) {
    if (count > (evaluationSnapshot.get(key) ?? 0)) evaluationGrowth += 1;
  }
  let timerGrowth = 0;
  for (const [key, count] of metrics.timerTicks) {
    if (count > (timerSnapshot.get(key) ?? 0)) timerGrowth += 1;
  }

  check(
    evaluationGrowth === 0,
    'no computed property is evaluated after the final tree destruction',
    {
      changedKeys: evaluationGrowth,
    }
  );
  check(timerGrowth === 0, 'no cell timer ticks after the final tree destruction', {
    changedKeys: timerGrowth,
  });
  check(metrics.activeComponents === emptyActiveCount, 'only the empty route remains active', {
    actual: metrics.activeComponents,
    expected: emptyActiveCount,
  });
  check(
    metrics.activeTimers.size === 0 && metrics.activeSubscriptions.size === 0,
    'all timers and subscriptions are released',
    {
      timers: metrics.activeTimers.size,
      subscriptions: metrics.activeSubscriptions.size,
    }
  );

  if (typeof globalThis.gc === 'function') {
    for (let gcRound = 0; gcRound < 10; gcRound += 1) {
      globalThis.gc();
      await wait(30);
    }
  }
  const retainedRoots = metrics.rootRefs.filter((rootRef) => rootRef.deref() !== undefined);
  const retainedGenerations = retainedRoots
    .map((rootRef) => rootRef.deref()?.generation)
    .filter((generation) => generation !== undefined);
  check(
    retainedRoots.length === 0,
    'no destroyed route root is retained after 100 switches and GC',
    {
      rootWeakRefs: metrics.rootRefs.length,
      retainedRoots,
      retainedGenerations,
    }
  );

  result.stats = {
    cellCount: CELL_COUNT,
    alphaCellCount: ALPHA_CELL_COUNT,
    routeSwitchCount: ROUTE_SWITCH_COUNT,
    computedChangeRounds: COMPUTED_CHANGE_ROUNDS,
    limitMs,
    initialInstrumentedBenchComponents: initialActiveComponents,
    stableBenchComponentCount: benchActiveCount,
    emptyComponentCount: emptyActiveCount,
    peakActiveComponents: metrics.peakActiveComponents,
    constructedComponentKeys: metrics.constructCounts.size,
    destroyedComponentKeys: metrics.destroyCounts.size,
    renderProbeKeys: metrics.renderCounts.size,
    evaluationProbeKeys: metrics.evaluationCounts.size,
    activeTimersAfterTeardown: metrics.activeTimers.size,
    activeSubscriptionsAfterTeardown: metrics.activeSubscriptions.size,
    routeRootWeakRefs: metrics.rootRefs.length,
    retainedRouteRoots: retainedRoots.length,
    retainedGenerations,
    selectiveUpdate: result.stats.selectiveUpdate,
    broadComputedUpdate: result.stats.broadComputedUpdate,
    performanceBenchmark: result.stats.performanceBenchmark,
  };

  result.finishedAt = new Date().toISOString();
  result.ok = result.checks.every((checkEntry) => checkEntry.pass) && !result.error;
  result.status = result.ok ? 'completed' : 'failed';
  publishResult();
}

run().catch(fail);
