// Checks the corpus praxis against the code that reads it: each route with the agent server's own reader and the toolkit's
// tools, the example answer of the skill task-ingest-passages with both, and an update of a small corpus from the request to
// the report. It needs no running server and calls no model: it starts its own on this machine.
//   node --test corpus/test/siblings.test.mjs
// It uses chthonios-context-agents-server and chthonios-context-agents beside this repository, or in the folder that REPOS
// names, each after npm install. Without them, or before npm install, the tests are skipped and say so. It needs Node 24.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const praxis = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(process.env.REPOS ?? path.join(praxis, '../..'));
const [SERVER, TOOLKIT] = ['chthonios-context-agents-server', 'chthonios-context-agents'];

// Why the tests can't run here, or false. Only a repository that isn't there, or isn't installed, skips them. A file of one
// that was moved or renamed fails them.
const gone = [SERVER, TOOLKIT].flatMap((r) => [r, `${r}/node_modules`]).find((f) => !fs.existsSync(path.join(root, f)));
const skip = gone ? `skipped: there is no ${path.join(root, gone)}` : false;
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
// A client of the toolkit's MCP server, which works on the Chthonios server at an address.
async function toolkit(t, baseUrl) {
  const { createServer, makeCtxFor } = await load(`${TOOLKIT}/src/mcp/server.js`);
  const { Client } = await load(`${SDK}/client/index.js`);
  const { InMemoryTransport } = await load(`${SDK}/inMemory.js`);
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'corpus-praxis-'));
  t.after(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const config = { profile: 'p', profiles: { p: { baseUrl, headers: {}, kit: 'off' } }, env: {}, cacheDir, timeoutMs: 10000, applyBatch: 150, cacheTtlHours: 1 };
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '0' });
  await Promise.all([createServer({ config, ctxFor: makeCtxFor(config) }).connect(theirs), mcp.connect(ours)]);
  t.after(() => mcp.close());
  return mcp;
}

test('the agent server reads each route, and its tool takes the arguments', { skip }, async (t) => {
  const { parseRoute, matchRoute, argsFor, refsRead } = await load(`${SERVER}/src/live/routes.ts`);
  const { readFolder } = await load(`${TOOLKIT}/src/praxis/praxis.js`);
  const mcp = await toolkit(t, 'http://127.0.0.1:1/iac'); // only to list its tools: nothing is at the address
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

// The corpus that the skill's example is for, before its source changed. Its last passage stays, and keeps its terms in use.
// The corpus has no rule and no view yet, so the example brings the first of each, and the first holder.
const STAYS = 'The library has a reading room, and holds 20 maps there.';
const OLD = `# A town library\n\n## Rooms and books\n\nThe library holds 3000 books in the reading room.\n\n${STAYS}\n`;
const PASSAGES = { 'u3-1c2d': 'The library holds 4000 books and must have an atlas.', 'u4-3e4f': 'The new reading room is ugly.', 'u5-5a6b': 'See the plan below.', 'u6-7c8d': 'A second room would cost too much.' };
const NEW = `# A town library\n\n## Rooms and books\n\n${Object.values(PASSAGES).join('\n\n')}\n\n${STAYS}\n`;
const NS = 'library-test';
const term = (kind, name) => ({ apiVersion: `${kind === 'Concept' ? 'skos' : 'owl'}.chthonios.org/v1`, namespace: NS, kind, name });
const ESSAY = { apiVersion: 'bibo.chthonios.org/v1', kind: 'Document', namespace: NS, name: 'essay' };
const LEDGER = 'chthonios-ledger/1';
const sha = (x) => createHash('sha256').update(x).digest('hex');

const MUST = { apiVersion: 'bcp14.chthonios.org/v1', namespace: 'bcp14', kind: 'Keyword', name: 'MUST' };
// What its two claims say, each Statement with its claim.
const LIBRARY = term('Concept', 'library');
const holds = (value) => [LIBRARY, term('DatatypeProperty', 'holds'), { value, datatype: 'xsd:integer' }];
const HAS = [LIBRARY, term('ObjectProperty', 'has'), term('Concept', 'reading-room')];
const CLAIMS = [['c1', ...holds('3000')], ['c1', ...HAS], ['c2', ...HAS], ['c2', ...holds('20')]];
// The old version's units, as its ledger has them.
const oldUnits = (splitUnits) => splitUnits(OLD).map(({ text, ...u }) => ({ ...u, ...(u.kind === 'heading' ? { state: 'structure' } : { state: 'claimed', claims: [text === STAYS ? 'c2' : 'c1'] }) }));

// The skill's example answer, with the real unit IDs. The skill's own are made up: a real one ends in a digest of its words.
async function example() {
  const { splitUnits } = await load(`${TOOLKIT}/src/ledger/units.js`);
  const idOf = (text) => splitUnits(NEW).find((u) => u.text === text).id;
  let skill = fs.readFileSync(path.join(praxis, 'skills/task-ingest-passages/SKILL.md'), 'utf8');
  for (const [id, text] of Object.entries({ 'u1-0a1b': 'A town library', ...PASSAGES })) {
    assert.ok(skill.includes(id) && skill.includes(text), `the skill has no ${id}: ${text}`);
    assert.equal(idOf(text).split('-')[0], id.split('-')[0]);
    skill = skill.replaceAll(id, idOf(text));
  }
  const line = (start) => skill.split('\n').find((l) => l.startsWith(start));
  const answer = line('{"claims"');
  return { idOf, answer, reply: (cited) => {
    const reply = JSON.stringify({ kind: 'answer', answer, evidence: [cited] });
    assert.ok(reply.startsWith(line('{"kind"')), 'the skill shows how the reply starts');
    return reply;
  } };
}

test("the skill's example is a reply that the agent server and the toolkit accept", { skip }, async () => {
  const { parseDecision } = await load(`${SERVER}/src/execution/protocol.ts`);
  const { splitUnits } = await load(`${TOOLKIT}/src/ledger/units.js`);
  const { planUpdate } = await load(`${TOOLKIT}/src/update/plan.js`);
  const { passageBrief } = await load(`${TOOLKIT}/src/update/brief.js`);
  const { readAnswer } = await load(`${TOOLKIT}/src/update/answer.js`);

  const [bytes, source] = [OLD, NEW].map((x) => Buffer.from(x));
  const snapshot = { namespace: NS, corpus: 'c', predicates: new Map(), resources: new Map(),
    statements: CLAIMS.map(([claim, subject, predicate, object], i) => ({ name: `s${i}`, claim, member: 'essay', revision: '1', subject, predicate, object })),
    members: [{ ref: ESSAY, source: OLD, bytes, sha256: sha(bytes), ledger: { splitter: 'units/1', units: oldUnits(splitUnits) } }] };
  const segments = planUpdate({ snapshot, member: 'essay', bytes: source }).segments;
  assert.equal(segments.length, 1);
  const brief = passageBrief(snapshot, { member: 'essay', source, ...segments[0] });
  for (const x of ['"id":"library"', '"id":"reading-room"', '"id":"holds"', '"id":"has"', 'bcp14:MUST', 'no term for certainty']) assert.ok(brief.text?.includes(x), `the brief has no ${x}`);

  const { idOf, reply } = await example();
  const got = readAnswer(parseDecision(reply({ context: 'local', ...ESSAY, revision: '1' })).answer, { snapshot, source, ...segments[0] });
  assert.deepEqual(got.problems, []);
  assert.deepEqual(got.claims.map((c) => [c.unit, c.holder?.name]),
    [[idOf(PASSAGES['u3-1c2d']), undefined], [idOf(PASSAGES['u3-1c2d']), undefined], [idOf(PASSAGES['u4-3e4f']), 'author-of-a-town-library']]);
  // The fact has no strength, and the rule has it on its own Statement.
  assert.deepEqual(got.claims.slice(0, 2).map((c) => c.statements.map((x) => [x.predicate.name, x.strength])), [[['holds', undefined]], [['has', MUST]]]);
  assert.deepEqual(got.skipped.map((x) => x.unit), [idOf(PASSAGES['u5-5a6b'])]);
  assert.deepEqual(got.gaps, [{ unit: idOf(PASSAGES['u6-7c8d']), reason: 'no term for certainty' }]);
});

// The agent server's own task server, with this praxis's routes and the toolkit's tools, on the toolkit's stand-in for a
// Chthonios server. Two things are played here: the model, and the rule in rules.yaml, which only a Chthonios server can run.
// check-completion.py holds the rule to the same requests.
test('a passage that got no answer is asked again, and that update too ends with a check and a report', { skip }, async (t) => {
  const { taskServer, taskSettings } = await load(`${SERVER}/src/live/tasks.ts`);
  const { connect } = await load(`${SERVER}/src/live/chthonios.ts`);
  const { ToolError } = await load(`${SERVER}/src/live/kit.ts`);
  const { DEFAULT_LIMITS, resolveProfile } = await load(`${SERVER}/src/live/provider.ts`);
  const { add } = await load(`${SERVER}/test/live-fixture.ts`);
  const { endpoint, submitted } = await load(`${SERVER}/test/live-http.ts`);
  const { startFake } = await load(`${TOOLKIT}/test/mcp/fake-server.js`);
  const { Client } = await load(`${TOOLKIT}/src/mcp/client.js`);
  const { startUpdate } = await load(`${TOOLKIT}/src/mcp/tools/update.js`);
  const { PACK } = await load(`${TOOLKIT}/src/update/views.js`);
  const { readFolder } = await load(`${TOOLKIT}/src/praxis/praxis.js`);
  const { splitUnits } = await load(`${TOOLKIT}/src/ledger/units.js`);

  // The corpus, the context pack's terms that a brief lists, the routes and the ingester's release. The two judges
  // aren't released, so the parts of a check fail.
  const [CORE, CTX, REQUESTS] = ['iac.chthonios.org/v1', 'context.chthonios.org/v1', 'context-requests'];
  const resource = (r, spec, annotations) => ({ apiVersion: r.apiVersion, kind: r.kind, metadata: { namespace: r.namespace, name: r.name, ...(annotations && { annotations }) }, spec });
  const kit = new Map();
  add(kit, 'passage-ingester', 'PersonaProfile', 'PERSONA.md');
  add(kit, 'task-ingest-passages', 'Skill', 'SKILL.md', 'PersonaProfile/passage-ingester');
  const label = (name) => ({ rdfs: { label: { value: name, language: 'en' } } });
  const terms = [LIBRARY, term('Concept', 'reading-room'), term('DatatypeProperty', 'holds'), term('ObjectProperty', 'has'),
    ...PACK.predicates.map((x) => x.ref), ...PACK.classes, ...PACK.strengths];
  const statements = CLAIMS.map(([claim, subject, predicate, object], i) => resource({ apiVersion: CTX, kind: 'Statement', namespace: NS, name: `s${i}` },
    { subject, predicate, object },
    { 'context.chthonios.org/claim': claim, 'context.chthonios.org/source': `${ESSAY.apiVersion}/${NS}/Document/essay`, 'context.chthonios.org/evidence': 'The library' }));
  let stops = false; // whether an update stops at its last step, when it asks for its check
  const chthonios = await startFake({
    revisions: true, verbs: () => [200, {}], refuse: (_method, _path, doc) => stops && doc.spec?.context?.task === 'check-corpus',
    documents: { [`${NS}/essay.md`]: OLD, [`${NS}/essay.md.${sha(OLD).slice(0, 8)}.ledger.json`]:
      JSON.stringify({ format: LEDGER, splitter: 'units/1', source: { name: 'essay.md', sha256: sha(OLD) }, units: oldUnits(splitUnits) }),
      ...Object.fromEntries([...kit].filter(([, v]) => typeof v === 'string').map(([k, v]) => [`context-kit/${k}`, v])) },
    resources: [...terms.map((x) => resource(x, label(x.name))), ...statements, ...[...kit.values()].filter((v) => typeof v !== 'string'),
      ...readFolder(praxis).routes.map((r) => ({ ...r, metadata: { ...r.metadata, namespace: REQUESTS } })),
      resource(ESSAY, { bibo: { uri: { value: `/iac/documents/${NS}/essay.md`, datatype: 'xsd:anyURI' } } }),
      resource({ apiVersion: 'eval.chthonios.org/v1', kind: 'Corpus', namespace: NS, name: 'library-corpus' }, { dcterms: { hasPart: ESSAY } })],
  });
  t.after(() => chthonios.close());

  // The model gives a reply that can't be used until it is well, and then the skill's example.
  const { reply } = await example();
  let well = false;
  const { calls, routine } = await endpoint(t, (call) => (well ? reply(submitted(call).ref) : 'I cannot'));
  const mcp = await toolkit(t, chthonios.baseUrl);
  const given = [];
  const tools = { async call(tool, args, signal, timeout) {
    const r = await mcp.callTool({ name: tool, arguments: args }, undefined, { signal, timeout });
    const value = JSON.parse(r.content[0].text);
    if (r.isError) throw new ToolError(value.error);
    given.push([tool, value]);
    return value;
  }, async close() {} };
  const store = connect(chthonios.baseUrl);
  const all = { ...store, list: (api, ns, kind) => store.list(api, ns, kind) }; // the stand-in has no filter on time
  const server = taskServer(taskSettings.parse({ requests: REQUESTS, namespaces: [NS], source: 'urn:test', profile: 'routine', poll: 3600 }), 'a-token', all, all,
    (_profile, id) => resolveProfile(routine, { ROUTINE_KEY: 'test' }, id), tools, () => DEFAULT_LIMITS);
  t.after(() => server.app.close());

  const read = (name) => store.get(REQUESTS, 'Event', name);
  // Gives the agent server a request, and returns the result once it and its parts are done.
  const run = async (name, reason = 'TaskCompleted') => {
    const sent = await server.app.inject({ method: 'POST', url: '/events', payload: await read(name), headers: { authorization: 'Bearer a-token', 'content-type': 'application/json',
      'ce-specversion': '1.0', 'ce-id': name, 'ce-source': 'urn:test', 'ce-type': 'org.chthonios.iac.v1.Event', 'ce-verb': 'create' } });
    assert.equal(sent.statusCode, 202);
    await server.idle();
    const result = await read(`result-${name}`);
    assert.equal(result?.spec.reason, reason, `${name}: ${JSON.stringify(result?.spec.context)}`);
    return result.spec.context;
  };
  // What the rule does: a request that follows another one, with that one and its refs.
  const follow = async (of, name, task, labels, reason) => {
    const { metadata: { annotations }, spec } = await read(of);
    const { 'iac.chthonios.org/revision': _r, ...kept } = annotations;
    await store.create({ apiVersion: CORE, kind: 'Event', metadata: { namespace: REQUESTS, name, ...(labels && { labels }), annotations: kept },
      spec: { type: 'Normal', reason: 'TaskRequested', time: Date.now(), note: task, context: { task, refs: [{ apiVersion: CORE, kind: 'Event', namespace: REQUESTS, name: of }, ...spec.context.refs] } } });
    return run(name, reason);
  };
  const gather = async (name, task, reason) => {
    const record = await run(name);
    for (const item of record.items) assert.ok(await read(`result-${item}`), `${item} has no result`);
    return { record, final: await follow(name, `${name}-final`, task, { 'part-of': name, step: 'final' }, reason) };
  };
  // An update from the command to the report, or to where it stops.
  const update = async (source = NEW) => {
    const { requested, said } = await startUpdate(new Client({ baseUrl: chthonios.baseUrl, headers: {} }), NS, 'essay', Buffer.from(source));
    assert.ok(requested, said);
    const { record, final } = await gather(requested, 'finish-update', stops ? 'TaskFailed' : undefined);
    const planned = given.findLast(([tool]) => tool === 'update_work')[1];
    const { requests: _q, ...rest } = planned;
    assert.deepEqual(record.output, rest, 'the record has what update_work gave');
    if (stops) return { requested };
    const check = await gather(final.output.check, 'summarise-check');
    const report = await follow(final.output.check, `request-${randomUUID()}`, 'report-corpus');
    return { requested, said, plan: record.output.output, parts: record.items, done: final.output, check, report: report.output };
  };

  const first = await update();
  assert.equal(first.plan.again, undefined);
  assert.equal((await read(`result-${first.parts[0]}`)).spec.reason, 'TaskFailed');
  assert.equal(calls.length, 2, 'an unusable reply is asked for once more');
  assert.equal(first.done.gaps.length, Object.keys(PASSAGES).length);
  assert.match(first.report.text, /not answered yet: give the file again/);

  well = true;
  const second = await update();
  assert.match(second.said, /to ask again about the passages that got no answer/);
  assert.equal(second.plan.again, true);
  assert.equal(second.parts.length, 1);
  assert.equal(calls.length, 3);
  assert.deepEqual([second.done.changed, second.done.counts.claims, second.done.problems], [true, 3, []]);
  assert.deepEqual(second.done.gaps.map((g) => g.reason), ['no term for certainty']);
  assert.notEqual(second.done.check, first.done.check);
  assert.ok(second.check.record.items.length > 0, 'the check has the new claims to judge');
  assert.equal(second.report.kept, 'library-corpus.report.json');
  assert.doesNotMatch(second.report.text, /not answered yet/);
  // The first rule of this corpus is stored, and its first view: the node and the new graph for its holder both name them.
  const about = (name) => store.list(CTX, NS, 'Statement').then((all) => all.filter((x) => x.spec.object.name === name).map((x) => [x.spec.subject.kind, x.spec.predicate.name]).sort());
  assert.deepEqual(await about('MUST'), [['Statement', 'type']]);
  assert.deepEqual(await about('author-of-a-town-library'), [['Entity', 'creator'], ['Thing', 'creator']]);

  // An update that stops after the member took its version, and the next one, which finishes it. Each only takes a passage
  // away, so no model is asked. finished must stay in the result: without it, a gap that a person closed can open again.
  const [shorter, shortest] = [[PASSAGES['u5-5a6b']], [PASSAGES['u5-5a6b'], PASSAGES['u6-7c8d']]].map((gone) => gone.reduce((text, x) => text.replace(`${x}\n\n`, ''), NEW));
  stops = true;
  const third = await update(shorter);
  stops = false;
  const fourth = await update(shortest);
  assert.equal((await read(`result-${fourth.requested}`)).spec.context.output.output.finished, third.requested);
  assert.equal(fourth.report.kept, 'library-corpus.report.json');
  assert.equal(calls.length, 3);
});
