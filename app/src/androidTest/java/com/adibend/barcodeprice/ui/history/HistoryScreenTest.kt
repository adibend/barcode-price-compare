package com.adibend.barcodeprice.ui.history

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.adibend.barcodeprice.data.history.ScanHistoryEntry
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class HistoryScreenTest {

    @get:Rule
    val composeTestRule = createComposeRule()

    @Test
    fun showsEntriesAndOpensOne() {
        var opened = ""
        composeTestRule.setContent {
            HistoryScreen(
                entries = listOf(
                    ScanHistoryEntry("7290000066318", "Bamba 80g", "אושר עד Osher Ad", 3.90, 5, System.currentTimeMillis()),
                ),
                onBack = {}, onSelect = { opened = it }, onDelete = {}, onClear = {},
            )
        }
        composeTestRule.onNodeWithText("Best: ₪3.90 at Osher Ad").assertExists()
        composeTestRule.onNodeWithText("Bamba 80g").performClick()
        assertEquals("7290000066318", opened)
    }
}
