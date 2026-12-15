package com.adibend.barcodeprice.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.ui.NavDisplay
import com.adibend.barcodeprice.ui.compare.CompareScreen

@Composable
fun MainNavigation(initialBarcode: String? = null) {
    val backStack = rememberNavBackStack(Main)
    NavDisplay(
        backStack = backStack,
        onBack = { backStack.removeLastOrNull() },
        entryProvider = entryProvider {
            entry<Main> {
                CompareScreen(modifier = Modifier, initialBarcode = initialBarcode)
            }
        }
    )
}
