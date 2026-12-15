package com.adibend.barcodeprice.ui.compare

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.adibend.barcodeprice.data.ChainPrice
import com.adibend.barcodeprice.data.ProductPrices
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class CompareScreenTest {

    @get:Rule
    val composeTestRule = createComposeRule()

    @Test
    fun showsCheapestChainAndSaving() {
        val product = ProductPrices(
            barcode = "7290000066318",
            name = "Milk 3% 1L",
            manufacturer = "Tnuva",
            prices = listOf(
                ChainPrice("rami_levy", "רמי לוי Rami Levy", 6.50, 6.90, 4),
                ChainPrice("shufersal", "שופרסל Shufersal", 7.10, 7.10, 6),
            ),
        )
        composeTestRule.setContent {
            CompareScreen(
                state = CompareUiState(loading = false, productCount = 1, chainCount = 2,
                    result = LookupResult.Found(product)),
                onScan = {}, onLookup = {}, onRefresh = {}, onMessageShown = {},
            )
        }
        composeTestRule.onNodeWithText("Milk 3% 1L").assertExists()
        composeTestRule.onNodeWithText("Save up to ₪0.60 by buying at Rami Levy").assertExists()
        composeTestRule.onNodeWithText("₪6.50").assertExists()
    }

    @Test
    fun typedBarcodeIsSearched() {
        var searched = ""
        composeTestRule.setContent {
            CompareScreen(
                state = CompareUiState(loading = false),
                onScan = {}, onLookup = { searched = it }, onRefresh = {}, onMessageShown = {},
            )
        }
        composeTestRule.onNodeWithTag("barcodeInput").performTextInput("7290000066318")
        composeTestRule.onNodeWithText("Search").performClick()
        assertEquals("7290000066318", searched)
    }
}
