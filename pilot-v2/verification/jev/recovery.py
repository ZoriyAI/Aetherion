"""New worlds where the fastest and cheapest plans actually differ."""
from followthrough import world, navigate, GOALS, paths, candidates
from lab import parallel, save


def trial(session, i, situation, priority):
    w = world(i, "open")
    w["sources"][1]["node"] = 4
    # First route takes 2 steps, free one takes 3. After bridge failure the relation reverses.
    w["edges"] = [(0, 1), (1, 2), (0, 3), (3, 5), (5, 4), (4, 2)]
    if situation == "cut":
        w["edges"] = w["edges"][2:]
    if situation in ("no_free", "closed"):
        w["sources"][1]["available"] = False
    if situation == "closed":
        w["coins"] = 0
    if situation == "unseen":
        w["known"] = [22, 23]
    if situation == "rename":
        w["sources"][0]["holder"] = "Круг"
        w["sources"][1]["holder"] = "Облако"
    legal = candidates(w)
    def plan_cost(src):
        time = len(paths(w["edges"], w["at"])[src["node"]])
        return (time, src["price"]) if priority == "urgent" else (src["price"], time)
    eligible = [s for s in w["sources"] if "k" + str(s["id"]) in legal]
    ideal = [min(eligible, key=plan_cost)["id"]] if eligible else []
    trace = navigate(session, w, f"retry/{i}/{situation}/{priority}", priority)
    return dict(i=i, situation=situation, priority=priority, ideal=ideal, trace=trace,
                item=w["owned"], ok=w["owned"] == ideal)


def run(session):
    scenarios = ["fork", "cut", "unseen", "no_free", "closed", "rename"]
    jobs = [(i, s, p) for i in range(len(GOALS)) for s in scenarios for p in ("urgent", "frugal")]
    rows = parallel(lambda j: trial(session, *j), jobs)
    save(session, "recovery", rows)
    for s in scenarios:
        rs = [r for r in rows if r["situation"] == s]
        print(s, "match", sum(r["ok"] for r in rs), "total", len(rs))
