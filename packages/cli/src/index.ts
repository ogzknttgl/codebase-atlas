import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { Command } from 'commander';

import { scanCodebase } from '../../analyzer/src/index';
import {
  DEFAULT_GRAPH_FILE,
  normalizePath,
  summarizeGraph,
} from '../../shared/src/index';

const program = new Command();

program
  .name('codebase-atlas')
  .description('Static atlas generation and local viewer for React + TypeScript codebases.')
  .showHelpAfterError();

program
  .command('scan')
  .argument('<targetPath>', 'Path to the codebase to scan')
  .option('--out <file>', 'Output path relative to the target codebase', DEFAULT_GRAPH_FILE)
  .option('--exclude <pattern...>', 'Additional glob patterns to exclude')
  .option('--format <format>', 'Output format (currently json only)', 'json')
  .action(async (targetPath, options) => {
    const rootPath = path.resolve(targetPath);
    if (options.format !== 'json') {
      throw new Error(`Unsupported format: ${options.format}`);
    }
    const graph = await scanCodebase({
      rootPath,
      outFile: options.out,
      exclude: options.exclude,
      format: 'json',
    });
    printSummary(graph, options.out);
  });

program
  .command('view')
  .argument('<targetPath>', 'Path to the codebase to scan and visualize')
  .option('--port <port>', 'Port for the local viewer server', parsePort, 4310)
  .option('--exclude <pattern...>', 'Additional glob patterns to exclude')
  .option('--no-open', 'Do not open the browser automatically')
  .action(async (targetPath, options) => {
    const rootPath = path.resolve(targetPath);
    const graphPath = path.resolve(rootPath, DEFAULT_GRAPH_FILE);

    if (!(await fileExists(graphPath))) {
      const graph = await scanCodebase({
        rootPath,
        outFile: DEFAULT_GRAPH_FILE,
        exclude: options.exclude,
        format: 'json',
      });
      printSummary(graph, DEFAULT_GRAPH_FILE);
    }

    const viewerDist = path.resolve(
      __dirname,
      '../../viewer/dist',
    );

    if (!(await fileExists(path.join(viewerDist, 'index.html')))) {
      throw new Error(
        `Viewer bundle not found at ${viewerDist}. Run "pnpm --filter @codebase-atlas/viewer build" first.`,
      );
    }

    const server = createServer(async (request, response) => {
      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(requestUrl.pathname);

      if (pathname === '/api/graph') {
        try {
          const graphContents = await fs.readFile(graphPath, 'utf8');
          response.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          response.end(graphContents);
        } catch (error) {
          response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end(
            error instanceof Error ? error.message : 'Unable to read generated graph.json',
          );
        }
        return;
      }

      const assetPath =
        pathname === '/' ? path.join(viewerDist, 'index.html') : path.join(viewerDist, pathname);
      const normalizedAssetPath = path.resolve(assetPath);

      if (!normalizedAssetPath.startsWith(viewerDist)) {
        response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Forbidden');
        return;
      }

      const filePath =
        (await fileExists(normalizedAssetPath)) && !(await isDirectory(normalizedAssetPath))
          ? normalizedAssetPath
          : path.join(viewerDist, 'index.html');

      try {
        const contents = await fs.readFile(filePath);
        response.writeHead(200, { 'Content-Type': getContentType(filePath) });
        response.end(contents);
      } catch {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
      }
    });

    server.listen(options.port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${options.port}`;
      process.stdout.write(`Viewer running at ${url}\n`);
      process.stdout.write(
        `Serving graph from ${normalizePath(path.relative(process.cwd(), graphPath))}\n`,
      );
      if (options.open) {
        openBrowser(url);
      }
    });
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});

function printSummary(graph: Awaited<ReturnType<typeof scanCodebase>>, outFile: string): void {
  const summary = summarizeGraph(graph);
  process.stdout.write(`Atlas written to ${outFile}\n`);
  process.stdout.write(`Files scanned: ${summary.filesScanned}\n`);
  process.stdout.write(`Components detected: ${summary.componentsDetected}\n`);
  process.stdout.write(`Edges detected: ${summary.edgesDetected}\n`);
  process.stdout.write(`Unresolved imports: ${summary.unresolvedImports}\n`);
}

function parsePort(value: string): number {
  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: ${value}`);
  }
  return port;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

function getContentType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.js':
      return 'application/javascript; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.ico':
      return 'image/x-icon';
    default:
      return 'application/octet-stream';
  }
}

function openBrowser(url: string): void {
  const platform = process.platform;

  if (platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    return;
  }

  if (platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    return;
  }

  spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}
