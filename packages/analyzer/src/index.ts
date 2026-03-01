import { promises as fs } from 'node:fs';
import path from 'node:path';

import fg from 'fast-glob';
import { Node, Project, SyntaxKind, ts, type SourceFile } from 'ts-morph';
import {
  type AtlasEdge,
  type AtlasEffectHook,
  type AtlasHookAnalysis,
  type AtlasHookLink,
  type AtlasMemoHook,
  type AtlasNode,
  type AtlasPosition,
  type AtlasPropSummary,
  type AtlasPropValueKind,
  type AtlasStateHook,
  type AtlasUsageInstance,
  type CodebaseAtlasGraph,
  DEFAULT_EXCLUDES,
  DEFAULT_GRAPH_FILE,
  createComponentNodeId,
  createEdgeId,
  createFileNodeId,
  createUnresolvedComponentNodeId,
  createUnresolvedFileNodeId,
  isLikelyComponentName,
  normalizePath,
  type ScanOptions,
} from '../../shared/src/index';

interface ComponentRecord {
  id: string;
  filePath: string;
  name: string;
  label: string;
  exportNames: Set<string>;
  declarationNode: Node;
  scopeNode: Node;
  hooks: AtlasHookAnalysis;
}

interface ImportBinding {
  componentId?: string;
  fallbackFilePath?: string;
  unresolved: boolean;
}

interface JsxUsageRecord {
  tagName: string;
  position: AtlasPosition;
  props: AtlasPropSummary[];
}

const DEFAULT_INCLUDE = ['**/*.ts', '**/*.tsx'];
const ENTRY_POINT_CANDIDATES = new Set(['main.ts', 'main.tsx', 'src/main.ts', 'src/main.tsx']);
const PREVIEW_LIMIT = 72;

export async function scanCodebase(options: ScanOptions): Promise<CodebaseAtlasGraph> {
  const rootPath = path.resolve(options.rootPath);
  const filePaths = (
    await fg(DEFAULT_INCLUDE, {
      cwd: rootPath,
      absolute: true,
      dot: false,
      ignore: [...DEFAULT_EXCLUDES, ...(options.exclude ?? [])],
      onlyFiles: true,
    })
  )
    .map((filePath) => normalizePath(path.resolve(filePath)))
    .sort();

  const project = await createProject(rootPath, filePaths);
  const sourceFiles = filePaths
    .map((filePath) => project.getSourceFile(filePath))
    .filter((sourceFile): sourceFile is SourceFile => Boolean(sourceFile));

  const nodes = new Map<string, AtlasNode>();
  const edges = new Map<string, AtlasEdge>();
  const warnings = new Set<string>();

  const fileComponents = new Map<string, ComponentRecord[]>();
  const componentById = new Map<string, ComponentRecord>();
  let unresolvedImports = 0;

  for (const sourceFile of sourceFiles) {
    const filePath = normalizePath(sourceFile.getFilePath());
    const relativePath = normalizePath(path.relative(rootPath, filePath));
    const fileNodeId = createFileNodeId(filePath);

    nodes.set(fileNodeId, {
      id: fileNodeId,
      kind: 'file',
      label: relativePath || path.basename(filePath),
      filePath,
      entry: ENTRY_POINT_CANDIDATES.has(relativePath),
    });

    const components = collectComponents(sourceFile);
    fileComponents.set(filePath, components);

    for (const component of components) {
      nodes.set(component.id, {
        id: component.id,
        kind: 'component',
        label: component.label,
        filePath: component.filePath,
        exportName: component.label,
        position: getPosition(component.declarationNode),
        hooks: hasHookData(component.hooks) ? component.hooks : undefined,
      });
      componentById.set(component.id, component);
    }
  }

  for (const sourceFile of sourceFiles) {
    const filePath = normalizePath(sourceFile.getFilePath());
    const fileNodeId = createFileNodeId(filePath);
    const bindings = new Map<string, ImportBinding>();

    for (const importDeclaration of sourceFile.getImportDeclarations()) {
      const specifier = importDeclaration.getModuleSpecifierValue();
      const targetSourceFile = importDeclaration.getModuleSpecifierSourceFile();
      const targetFilePath = targetSourceFile
        ? normalizePath(targetSourceFile.getFilePath())
        : undefined;
      const targetFileNodeId = targetFilePath
        ? createFileNodeId(targetFilePath)
        : createUnresolvedFileNodeId(specifier);

      if (!nodes.has(targetFileNodeId)) {
        nodes.set(targetFileNodeId, {
          id: targetFileNodeId,
          kind: 'file',
          label: targetFilePath
            ? normalizePath(path.relative(rootPath, targetFilePath))
            : specifier,
          filePath: targetFilePath,
          unresolved: !targetFilePath,
        });
      }

      if (!targetFilePath) {
        unresolvedImports += 1;
      }

      const importEdgeId = createEdgeId('imports', fileNodeId, targetFileNodeId);
      if (!edges.has(importEdgeId)) {
        edges.set(importEdgeId, {
          id: importEdgeId,
          kind: 'imports',
          from: fileNodeId,
          to: targetFileNodeId,
          filePath,
          unresolved: !targetFilePath,
          sourceName: normalizePath(path.relative(rootPath, filePath)),
          targetName: targetFilePath
            ? normalizePath(path.relative(rootPath, targetFilePath))
            : specifier,
          position: getPosition(importDeclaration),
        });
      }

      const defaultImport = importDeclaration.getDefaultImport();
      if (defaultImport) {
        bindings.set(defaultImport.getText(), {
          componentId:
            resolveComponentIdFromSymbolNode(defaultImport, fileComponents) ??
            resolveImportedComponentId(targetFilePath, 'default', fileComponents),
          fallbackFilePath: targetFilePath,
          unresolved: !targetFilePath,
        });
      }

      for (const importSpecifier of importDeclaration.getNamedImports()) {
        const importedName = importSpecifier.getName();
        const localName = importSpecifier.getAliasNode()?.getText() ?? importedName;
        bindings.set(localName, {
          componentId:
            resolveComponentIdFromSymbolNode(
              importSpecifier.getAliasNode() ?? importSpecifier.getNameNode(),
              fileComponents,
            ) ??
            resolveImportedComponentId(targetFilePath, importedName, fileComponents),
          fallbackFilePath: targetFilePath,
          unresolved: !targetFilePath,
        });
      }
    }

    const localComponents = new Map(
      (fileComponents.get(filePath) ?? [])
        .filter((component) => component.name)
        .map((component) => [component.name, component] as const),
    );

    for (const component of fileComponents.get(filePath) ?? []) {
      for (const usage of collectJsxUsages(component.scopeNode)) {
        let targetId: string | undefined;
        let unresolved = false;

        const localTarget = localComponents.get(usage.tagName);
        if (localTarget && localTarget.id !== component.id) {
          targetId = localTarget.id;
        }

        const importedTarget = bindings.get(usage.tagName);
        if (!targetId && importedTarget?.componentId) {
          targetId = importedTarget.componentId;
          unresolved = importedTarget.unresolved;
        }

        if (!targetId && importedTarget) {
          targetId = createUnresolvedComponentNodeId(
            usage.tagName,
            importedTarget.fallbackFilePath ?? filePath,
          );
          unresolved = true;
        }

        if (!targetId) {
          targetId = createUnresolvedComponentNodeId(usage.tagName, filePath);
          unresolved = true;
        }

        if (!nodes.has(targetId)) {
          nodes.set(targetId, {
            id: targetId,
            kind: 'component',
            label: usage.tagName,
            filePath: importedTarget?.fallbackFilePath ?? filePath,
            unresolved,
          });
        }

        const edgeId = createEdgeId('uses', component.id, targetId);
        const nextInstance: AtlasUsageInstance = {
          filePath: component.filePath,
          parentComponentId: component.id,
          parentComponentName: component.label,
          position: usage.position,
          props: usage.props,
        };
        const existingEdge = edges.get(edgeId);

        if (existingEdge) {
          existingEdge.instances = [...(existingEdge.instances ?? []), nextInstance];
          existingEdge.position ??= usage.position;
          continue;
        }

        edges.set(edgeId, {
          id: edgeId,
          kind: 'uses',
          from: component.id,
          to: targetId,
          filePath: component.filePath,
          unresolved,
          sourceName: component.label,
          targetName: nodes.get(targetId)?.label ?? usage.tagName,
          position: usage.position,
          instances: [nextInstance],
        });
      }
    }
  }

  const graph: CodebaseAtlasGraph = {
    nodes: [...nodes.values()].sort((left, right) => left.id.localeCompare(right.id)),
    edges: [...edges.values()].sort((left, right) => left.id.localeCompare(right.id)),
    metadata: {
      rootPath: normalizePath(rootPath),
      scannedAt: new Date().toISOString(),
      filesScanned: sourceFiles.length,
      componentsDetected: componentById.size,
      edgesDetected: edges.size,
      unresolvedImports,
      entryPoints: [...nodes.values()]
        .filter((node) => node.kind === 'file' && node.entry)
        .map((node) => node.filePath!)
        .sort(),
      warnings: [...warnings],
    },
  };

  if (options.outFile) {
    const outFile = path.resolve(rootPath, options.outFile);
    await fs.mkdir(path.dirname(outFile), { recursive: true });
    await fs.writeFile(outFile, JSON.stringify(graph, null, 2), 'utf8');
  }

  return graph;
}

export async function scanAndWrite(
  rootPath: string,
  outFile = DEFAULT_GRAPH_FILE,
): Promise<CodebaseAtlasGraph> {
  return scanCodebase({
    rootPath,
    outFile,
    format: 'json',
  });
}

async function createProject(rootPath: string, filePaths: string[]): Promise<Project> {
  const tsConfigFilePath = path.join(rootPath, 'tsconfig.json');
  const hasTsConfig = await fileExists(tsConfigFilePath);

  if (hasTsConfig) {
    const project = new Project({
      tsConfigFilePath,
      skipAddingFilesFromTsConfig: false,
      skipFileDependencyResolution: false,
    });
    for (const filePath of filePaths) {
      project.addSourceFileAtPathIfExists(filePath);
    }
    project.resolveSourceFileDependencies();
    return project;
  }

  const project = new Project({
    compilerOptions: {
      allowJs: false,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
      baseUrl: rootPath,
    },
    skipFileDependencyResolution: false,
  });

  for (const filePath of filePaths) {
    project.addSourceFileAtPath(filePath);
  }

  project.resolveSourceFileDependencies();
  return project;
}

function collectComponents(sourceFile: SourceFile): ComponentRecord[] {
  const exportedDeclarations = sourceFile.getExportedDeclarations();
  const exportMap = new Map<Node, Set<string>>();
  const components: ComponentRecord[] = [];

  for (const [exportName, declarations] of exportedDeclarations) {
    for (const declaration of declarations) {
      const existing = exportMap.get(declaration) ?? new Set<string>();
      existing.add(exportName);
      exportMap.set(declaration, existing);
    }
  }

  for (const statement of sourceFile.getStatements()) {
    if (Node.isFunctionDeclaration(statement)) {
      const exportNames = exportMap.get(statement) ?? new Set<string>();
      const localName = statement.getName() ?? '';
      if (!returnsJsx(statement)) {
        continue;
      }
      if (!localName && !exportNames.has('default')) {
        continue;
      }
      if (localName && !isLikelyComponentName(localName) && !exportNames.has('default')) {
        continue;
      }
      components.push(createComponentRecord(sourceFile, localName, exportNames, statement, statement));
      continue;
    }

    if (!Node.isVariableStatement(statement)) {
      continue;
    }

    for (const declaration of statement.getDeclarationList().getDeclarations()) {
      const initializer = declaration.getInitializer();
      if (!initializer) {
        continue;
      }
      if (!Node.isArrowFunction(initializer) && !Node.isFunctionExpression(initializer)) {
        continue;
      }
      const exportNames = exportMap.get(declaration) ?? new Set<string>();
      const localName = declaration.getName();
      if (!returnsJsx(initializer)) {
        continue;
      }
      if (!isLikelyComponentName(localName) && !exportNames.has('default')) {
        continue;
      }
      components.push(
        createComponentRecord(sourceFile, localName, exportNames, declaration, initializer),
      );
    }
  }

  return components;
}

function createComponentRecord(
  sourceFile: SourceFile,
  localName: string,
  exportNames: Set<string>,
  declarationNode: Node,
  scopeNode: Node,
): ComponentRecord {
  const effectiveLabel = chooseComponentLabel(localName, exportNames, sourceFile);
  return {
    id: createComponentNodeId(sourceFile.getFilePath(), effectiveLabel),
    filePath: normalizePath(sourceFile.getFilePath()),
    name: localName,
    label: effectiveLabel,
    exportNames,
    declarationNode,
    scopeNode,
    hooks: collectHookAnalysis(scopeNode),
  };
}

function chooseComponentLabel(
  localName: string,
  exportNames: Set<string>,
  sourceFile: SourceFile,
): string {
  if (localName) {
    return localName;
  }
  if (exportNames.has('default')) {
    const fileName = path.basename(sourceFile.getBaseNameWithoutExtension());
    return fileName === 'index' ? 'default' : fileName;
  }
  return 'AnonymousComponent';
}

function returnsJsx(node: Node): boolean {
  if (Node.isFunctionDeclaration(node)) {
    return containsJsx(node.getBody());
  }
  if (Node.isArrowFunction(node) || Node.isFunctionExpression(node)) {
    return containsJsx(node.getBody());
  }
  return false;
}

function containsJsx(node: Node | undefined): boolean {
  if (!node) {
    return false;
  }

  if (isJsxNode(node)) {
    return true;
  }

  if (Node.isBlock(node)) {
    return node
      .getDescendantsOfKind(SyntaxKind.ReturnStatement)
      .some((statement) => containsJsx(statement.getExpression()));
  }

  return node.getDescendants().some((descendant) => isJsxNode(descendant));
}

function isJsxNode(node: Node): boolean {
  return (
    Node.isJsxElement(node) ||
    Node.isJsxSelfClosingElement(node) ||
    Node.isJsxFragment(node)
  );
}

function collectJsxUsages(scopeNode: Node): JsxUsageRecord[] {
  const usages: JsxUsageRecord[] = [];

  for (const element of scopeNode.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement)) {
    const usage = createJsxUsageRecord(element);
    if (usage) {
      usages.push(usage);
    }
  }

  for (const element of scopeNode.getDescendantsOfKind(SyntaxKind.JsxOpeningElement)) {
    const usage = createJsxUsageRecord(element);
    if (usage) {
      usages.push(usage);
    }
  }

  return usages.sort(
    (left, right) =>
      left.position.line - right.position.line || left.position.column - right.position.column,
  );
}

function createJsxUsageRecord(
  jsxNode: ReturnType<Node['getDescendantsOfKind']>[number],
): JsxUsageRecord | undefined {
  if (!Node.isJsxSelfClosingElement(jsxNode) && !Node.isJsxOpeningElement(jsxNode)) {
    return undefined;
  }

  const tagName = jsxNode.getTagNameNode().getText().split('.')[0] ?? '';
  if (!isLikelyComponentName(tagName)) {
    return undefined;
  }

  return {
    tagName,
    position: getPosition(jsxNode.getTagNameNode()),
    props: extractPropSummaries(jsxNode),
  };
}

function extractPropSummaries(
  jsxNode: ReturnType<Node['getDescendantsOfKind']>[number],
): AtlasPropSummary[] {
  if (!Node.isJsxSelfClosingElement(jsxNode) && !Node.isJsxOpeningElement(jsxNode)) {
    return [];
  }

  const props: AtlasPropSummary[] = [];

  for (const attribute of jsxNode.getAttributes()) {
    if (Node.isJsxSpreadAttribute(attribute)) {
      const expression = attribute.getExpression();
      props.push({
        name: expression ? `...${truncatePreview(expression.getText())}` : '...spread',
        spread: true,
        valueKind: expression && Node.isObjectLiteralExpression(expression) ? 'object' : 'expression',
        valuePreview: expression ? truncatePreview(expression.getText()) : 'unknown',
      });
      continue;
    }

    if (!Node.isJsxAttribute(attribute)) {
      continue;
    }

    const name = attribute.getNameNode().getText();
    const initializer = attribute.getInitializer();

    if (!initializer) {
      props.push({
        name,
        valueKind: 'boolean',
        valuePreview: 'true',
      });
      continue;
    }

    if (Node.isStringLiteral(initializer)) {
      props.push({
        name,
        valueKind: 'string',
        valuePreview: truncatePreview(initializer.getLiteralText()),
      });
      continue;
    }

    if (Node.isJsxExpression(initializer)) {
      const summary = summarizeExpressionValue(initializer.getExpression());
      props.push({
        name,
        valueKind: summary.valueKind,
        valuePreview: summary.valuePreview,
      });
      continue;
    }

    props.push({
      name,
      valueKind: 'unknown',
      valuePreview: truncatePreview(initializer.getText()),
    });
  }

  return props;
}

function summarizeExpressionValue(
  expression: Node | undefined,
): { valueKind: AtlasPropValueKind; valuePreview: string } {
  if (!expression) {
    return {
      valueKind: 'unknown',
      valuePreview: 'unknown',
    };
  }

  if (Node.isStringLiteral(expression) || Node.isNoSubstitutionTemplateLiteral(expression)) {
    return {
      valueKind: 'string',
      valuePreview: truncatePreview(expression.getLiteralText()),
    };
  }

  if (Node.isNumericLiteral(expression)) {
    return {
      valueKind: 'number',
      valuePreview: expression.getText(),
    };
  }

  if (expression.getKind() === SyntaxKind.TrueKeyword || expression.getKind() === SyntaxKind.FalseKeyword) {
    return {
      valueKind: 'boolean',
      valuePreview: expression.getText(),
    };
  }

  if (expression.getKind() === SyntaxKind.NullKeyword) {
    return {
      valueKind: 'null',
      valuePreview: 'null',
    };
  }

  if (Node.isIdentifier(expression)) {
    return {
      valueKind: 'identifier',
      valuePreview: expression.getText(),
    };
  }

  if (Node.isArrowFunction(expression) || Node.isFunctionExpression(expression)) {
    return {
      valueKind: 'function',
      valuePreview: truncatePreview(expression.getText()),
    };
  }

  if (Node.isObjectLiteralExpression(expression)) {
    return {
      valueKind: 'object',
      valuePreview: truncatePreview(expression.getText()),
    };
  }

  if (Node.isArrayLiteralExpression(expression)) {
    return {
      valueKind: 'array',
      valuePreview: truncatePreview(expression.getText()),
    };
  }

  if (isJsxNode(expression)) {
    return {
      valueKind: 'jsx',
      valuePreview: truncatePreview(expression.getText()),
    };
  }

  return {
    valueKind: 'expression',
    valuePreview: truncatePreview(expression.getText()),
  };
}

function resolveImportedComponentId(
  targetFilePath: string | undefined,
  exportName: string,
  fileComponents: Map<string, ComponentRecord[]>,
): string | undefined {
  if (!targetFilePath) {
    return undefined;
  }

  const targetComponents = fileComponents.get(targetFilePath) ?? [];
  const exactMatch = targetComponents.find((component) => component.exportNames.has(exportName));
  if (exactMatch) {
    return exactMatch.id;
  }

  if (exportName === 'default') {
    return targetComponents[0]?.id;
  }

  return targetComponents.find((component) => component.label === exportName)?.id;
}

function resolveComponentIdFromSymbolNode(
  symbolNode: Node,
  fileComponents: Map<string, ComponentRecord[]>,
): string | undefined {
  const symbol = symbolNode.getSymbol();
  if (!symbol) {
    return undefined;
  }

  const seen = new Set<string>();
  const queue = [symbol];

  while (queue.length) {
    const candidate = queue.shift()!;
    const symbolKey = `${candidate.getEscapedName().toString()}:${candidate
      .getDeclarations()
      .map(
        (declaration) =>
          `${declaration.getSourceFile().getFilePath()}:${declaration.getStart()}`,
      )
      .join('|')}`;
    if (seen.has(symbolKey)) {
      continue;
    }
    seen.add(symbolKey);

    const aliased = candidate.getAliasedSymbol();
    if (aliased) {
      queue.push(aliased);
    }

    for (const declaration of candidate.getDeclarations()) {
      const targetFilePath = normalizePath(declaration.getSourceFile().getFilePath());
      const targetComponents = fileComponents.get(targetFilePath) ?? [];
      const exact = targetComponents.find(
        (component) => component.declarationNode.getStart() === declaration.getStart(),
      );
      if (exact) {
        return exact.id;
      }

      const declarationName = getDeclarationName(declaration);
      if (declarationName) {
        const named = targetComponents.find(
          (component) =>
            component.name === declarationName ||
            component.label === declarationName ||
            component.exportNames.has(declarationName),
        );
        if (named) {
          return named.id;
        }
      }

      if (Node.isExportSpecifier(declaration)) {
        const exportSymbol = declaration.getNameNode().getSymbol();
        const exportAlias = exportSymbol?.getAliasedSymbol();
        if (exportSymbol) {
          queue.push(exportSymbol);
        }
        if (exportAlias) {
          queue.push(exportAlias);
        }
      }
    }
  }

  return undefined;
}

function collectHookAnalysis(scopeNode: Node): AtlasHookAnalysis {
  const states: AtlasStateHook[] = [];
  const effects: AtlasEffectHook[] = [];
  const memos: AtlasMemoHook[] = [];
  const contexts: AtlasHookAnalysis['contexts'] = [];
  const readableRefs = new Map<string, string>();
  const setterRefs = new Map<string, string>();

  for (const declaration of scopeNode.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    const initializer = declaration.getInitializer();
    if (!initializer || !Node.isCallExpression(initializer)) {
      continue;
    }

    const hookName = getCallExpressionName(initializer);
    if (!hookName) {
      continue;
    }

    if (hookName === 'useState') {
      const state = createStateHook(declaration, initializer);
      if (!state) {
        continue;
      }
      states.push(state);
      readableRefs.set(state.name, `state:${state.name}`);
      if (state.setterName) {
        setterRefs.set(state.setterName, `state:${state.name}`);
      }
      continue;
    }

    if (hookName === 'useMemo') {
      const memo = createMemoHook(declaration, initializer);
      if (!memo) {
        continue;
      }
      memos.push(memo);
      readableRefs.set(memo.name, `memo:${memo.name}`);
      continue;
    }

    if (hookName === 'useContext') {
      const context = createContextHook(declaration, initializer);
      if (!context) {
        continue;
      }
      contexts.push(context);
      readableRefs.set(context.name, `context:${context.name}`);
    }
  }

  for (const callExpression of scopeNode.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (getCallExpressionName(callExpression) !== 'useEffect') {
      continue;
    }

    const effect = createEffectHook(callExpression, setterRefs);
    if (effect) {
      effects.push(effect);
    }
  }

  const links: AtlasHookLink[] = [];
  const seenLinks = new Set<string>();

  for (const memo of memos) {
    addReadLinks(memo.dependencies, readableRefs, `memo:${memo.name}`, 'dependency', links, seenLinks);
    addReadLinks(memo.reads, readableRefs, `memo:${memo.name}`, 'read', links, seenLinks);
  }

  for (const effect of effects) {
    addReadLinks(
      effect.dependencies,
      readableRefs,
      `effect:${effect.name}`,
      'dependency',
      links,
      seenLinks,
    );
    addReadLinks(effect.reads, readableRefs, `effect:${effect.name}`, 'read', links, seenLinks);

    for (const setterName of effect.writes) {
      const targetRef = setterRefs.get(setterName);
      if (!targetRef) {
        continue;
      }
      const linkKey = `${`effect:${effect.name}`}|${targetRef}|write`;
      if (seenLinks.has(linkKey)) {
        continue;
      }
      seenLinks.add(linkKey);
      links.push({
        from: `effect:${effect.name}`,
        to: targetRef,
        kind: 'write',
      });
    }
  }

  return {
    states,
    effects,
    memos,
    contexts,
    links,
  };
}

function createStateHook(
  declaration: ReturnType<Node['getDescendantsOfKind']>[number],
  callExpression: ReturnType<Node['getDescendantsOfKind']>[number],
): AtlasStateHook | undefined {
  if (!Node.isVariableDeclaration(declaration) || !Node.isCallExpression(callExpression)) {
    return undefined;
  }

  const nameNode = declaration.getNameNode();
  if (!Node.isArrayBindingPattern(nameNode)) {
    return undefined;
  }

  const [stateElement, setterElement] = nameNode.getElements();
  const stateName = getBindingElementName(stateElement);
  if (!stateName) {
    return undefined;
  }

  return {
    name: stateName,
    setterName: getBindingElementName(setterElement),
    initialValue: truncatePreview(callExpression.getArguments()[0]?.getText() ?? ''),
    position: getPosition(callExpression),
  };
}

function createMemoHook(
  declaration: ReturnType<Node['getDescendantsOfKind']>[number],
  callExpression: ReturnType<Node['getDescendantsOfKind']>[number],
): AtlasMemoHook | undefined {
  if (!Node.isVariableDeclaration(declaration) || !Node.isCallExpression(callExpression)) {
    return undefined;
  }

  const nameNode = declaration.getNameNode();
  if (!Node.isIdentifier(nameNode)) {
    return undefined;
  }

  const callback = callExpression.getArguments()[0];
  return {
    name: nameNode.getText(),
    dependencies: extractDependencyNames(callExpression.getArguments()[1]),
    reads: callback ? collectCallbackReads(callback) : [],
    position: getPosition(callExpression),
  };
}

function createContextHook(
  declaration: ReturnType<Node['getDescendantsOfKind']>[number],
  callExpression: ReturnType<Node['getDescendantsOfKind']>[number],
): AtlasHookAnalysis['contexts'][number] | undefined {
  if (!Node.isVariableDeclaration(declaration) || !Node.isCallExpression(callExpression)) {
    return undefined;
  }

  const nameNode = declaration.getNameNode();
  if (!Node.isIdentifier(nameNode)) {
    return undefined;
  }

  return {
    name: nameNode.getText(),
    contextName: truncatePreview(callExpression.getArguments()[0]?.getText() ?? 'UnknownContext'),
    position: getPosition(callExpression),
  };
}

function createEffectHook(
  callExpression: ReturnType<Node['getDescendantsOfKind']>[number],
  setterRefs: Map<string, string>,
): AtlasEffectHook | undefined {
  if (!Node.isCallExpression(callExpression)) {
    return undefined;
  }

  const position = getPosition(callExpression);
  const callback = callExpression.getArguments()[0];
  return {
    name: `${position.line}:${position.column}`,
    dependencies: extractDependencyNames(callExpression.getArguments()[1]),
    reads: callback ? collectCallbackReads(callback) : [],
    writes: callback ? collectSetterCalls(callback, setterRefs) : [],
    position,
  };
}

function getBindingElementName(
  node: ReturnType<Node['getDescendantsOfKind']>[number] | undefined,
): string | undefined {
  if (!node || !Node.isBindingElement(node)) {
    return undefined;
  }

  const nameNode = node.getNameNode();
  return Node.isIdentifier(nameNode) ? nameNode.getText() : undefined;
}

function extractDependencyNames(node: Node | undefined): string[] {
  if (!node || !Node.isArrayLiteralExpression(node)) {
    return [];
  }

  return node
    .getElements()
    .map((element) => truncatePreview(element.getText()))
    .filter((value, index, values) => Boolean(value) && values.indexOf(value) === index);
}

function collectCallbackReads(callbackNode: Node): string[] {
  const reads = new Set<string>();

  for (const identifier of callbackNode.getDescendantsOfKind(SyntaxKind.Identifier)) {
    if (isDefinitionIdentifier(identifier)) {
      continue;
    }

    const parent = identifier.getParent();
    if (parent && Node.isPropertyAccessExpression(parent) && parent.getNameNode() === identifier) {
      continue;
    }

    reads.add(identifier.getText());
  }

  return [...reads];
}

function collectSetterCalls(callbackNode: Node, setterRefs: Map<string, string>): string[] {
  const writes = new Set<string>();

  for (const callExpression of callbackNode.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const calleeName = getCallExpressionName(callExpression);
    if (calleeName && setterRefs.has(calleeName)) {
      writes.add(calleeName);
    }
  }

  return [...writes];
}

function isDefinitionIdentifier(identifier: ReturnType<Node['getDescendantsOfKind']>[number]): boolean {
  if (!Node.isIdentifier(identifier)) {
    return false;
  }

  const parent = identifier.getParent();
  return Boolean(
    parent &&
      ((Node.isVariableDeclaration(parent) && parent.getNameNode() === identifier) ||
        (Node.isParameterDeclaration(parent) && parent.getNameNode() === identifier) ||
        (Node.isFunctionDeclaration(parent) && parent.getNameNode() === identifier) ||
        (Node.isBindingElement(parent) && parent.getNameNode() === identifier)),
  );
}

function addReadLinks(
  values: string[],
  readableRefs: Map<string, string>,
  target: string,
  kind: AtlasHookLink['kind'],
  links: AtlasHookLink[],
  seenLinks: Set<string>,
): void {
  for (const value of values) {
    const sourceRef = resolveReadableRef(value, readableRefs);
    if (!sourceRef) {
      continue;
    }

    const linkKey = `${sourceRef}|${target}|${kind}`;
    if (seenLinks.has(linkKey)) {
      continue;
    }

    seenLinks.add(linkKey);
    links.push({
      from: sourceRef,
      to: target,
      kind,
    });
  }
}

function resolveReadableRef(
  expressionText: string,
  readableRefs: Map<string, string>,
): string | undefined {
  const rootName = getRootIdentifier(expressionText);
  return rootName ? readableRefs.get(rootName) : undefined;
}

function getRootIdentifier(expressionText: string): string | undefined {
  const match = expressionText.trim().match(/^[$A-Z_a-z][\w$]*/);
  return match?.[0];
}

function getCallExpressionName(
  callExpression: ReturnType<Node['getDescendantsOfKind']>[number],
): string | undefined {
  if (!Node.isCallExpression(callExpression)) {
    return undefined;
  }

  const expression = callExpression.getExpression();
  if (Node.isIdentifier(expression)) {
    return expression.getText();
  }
  if (Node.isPropertyAccessExpression(expression)) {
    return expression.getName();
  }
  return undefined;
}

function getDeclarationName(node: Node): string | undefined {
  if (Node.isFunctionDeclaration(node)) {
    return node.getName() ?? undefined;
  }
  if (Node.isVariableDeclaration(node)) {
    return node.getName();
  }
  if (Node.isClassDeclaration(node)) {
    return node.getName() ?? undefined;
  }
  if (Node.isExportSpecifier(node)) {
    return node.getNameNode().getText();
  }
  if (Node.isImportSpecifier(node)) {
    return node.getAliasNode()?.getText() ?? node.getNameNode().getText();
  }
  if (Node.isIdentifier(node)) {
    return node.getText();
  }
  return undefined;
}

function hasHookData(hooks: AtlasHookAnalysis): boolean {
  return (
    hooks.states.length > 0 ||
    hooks.effects.length > 0 ||
    hooks.memos.length > 0 ||
    hooks.contexts.length > 0 ||
    hooks.links.length > 0
  );
}

function getPosition(node: Node): AtlasPosition {
  const sourceFile = node.getSourceFile();
  const { line, column } = sourceFile.getLineAndColumnAtPos(node.getStart());
  return { line, column };
}

function truncatePreview(value: string): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  if (compact.length <= PREVIEW_LIMIT) {
    return compact;
  }
  return `${compact.slice(0, PREVIEW_LIMIT - 1)}…`;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
