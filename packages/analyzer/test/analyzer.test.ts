import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  createComponentNodeId,
  createFileNodeId,
  normalizePath,
} from '../../shared/src/index';

import { scanCodebase } from '../src/index';

const FIXTURES_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

describe('scanCodebase', () => {
  it('detects component usage and import edges in a Vite-style app', async () => {
    const rootPath = path.join(FIXTURES_ROOT, 'sample-app');
    const graph = await scanCodebase({ rootPath });

    const normalizedRoot = normalizePath(rootPath);
    const appPath = normalizePath(path.join(normalizedRoot, 'src/App.tsx'));
    const dashboardPath = normalizePath(path.join(normalizedRoot, 'src/components/Dashboard.tsx'));
    const toolbarPath = normalizePath(path.join(normalizedRoot, 'src/components/Toolbar.tsx'));
    const userCardPath = normalizePath(path.join(normalizedRoot, 'src/components/UserCard.tsx'));
    const formatPath = normalizePath(path.join(normalizedRoot, 'src/lib/format.ts'));

    expect(graph.metadata.entryPoints).toContain(
      normalizePath(path.join(normalizedRoot, 'src/main.tsx')),
    );
    expect(graph.nodes.some((node) => node.id === createComponentNodeId(appPath, 'App'))).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'uses' &&
          edge.from === createComponentNodeId(appPath, 'App') &&
          edge.to === createComponentNodeId(dashboardPath, 'Dashboard'),
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'uses' &&
          edge.from === createComponentNodeId(appPath, 'App') &&
          edge.to === createComponentNodeId(userCardPath, 'UserCard'),
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'uses' &&
          edge.from === createComponentNodeId(dashboardPath, 'Dashboard') &&
          edge.to === createComponentNodeId(toolbarPath, 'Toolbar'),
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'imports' &&
          edge.from === createFileNodeId(appPath) &&
          edge.to === createFileNodeId(formatPath),
      ),
    ).toBe(true);

    const dashboardUsageEdge = graph.edges.find(
      (edge) =>
        edge.kind === 'uses' &&
        edge.from === createComponentNodeId(appPath, 'App') &&
        edge.to === createComponentNodeId(dashboardPath, 'Dashboard'),
    );

    expect(dashboardUsageEdge?.instances).toHaveLength(1);
    expect(dashboardUsageEdge?.instances?.[0]?.props).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'title',
          valueKind: 'expression',
        }),
      ]),
    );

    const dashboardNode = graph.nodes.find(
      (node) => node.id === createComponentNodeId(dashboardPath, 'Dashboard'),
    );

    expect(dashboardNode?.hooks?.states).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'count',
          setterName: 'setCount',
        }),
      ]),
    );
    expect(dashboardNode?.hooks?.memos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'titleLabel',
        }),
      ]),
    );
    expect(dashboardNode?.hooks?.contexts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'theme',
          contextName: 'ThemeContext',
        }),
      ]),
    );
    expect(dashboardNode?.hooks?.effects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dependencies: expect.arrayContaining(['titleLabel']),
          writes: expect.arrayContaining(['setCount']),
        }),
      ]),
    );
    expect(dashboardNode?.hooks?.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: 'state:count',
          to: 'memo:titleLabel',
          kind: 'read',
        }),
        expect.objectContaining({
          from: 'context:theme',
          to: 'memo:titleLabel',
          kind: 'dependency',
        }),
        expect.objectContaining({
          from: 'memo:titleLabel',
          to: expect.stringMatching(/^effect:/),
          kind: 'dependency',
        }),
        expect.objectContaining({
          from: expect.stringMatching(/^effect:/),
          to: 'state:count',
          kind: 'write',
        }),
      ]),
    );
  });

  it('resolves aliased imports through a barrel file when TypeScript can follow them', async () => {
    const rootPath = path.join(FIXTURES_ROOT, 'alias-app');
    const graph = await scanCodebase({ rootPath });

    const normalizedRoot = normalizePath(rootPath);
    const appPath = normalizePath(path.join(normalizedRoot, 'src/App.tsx'));
    const headerPath = normalizePath(path.join(normalizedRoot, 'src/components/Header.tsx'));
    const panelPath = normalizePath(path.join(normalizedRoot, 'src/features/Panel.tsx'));
    const barrelPath = normalizePath(path.join(normalizedRoot, 'src/features/index.ts'));

    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'uses' &&
          edge.from === createComponentNodeId(appPath, 'App') &&
          edge.to === createComponentNodeId(headerPath, 'Header'),
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'uses' &&
          edge.from === createComponentNodeId(appPath, 'App') &&
          edge.to === createComponentNodeId(panelPath, 'Panel'),
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'imports' &&
          edge.from === createFileNodeId(appPath) &&
          edge.to === createFileNodeId(barrelPath),
      ),
    ).toBe(true);
  });
});
