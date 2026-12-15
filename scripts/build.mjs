import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
const read = (path) => readFileSync(path, 'utf8');
const files = {
  'index.html': 'text/html; charset=utf-8',
  'style.css': 'text/css',
  'logo.svg': 'image/svg+xml',
  'inter.woff2': 'font/woff2',
  ...Object.fromEntries(
    ['engine', 'app', 'icons', 'sample', 'schema', 'cloud'].map((name) => [
      name + '.js',
      'text/javascript; charset=utf-8',
    ]),
  ),
};
const entries = Object.entries(files).map(([name, type]) => [
  '/' + name,
  [type, readFileSync(name).toString('base64')],
]);
const api = read('server/api.mjs');
const worker = `
${read('engine.js')}
${read('schema.js')}
${api}
const assets= new Map(${JSON.stringify(entries)})
export default {
 async fetch(request,env){
  const path=new URL(request.url).pathname
  if(path==='/api/workspace')return workspace(request,env.DB,RosterSchema.validate)
  if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405})
  const data=assets.get(path==='/'?'/index.html':path)
  if(!data)return new Response('Not found',{status:404})
  const headers={
    'Content-Type':data[0],
    'Cache-Control':'no-cache',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
  }
  return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(data[1]),c=>c.charCodeAt(0)),{headers})
 }
}`;
mkdirSync('dist/server', { recursive: true });
writeFileSync('dist/server/index.js', worker);
writeFileSync('dist/server/package.json', '{"type":"module"}');
cpSync('drizzle', 'dist/drizzle', { recursive: true });
