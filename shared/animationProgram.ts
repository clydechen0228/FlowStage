// Deterministic frame-driven SVG/JSX expression engine (extracted & upgraded from Scentora).
// Zero arbitrary JS execution, DOM access, or external network requests.

export type Expr =
  | { k: 'literal'; v: number | string }
  | { k: 'variable'; v: string }
  | { k: 'unary'; op: string; a: Expr }
  | { k: 'binary'; op: string; a: Expr; b: Expr }
  | { k: 'call'; name: string; args: Expr[] }
  | { k: 'conditional'; test: Expr; a: Expr; b: Expr };

export interface DrawingNode {
  tag: string;
  attrs: Record<string, Expr>;
  children: Array<DrawingNode | { text: Expr }>;
}

export interface AnimationProgram {
  version: 1;
  root: DrawingNode;
  timelineSeconds?: number;
}

export const drawingTags = [
  'svg',
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'path',
  'polygon',
  'polyline',
  'text',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
] as const;

export const drawingAttrs = [
  'viewBox',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'fill',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'opacity',
  'fillOpacity',
  'strokeOpacity',
  'strokeDasharray',
  'strokeDashoffset',
  'd',
  'points',
  'transform',
  'fontSize',
  'fontWeight',
  'fontFamily',
  'textAnchor',
  'dominantBaseline',
  'letterSpacing',
  'id',
  'offset',
  'stopColor',
  'stopOpacity',
  'clipPath',
  'gradientUnits',
] as const;

export const drawingVariables = ['frame', 'fps', 'frames', 'seconds', 'width', 'height'] as const;
export const drawingFunctions = ['lerp', 'clamp', 'ease', 'sin', 'cos', 'round', 'floor', 'abs', 'min', 'max'] as const;
const operators = ['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '===', '!=='];

export function normalizeProgram(value: unknown): AnimationProgram {
  let budget = 0;
  const fail = (reason = 'ANIMATION_CODE_INVALID'): never => {
    throw new Error(reason);
  };
  const expr = (e: any, depth = 0): Expr => {
    if (!e || depth > 20 || ++budget > 6000) return fail();
    if (
      e.k === 'literal' &&
      ((typeof e.v === 'number' && Number.isFinite(e.v) && Math.abs(e.v) <= 1_000_000) ||
        (typeof e.v === 'string' &&
          e.v.length <= 4000 &&
          !/[<>]|https?:|data:|javascript:|url\(\s*(?!#[A-Za-z][\w-]*\s*\))/i.test(e.v)))
    ) {
      return { k: 'literal', v: e.v };
    }
    if (e.k === 'variable' && (drawingVariables as readonly string[]).includes(e.v)) {
      return { k: 'variable', v: e.v };
    }
    if (e.k === 'unary' && ['+', '-'].includes(e.op)) {
      return { k: 'unary', op: e.op, a: expr(e.a, depth + 1) };
    }
    if (e.k === 'binary' && operators.includes(e.op)) {
      return { k: 'binary', op: e.op, a: expr(e.a, depth + 1), b: expr(e.b, depth + 1) };
    }
    if (e.k === 'conditional') {
      return { k: 'conditional', test: expr(e.test, depth + 1), a: expr(e.a, depth + 1), b: expr(e.b, depth + 1) };
    }
    if (
      e.k === 'call' &&
      (drawingFunctions as readonly string[]).includes(e.name) &&
      Array.isArray(e.args) &&
      e.args.length >= 1 &&
      e.args.length <= 3
    ) {
      return { k: 'call', name: e.name, args: e.args.map((a: any) => expr(a, depth + 1)) };
    }
    return fail();
  };

  let nodes = 0;
  const node = (n: any, depth = 0): DrawingNode => {
    if (
      !n ||
      depth > 16 ||
      ++nodes > 200 ||
      !(drawingTags as readonly string[]).includes(n.tag) ||
      !n.attrs ||
      typeof n.attrs !== 'object' ||
      !Array.isArray(n.children)
    ) {
      return fail();
    }
    const attrs: Record<string, Expr> = {};
    for (const [k, v] of Object.entries(n.attrs)) {
      if (!(drawingAttrs as readonly string[]).includes(k)) {
        return fail('ANIMATION_ATTRIBUTE_UNSUPPORTED:' + k);
      }
      attrs[k] = expr(v);
    }
    return {
      tag: n.tag,
      attrs,
      children: n.children.map((c: any) => (c && Object.hasOwn(c, 'text') ? { text: expr(c.text) } : node(c, depth + 1))),
    };
  };

  const v = value as any;
  if (v?.version !== 1) return fail();
  const root = node(v.root);
  if (
    root.tag !== 'svg' ||
    root.attrs.viewBox?.k !== 'literal' ||
    !['0 0 720 1280', '0 0 1440 810'].includes(String(root.attrs.viewBox.v))
  ) {
    return fail();
  }
  if (v.timelineSeconds !== undefined && (!Number.isFinite(v.timelineSeconds) || v.timelineSeconds < 1 || v.timelineSeconds > 30)) {
    return fail();
  }
  return { version: 1, root, ...(v.timelineSeconds ? { timelineSeconds: v.timelineSeconds } : {}) };
}

export function evaluateDrawing(e: Expr, context: Record<string, number>): number | string | boolean {
  const run = (node: Expr): any => {
    switch (node.k) {
      case 'literal':
        return node.v;
      case 'variable':
        return context[node.v];
      case 'unary':
        return node.op === '-' ? -Number(run(node.a)) : Number(run(node.a));
      case 'conditional':
        return run(node.test) ? run(node.a) : run(node.b);
      case 'binary': {
        const a = run(node.a);
        const b = run(node.b);
        switch (node.op) {
          case '+':
            return a + b;
          case '-':
            return a - b;
          case '*':
            return a * b;
          case '/':
            return b === 0 ? 0 : a / b;
          case '%':
            return b === 0 ? 0 : a % b;
          case '<':
            return a < b;
          case '>':
            return a > b;
          case '<=':
            return a <= b;
          case '>=':
            return a >= b;
          case '===':
            return a === b;
          case '!==':
            return a !== b;
        }
        break;
      }
      case 'call': {
        const a = node.args.map((x) => Number(run(x)));
        const clamp = (v: number) => Math.max(0, Math.min(1, v));
        switch (node.name) {
          case 'lerp':
            return a[0] + (a[1] - a[0]) * clamp(a[2]);
          case 'clamp':
            return clamp(a[0]);
          case 'ease': {
            const t = clamp(a[0]);
            return t * t * (3 - 2 * t);
          }
          case 'sin':
            return Math.sin(a[0]);
          case 'cos':
            return Math.cos(a[0]);
          case 'round':
            return Math.round(a[0]);
          case 'floor':
            return Math.floor(a[0]);
          case 'abs':
            return Math.abs(a[0]);
          case 'min':
            return Math.min(...a);
          case 'max':
            return Math.max(...a);
        }
      }
    }
    throw new Error('ANIMATION_EXPRESSION_INVALID');
  };
  const value = run(e);
  if (
    (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > 1_000_000)) ||
    (typeof value === 'string' &&
      (value.length > 4000 || /[<>]|https?:|javascript:|data:|url\(\s*(?!#[A-Za-z][\w-]*\s*\))/i.test(value)))
  ) {
    throw new Error('ANIMATION_EXPRESSION_INVALID');
  }
  return value;
}

export function programDimensions(program: AnimationProgram) {
  return program.root.attrs.viewBox?.k === 'literal' && program.root.attrs.viewBox.v === '0 0 1440 810'
    ? { width: 1440, height: 810 }
    : { width: 720, height: 1280 };
}

export function drawingContext(program: AnimationProgram, seconds: number, frame: number, fps = 24) {
  const timelineSeconds = program.timelineSeconds || seconds;
  return {
    frame: (frame / Math.max(1, seconds * fps)) * (timelineSeconds * fps),
    fps,
    frames: Math.max(1, timelineSeconds * fps),
    seconds: timelineSeconds,
    ...programDimensions(program),
  };
}

const camelToSvgAttr = (attr: string): string => {
  if (['viewBox', 'gradientUnits', 'clipPath', 'textAnchor', 'dominantBaseline'].includes(attr)) return attr;
  return attr.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
};

const escapeXml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function renderProgramFrameToSvg(program: AnimationProgram, seconds: number, frame: number, fps = 24): string {
  const ctx = drawingContext(program, seconds, frame, fps);
  const dims = programDimensions(program);
  const walk = (n: DrawingNode, isRoot = false): string => {
    const attrs: string[] = [];
    if (isRoot) {
      attrs.push('xmlns="http://www.w3.org/2000/svg"');
      attrs.push(`width="${dims.width}"`);
      attrs.push(`height="${dims.height}"`);
    }
    for (const [k, v] of Object.entries(n.attrs)) {
      const val = evaluateDrawing(v, ctx);
      const formatted = typeof val === 'number' ? Number(val.toFixed(3)).toString() : String(val);
      attrs.push(`${camelToSvgAttr(k)}="${escapeXml(formatted)}"`);
    }
    if (n.tag === 'text' && !n.attrs.fontFamily) {
      attrs.push('font-family="Noto Sans CJK SC, Plus Jakarta Sans, sans-serif"');
    }
    const inner = n.children
      .map((c) => ('text' in c ? escapeXml(String(evaluateDrawing(c.text, ctx))) : walk(c, false)))
      .join('');
    return `<${n.tag} ${attrs.join(' ')}>${inner}</${n.tag}>`;
  };
  return walk(program.root, true);
}

export function buildProceduralMotionProgram(opts: {
  aspect: '16:9' | '9:16';
  headline: string;
  subline: string;
  kicker: string;
  palette: [string, string, string];
  motif: 'orbital' | 'waves' | 'architectural' | 'botanical';
  durationSec: number;
}): AnimationProgram {
  const w = opts.aspect === '16:9' ? 1440 : 720;
  const h = opts.aspect === '16:9' ? 810 : 1280;
  const cx = w / 2;
  const cy = opts.aspect === '16:9' ? Math.round(h * 0.46) : Math.round(h * 0.44);
  const [bg, accent, light] = opts.palette;
  const lit = (v: number | string): Expr => ({ k: 'literal', v });
  const vr = (v: string): Expr => ({ k: 'variable', v });
  const bin = (op: string, a: Expr, b: Expr): Expr => ({ k: 'binary', op, a, b });
  const call = (name: string, ...args: Expr[]): Expr => ({ k: 'call', name, args });
  const progress = bin('/', vr('frame'), vr('frames'));
  const eased = call('ease', progress);

  const motifNodes: DrawingNode[] = [];
  if (opts.motif === 'orbital') {
    for (let i = 0; i < 3; i++) {
      const r = (opts.aspect === '16:9' ? 130 : 110) + i * 58;
      motifNodes.push({
        tag: 'circle',
        attrs: {
          cx: lit(cx),
          cy: lit(cy),
          r: call('lerp', lit(r * 0.88), lit(r), eased),
          fill: lit('none'),
          stroke: lit(i === 1 ? accent : light),
          strokeWidth: lit(i === 1 ? 2.5 : 1.2),
          strokeOpacity: lit(0.32 - i * 0.07),
          strokeDasharray: lit(i === 0 ? '10 8' : '24 14'),
          strokeDashoffset: call('lerp', lit(0), lit(i % 2 === 0 ? -180 : 180), progress),
        },
        children: [],
      });
    }
    motifNodes.push({
      tag: 'circle',
      attrs: {
        cx: bin('+', lit(cx), bin('*', lit(140), call('cos', bin('*', progress, lit(6.283))))),
        cy: bin('+', lit(cy), bin('*', lit(140), call('sin', bin('*', progress, lit(6.283))))),
        r: lit(10),
        fill: lit(accent),
        opacity: lit(0.92),
      },
      children: [],
    });
  } else if (opts.motif === 'architectural') {
    for (let i = 0; i < 5; i++) {
      const bw = opts.aspect === '16:9' ? 150 : 96;
      const x0 = cx - 2.5 * (bw + 18) + i * (bw + 18);
      const bh = 140 + ((i * 57) % 140);
      motifNodes.push({
        tag: 'rect',
        attrs: {
          x: lit(Math.round(x0)),
          y: call('lerp', lit(cy + 140), lit(cy + 110 - bh), call('ease', call('clamp', bin('*', progress, lit(1.4 - i * 0.1))))),
          width: lit(bw),
          height: lit(bh),
          rx: lit(10),
          fill: lit(i === 2 ? accent : light),
          fillOpacity: lit(i === 2 ? 0.26 : 0.09),
          stroke: lit(i === 2 ? accent : light),
          strokeOpacity: lit(0.35),
          strokeWidth: lit(1.5),
        },
        children: [],
      });
    }
  } else {
    for (let i = 0; i < 4; i++) {
      const radius = 64 + i * 44;
      motifNodes.push({
        tag: 'ellipse',
        attrs: {
          cx: lit(cx),
          cy: call('lerp', lit(cy + 24), lit(cy - 12), eased),
          rx: call('lerp', lit(radius * 0.85), lit(radius * 1.15), eased),
          ry: call('lerp', lit(radius * 0.52), lit(radius * 0.72), eased),
          fill: lit('none'),
          stroke: lit(i % 2 === 0 ? accent : light),
          strokeWidth: lit(2),
          strokeOpacity: lit(0.35 - i * 0.06),
        },
        children: [],
      });
    }
  }

  const titleY = opts.aspect === '16:9' ? h - 200 : h - 310;
  const fadeIn = call('clamp', bin('/', vr('frame'), lit(14)));

  return normalizeProgram({
    version: 1,
    timelineSeconds: Math.min(30, Math.max(2, opts.durationSec)),
    root: {
      tag: 'svg',
      attrs: { viewBox: lit(`0 0 ${w} ${h}`) },
      children: [
        {
          tag: 'defs',
          attrs: {},
          children: [
            {
              tag: 'radialGradient',
              attrs: { id: lit('stageGlow'), cx: lit('50%'), cy: lit('42%'), r: lit('65%') },
              children: [
                { tag: 'stop', attrs: { offset: lit('0%'), stopColor: lit(accent), stopOpacity: lit(0.24) }, children: [] },
                { tag: 'stop', attrs: { offset: lit('100%'), stopColor: lit(bg), stopOpacity: lit(1) }, children: [] },
              ],
            },
          ],
        },
        { tag: 'rect', attrs: { width: lit(w), height: lit(h), fill: lit(bg) }, children: [] },
        { tag: 'rect', attrs: { width: lit(w), height: lit(h), fill: lit('url(#stageGlow)') }, children: [] },
        ...motifNodes,
        {
          tag: 'text',
          attrs: {
            x: lit(cx),
            y: call('lerp', lit(titleY - 46), lit(titleY - 60), eased),
            fontSize: lit(opts.aspect === '16:9' ? 24 : 26),
            fontWeight: lit('600'),
            textAnchor: lit('middle'),
            fill: lit(accent),
            letterSpacing: lit(3),
            opacity: fadeIn,
          },
          children: [{ text: lit(opts.kicker.slice(0, 28) || 'FLOWSTAGE CINEMA') }],
        },
        {
          tag: 'text',
          attrs: {
            x: lit(cx),
            y: call('lerp', lit(titleY + 14), lit(titleY), eased),
            fontSize: lit(opts.aspect === '16:9' ? 52 : 44),
            fontWeight: lit('700'),
            textAnchor: lit('middle'),
            fill: lit(light),
            opacity: fadeIn,
          },
          children: [{ text: lit(opts.headline.slice(0, 22) || '镜头叙事') }],
        },
        {
          tag: 'text',
          attrs: {
            x: lit(cx),
            y: call('lerp', lit(titleY + 72), lit(titleY + 58), eased),
            fontSize: lit(opts.aspect === '16:9' ? 28 : 28),
            textAnchor: lit('middle'),
            fill: lit(light),
            fillOpacity: lit(0.78),
            opacity: fadeIn,
          },
          children: [{ text: lit(opts.subline.slice(0, 34)) }],
        },
      ],
    },
  });
}
