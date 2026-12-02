import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, ctx, next){ if(/\\.(jpg|png)$/.test(url)) return {format:'module', source:'export default "x"', shortCircuit:true}; return next(url, ctx); }
`));
