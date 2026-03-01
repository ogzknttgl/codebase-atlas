# Codebase Atlas

Codebase Atlas is a local-only developer tool for React + TypeScript frontend codebases. It builds a best-effort static atlas of files and components, then serves a local viewer to explore that graph.

No code is executed during scanning. No data leaves the machine.

## What It Does Today

- Scans `.ts` and `.tsx` files with `ts-morph`
- Detects function and arrow-function React components
- Builds:
  - file import graph
  - component usage graph from JSX
  - JSX call-site prop summaries (prop name + simple value kind/preview)
  - basic hook flow metadata for `useState`, `useEffect`, `useMemo`, and `useContext`
  - Vite-style entry point hints (`main.ts`, `main.tsx`, `src/main.ts`, `src/main.tsx`)
- Resolves TypeScript path aliases when `tsconfig.json` is present
- Follows simple barrel re-exports when TypeScript can resolve them
- Serves a local viewer with graph view, tree view, search, filters, and details

## Important Limits

Current MVP is structural, not full behavioral tracing.

- Reused component call sites: you can see where a component is used, but you cannot yet inspect the exact prop values passed at each usage site.
- Reused component call sites: you can now inspect prop names and simple static value previews, but not full runtime-resolved values.
- Function flow: regular function-to-function call graphs are not yet modeled.
- `useEffect` flow: basic dependencies, reads, and state writes are extracted, but not full execution order.
- State flow: `useState`, `useMemo`, and `useContext` are connected in a basic static graph, but reducers and deeper context propagation are not yet modeled.
- Runtime tracing: the runtime package is only a light scaffold for future work. It can emit basic render events and prop-diff hints, but it does not yet provide a full overlay workflow in the viewer.

## Recommended Local Workflow

Because the CLI is currently bundled as CommonJS for compatibility, the most reliable way to run it is through Node after build.

```sh
npx pnpm install
npx pnpm -r build
node packages/cli/dist/index.cjs scan ../your-target-app
node packages/cli/dist/index.cjs view ../your-target-app --no-open
```

Then open:

- [http://127.0.0.1:4310](http://127.0.0.1:4310)

## Documentation

- English guide: [docs/USER_GUIDE.en.md](./docs/USER_GUIDE.en.md)
- Turkce kilavuz: [docs/USER_GUIDE.tr.md](./docs/USER_GUIDE.tr.md)

## Repository Layout

```text
codebase-atlas/
  packages/
    analyzer/
    cli/
    runtime/
    shared/
    viewer/
  docs/
```

## Validation Status

- Analyzer tests pass locally with `vitest`
- `scan` works against the external dummy app
- Viewer production build succeeds

The local HTTP server for `view` was not fully exercised inside the sandbox because this environment blocks binding to `127.0.0.1`, but it should run normally on a local machine.
