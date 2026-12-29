#!/usr/bin/env python3
"""Create three isolated wizard UI proof seeds through the packaged JVM.
Usage: python3 -B seed-wizard-browser.py DIST NEW_OUTPUT [RU|EN]
Scripted provider, real dice, SQLite backup only. No database edits or deletion.
"""
import argparse
import copy
import json
import runpy
import sqlite3
import threading
import traceback
from http.server import HTTPServer
from pathlib import Path

kit = runpy.run_path(str(Path(__file__).with_name("campaign-second-wind.py")))
growth, endings = kit["growth"], kit["endings"]
stored, database, write = kit["stored"], kit["database"], kit["write"]
environment = runpy.run_path(str(Path(__file__).with_name("parley-mind-support.py")))["environment"]
SCENES = kit["SCENES"]


class Provider(growth["Provider"]):
    def do_POST(self):
        import io
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        request = json.loads(raw)
        schema = request["response_format"]["json_schema"]
        role = schema["name"]
        if role not in ("ARCHITECT", "ACTIVITY", "GM", "TACTIC"):
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        self.server.calls.append(role)
        try:
            ctx = json.loads(request["messages"][1]["content"])
            text = self.server.text
            if role == "ARCHITECT":
                answer = dict(personRole='Смотрительница водомера', secondRole='Мостовой мастер', thirdRole="",
                              place="Двор водомера", person="Рада", need="Сверить отметки воды",
                              opening="У водомера лежат мокрые верёвки.", central="Найти лодку", side="Осмотреть мельницу",
                              secondPerson="Ян", secondNeed="Проверить мост", thirdPerson="", thirdNeed="",
                              pastWitness="OPENING", pastHours="12", pastAccount="Вода поднялась на одну отметку.")
            elif role == "ACTIVITY":
                kind = {"Вызываю Раду на поединок.": "DUEL_OPENING", "Отдыхаю один час во дворе.": "SHORT"}.get(ctx["current"], "NONE")
                assert kind == "NONE" or kind in ctx["activities"]
                answer = dict(kind=kind, reply="")
            elif role == "GM":
                n = len(self.server.public) + 1
                answer = dict(kind="SCENE", reply=f"Герой сверил отметку {n}.", development=f"Жители сохранили проход {n}.")
                self.server.public.append((answer["reply"], answer["development"]))
            else:
                battle = ctx["battle"]
                order = "TRUCE" if self.server.finish and "TRUCE" in battle["legal"] else "END_TURN"
                assert order in battle["legal"]
                answer = dict(order=order)
            props = schema["schema"]["properties"]
            answer = {key: answer[key] for key in props}
            assert all("enum" not in props[key] or value in props[key]["enum"] for key, value in answer.items())
            body = json.dumps(dict(choices=[dict(finish_reason="stop", message=dict(content=json.dumps(answer)))])).encode()
            self.send_response(200)
        except Exception as error:
            self.server.failures.append(type(error).__name__ + ": " + str(error))
            self.send_response(500)
            body = b"Scripted wizard provider failed"
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def snapshot(p, root, name):
    p.restart()
    dest = root / name
    dest.mkdir(mode=0o700)
    with database(p.folder) as source, sqlite3.connect(dest / "campaign.sqlite") as target:
        source.backup(target)
    assert stored(dest) == stored(p.folder)
    p.resume()
    return copy.deepcopy(p.view)


def scenario(home, root, model):
    folder = root / "source"
    folder.mkdir(mode=0o700)
    p = model.active = endings["Ending"](home, folder, environment(model.server_port), model)
    p.handoffs, p.restarts = 0, 0
    p.classes = {"p1": "WIZARD"}
    try:
        p.step("CREATE", starter="p1", heroes=[dict(seat="p1", character="Мира", basis="WIZARD", skin=None)],
               premise="Город у водомера готовится к дождю.")
        p.step("ACCEPT")
        sheet = dict(growth["bots"]["SHEET"], classSkills=["ARCANA", "HISTORY"], background="SOLDIER",
                     armor=None, shield=False, defense="STANDARD", order="NONE", expertise=[],
                     spells=["spell:magic-missile"])
        p.step("SHEET", **sheet)
        growth["scene"](p)
        p.step("GROWTH", decision="REVIEW")
        growth["scene"](p)
        p.step("GROWTH", decision="REVIEW")
        assert p.view["growth"]["mode"] == "CHOOSE", p.view.get("growth")
        p.step("GROWTH", decision="FIXED")
        assert p.view["growth"]["scholarOptions"], p.view.get("growth")
        scholar = snapshot(p, root, "scholar")
        p.step("GROWTH", decision="SCHOLAR", skill=scholar["growth"]["scholarOptions"][0])
        p.say("Вызываю Раду на поединок.")
        p.step("CONFIRM", speed=30, opponents=["resident:opening", "resident:second"])
        for _ in range(30):
            p.reveal()
            battle = p.view["battle"]
            if battle["next"] == "p1" and not battle["reaction"]:
                break
            if battle["reaction"]:
                p.step("REACT", accept=False)
            else:
                p.step("NPC_STEP")
        else:
            raise AssertionError("Wizard turn not reached")
        order = next(key for key in battle["legal"] if key == "MAGIC_MISSILE:1:resident:opening,resident:opening,resident:opening")
        missile = snapshot(p, root, "missile")
        p.step("BATTLE", order=order)
        model.finish = True
        try:
            for _ in range(30):
                p.reveal()
                battle = p.view["battle"]
                if battle["ended"]:
                    break
                if battle["reaction"]:
                    p.step("REACT", accept=False)
                elif battle["next"] == "npc":
                    p.step("NPC_STEP")
                else:
                    p.step("BATTLE", order="END_TURN")
            else:
                raise AssertionError("Encounter did not end")
        finally:
            model.finish = False
        p.say("Отдыхаю один час во дворе.")
        p.step("CONFIRM")
        assert p.view["rest"]["arcane"], p.view.get("rest")
        arcane = snapshot(p, root, "arcane")
        return dict(scholar=scholar["revision"], missile=missile["revision"], arcane=arcane["revision"])
    finally:
        p.restart()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=lambda p: Path(p).resolve())
    parser.add_argument("new_output", type=lambda p: Path(p).resolve())
    parser.add_argument("locale", nargs="?", choices=("RU", "EN"), default="RU")
    args = parser.parse_args()
    assert __debug__ and (args.dist / "bin/server-app").is_file()
    args.new_output.mkdir(mode=0o700, exist_ok=False)
    report = dict(status="IN_PROGRESS", provider="SCRIPTED", playerController="SCRIPTED")
    with HTTPServer(("127.0.0.1", 0), Provider) as model:
        model.text, model.calls, model.failures = SCENES[args.locale], [], []
        model.public, model.review_windows, model.reviews, model.finish = [], [], 0, False
        threading.Thread(target=model.serve_forever, daemon=True).start()
        try:
            report["revisions"] = scenario(args.dist, args.new_output, model)
            assert not model.failures, model.failures
            report["status"] = "PASS"
        except Exception as error:
            report.update(status="FAIL", error=type(error).__name__ + ": " + str(error))
            (args.new_output / "failure.txt").write_text(traceback.format_exc())
            raise
        finally:
            report.update(modelCalls=model.calls, providerFailures=model.failures)
            write(args.new_output / "proof.json", report)
            model.shutdown()
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
