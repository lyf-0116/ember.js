# Reactive lifecycle acceptance workload

This is a browser-level acceptance workload for the Ember primitives used by a
large route tree: fine-grained tracked invalidation, service singletons,
destroyable timers/subscriptions, cached getters, and router teardown.

The workload renders 253 instrumented tree components under one `/bench`
route, plus a `ServicePair` and two `ServiceConsumer` probe components. The
tree has four nested component levels: 2 sections, 10 panels, 40 rows, and
200 leaf cells. A separate `/empty` route is used for repeated route
transitions.

## Run

From the repository root, install workspace dependencies once:

```sh
pnpm install --frozen-lockfile
```

Then run the headless Chrome check:

```sh
pnpm test:reactive-lifecycle
```

The runner starts the repository Vite configuration on `127.0.0.1:5197` in
`production` mode by default. This avoids the repository-only
`VM_LOCAL_DEV` debug branding that can retain extra Glimmer debugging
references in a development page. Set
`REACTIVE_LIFECYCLE_VITE_MODE=development` to opt back into the repository's
normal test-server mode. The runner launches system Chrome with remote
debugging and `--expose-gc`, loads
`tests/reactive-lifecycle/acceptance.html`, and exits non-zero if any
assertion or performance gate fails.

The page can also be opened manually while the root Vite development server
is running:

```sh
pnpm start
# open http://127.0.0.1:5173/tests/reactive-lifecycle/acceptance.html
```

Use `REACTIVE_LIFECYCLE_PORT`, `REACTIVE_LIFECYCLE_DEBUG_PORT`,
`REACTIVE_LIFECYCLE_TIMEOUT_MS`, or `CHROME_BIN` to override the runner
defaults. Add `?limit=<milliseconds>` to the page URL to override the update
budget.

## What it verifies

- Changing `harness.pulse` invalidates only the 40 alpha-cohort cells that
  read it. Each alpha cell exposes a cached `pulseProbe` getter that records
  one template evaluation per pulse-driven render; the check compares those
  deltas and verifies the rendered pulse values. Cells outside the cohort do
  not read `pulse` and have no pulse-probe delta.
- Two injected `ServiceConsumer` components receive the same
  `service:harness` instance and both observe the same service state change.
- Plain getters and `@cached` getters depending on `calcA` and `calcB` update
  immediately when either dependency changes. The check performs 500
  sequential updates and compares all 200 cells' DOM values after every
  update.
- Each cell owns one `setInterval` and one event-bus subscription. A
  `registerDestructor` callback clears the interval, unsubscribes, and
  decrements the active component count.
- The runner performs 100 alternating `/bench` and `/empty` transitions.
  After every transition it checks the active component, timer, and
  subscription counts for the target route. It also waits after the first
  destruction and verifies that generation-one timer ticks and computed
  evaluations do not grow. The final WeakRef check is a supplementary GC
  observation; the hard no-accumulation gate is the exact active-component,
  timer, and subscription count after every transition and teardown.
- After the final teardown, the runner waits, forces repeated V8 garbage
  collection, and checks that all route-root `WeakRef`s are collected.
- The selective update reports timing percentiles. The warmed 200-cell
  computed benchmark reports min/median/p95/p99/max for the
  update-to-render-settled interval; its automatic gate is a median at or
  below 8ms, while the tail percentiles remain in the JSON summary for
  regression analysis.

The check prints a JSON summary between
`__REACTIVE_LIFECYCLE_RESULT_START__` and
`__REACTIVE_LIFECYCLE_RESULT_END__`. It is an executable regression
workload rather than a replacement for the QUnit suites under
`packages/ember/tests` and `packages/@ember/*/tests`.

The scenario stays on the supported Ember boundaries that correspond to the
reported failures: tracked properties are read by the templates and getters
that depend on them, external timers and subscriptions are released through
`registerDestructor`, services are registered once on the same owner and
injected with `@service`, and computed values use tracked getters or
`@cached` without a manually invalidated cache. With those boundaries, a
change to `pulse` only invalidates the 40 cells that read it, route teardown
releases every timer/subscription, and dependency changes update computed
output in the same render pass.
