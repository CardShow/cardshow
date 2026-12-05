// Instagram listings Phase 2: import_cards_from_photos and list_imports through the real seller MCP server code
// against the ig-intake-mcp test database.
//   cd tests/show-mode && KEEP_DB=1 ./ig-intake-mcp.test.sh && node ig-intake-mcp.test.mjs
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
const require = createRequire(import.meta.url);
process.env.MCP_SELLER_ENABLED = 'true';
process.env.SUPABASE_URL = 'https://proj.supabase.co';
const S = require('../../netlify/functions/mcp-seller.js')._test;
const DB = process.env.DB || 'cs_ig_intake_mcp';

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = p => `${b64({ alg: 'HS256' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated', ...p })}.sig`;
const TOKEN = jwt({ sub: A, client_id: 'walkig' });
const sql = q => execFileSync('psql', ['-qAt', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-c', q], { encoding: 'utf8' }).trim();
const lit = v => v === null || v === undefined ? 'null' : typeof v === 'object' ? `$j$${JSON.stringify(v)}$j$::jsonb` : typeof v === 'number' ? String(v) : `$s$${v}$s$`;
const dataFor = token => ({
  rpc: async (name, args = {}) => {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const named = Object.entries(args).map(([k, v]) => `${k} => ${k === 'p_client_request_id' && v ? `${lit(v)}::uuid` : lit(v)}`).join(', ');
    try {
      const out = execFileSync('psql', ['-qAt', '-v', 'ON_ERROR_STOP=1', '-d', DB], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
        input: `set session authorization authenticator; set role authenticated;
select set_config('request.jwt.claim.sub', '${claims.sub}', false), set_config('request.jwt.claims', $c$${JSON.stringify(claims)}$c$, false), set_config('request.path', '/rpc/${name}', false) \\g /dev/null
select public.mcp_pre_request() \\g /dev/null
select public.${name}(${named})::text;\n` });
      return { data: JSON.parse(out.trim().split('\n').pop()), error: null };
    } catch (e) {
      const m = /ERROR:\s+(.*)/.exec(String(e.stderr || e.message));
      return { data: null, error: { message: m ? m[1] : 'error' } };
    }
  },
});
function svcStub() {
  const s = { inserts: [] };
  s.rpc = async () => ({ data: { allowed: true } });
  s.from = () => ({ insert: async rows => { s.inserts.push(...rows); return { error: null }; }, update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) });
  return s;
}
let uploadWorks = true; const uploads = [];
const uploadPhoto = async (key, buf, type) => {
  if (!uploadWorks || !key.startsWith(A + '/')) return false;
  uploads.push({ key, type, bytes: buf.length });
  sql(`insert into storage.objects (bucket_id, name) values ('card-captures', '${key}')`);
  return true;
};
const call = async (name, args) => {
  const svc = svcStub();
  const r = await S.handle({ httpMethod: 'POST', headers: { host: 'getcardshow.com', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) },
    { dataFor, svc, uploadPhoto });
  const j = JSON.parse(r.body);
  return { res: j.result, out: j.result?.structuredContent, text: j.result?.content?.[0]?.text, svc };
};
sql(`set session authorization authenticator; set role authenticated;
  select set_config('request.jwt.claim.sub', '${A}', false), set_config('request.jwt.claims', '{"sub":"${A}"}', false);
  select assistant_grant_consent('walkig', 'Claude', array['inventory:read','inventory:write']);`);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]).toString('base64');
const before = Number(sql(`select count(*) from listing_imports`));

let r = await call('import_cards_from_photos', { images: [{ base64: JPEG }] });
ok('01 client_request_id required', r.res.isError && /client_request_id/.test(r.text));
r = await call('import_cards_from_photos', { images: [{ base64: Buffer.from('not an image').toString('base64') }], client_request_id: '77777777-0000-0000-0000-000000000001' });
ok('02 not an image: refused before anything is stored', r.res.isError && /isn't a JPEG/.test(r.text));

const args = { images: [{ base64: JPEG, media_type: 'image/jpeg' }, { url: 'https://example.com/case.jpg' }],
  caption: '1. Wemby $80 2. Luka $60 shipped, OBO', permalink: 'https://www.instagram.com/p/WALK1/',
  client_request_id: '77777777-0000-0000-0000-000000000002' };
r = await call('import_cards_from_photos', args);
ok('03 preview: two photos, the caption, a review-list note; nothing created or uploaded',
  r.out?.status === 'preview' && r.out.preview.photos === 2 && /review list/.test(r.out.preview.note)
  && Number(sql(`select count(*) from listing_imports`)) === before && uploads.length === 0);
const logged = JSON.stringify(r.svc.inserts);
ok('04 the log keeps a photo summary, never the photo itself', !logged.includes(JPEG.slice(0, 200)) && /sha256/.test(logged));

uploadWorks = false;
let c = await call('import_cards_from_photos', { ...args, confirm_token: r.out.confirm_token });
ok('05 confirm with an upload failing: import waits (uploading) and asks for a retry',
  c.out?.status === 'done' && c.out.import_status === 'uploading' && c.out.upload_failed?.[0] === 1 && /Retry/.test(c.out.next));
const impId = c.out?.import_id;
uploadWorks = true;
c = await call('import_cards_from_photos', { ...args, confirm_token: r.out.confirm_token });
ok('06 retry with the same request id: the photo uploads to the dealer\'s import folder, import received, still one import',
  c.out?.status === 'already_done' && c.out.import_id === impId && c.out.import_status === 'received'
  && uploads[0]?.key === `${A}/imports/${impId}/0.jpg`
  && sql(`select status || ':' || image_count || ':' || source from listing_imports where id = '${impId}'`) === 'received:2:mcp'
  && Number(sql(`select count(*) from listing_imports`)) === before + 1);
ok('07 the link photo is kept for the reader to fetch', sql(`select source_url from listing_import_images where import_id = '${impId}' and idx = 1`) === 'https://example.com/case.jpg');
c = await call('import_cards_from_photos', { ...args, confirm_token: r.out.confirm_token });
ok('08 a third retry changes nothing', c.out?.status === 'already_done' && uploads.length === 1);

r = await call('list_imports', {});
ok('09 list_imports shows it with status and photo count', r.out?.imports?.[0]?.id === impId && r.out.imports[0].status === 'received'
  && r.out.imports[0].image_count === 2);
const tools = S.PUBLIC_TOOLS.map(t => t.name);
ok('10 the tools are listed, the write one marked idempotent', tools.includes('import_cards_from_photos') && tools.includes('list_imports')
  && S.PUBLIC_TOOLS.find(t => t.name === 'import_cards_from_photos').annotations.idempotentHint);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
