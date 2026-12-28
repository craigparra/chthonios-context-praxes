# Checks the rules in corpus/rules.yaml on a live Chthonios server: the follow-up request of a check or an update is
# created once every part has a result, and only then, and each check that was summarised gets one request for a report.
# Install the corpus praxis on the server first. No model is called: nothing answers in the test's namespace.
#   python3 -I corpus/test/check-completion.py --server http://127.0.0.1:18080/iac
# It writes Events in the namespace check-completion-test, and deletes them at the end.
# It prints PASS or FAIL for each case and exits 1 if any fails.

import argparse, concurrent.futures, hashlib, json, re, sys, threading, time, urllib.error, urllib.parse, urllib.request, uuid

CORE = "iac.chthonios.org/v1"
NS = "check-completion-test"
CTX = "context.chthonios.org/"

p = argparse.ArgumentParser()
p.add_argument("--server", required=True, help="The Chthonios server's base URL, such as http://127.0.0.1:18080/iac")
base = p.parse_args().server.rstrip("/")
if urllib.parse.urlparse(base).port == 8080:
    sys.exit("refusing port 8080: run this against a development server")


def call(method, path, body=None, content_type="application/json"):
    data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, method=method, headers={"Content-Type": content_type})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            text = r.read()
            return r.status, (json.loads(text) if text else None)
    except urllib.error.HTTPError as e:
        return e.code, None


def get(name):
    status, body = call("GET", f"/namespaces/{NS}/Event/{name}?apiVersion={CORE}")
    return body if status == 200 else None


written = []


def event(name, reason, context, labels=None, annotations=None):
    status, _ = call("POST", "/resources", {
        "apiVersion": CORE, "kind": "Event",
        "metadata": {"namespace": NS, "name": name, "labels": labels, "annotations": annotations},
        "spec": {"type": "Normal" if reason != "TaskFailed" else "Warning", "reason": reason,
                 "time": int(time.time() * 1000), "note": "check-completion test", "context": context},
    })
    written.append(name)
    if status >= 300:
        sys.exit(f"could not write Event {name}: HTTP {status}")


CORPUS = {"apiVersion": "eval.chthonios.org/v1", "kind": "Corpus", "namespace": "demo-corpus", "name": "demo"}
# The source member of a corpus, with the new version's file as its part.
MEMBER = {"apiVersion": "bibo.chthonios.org/v1", "kind": "Manual", "namespace": "demo-corpus", "name": "essay", "part": "essay.1a2b3c4d.md"}
REFS = {"update-corpus": MEMBER}
# The names the agent server takes as requests: REQUEST in its src/live/tasks.ts. It leaves any other Event alone.
TAKEN = re.compile(r"request-[0-9a-f-]{36}(-(final|[0-9a-f]{10}))?")
LONGEST = 63


def request(check, task="check-corpus"):
    event(check, "TaskRequested", {"task": task, "refs": [REFS.get(task, CORPUS)]},
          annotations={CTX + "protocol": "1", CTX + "process": "task", CTX + "transition": "requested",
                       CTX + "participants": ["tester"]})


def record(check, items, **more):
    event(f"result-{check}", "TaskCompleted", {"items": items, **more}, labels={"request": check})


def item_result(check, item, reason="TaskCompleted"):
    event(f"result-{item}", reason, {}, labels={"request": item, "part-of": check})


def wait_for(names, seconds=15):
    """Polls once a second until every name exists or time runs out. Returns {name: Event or None}."""
    found = {name: None for name in names}
    end = time.time() + seconds
    while time.time() < end:
        for name in [n for n, e in found.items() if e is None]:
            found[name] = get(name)
        if all(found.values()):
            break
        time.sleep(1)
    return found


failures = 0


def report(ok, label):
    global failures
    failures += not ok
    print(("PASS" if ok else "FAIL") + ": " + label)


def fresh():
    return f"request-{uuid.uuid4()}"


def part(request):
    """A part's name, as the agent server makes it."""
    return f"{request}-{uuid.uuid4().hex[:10]}"


def report_of(check):
    """The name of the request for a check's report: a UUID made from the check's name."""
    return f"request-{uuid.UUID(bytes=hashlib.md5(f'report after {check}'.encode()).digest(), version=3)}"


def summary_result(check, reason="TaskCompleted"):
    event(f"result-{check}-final", reason, {"summary": {}}, labels={"request": f"{check}-final", "part-of": check, "step": "final"})


def expected(check, task="summarise-check", note="Summarise check", labels=True, ref=CORPUS):
    return {
        "labels": {"part-of": check, "step": "final"} if labels else {},
        "annotations": {CTX + "protocol": "1", CTX + "process": "task", CTX + "transition": "requested",
                        CTX + "participants": ["tester"]},
        "spec": {"type": "Normal", "reason": "TaskRequested", "note": f"{note} {check}",
                 "context": {"task": task,
                             "refs": [{"apiVersion": CORE, "kind": "Event", "namespace": NS, "name": check}, ref]}},
    }


def matches(found, check, **contract):
    want = expected(check, **contract)
    annotations = {k: v for k, v in (found["metadata"].get("annotations") or {}).items() if k.startswith(CTX)}
    spec = {k: found["spec"].get(k) for k in want["spec"]}
    problems = []
    if (found["metadata"].get("labels") or {}) != want["labels"]: problems.append(f"labels {found['metadata'].get('labels')}")
    if annotations != want["annotations"]: problems.append(f"annotations {annotations}")
    if spec != want["spec"]: problems.append(f"spec {spec}")
    if abs(int(found["spec"].get("time") or 0) - time.time() * 1000) > 120000: problems.append("time is not now")
    return problems


UPDATE = {"task": "finish-update", "note": "Finish update", "ref": MEMBER}
REPORT = {"task": "report-corpus", "note": "Report on the corpus after check", "labels": False}


def stamp(found):
    """What changes when an Event is written again."""
    return found and (found["spec"].get("time"), (found["metadata"].get("annotations") or {}).get("iac.chthonios.org/revision"))


try:
    call("POST", "/resources", {"apiVersion": CORE, "kind": "Namespace", "metadata": {"name": NS}})
    status, rule = call("GET", f"/namespaces/agent/RuleSet/check-completion?apiVersion={CORE}")
    if status != 200 or (rule["metadata"].get("labels") or {}).get("praxis") != "corpus":
        sys.exit("the corpus praxis isn't installed on this server")

    # 1. The record first, then both item results at once.
    c1, items1 = fresh(), [fresh(), fresh()]
    request(c1); record(c1, items1)
    burst = [threading.Thread(target=item_result, args=(c1, items1[0])),
             threading.Thread(target=item_result, args=(c1, items1[1], "TaskFailed"))]
    for t in burst: t.start()
    for t in burst: t.join()
    # 2. Both item results, then the record.
    c2, items2 = fresh(), [fresh(), fresh()]
    request(c2); item_result(c2, items2[0]); item_result(c2, items2[1]); record(c2, items2)
    # 3. Nothing to judge.
    c3 = fresh()
    request(c3); record(c3, [])
    # 4. One of two items finished.
    c4, items4 = fresh(), [fresh(), fresh()]
    request(c4); record(c4, items4); item_result(c4, items4[0])
    # 5a. A result for a check that has no record.
    c5 = fresh()
    item_result(c5, fresh())
    # 8. Another praxis's request that split.
    c8, items8 = fresh(), [fresh()]
    request(c8, "mark-set"); record(c8, items8); item_result(c8, items8[0])
    # 9. An update, with one part that failed: a failed part has a result too, so it holds nothing up.
    u1 = fresh()
    parts1 = [part(u1), part(u1)]
    request(u1, "update-corpus"); record(u1, parts1)
    item_result(u1, parts1[0], "TaskFailed"); item_result(u1, parts1[1])
    # 10. An update with no parts: nothing changed, or an earlier one is to be finished.
    u2 = fresh()
    request(u2, "update-corpus"); record(u2, [])
    # 11. An update with a part that has no result yet.
    u3 = fresh()
    parts3 = [part(u3), part(u3)]
    request(u3, "update-corpus"); record(u3, parts3); item_result(u3, parts3[0], "TaskFailed")
    # 12. An update whose plan failed has no list of parts, so there is nothing to finish.
    u4 = fresh()
    request(u4, "update-corpus")
    event(f"result-{u4}", "TaskFailed", {"failure": "prepare"}, labels={"request": u4})
    # 18. An update that asks again about a passage that got no answer, with the record as the agent server writes it.
    u5 = fresh()
    parts5 = [part(u5)]
    same = {"file": MEMBER["part"], "sha256": "1a2b3c4d" * 8}
    planned = {"output": {"from": same, "to": same, "passages": 1, "again": True}}
    request(u5, "update-corpus"); record(u5, parts5, output=planned); item_result(u5, parts5[0])

    summaries = wait_for([f"{c}-final" for c in (c1, c2, c3)])
    found = summaries[f"{c1}-final"]
    problems = matches(found, c1) if found else ["no summary"]
    report(not problems, f"1. record first, results in one burst: the summary matches the contract {problems or ''}")
    report(bool(summaries[f"{c2}-final"]), "2. results first, record last: the summary exists")
    report(bool(summaries[f"{c3}-final"]), "3. nothing to judge: the summary exists")

    updates = wait_for([f"{u}-final" for u in (u1, u2)])
    found = updates[f"{u1}-final"]
    problems = matches(found, u1, **UPDATE) if found else ["no request to finish"]
    report(not problems, f"9. an update with a failed part: the request to finish matches the contract {problems or ''}")
    report(bool(updates[f"{u2}-final"]), "10. an update with no parts: the request to finish exists")

    # 18, to its end: finish_update reads the record, and asks for a check, which has a summary and then a report.
    finish = wait_for([f"{u5}-final"])[f"{u5}-final"]
    problems = matches(finish, u5, **UPDATE) if finish else ["no request to finish"]
    kept = (get(f"result-{u5}") or {}).get("spec", {}).get("context", {}).get("output")
    if kept != planned: problems.append(f"the record's output is {kept}")
    report(not problems, f"18. an update that asks again: the request to finish matches the contract, and the record keeps again {problems or ''}")
    c9 = fresh()
    items9 = [part(c9)]
    summary_result(u5)
    request(c9); record(c9, items9); item_result(c9, items9[0])
    summarised = wait_for([f"{c9}-final"])[f"{c9}-final"]
    summary_result(c9)
    report(bool(summarised) and bool(wait_for([report_of(c9)])[report_of(c9)]), "18. the check that it asks for: its summary and its report are requested")

    # 5b. The summary's own result must not start another summary. It asks for a report, and a failed one does too.
    summary_result(c1)
    summary_result(c2, "TaskFailed")
    # 13. The result of an update's follow-up asks for no report: the check that it requests has its own.
    summary_result(u1)
    # 14. The same results and the same record again.
    before = stamp(found)
    item_result(u1, parts1[0], "TaskFailed"); item_result(u1, parts1[1]); record(u1, parts1)
    reports = wait_for([report_of(c) for c in (c1, c2)])
    found = reports[report_of(c1)]
    problems = matches(found, c1, **REPORT) if found else ["no request for a report"]
    report(not problems, f"13. a check was summarised: the request for a report matches the contract {problems or ''}")
    report(bool(reports[report_of(c2)]), "13. a check's summary failed: the request for a report exists")
    # 15. The summary's result again, and then the report's own result.
    reported = stamp(found)
    summary_result(c1)
    event(f"result-{report_of(c1)}", "TaskCompleted", {"output": {"figures": {}}, "answer": "A report."}, labels={"request": report_of(c1)})
    time.sleep(5)
    report(bool(before) and stamp(get(f"{u1}-final")) == before, "14. an update's results again: its follow-up isn't written again")
    report(bool(reported) and stamp(get(report_of(c1))) == reported, "15. a summary's result again: the request for a report isn't written again")
    report(get(f"{u3}-final") is None, "11. one of two parts finished: nothing to finish yet")
    report(get(f"{u4}-final") is None, "12. an update whose plan failed: nothing to finish")
    report(get(report_of(u1)) is None, "13. an update was finished: no request for a report")
    report(get(f"{c4}-final") is None, "4. one of two items finished: no summary yet")
    report(get(f"{c5}-final") is None, "5. a result whose check has no record: no summary")
    report(get(f"{c1}-final-final") is None, "5. the summary's own result: no second summary")
    status, listed = call("GET", f"/namespaces/{NS}/Event?apiVersion={CORE}&limit=500")
    names = [e["metadata"]["name"] for e in (listed or {}).get("spec", {}).get("items", [])]
    report(status == 200 and [n for n in names if n.startswith(f"{c1}-final")] == [f"{c1}-final"],
           "1. exactly one summary request for the check")

    # 16. Nothing but the follow-ups above: a report's result starts no check, no summary and no other report.
    expect = set(written) | {f"{c}-final" for c in (c1, c2, c3, c9, u1, u2, u5)} | {report_of(c) for c in (c1, c2, c9)}
    others = [n for n in names if n not in expect]
    written.extend(others)
    report(status == 200 and not others, f"16. the rules wrote no other Event {others[:3] or ''}")
    # 17. The names, at their longest: a part's result, and what the rules write.
    made = [parts1[0], f"{u1}-final", f"{c1}-final", report_of(c1)]
    report(all(TAKEN.fullmatch(n) for n in made), "17. the agent server takes each name as a request")
    report(max(len(f"result-{n}") for n in made) <= LONGEST, f"17. each result's name has at most {LONGEST} characters")

    report(get(f"{c8}-final") is None, "8. another praxis's split request: no follow-up")

    # 6. A namespace with more Events than one page of a list: 1,000 requests that sort before every result.
    run = uuid.uuid4().hex[:8]
    fillers = [f"request-0-filler-{run}-{i:04d}" for i in range(1000)]
    def post_batch(names):
        docs = [json.dumps({"apiVersion": CORE, "kind": "Event",
                            "metadata": {"namespace": NS, "name": n, "labels": {"filler": run}},
                            "spec": {"type": "Normal", "reason": "TaskRequested", "time": int(time.time() * 1000),
                                     "note": "check-completion filler", "context": {"task": "filler"}}}) for n in names]
        return call("POST", "/resources", "\n---\n".join(docs).encode(), "application/yaml")[0]
    written.extend(fillers)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        statuses = list(pool.map(post_batch, [fillers[i:i + 250] for i in range(0, 1000, 250)]))
    if any(st >= 300 for st in statuses):
        sys.exit(f"could not write the filler Events: {statuses}")
    c6, items6 = fresh(), [fresh(), fresh()]
    request(c6); record(c6, items6); item_result(c6, items6[0]); item_result(c6, items6[1])
    report(bool(wait_for([f"{c6}-final"])[f"{c6}-final"]), "6. more Events than one page: the summary exists")

    # 7. Writing the record again starts a lost summary again.
    call("DELETE", f"/namespaces/{NS}/Event/{c3}-final?apiVersion={CORE}")
    record(c3, [])
    report(bool(wait_for([f"{c3}-final"])[f"{c3}-final"]), "7. the record written again: the summary is created again")
finally:
    for check in [v for k, v in list(globals().items()) if k in ("c1", "c2", "c3", "c4", "c5", "c6", "c8", "c9", "u1", "u2", "u3", "u4", "u5")]:
        written.extend([f"{check}-final", report_of(check)])
    # Deletes run four at a time; the Chthonios server refuses some under load, so those are retried one by one.
    def delete(name):
        return name, call("DELETE", f"/namespaces/{NS}/Event/{name}?apiVersion={CORE}")[0]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        failed = [n for n, st in pool.map(delete, set(written)) if st >= 300 and st != 404]
    left = [n for n in failed if delete(n)[1] not in (200, 204, 404)]
    if left:
        print(f"could not delete {len(left)} test Events in {NS}, such as {left[0]}")

sys.exit(1 if failures else 0)
