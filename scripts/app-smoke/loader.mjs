import { pathToFileURL } from 'node:url';
const stub = new URL('./three-stub.mjs', import.meta.url).href;
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three' && context.parentURL && context.parentURL.includes('/src/')) {
    return { url: stub, shortCircuit: true, format: 'module' };
  }
  return nextResolve(specifier, context);
}
