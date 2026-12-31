"""Guard the distinction between dictated text, player consent and server facts."""
import io
import json
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

kit = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-review.py")))


class SpeechTests(unittest.TestCase):
    def test_an_incomplete_decision_is_never_consent(self):
        decide = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-table.py")))["decide"]
        env = dict(AETHERION_AI_MODEL="test", AETHERION_AI_PORT="8080")
        def response(reason, content):
            return io.BytesIO(json.dumps({"choices": [{"finish_reason": reason, "message": {"content": content}}]}).encode())
        with patch("urllib.request.build_opener") as client:
            send = client.return_value.open
            send.side_effect = [response("length", '{"choice":"PROPOSE","reason":"ворота'),
                                response("stop", '{"choice":"PAUSE","reason":"до завтра"}')]
            self.assertEqual(decide(env, "p1", "decision", {})["choice"], "PAUSE")
            self.assertEqual(send.call_count, 2)
            send.reset_mock()
            send.side_effect = [response("length", '{"choice":"SIGN","words":""}'),
                                response("stop", '{"choice":"SIGN","words":'),
                                response("stop", '{"choice":"SIGN","words":1}')]
            with self.assertRaisesRegex(ValueError, "INVALID_SYNTHETIC_UTTERANCE"):
                decide(env, "p2", "confirm", {})
            self.assertEqual(send.call_count, 3)

    def test_synthetic_repair_guides_only_the_spoken_field_and_keeps_optional_silence(self):
        fields = {"words": None, "choice": ["SIGN", "DECLINE"]}
        schema = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-table.py")))["player_schema"]
        initial = schema(fields, False)["properties"]
        repaired = schema(fields, True)["properties"]
        self.assertEqual(initial["words"], {"type": "string"})
        self.assertEqual(initial["choice"], repaired["choice"])
        self.assertEqual(schema({"choice": ["STOP"]}, True)["properties"], {"choice": {"type": "string", "enum": ["STOP"]}})
        pattern = repaired["words"]["pattern"]
        for words in ("", "Отнесу два ведра.", "Позову её отца — пусть войдёт!", "Жду 2 дня."):
            self.assertRegex(words, pattern)
        for words in ("Иду к lake", "Где吹 ты?", "А" * 161):
            self.assertNotRegex(words, pattern)

    def test_bad_bot_source_is_not_a_voice_failure(self):
        self.assertFalse(kit["russian_line"]("Кто吹ел бусину?"))
        self.assertFalse(kit["russian_line"]("..."))
        self.assertTrue(kit["russian_line"]("Беру 2 монеты, всё верно?"))

    def test_silent_or_mixed_alphabet_revision_cannot_become_a_new_recording(self):
        attempts = []
        def hear(line, n):
            attempts.append(line)
            return "Что-то другое"
        with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
            kit["dictate"]("Иду к озеру", hear, lambda _: "REPEAT", lambda **_: None,
                           lambda _: "Иду к lake")
        self.assertEqual(attempts, ["Иду к озеру"] * 3)

    def test_broken_source_is_refused_before_any_synthesis(self):
        with self.assertRaisesRegex(ValueError, "INVALID_SYNTHETIC_UTTERANCE"):
            self.read("Кто吹ел бусину?", [])

    def test_only_the_player_can_discard_a_failed_draft_and_speak_again(self):
        logs = []
        def discard(data):
            self.assertEqual(data["draft"], "Посмотрю на ярмо")
            self.assertEqual(data["heard"], "Посмотрю на яму")
            return {"choice": "REDICTATE", "words": "Хочу узнать цену"}
        result = kit["dictate"]("Посмотрю на ярмо", lambda _, n: "Посмотрю на яму" if n <= 3 else "Хочу узнать цену!",
                                lambda _: "REPEAT", lambda **r: logs.append(r), restart=discard)
        self.assertEqual(result, ("Хочу узнать цену!", True))
        self.assertEqual([r["recording"] for r in logs if "recording" in r], [1, 2, 3, 4])
        self.assertEqual(sum(r.get("draftDiscarded", False) for r in logs), 1)
        self.assertEqual(sum(r.get("review") == "EXACT" for r in logs), 1)

    def test_ending_or_abort_or_corrupt_retake_never_forges_a_turn(self):
        for decision in ("STOP", "SIGN", "REDICTATE"):
            logs = []
            with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
                kit["dictate"]("Считаю овец", lambda *_: "", lambda _: "ACCEPT",
                               lambda **r: logs.append(r), restart=lambda _: {"choice": decision, "words": ""})
            self.assertEqual(sum("recording" in r for r in logs), 3)

    def test_second_failed_draft_never_retries_forever(self):
        logs = []
        with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
            kit["dictate"]("Смотрю вверх", lambda *_: "", lambda _: "ACCEPT", lambda **r: logs.append(r),
                           restart=lambda _: {"choice": "REDICTATE", "words": "Смотрю вниз"})
        self.assertEqual(sum("recording" in r for r in logs), 6)

    def read(self, source, replies, votes=()):
        self.log = []
        heard = iter(replies)
        vote = iter(votes)
        return kit["dictate"](source, lambda *a: next(heard), lambda *a: next(vote),
                              lambda **fields: self.log.append(fields))

    def test_preserves_actual_transcript_case_and_punctuation(self):
        line, exact = self.read("Несу мёд!", ["несу мед."])
        self.assertEqual((line, exact), ("несу мед.", True))

    def test_accepted_paraphrase_is_only_what_whisper_returned(self):
        line, exact = self.read("Останусь здесь.", ["Я останусь здесь."], ["ACCEPT"])
        self.assertEqual((line, exact), ("Я останусь здесь.", False))
        self.assertEqual(self.log[0]["review"], "ACCEPT")

    def test_rejected_recording_requires_new_audio(self):
        result = self.read("Не трогаю меч.", ["Трогаю меч.", "не трогаю меч."])
        self.assertEqual(result, ("не трогаю меч.", True))
        self.assertEqual([x["review"] for x in self.log], ["REPEAT", "EXACT"])

    def test_never_resurrect_original_on_bad_recordings(self):
        with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
            self.read("Отдаю две монеты", ["", "Отдаю две монеты\x00", ""])
        self.assertEqual(len(self.log), 3)

    def test_repeat_can_be_spoken_in_different_words_but_only_recording_can_be_sent(self):
        clips, edits = [], []
        def hear(words, attempt):
            clips.append(words)
            return ["Беру меч.", "Я не возьму меч."][attempt-1]
        line, exact = kit["dictate"]("Не беру меч.", hear, lambda *_: "ACCEPT",
                                     lambda **data: edits.append(data),
                                     lambda *_: "Я не возьму меч!")
        self.assertEqual(clips, ["Не беру меч.", "Я не возьму меч!"])
        self.assertEqual(line, "Я не возьму меч.")
        self.assertTrue(exact)
        self.assertEqual(edits[-1]["firstIntent"], "Не беру меч.")

    def test_new_numeric_amount_never_auto_approved(self):
        with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
            self.read("Даю 1 монету.", ["Даю 10 монет."] * 3)
        self.assertEqual(len(self.log), 3)

    def test_changed_spoken_number_cannot_be_voted_through(self):
        with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
            self.read("Даю две монеты.", ["Даю три монеты."] * 3, ["ACCEPT"] * 3)

    def test_a_single_misheard_word_is_not_a_whole_replacement_action(self):
        calls = []
        def clip(words, attempt):
            calls.append(words)
            return "Ищем ключ" if attempt == 1 else words
        line, _ = kit["dictate"]("Ищу ключ под ковром", clip, lambda _: "REPEAT",
                                 lambda **_: None, lambda _: "Ковром")
        self.assertEqual(line, "Ищу ключ под ковром")

    def test_deliberate_slower_repeat_precedes_paraphrase_and_uses_a_new_clip(self):
        attempts = []
        def hear(words, n):
            attempts.append((words, n))
            return "Иду сам" if n == 1 else "Не иду один!"
        line, exact = kit["dictate"]("Не иду один.", hear, lambda _: self.fail("unexpected vote"),
                                     lambda **_: None, lambda _: self.fail("too early"), repeat_verbatim=True)
        self.assertEqual(attempts, [("Не иду один.", 1), ("Не иду один.", 2)])
        self.assertEqual((line, exact), ("Не иду один!", True))

    def test_rephrasing_cannot_replace_the_original_intent_unchecked(self):
        calls = []
        def vote(data):
            calls.append(data)
            return "REPEAT" if data["intended"] == "Оставляю кошель на столе" else "ACCEPT"
        with self.assertRaisesRegex(RuntimeError, "UNCLEAR_SPEECH"):
            kit["dictate"]("Оставляю кошель на столе", lambda *_: "Забираю кошель со стола",
                           vote, lambda **_: None, lambda _: "Забираю кошель со стола")
        self.assertTrue(all(c["intended"] == "Оставляю кошель на столе" for c in calls))

    def test_reviewer_may_not_declare_a_nonmatch_exact(self):
        with self.assertRaisesRegex(ValueError, "INVALID_REVIEW"):
            self.read("Ухожу", ["Прошу"], ["EXACT"])

    def test_projection_belongs_only_to_active_seat(self):
        view = dict(phase="PLAY", seat="p1", revision=4, world={"place":"Поле"}, recent=[{"line": "здесь"}],
                    company={"worldTerms":{"portraits":{"FIGHTER":"Щит"}}, "heroes":[dict(seat="p1",basis="FIGHTER")]},
                    runtime={"currentHp":4}, privateCache={"other":"чужое"})
        get = kit["project"]
        one = get(view, "p1")
        self.assertNotIn("чужое", repr(one))
        self.assertEqual(one["world"]["place"], "Поле")
        self.assertIn("здесь", repr(one))
        with self.assertRaises(ValueError):
            get(view, "p2")
        with self.assertRaises(ValueError):
            get(dict(view, phase="HANDOFF"), "p1")

    def test_personal_decision_does_not_require_a_planned_scene(self):
        self.assertNotIn("next", kit["QUESTIONS"]["decision"][1])
        self.assertEqual(kit["QUESTIONS"]["decision"][1]["choice"], ["CONTINUE", "PAUSE", "PROPOSE"])


class TravelTest(unittest.TestCase):
    def setUp(self):
        self.route = dict(kind="WALK", starter="p2", **{"from": "Мост"}, to="Пруд", feet=600, minutes=2, seconds=0, pace='NORMAL')
        self.company = dict(worldTerms=dict(portraits={"FIGHTER": "Страж"}),
                            heroes=[dict(seat=s, basis="FIGHTER") for s in ("p1", "p2")])
        self.start = dict(phase="PLAY", revision=4, minute=10, world=dict(place="Мост"), company=self.company)
        self.view = dict(self.start, seat="p2", activity=self.route, pending=dict(words="Уходим"))
        self.hidden = lambda s, r: dict(phase="HANDOFF", seat=s, revision=r)
        self.offered = dict(self.start, seat="p1", revision=6, activity=self.route)
        self.handoffs, self.calls, self.replays, self.trace, self.choices = 0, [], [], [], []

    def step(self, verb):
        self.calls.append(verb)
        self.view = next(self.views)
        return verb

    def run_votes(self, answers, views):
        self.views = iter(views)
        def ask(seat, task, screen):
            self.assertEqual((seat, task), (screen["seat"], "walk"))
            self.assertEqual(self.route, screen["route"])
            if seat != self.route["starter"]:
                self.assertNotIn("Уходим", repr(screen))
            self.choices.append(seat)
            return dict(choice=answers[seat])
        kit["walk"](self, ask, lambda **e:self.trace.append(e), self.replays.append)
        self.assertEqual(self.calls, self.replays)

    def test_starter_can_cancel_without_a_handoff(self):
        self.run_votes({"p2": "CANCEL"}, [dict(self.start, revision=5, seat="p2")])
        self.assertEqual(self.choices, ["p2"])
        self.assertEqual(self.handoffs, 0)

    def test_second_player_has_a_real_veto_and_takes_no_time(self):
        for answer, minutes, place in [("CANCEL", 0, "Мост"), ("CONFIRM", 2, "Пруд")]:
            with self.subTest(answer):
                table = TravelTest()
                table.setUp()
                table.run_votes({"p2": "CONFIRM", "p1": answer}, [
                    self.hidden("p1", 5), self.offered, self.hidden("p2", 7),
                    dict(self.start, revision=8, seat="p2", minute=10+minutes, world=dict(place=place))])
                self.assertEqual(table.choices, ["p2", "p1"])
                self.assertEqual(table.calls, ["CONFIRM", "REVEAL", answer, "REVEAL"])
                self.assertEqual(table.trace[-1]["minutes"], minutes)

    def test_fractional_legs_settle_once_and_cancel_retains_previous_seconds(self):
        for choice, previous, expected, elapsed in [
            ("CONFIRM", 0, 45, 0), ("CONFIRM", 45, 30, 1), ("CANCEL", 45, 45, 0),
        ]:
            with self.subTest(choice=choice, carry=previous):
                table = TravelTest()
                table.setUp()
                table.travel_seconds = previous
                table.route.update(feet=300, pace="FAST", minutes=0, seconds=45)
                destination = "Пруд" if choice == "CONFIRM" else "Мост"
                table.run_votes({"p2": "CONFIRM", "p1": choice}, [
                    table.hidden("p1", 5), table.offered, table.hidden("p2", 7),
                    dict(table.start, revision=8, seat="p2", minute=10+elapsed, world=dict(place=destination))])
                self.assertEqual(table.travel_seconds, expected)
                self.assertEqual(table.trace[-1]["minutes"], elapsed)

    def test_missing_pace_and_malformed_durations_are_rejected_before_voting(self):
        for invalid in [dict(pace="RUN"), dict(seconds=60), dict(minutes=-1),
                        dict(minutes=0, seconds=0), dict(minutes=True), dict(seconds=False)]:
            table = TravelTest()
            table.setUp()
            table.route.update(invalid)
            with self.subTest(invalid=invalid), self.assertRaises(AssertionError):
                table.run_votes({"p2": "CANCEL"}, [dict(table.start, revision=5, seat="p2")])
            self.assertFalse(table.calls)
        self.route.pop("pace")
        with self.assertRaises(AssertionError):
            self.run_votes({"p2": "CANCEL"}, [dict(self.start, revision=5, seat="p2")])
        self.assertFalse(self.calls)

    def test_leaky_handoff_changed_offer_or_early_advance_stops_before_second_vote(self):
        for views in ([dict(self.hidden("p1", 5), words="не публиковать")],
                      [self.hidden("p1", 5), dict(self.offered, minute=12)],
                      [self.hidden("p1", 5), dict(self.offered, activity=dict(self.route, to="Горы"))]):
            with self.subTest(views=views):
                table = TravelTest()
                table.setUp()
                with self.assertRaises(AssertionError):
                    table.run_votes({"p2": "CONFIRM"}, views)
                self.assertEqual(table.choices, ["p2"])


class ClosingProofTests(unittest.TestCase):
    def setUp(self):
        self.check = runpy.run_path(str(Path(__file__).with_name("campaign-spoken-close.py")))["validate"]
        self.words = [{"seat": "p2", "text": "Заберу ключ."}, {"seat": "p1", "text": ""}]
        self.rows = [(31, "p2", "FINALE", {"decision": "PROPOSE"}, [["finale"]]),
                     (32, "p2", "FINALE", {"decision": "SIGN", "words": "Заберу ключ."}, [["base", "active"]]),
                     (33, "p1", "REVEAL", {}, [["base", "phase"]]),
                     (34, "p1", "FINALE", {"decision": "SIGN"}, [["finale", "stage"]])]
        self.entries = [{"decision": {"choice": "PROPOSE"}, "seat": "p2", "revision": 30},
                        {"seat": "p2", "microphoneRevision": 31, "purpose": "SIGN", "review": "EXACT",
                         "recognized": "Заберу ключ.", "recording": 1},
                        {"seat": "p2", "revision": 32, "confirmation": "SIGN", "words": "Заберу ключ."},
                        {"seat": "p1", "revision": 34, "confirmation": "SIGN", "words": ""},
                        {"finaleVoice": {"parts": 1}}]

    def test_earlier_declined_votes_do_not_count_and_silent_signature_needs_no_clip(self):
        prior = [{"seat": "p1", "confirmation": "DECLINE", "revision": 10}]
        self.check(self.rows, self.words, prior + self.entries)

    def test_closing_words_cannot_change_items_or_be_attributed_to_the_other_seat(self):
        self.rows[-1][-1].append(["pack", "item"])
        with self.assertRaises(AssertionError):
            self.check(self.rows, self.words, self.entries)
        self.setUp()
        self.entries[1]["seat"] = "p1"
        with self.assertRaises(AssertionError):
            self.check(self.rows, self.words, self.entries)
        self.setUp()
        self.rows[1][3]["words"] = "Подменено"
        with self.assertRaises(AssertionError):
            self.check(self.rows, self.words, self.entries)


if __name__ == "__main__":
    unittest.main()
