# Codebase Atlas User Guide (English)

## 1. What Codebase Atlas Is

Codebase Atlas helps you inspect the structure of a React + TypeScript frontend codebase.

It is designed for:

- large codebases
- Vite-based React projects
- local or intranet environments
- development-time analysis only

It does not modify the scanned application code.

## 2. What You Can See Right Now

### Static structure

You can see:

- which files import which files
- which React components render which other components
- repeated JSX usage instances for a component
- prop names and simple static value summaries at JSX call sites
- basic hook relationships for `useState`, `useEffect`, `useMemo`, and `useContext`
- likely entry points in a Vite app
- unresolved edges when the analyzer cannot fully resolve a symbol

### Viewer interactions

In the viewer, you can:

- search by component name or file path
- switch between Graph and Tree views
- filter nodes by `component`, `file`, or `both`
- focus on a selected node and its nearby neighbors
- inspect incoming and outgoing edges in the details panel
- inspect a selected component's usage instances
- inspect hook summaries and basic hook links for a selected component

## 3. What You Cannot See Yet

The current MVP does not yet provide deep behavioral analysis.

You cannot yet reliably see:

- runtime-resolved prop values for every usage
- a full function call graph
- full `useEffect` execution order
- reducer flow analysis
- full context update chains

The runtime package includes an early render tracing scaffold, but it is not yet a complete interactive overlay system.

## 4. Project Setup

From the repo root:

```sh
cd /path/to/codebase-atlas
```

Install dependencies:

```sh
npx pnpm install
```

Build the workspace:

```sh
npx pnpm -r build
```

Run analyzer tests:

```sh
npx pnpm --filter @codebase-atlas/analyzer test
```

## 5. Scan a Target App

Use any external React + TypeScript target app. In your current setup, `atlas-dummy-app` is a sibling folder next to `codebase-atlas`.

Scan it:

```sh
node packages/cli/dist/index.cjs scan ../atlas-dummy-app
```

This writes:

- `../atlas-dummy-app/.codebase-atlas/graph.json`

Typical output:

- files scanned
- components detected
- total edges
- unresolved imports

## 6. Open the Viewer

Build the viewer if needed:

```sh
npx pnpm --filter @codebase-atlas/viewer run build
```

Start the local viewer server:

```sh
node packages/cli/dist/index.cjs view ../atlas-dummy-app --no-open
```

Then open:

- [http://127.0.0.1:4310](http://127.0.0.1:4310)

## 7. How to Read the Graph

### File nodes

These represent source files. Import edges connect file nodes.

### Component nodes

These represent React components the analyzer detected. Usage edges connect component nodes.

### Unresolved nodes

These appear when the analyzer cannot fully trace an import or symbol. They are useful as hints, not as exact proof.

## 8. Safety Notes

- The scanner never executes user code.
- The tool does not call external services.
- No telemetry or analytics are included.
- It is safe for air-gapped and intranet usage.

## 9. Current Best Next Improvement

If you want deeper insight next, the highest-value enhancement is:

1. per-usage prop extraction at JSX call sites
2. hook-aware state and effect flow modeling
3. wiring runtime render traces into the viewer
