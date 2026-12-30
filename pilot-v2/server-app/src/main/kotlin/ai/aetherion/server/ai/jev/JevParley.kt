package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.math.BigDecimal

/** Only a locally confirmed petition can be assessed. Never retry or replace the acting GM. */
internal object JevParley : JevScenario {
    override val role = StoryRole.TACTIC

    override fun prepare(scene: ObjectNode): JevAssessment? {
        val question = scene.required("influence")
        val words = publicText(question.path("words")) ?: return null
        val need = publicText(question.path("need")) ?: return null
        return JevAssessment(JevParleyQuestions.batch(words, need)) { answers, advise ->
            val signal = if (relevant(answers)) "REVIEW_NEED" else "ABSTAIN"
            System.err.println("JEV_PARLEY advisory=$advise signal=$signal")
            if (signal == "ABSTAIN") null else JevHint.Need
        }
    }

    private fun relevant(answers: JsonNode): Boolean {
        val scores = JevParleyQuestions.keys.associateWith { noulScore(answers.required(it)) }
        return scores.getValue("leverage") >= BigDecimal("0.80") &&
            scores.getValue("contrary") < BigDecimal("0.30") &&
            scores.getValue("satisfied") < BigDecimal("0.30")
    }
}
