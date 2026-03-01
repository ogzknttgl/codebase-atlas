import {
  Profiler,
  createElement,
  useEffect,
  useRef,
  type ComponentType,
  type ProfilerOnRenderCallback,
} from 'react';

export type RenderReasonConfidence = 'HIGH' | 'MEDIUM' | 'UNKNOWN';

export interface RenderReason {
  confidence: RenderReasonConfidence;
  label: string;
}

export interface RenderTraceEvent {
  actualDuration: number;
  baseDuration: number;
  commitTime: number;
  componentName: string;
  phase: 'mount' | 'update' | 'nested-update';
  propsChanged: string[];
  reasons: RenderReason[];
  startTime: number;
  strictModeReplay: boolean;
}

export interface TraceOptions {
  channel?: 'postMessage';
  onEvent?: (event: RenderTraceEvent) => void;
}

export function withAtlasTrace<P extends object>(
  Component: ComponentType<P>,
  options: TraceOptions = {},
): ComponentType<P> {
  const namedComponent = Component as ComponentType<P> & {
    displayName?: string;
    name?: string;
  };
  const componentName =
    namedComponent.displayName || namedComponent.name || 'AnonymousComponent';

  function TracedComponent(props: P) {
    const previousProps = useRef<P | null>(null);
    const lastCommitTime = useRef<number | null>(null);
    const latestProps = useRef(props);

    latestProps.current = props;

    useEffect(() => {
      previousProps.current = props;
    }, [props]);

    const onRender: ProfilerOnRenderCallback = (
      _id,
      phase,
      actualDuration,
      baseDuration,
      startTime,
      commitTime,
    ) => {
      if (!isRuntimeEnabled()) {
        return;
      }

      const changedProps = diffProps(previousProps.current, latestProps.current);
      const strictModeReplay =
        phase === 'mount' &&
        lastCommitTime.current !== null &&
        Math.abs(commitTime - lastCommitTime.current) < 6;

      lastCommitTime.current = commitTime;

      const event: RenderTraceEvent = {
        actualDuration,
        baseDuration,
        commitTime,
        componentName,
        phase,
        propsChanged: changedProps,
        reasons: buildReasons(changedProps, strictModeReplay),
        startTime,
        strictModeReplay,
      };

      options.onEvent?.(event);

      if ((options.channel ?? 'postMessage') === 'postMessage' && typeof window !== 'undefined') {
        window.postMessage(
          {
            source: 'codebase-atlas',
            type: 'render-trace',
            payload: event,
          },
          '*',
        );
      }
    };

    return createElement(
      Profiler,
      {
        id: componentName,
        onRender,
      },
      createElement(Component, props as P),
    );
  }

  TracedComponent.displayName = `AtlasTrace(${componentName})`;
  return TracedComponent;
}

export function isRuntimeEnabled(): boolean {
  if (typeof import.meta !== 'undefined') {
    const devFlag = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV;
    if (typeof devFlag === 'boolean') {
      return devFlag;
    }
  }

  if (typeof process !== 'undefined' && process.env.NODE_ENV === 'production') {
    return false;
  }

  return true;
}

function diffProps<P extends object>(previousProps: P | null, nextProps: P): string[] {
  if (!previousProps) {
    return [];
  }

  const keys = new Set([...Object.keys(previousProps), ...Object.keys(nextProps)]);
  const changed: string[] = [];

  for (const key of keys) {
    if (!Object.is(previousProps[key as keyof P], nextProps[key as keyof P])) {
      changed.push(key);
    }
  }

  return changed;
}

function buildReasons(changedProps: string[], strictModeReplay: boolean): RenderReason[] {
  if (strictModeReplay) {
    return [
      {
        confidence: 'HIGH',
        label: 'StrictMode replay detected',
      },
    ];
  }

  if (changedProps.length) {
    return changedProps.map((key) => ({
      confidence: 'HIGH',
      label: `prop changed: ${key}`,
    }));
  }

  return [
    {
      confidence: 'UNKNOWN',
      label: 'No prop diff detected (state/context or parent render may be responsible)',
    },
  ];
}
