package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ArchitectCommitViewTest {
    @Test
    fun receiptsIncludeOnlyWorldGenerationAndRollbackWithTheirOperation() = withIntegrityConnection { db ->
        val receipts = "SELECT count(*) FROM campaign_architect_commits"
        assertEquals("1", queryTestText(db, receipts))
        val before = db.setSavepoint()
        db.createStatement().use {
            it.executeUpdate(
                "INSERT INTO campaign_events(game_pk,revision,operation,seat_pk,verb_pk,input,delta) " +
                    "SELECT game_pk,2,'edit-2',1,(SELECT verb_pk FROM campaign_verbs WHERE verb='EDIT'),'{}','{}' " +
                    "FROM campaign_identity",
            )
        }
        assertEquals("2", queryTestText(db, receipts))
        val edited = "SELECT status FROM campaign_architect_commits WHERE operation='edit-2' AND revision=2"
        assertEquals("COMMITTED", queryTestText(db, edited))
        db.rollback(before)
        assertEquals("1", queryTestText(db, receipts))
        insertIntegrityEvent(db)
        assertEquals("1", queryTestText(db, receipts))
        val fields = "SELECT count(*) FROM pragma_table_info('campaign_architect_commits') WHERE name IN ('input','delta')"
        assertEquals("0", queryTestText(db, fields))
    }
}
