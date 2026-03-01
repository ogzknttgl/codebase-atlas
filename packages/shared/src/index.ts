export type AtlasNodeKind = 'file' | 'component';
export type AtlasEdgeKind = 'imports' | 'uses';
export type AtlasPropValueKind =
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'identifier'
  | 'array'
  | 'object'
  | 'function'
  | 'jsx'
  | 'expression'
  | 'unknown';
export type AtlasHookKind = 'state' | 'effect' | 'memo' | 'context';
export type AtlasHookLinkKind = 'dependency' | 'read' | 'write';

export interface AtlasPosition {
  line: number;
  column: number;
}

export interface AtlasPropSummary {
  name: string;
  spread?: boolean;
  valueKind: AtlasPropValueKind;
  valuePreview: string;
}

export interface AtlasUsageInstance {
  filePath: string;
  parentComponentId: string;
  parentComponentName: string;
  position: AtlasPosition;
  props: AtlasPropSummary[];
}

export interface AtlasStateHook {
  name: string;
  setterName?: string;
  initialValue?: string;
  position: AtlasPosition;
}

export interface AtlasEffectHook {
  name: string;
  dependencies: string[];
  reads: string[];
  writes: string[];
  position: AtlasPosition;
}

export interface AtlasMemoHook {
  name: string;
  dependencies: string[];
  reads: string[];
  position: AtlasPosition;
}

export interface AtlasContextHook {
  name: string;
  contextName: string;
  position: AtlasPosition;
}

export interface AtlasHookLink {
  from: string;
  to: string;
  kind: AtlasHookLinkKind;
}

export interface AtlasHookAnalysis {
  states: AtlasStateHook[];
  effects: AtlasEffectHook[];
  memos: AtlasMemoHook[];
  contexts: AtlasContextHook[];
  links: AtlasHookLink[];
}

export interface AtlasNode {
  id: string;
  kind: AtlasNodeKind;
  label: string;
  filePath?: string;
  exportName?: string;
  unresolved?: boolean;
  entry?: boolean;
  position?: AtlasPosition;
  hooks?: AtlasHookAnalysis;
}

export interface AtlasEdge {
  id: string;
  kind: AtlasEdgeKind;
  from: string;
  to: string;
  filePath?: string;
  unresolved?: boolean;
  sourceName?: string;
  targetName?: string;
  position?: AtlasPosition;
  instances?: AtlasUsageInstance[];
}

export interface AtlasGraphMetadata {
  rootPath: string;
  scannedAt: string;
  filesScanned: number;
  componentsDetected: number;
  edgesDetected: number;
  unresolvedImports: number;
  entryPoints: string[];
  warnings: string[];
}

export interface CodebaseAtlasGraph {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  metadata: AtlasGraphMetadata;
}

export interface ScanOptions {
  rootPath: string;
  outFile?: string;
  exclude?: string[];
  format?: 'json';
}

export interface ScanSummary {
  filesScanned: number;
  componentsDetected: number;
  edgesDetected: number;
  unresolvedImports: number;
}

export const DEFAULT_GRAPH_DIR = '.codebase-atlas';
export const DEFAULT_GRAPH_FILE = `${DEFAULT_GRAPH_DIR}/graph.json`;
export const DEFAULT_EXCLUDES = ['**/node_modules/**', '**/dist/**', '**/build/**', '**/.git/**'];

export function normalizePath(value: string): string {
  return value.replace(/\\/g, '/');
}

export function createFileNodeId(filePath: string): string {
  return `file:${normalizePath(filePath)}`;
}

export function createComponentNodeId(filePath: string, exportName: string): string {
  return `component:${normalizePath(filePath)}#${exportName}`;
}

export function createUnresolvedFileNodeId(specifier: string): string {
  return `file:unresolved:${specifier}`;
}

export function createUnresolvedComponentNodeId(name: string, filePath: string): string {
  return `component:unresolved:${normalizePath(filePath)}#${name}`;
}

export function createEdgeId(kind: AtlasEdgeKind, from: string, to: string): string {
  return `${kind}:${from}->${to}`;
}

export function isLikelyComponentName(name: string): boolean {
  return /^[A-Z]/.test(name);
}

export function summarizeGraph(graph: CodebaseAtlasGraph): ScanSummary {
  return {
    filesScanned: graph.metadata.filesScanned,
    componentsDetected: graph.metadata.componentsDetected,
    edgesDetected: graph.metadata.edgesDetected,
    unresolvedImports: graph.metadata.unresolvedImports,
  };
}
