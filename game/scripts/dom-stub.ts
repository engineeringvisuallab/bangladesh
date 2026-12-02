/** Tiny DOM stub so building models (which draw canvas textures) can be built headlessly in node. */
const noop: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : noop), apply: () => noop, set: () => true });
const g = globalThis as any;
if (typeof g.document === 'undefined') {
  const el = () => ({ width: 0, height: 0, style: {}, getContext: () => noop, toDataURL: () => '', addEventListener() {}, removeEventListener() {}, set src(_v: string) {} });
  g.document = { createElementNS: el, createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => noop, toDataURL: () => '', addEventListener() {} }) };
}
