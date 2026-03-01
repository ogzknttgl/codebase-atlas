import {
  startTransition,
  useDeferredValue,
  useEffect,
  useState,
  type ChangeEvent,
} from 'react';

import type {
  AtlasEdge,
  AtlasHookAnalysis,
  AtlasNode,
  AtlasUsageInstance,
  CodebaseAtlasGraph,
} from '../../shared/src/index';

type ViewMode = 'graph' | 'tree';
type FilterMode = 'all' | 'component' | 'file';

interface LayoutPosition {
  x: number;
  y: number;
}

export function App() {
  const [graph, setGraph] = useState<CodebaseAtlasGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('graph');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusDepth, setFocusDepth] = useState(2);
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  useEffect(() => {
    void loadInitialGraph()
      .then((nextGraph) => {
        setGraph(nextGraph);
        setSelectedNodeId(nextGraph.nodes[0]?.id ?? null);
      })
      .catch((nextError: unknown) => {
        setError(nextError instanceof Error ? nextError.message : 'Unable to load graph');
      })
      .finally(() => setLoading(false));
  }, []);

  const allNodes = graph?.nodes ?? [];
  const allEdges = graph?.edges ?? [];
  const visibleByKind = allNodes.filter((node) => {
    if (filterMode === 'all') {
      return true;
    }
    return node.kind === filterMode;
  });
  const filteredNodeIdSet = new Set(visibleByKind.map((node) => node.id));
  const visibleEdgesByKind = allEdges.filter(
    (edge) => filteredNodeIdSet.has(edge.from) && filteredNodeIdSet.has(edge.to),
  );
  const visibleNodeIds = selectedNodeId
    ? collectFocusNodeIds(selectedNodeId, visibleEdgesByKind, focusDepth)
    : filteredNodeIdSet;
  const visibleNodes = visibleByKind.filter((node) => visibleNodeIds.has(node.id));
  const visibleNodeIdSet = new Set(visibleNodes.map((node) => node.id));
  const visibleEdges = visibleEdgesByKind.filter(
    (edge) => visibleNodeIdSet.has(edge.from) && visibleNodeIdSet.has(edge.to),
  );

  const sortedSearchResults = allNodes
    .filter((node) => {
      if (!deferredQuery) {
        return true;
      }
      return (
        node.label.toLowerCase().includes(deferredQuery) ||
        node.filePath?.toLowerCase().includes(deferredQuery)
      );
    })
    .filter((node) => (filterMode === 'all' ? true : node.kind === filterMode))
    .slice(0, 30);

  const selectedNode = allNodes.find((node) => node.id === selectedNodeId) ?? null;
  const selectedOutgoing = visibleEdges.filter((edge) => edge.from === selectedNodeId);
  const selectedIncoming = visibleEdges.filter((edge) => edge.to === selectedNodeId);
  const selectedUsageEdges =
    selectedNode?.kind === 'component'
      ? selectedIncoming.filter((edge) => edge.kind === 'uses')
      : [];
  const selectedHookAnalysis = selectedNode?.kind === 'component' ? selectedNode.hooks : undefined;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="panel hero">
          <p className="eyebrow">Codebase Atlas</p>
          <h1>Static codebase mapping for large React TypeScript apps.</h1>
          <p className="muted">
            Best-effort analysis only. The scanner never executes application code and never
            leaves the local machine.
          </p>
        </div>

        <div className="panel controls">
          <label className="field">
            <span>Search</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Component or file"
            />
          </label>

          <div className="segmented">
            <button
              className={viewMode === 'graph' ? 'active' : ''}
              onClick={() => setViewMode('graph')}
              type="button"
            >
              Graph
            </button>
            <button
              className={viewMode === 'tree' ? 'active' : ''}
              onClick={() => setViewMode('tree')}
              type="button"
            >
              Tree
            </button>
          </div>

          <div className="segmented">
            <button
              className={filterMode === 'all' ? 'active' : ''}
              onClick={() => setFilterMode('all')}
              type="button"
            >
              Both
            </button>
            <button
              className={filterMode === 'component' ? 'active' : ''}
              onClick={() => setFilterMode('component')}
              type="button"
            >
              Components
            </button>
            <button
              className={filterMode === 'file' ? 'active' : ''}
              onClick={() => setFilterMode('file')}
              type="button"
            >
              Files
            </button>
          </div>

          <label className="field">
            <span>Focus depth</span>
            <input
              min={1}
              max={5}
              type="range"
              value={focusDepth}
              onChange={(event) => setFocusDepth(Number.parseInt(event.target.value, 10))}
            />
            <strong>{focusDepth}</strong>
          </label>

          <label className="upload">
            <span>Load graph.json</span>
            <input
              accept=".json,application/json"
              onChange={handleFileUpload(setGraph, setError, setSelectedNodeId)}
              type="file"
            />
          </label>
        </div>

        <div className="panel list-panel">
          <div className="section-header">
            <h2>Matches</h2>
            <span>{sortedSearchResults.length}</span>
          </div>
          <div className="list">
            {sortedSearchResults.map((node) => (
              <button
                key={node.id}
                className={node.id === selectedNodeId ? 'list-item active' : 'list-item'}
                onClick={() =>
                  startTransition(() => {
                    setSelectedNodeId(node.id);
                  })
                }
                type="button"
              >
                <strong>{node.label}</strong>
                <span>{node.kind}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      <main className="workspace">
        <section className="panel stage">
          {loading ? <div className="status">Loading graph…</div> : null}
          {error ? <div className="status error">{error}</div> : null}
          {!loading && !error && graph ? (
            viewMode === 'graph' ? (
              <GraphCanvas
                edges={visibleEdges}
                nodes={visibleNodes}
                selectedNodeId={selectedNodeId}
                onSelectNode={(nodeId) =>
                  startTransition(() => {
                    setSelectedNodeId(nodeId);
                  })
                }
              />
            ) : (
              <TreePanel
                edges={visibleEdges}
                nodes={visibleNodes}
                selectedNodeId={selectedNodeId}
                onSelectNode={(nodeId) =>
                  startTransition(() => {
                    setSelectedNodeId(nodeId);
                  })
                }
              />
            )
          ) : null}
        </section>

        <section className="details-column">
          <div className="panel metrics">
            <div>
              <span>Files</span>
              <strong>{graph?.metadata.filesScanned ?? 0}</strong>
            </div>
            <div>
              <span>Components</span>
              <strong>{graph?.metadata.componentsDetected ?? 0}</strong>
            </div>
            <div>
              <span>Edges</span>
              <strong>{graph?.metadata.edgesDetected ?? 0}</strong>
            </div>
            <div>
              <span>Unresolved</span>
              <strong>{graph?.metadata.unresolvedImports ?? 0}</strong>
            </div>
          </div>

          <div className="panel details">
            <div className="section-header">
              <h2>Node details</h2>
              {selectedNode ? <span>{selectedNode.kind}</span> : null}
            </div>

            {selectedNode ? (
              <>
                <h3>{selectedNode.label}</h3>
                {selectedNode.filePath ? <p>{selectedNode.filePath}</p> : null}
                <div className="chips">
                  {selectedNode.exportName ? <span>{selectedNode.exportName}</span> : null}
                  {selectedNode.entry ? <span>entry point</span> : null}
                  {selectedNode.unresolved ? <span>unresolved</span> : null}
                  {selectedHookAnalysis ? <span>hooks: {countHookItems(selectedHookAnalysis)}</span> : null}
                  {selectedNode.position ? (
                    <span>
                      {selectedNode.position.line}:{selectedNode.position.column}
                    </span>
                  ) : null}
                </div>

                {selectedNode.kind === 'component' ? (
                  <div className="edge-group">
                    <h4>Usage Instances</h4>
                    {selectedUsageEdges.length ? (
                      <UsageInstancesPanel
                        edges={selectedUsageEdges}
                        nodes={allNodes}
                        onSelectNode={(nodeId) =>
                          startTransition(() => {
                            setSelectedNodeId(nodeId);
                          })
                        }
                      />
                    ) : (
                      <p className="muted">No recorded usage instances for this component.</p>
                    )}
                  </div>
                ) : null}

                {selectedNode.kind === 'component' ? (
                  <div className="edge-group">
                    <h4>Hook Flow</h4>
                    {selectedHookAnalysis && countHookItems(selectedHookAnalysis) ? (
                      <HookFlowPanel hooks={selectedHookAnalysis} />
                    ) : (
                      <p className="muted">No React hook activity detected in this component.</p>
                    )}
                  </div>
                ) : null}

                <div className="edge-group">
                  <h4>Uses / Imports</h4>
                  {selectedOutgoing.length ? (
                    selectedOutgoing.map((edge) => (
                      <button
                        key={edge.id}
                        className="edge-link"
                        onClick={() =>
                          startTransition(() => {
                            setSelectedNodeId(edge.to);
                          })
                        }
                        type="button"
                      >
                        <span>{edge.kind}</span>
                        <strong>{findNodeLabel(allNodes, edge.to)}</strong>
                      </button>
                    ))
                  ) : (
                    <p className="muted">No outgoing edges in the current view.</p>
                  )}
                </div>

                <div className="edge-group">
                  <h4>Used By</h4>
                  {selectedIncoming.length ? (
                    selectedIncoming.map((edge) => (
                      <button
                        key={edge.id}
                        className="edge-link"
                        onClick={() =>
                          startTransition(() => {
                            setSelectedNodeId(edge.from);
                          })
                        }
                        type="button"
                      >
                        <span>{edge.kind}</span>
                        <strong>{findNodeLabel(allNodes, edge.from)}</strong>
                      </button>
                    ))
                  ) : (
                    <p className="muted">No incoming edges in the current view.</p>
                  )}
                </div>
              </>
            ) : (
              <p className="muted">Select a node to inspect its neighbors.</p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function GraphCanvas({
  edges,
  nodes,
  selectedNodeId,
  onSelectNode,
}: {
  edges: AtlasEdge[];
  nodes: AtlasNode[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}) {
  const positions = buildLayout(nodes, edges, selectedNodeId);
  const width = Math.max(960, Math.max(...Object.values(positions).map((point) => point.x), 0) + 220);
  const height = Math.max(
    640,
    Math.max(...Object.values(positions).map((point) => point.y), 0) + 140,
  );

  return (
    <div className="graph-frame">
      <svg viewBox={`0 0 ${width} ${height}`} className="graph">
        <defs>
          <marker
            id="arrow-head"
            markerWidth="10"
            markerHeight="10"
            refX="8"
            refY="3"
            orient="auto"
          >
            <path d="M0,0 L0,6 L9,3 z" fill="#64748b" />
          </marker>
        </defs>

        {edges.map((edge) => {
          const from = positions[edge.from];
          const to = positions[edge.to];
          if (!from || !to) {
            return null;
          }

          return (
            <line
              key={edge.id}
              x1={from.x + 152}
              y1={from.y + 26}
              x2={to.x}
              y2={to.y + 26}
              className={edge.kind === 'uses' ? 'edge uses-edge' : 'edge imports-edge'}
              markerEnd="url(#arrow-head)"
            />
          );
        })}

        {nodes.map((node) => {
          const point = positions[node.id];
          if (!point) {
            return null;
          }

          return (
            <g
              key={node.id}
              className={node.id === selectedNodeId ? 'node is-selected' : 'node'}
              onClick={() => onSelectNode(node.id)}
              transform={`translate(${point.x}, ${point.y})`}
            >
              <rect rx="16" ry="16" width="152" height="52" />
              <text x="16" y="24">
                {node.label}
              </text>
              <text x="16" y="40" className="node-meta">
                {node.kind}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function TreePanel({
  edges,
  nodes,
  selectedNodeId,
  onSelectNode,
}: {
  edges: AtlasEdge[];
  nodes: AtlasNode[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}) {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, string[]>();
  const incoming = new Map<string, number>();

  for (const node of nodes) {
    children.set(node.id, []);
    incoming.set(node.id, 0);
  }

  for (const edge of edges) {
    children.set(edge.from, [...(children.get(edge.from) ?? []), edge.to]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }

  const roots = nodes
    .filter((node) => node.entry)
    .map((node) => node.id)
    .concat(nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0).map((node) => node.id))
    .filter((value, index, array) => array.indexOf(value) === index);

  return (
    <div className="tree-frame">
      {roots.length ? (
        roots.map((rootId) => (
          <TreeBranch
            key={rootId}
            children={children}
            nodeId={rootId}
            nodeMap={nodeMap}
            onSelectNode={onSelectNode}
            selectedNodeId={selectedNodeId}
            seen={new Set<string>()}
          />
        ))
      ) : (
        <p className="muted">No tree roots found for the current filter.</p>
      )}
    </div>
  );
}

function TreeBranch({
  children,
  nodeId,
  nodeMap,
  onSelectNode,
  selectedNodeId,
  seen,
}: {
  children: Map<string, string[]>;
  nodeId: string;
  nodeMap: Map<string, AtlasNode>;
  onSelectNode: (nodeId: string) => void;
  selectedNodeId: string | null;
  seen: Set<string>;
}) {
  if (seen.has(nodeId)) {
    return null;
  }

  const nextSeen = new Set(seen);
  nextSeen.add(nodeId);
  const node = nodeMap.get(nodeId);
  if (!node) {
    return null;
  }

  return (
    <div className="tree-branch">
      <button
        className={node.id === selectedNodeId ? 'tree-node active' : 'tree-node'}
        onClick={() => onSelectNode(node.id)}
        type="button"
      >
        <strong>{node.label}</strong>
        <span>{node.kind}</span>
      </button>
      <div className="tree-children">
        {(children.get(nodeId) ?? []).map((childId) => (
          <TreeBranch
            key={`${nodeId}:${childId}`}
            children={children}
            nodeId={childId}
            nodeMap={nodeMap}
            onSelectNode={onSelectNode}
            selectedNodeId={selectedNodeId}
            seen={nextSeen}
          />
        ))}
      </div>
    </div>
  );
}

function UsageInstancesPanel({
  edges,
  nodes,
  onSelectNode,
}: {
  edges: AtlasEdge[];
  nodes: AtlasNode[];
  onSelectNode: (nodeId: string) => void;
}) {
  const instances = edges
    .flatMap((edge) =>
      (edge.instances ?? []).map((instance) => ({
        edge,
        instance,
      })),
    )
    .sort(
      (left, right) =>
        left.instance.position.line - right.instance.position.line ||
        left.instance.position.column - right.instance.position.column,
    );

  return (
    <div className="detail-stack">
      {instances.map(({ edge, instance }) => (
        <div key={buildUsageInstanceKey(edge, instance)} className="detail-card">
          <button className="edge-link compact" onClick={() => onSelectNode(edge.from)} type="button">
            <span>used by</span>
            <strong>{findNodeLabel(nodes, edge.from)}</strong>
          </button>
          <p className="mono">
            {instance.filePath}:{instance.position.line}:{instance.position.column}
          </p>
          {instance.props.length ? (
            <div className="prop-list">
              {instance.props.map((prop) => (
                <span key={`${instance.position.line}:${prop.name}`} className="prop-pill">
                  <strong>{prop.name}</strong>
                  <em>{prop.valueKind}</em>
                  <code>{prop.valuePreview}</code>
                </span>
              ))}
            </div>
          ) : (
            <p className="muted">No explicit JSX props on this usage.</p>
          )}
        </div>
      ))}
    </div>
  );
}

function HookFlowPanel({ hooks }: { hooks: AtlasHookAnalysis }) {
  return (
    <div className="detail-stack">
      {hooks.states.length ? (
        <div className="detail-card">
          <h5>State</h5>
          {hooks.states.map((state) => (
            <div key={state.name} className="hook-row">
              <strong>{state.name}</strong>
              <span>{state.setterName ?? 'setter unknown'}</span>
              {state.initialValue ? <code>{state.initialValue}</code> : null}
            </div>
          ))}
        </div>
      ) : null}

      {hooks.memos.length ? (
        <div className="detail-card">
          <h5>Memo</h5>
          {hooks.memos.map((memo) => (
            <div key={memo.name} className="hook-row block">
              <strong>{memo.name}</strong>
              <span>deps: {memo.dependencies.join(', ') || 'none'}</span>
              <span>reads: {memo.reads.join(', ') || 'none'}</span>
            </div>
          ))}
        </div>
      ) : null}

      {hooks.contexts.length ? (
        <div className="detail-card">
          <h5>Context</h5>
          {hooks.contexts.map((context) => (
            <div key={context.name} className="hook-row">
              <strong>{context.name}</strong>
              <span>{context.contextName}</span>
            </div>
          ))}
        </div>
      ) : null}

      {hooks.effects.length ? (
        <div className="detail-card">
          <h5>Effects</h5>
          {hooks.effects.map((effect) => (
            <div key={effect.name} className="hook-row block">
              <strong>effect@{effect.name}</strong>
              <span>deps: {effect.dependencies.join(', ') || 'none'}</span>
              <span>reads: {effect.reads.join(', ') || 'none'}</span>
              <span>writes: {effect.writes.join(', ') || 'none'}</span>
            </div>
          ))}
        </div>
      ) : null}

      {hooks.links.length ? (
        <div className="detail-card">
          <h5>Hook Links</h5>
          {hooks.links.map((link) => (
            <div key={`${link.from}:${link.to}:${link.kind}`} className="hook-link-row">
              <code>{link.from}</code>
              <span>{link.kind}</span>
              <code>{link.to}</code>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

async function loadInitialGraph(): Promise<CodebaseAtlasGraph> {
  const response = await fetch('/api/graph', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Unable to load /api/graph (${response.status})`);
  }
  return response.json() as Promise<CodebaseAtlasGraph>;
}

function handleFileUpload(
  setGraph: (graph: CodebaseAtlasGraph) => void,
  setError: (message: string | null) => void,
  setSelectedNodeId: (nodeId: string | null) => void,
) {
  return async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const nextGraph = JSON.parse(text) as CodebaseAtlasGraph;
      setGraph(nextGraph);
      setSelectedNodeId(nextGraph.nodes[0]?.id ?? null);
      setError(null);
    } catch {
      setError('The selected file is not valid graph JSON.');
    }
  };
}

function collectFocusNodeIds(
  startId: string,
  edges: AtlasEdge[],
  depth: number,
): Set<string> {
  const adjacency = new Map<string, Set<string>>();

  for (const edge of edges) {
    adjacency.set(edge.from, new Set([...(adjacency.get(edge.from) ?? []), edge.to]));
    adjacency.set(edge.to, new Set([...(adjacency.get(edge.to) ?? []), edge.from]));
  }

  const visited = new Set<string>([startId]);
  const queue: Array<{ depth: number; id: string }> = [{ depth: 0, id: startId }];

  while (queue.length) {
    const current = queue.shift()!;
    if (current.depth >= depth) {
      continue;
    }

    for (const neighbor of adjacency.get(current.id) ?? []) {
      if (visited.has(neighbor)) {
        continue;
      }
      visited.add(neighbor);
      queue.push({ depth: current.depth + 1, id: neighbor });
    }
  }

  return visited;
}

function buildLayout(
  nodes: AtlasNode[],
  edges: AtlasEdge[],
  selectedNodeId: string | null,
): Record<string, LayoutPosition> {
  const positions: Record<string, LayoutPosition> = {};
  const directed = new Map<string, string[]>();
  const incoming = new Map<string, number>();

  for (const node of nodes) {
    directed.set(node.id, []);
    incoming.set(node.id, 0);
  }

  for (const edge of edges) {
    directed.set(edge.from, [...(directed.get(edge.from) ?? []), edge.to]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }

  const roots = selectedNodeId
    ? [selectedNodeId]
    : nodes
        .filter((node) => node.entry)
        .map((node) => node.id)
        .concat(nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0).map((node) => node.id))
        .filter((value, index, array) => array.indexOf(value) === index);

  const levels = new Map<string, number>();
  const queue = roots.map((id) => ({ id, level: 0 }));

  for (const root of roots) {
    levels.set(root, 0);
  }

  while (queue.length) {
    const current = queue.shift()!;
    for (const nextId of directed.get(current.id) ?? []) {
      const nextLevel = current.level + 1;
      if ((levels.get(nextId) ?? Number.POSITIVE_INFINITY) <= nextLevel) {
        continue;
      }
      levels.set(nextId, nextLevel);
      queue.push({ id: nextId, level: nextLevel });
    }
  }

  let maxLevel = 0;
  for (const node of nodes) {
    if (!levels.has(node.id)) {
      levels.set(node.id, maxLevel + 1);
    }
    maxLevel = Math.max(maxLevel, levels.get(node.id) ?? 0);
  }

  const buckets: AtlasNode[][] = [];
  for (let index = 0; index <= maxLevel + 1; index += 1) {
    buckets[index] = [];
  }

  for (const node of [...nodes].sort((left, right) => left.label.localeCompare(right.label))) {
    const level = levels.get(node.id) ?? 0;
    buckets[level].push(node);
  }

  buckets.forEach((bucket, level) => {
    bucket.forEach((node, index) => {
      positions[node.id] = {
        x: 48 + level * 214,
        y: 52 + index * 92,
      };
    });
  });

  return positions;
}

function findNodeLabel(nodes: AtlasNode[], nodeId: string): string {
  return nodes.find((node) => node.id === nodeId)?.label ?? nodeId;
}

function countHookItems(hooks: AtlasHookAnalysis): number {
  return (
    hooks.states.length +
    hooks.effects.length +
    hooks.memos.length +
    hooks.contexts.length +
    hooks.links.length
  );
}

function buildUsageInstanceKey(edge: AtlasEdge, instance: AtlasUsageInstance): string {
  return [
    edge.id,
    instance.position.line,
    instance.position.column,
    instance.props.map((prop) => `${prop.name}:${prop.valueKind}`).join('|'),
  ].join(':');
}
