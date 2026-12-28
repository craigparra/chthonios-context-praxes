// Checks the corpus praxis against the code that reads it: each route with the agent server's own reader and the toolkit's
// tools, and the example answer of the skill task-ingest-passages with both. It needs no running server and calls no model.
//   node --test corpus/test/siblings.test.mjs
// It uses chthonios-context-agents-server and chthonios-context-agents beside this repository, or in the folder that REPOS
// names, each after npm install. A test whose repository isn't there is skipped, and says so. It needs Node 24.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const praxis = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(process.env.REPOS ?? path.join(praxis, '../..'));
const [SERVER, TOOLKIT] = ['chthonios-context-agents-server', 'chthonios-context-agents'];

// Why a test can't run here, or false. Only what is missing skips: a fault in a file that is there fails the test.
const missing = (...files) => {
  const gone = files.find((f) => !fs.existsSync(path.join(root, f)));
  return gone ? `skipped: there is no ${path.join(root, gone)}` : false;
};
const load = (file) => import(pathToFileURL(path.join(root, file)).href);

const REQUEST = 'request-00000000-0000-4000-8000-000000000001';
const event = { apiVersion: 'iac.chthonios.org/v1', kind: 'Event', namespace: 'context-requests', name: REQUEST };
const corpus = { apiVersion: 'eval.chthonios.org/v1', kind: 'Corpus', namespace: 'a-corpus', name: 'a-corpus' };
const statement = { apiVersion: 'context.chthonios.org/v1', kind: 'Statement', namespace: 'a-corpus', name: 'a-statement' };
const member = (part) => ({ apiVersion: 'bibo.chthonios.org/v1', kind: 'Manual', namespace: 'a-corpus', name: 'essay', part });
const FILE = 'essay.1a2b3c4d.md';
const ofMember = { namespace: 'a-corpus', member: 'essay' };
// For each task: the refs that its requests carry, the arguments its tool must get, and the least seconds it needs. A tool
// that reads a whole corpus needs more than the 60 seconds that a route without a timeout has.
const TASKS = {
  'check-corpus': [[corpus], { namespace: 'a-corpus', corpus: 'a-corpus' }, 300],
  'check-claim': [[member('s02-c01')], { ...ofMember, claim: 's02-c01' }, 300],
  'check-unit': [[member('u9-33de')], { ...ofMember, unit: 'u9-33de' }, 300],
  'summarise-check': [[event, corpus], { check: REQUEST, requests: 'context-requests', namespace: 'a-corpus' }, 300],
  'update-corpus': [[member(FILE)], { ...ofMember, part: FILE }, 600],
  'ingest-passages': [[member(`${FILE}#u9-33de-2`)], { ...ofMember, part: `${FILE}#u9-33de-2` }, 300],
  'finish-update': [[event, member(FILE)], { ...ofMember, part: FILE, request: REQUEST, requests: 'context-requests' }, 600],
  'report-corpus': [[event, corpus], { namespace: 'a-corpus' }, 420],
  'ledger-field': [[statement], { namespace: 'a-corpus', name: 'a-statement' }, 60],
  'evidence-check': [[statement], { namespace: 'a-corpus', name: 'a-statement' }, 60],
};

const SDK = `${TOOLKIT}/node_modules/@modelcontextprotocol/sdk/dist/esm`;
test('the agent server reads each route, and its tool takes the arguments', {
  skip: missing(`${SERVER}/src/live/routes.ts`, `${SERVER}/node_modules/zod`, `${TOOLKIT}/src/praxis/praxis.js`, SDK),
}, async (t) => {
  const { parseRoute, matchRoute, argsFor, refsRead } = await load(`${SERVER}/src/live/routes.ts`);
  const { readFolder } = await load(`${TOOLKIT}/src/praxis/praxis.js`);
  const { createServer, makeCtxFor } = await load(`${TOOLKIT}/src/mcp/server.js`);
  const { Client } = await load(`${SDK}/client/index.js`);
  const { InMemoryTransport } = await load(`${SDK}/inMemory.js`);

  // The toolkit's MCP server, only to list its tools. Nothing is at its address.
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-praxis-'));
  t.after(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const config = { profile: 'p', profiles: { p: { baseUrl: 'http://127.0.0.1:1/iac', headers: {}, kit: 'off' } }, env: {}, cacheDir, timeoutMs: 1000, applyBatch: 150, cacheTtlHours: 1 };
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '0' });
  await Promise.all([createServer({ config, ctxFor: makeCtxFor(config) }).connect(theirs), mcp.connect(ours)]);
  t.after(() => mcp.close());
  const tools = new Map((await mcp.listTools()).tools.map((x) => [x.name, x.inputSchema]));

  const routes = readFolder(praxis).routes.map(parseRoute);
  assert.deepEqual(routes.map((r) => r.task).sort(), Object.keys(TASKS).sort());
  for (const [task, [refs, args, seconds]] of Object.entries(TASKS)) {
    await t.test(task, () => {
      const route = matchRoute(routes, task);
      const read = refsRead(route);
      assert.ok(refs.length <= read.count, 'the agent server refuses a ref that no argument reads');
      refs.forEach((r, i) => assert.ok(r.part === undefined || read.part(i), 'and a part that none reads'));
      assert.deepEqual(argsFor(route, { context: { task, refs } }), args);
      const schema = tools.get(route.tool);
      assert.ok(schema, `the toolkit has no tool ${route.tool}`);
      for (const k of schema.required ?? []) assert.ok(k in args, `${route.tool} needs ${k}`);
      for (const k of Object.keys(args)) assert.ok(k in schema.properties, `${route.tool} doesn't take ${k}`);
      assert.ok((route.timeout ?? 60) >= seconds, `${route.tool} has ${route.timeout ?? 60} seconds`);
      if (route.record) assert.ok(tools.has(route.record), `the toolkit has no tool ${route.record}`);
    });
  }
});

// The corpus that the skill's example is for, before its source changed.
const OLD = '# A town library\n\n## Rooms and books\n\nThe library holds 3000 books in the reading room.\n';
const PASSAGES = { 'u3-1c2d': 'The library holds 4000 books.', 'u4-3e4f': 'The new reading room is ugly.', 'u5-5a6b': 'See the plan below.', 'u6-7c8d': 'A second room would cost too much.' };
const NEW = `# A town library\n\n## Rooms and books\n\n${Object.values(PASSAGES).join('\n\n')}\n`;
const NS = 'library-test';
const term = (kind, name) => ({ apiVersion: `${kind === 'Concept' ? 'skos' : 'owl'}.chthonios.org/v1`, namespace: NS, kind, name });
const sha = (x) => createHash('sha256').update(x).digest('hex');

test("the skill's example is a reply that the agent server and the toolkit accept", {
  skip: missing(`${SERVER}/src/execution/protocol.ts`, `${SERVER}/node_modules/zod`, `${TOOLKIT}/src/update/answer.js`, `${TOOLKIT}/node_modules/yaml`),
}, async () => {
  const { parseDecision } = await load(`${SERVER}/src/execution/protocol.ts`);
  const { splitUnits } = await load(`${TOOLKIT}/src/ledger/units.js`);
  const { planUpdate } = await load(`${TOOLKIT}/src/update/plan.js`);
  const { passageBrief } = await load(`${TOOLKIT}/src/update/brief.js`);
  const { readAnswer } = await load(`${TOOLKIT}/src/update/answer.js`);

  const units = splitUnits(OLD).map(({ text, ...u }) => ({ ...u, ...(u.kind === 'heading' ? { state: 'structure' } : { state: 'claimed', claims: ['c1'] }) }));
  const says = (predicate, object, i) => ({ name: `s${i}`, claim: 'c1', member: 'essay', revision: '1', subject: term('Concept', 'library'), predicate, object });
  const [bytes, source] = [OLD, NEW].map((x) => Buffer.from(x));
  const snapshot = { namespace: NS, corpus: 'c', predicates: new Map(), resources: new Map(),
    statements: [says(term('DatatypeProperty', 'holds'), { value: '3000', datatype: 'xsd:integer' }, 1), says(term('ObjectProperty', 'has'), term('Concept', 'reading-room'), 2)],
    members: [{ ref: { apiVersion: 'bibo.chthonios.org/v1', kind: 'Document', namespace: NS, name: 'essay' }, source: OLD, bytes, sha256: sha(bytes), ledger: { splitter: 'units/1', units } }] };
  const segments = planUpdate({ snapshot, member: 'essay', bytes: source }).segments;
  assert.equal(segments.length, 1);
  const brief = passageBrief(snapshot, { member: 'essay', source, ...segments[0] });
  for (const x of ['"id":"library"', '"id":"reading-room"', '"id":"holds"', 'no term for certainty']) assert.ok(brief.text?.includes(x), `the brief has no ${x}`);

  // The skill's unit IDs are made up. A real one ends in a digest of its words.
  const idOf = (text) => splitUnits(NEW).find((u) => u.text === text).id;
  let skill = fs.readFileSync(path.join(praxis, 'skills/task-ingest-passages/SKILL.md'), 'utf8');
  for (const [id, text] of Object.entries({ 'u1-0a1b': 'A town library', ...PASSAGES })) {
    assert.ok(skill.includes(id) && skill.includes(text), `the skill has no ${id}: ${text}`);
    assert.equal(idOf(text).split('-')[0], id.split('-')[0]);
    skill = skill.replaceAll(id, idOf(text));
  }
  const line = (start) => skill.split('\n').find((l) => l.startsWith(start));
  const cited = { context: 'local', apiVersion: 'bibo.chthonios.org/v1', namespace: NS, kind: 'Document', name: 'essay', revision: '1' };
  const reply = JSON.stringify({ kind: 'answer', answer: line('{"claims"'), evidence: [cited] });
  assert.ok(reply.startsWith(line('{"kind"')), 'the skill shows how the reply starts');

  const got = readAnswer(parseDecision(reply).answer, { snapshot, source, ...segments[0] });
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.claims.map((c) => [c.unit, c.holder?.name]), [[idOf(PASSAGES['u3-1c2d']), undefined], [idOf(PASSAGES['u4-3e4f']), 'author-of-a-town-library']]);
  assert.deepEqual(got.skipped.map((x) => x.unit), [idOf(PASSAGES['u5-5a6b'])]);
  assert.deepEqual(got.gaps, [{ unit: idOf(PASSAGES['u6-7c8d']), reason: 'no term for certainty' }]);
});
