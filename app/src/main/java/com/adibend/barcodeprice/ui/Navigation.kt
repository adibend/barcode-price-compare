package com.adibend.barcodeprice.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.ui.NavDisplay
import com.adibend.barcodeprice.settings.AppLanguage
import com.adibend.barcodeprice.ui.compare.CompareScreen
import com.adibend.barcodeprice.ui.compare.CompareViewModel
import com.adibend.barcodeprice.ui.history.HistoryScreen

@Composable
fun MainNavigation(
    language: AppLanguage,
    onLanguageChange: (AppLanguage) -> Unit,
    initialBarcode: String? = null,
) {
    val backStack = rememberNavBackStack(Main)
    // One compare view model for the whole activity, so picking an item in
    // History shows it on the main screen.
    val compareViewModel: CompareViewModel = hiltViewModel()
    LaunchedEffect(initialBarcode) { initialBarcode?.let(compareViewModel::lookup) }

    NavDisplay(
        backStack = backStack,
        onBack = { backStack.removeLastOrNull() },
        entryProvider = entryProvider {
            entry<Main> {
                CompareScreen(
                    viewModel = compareViewModel,
                    language = language,
                    onLanguageChange = onLanguageChange,
                    onOpenHistory = { backStack.add(History) },
                )
            }
            entry<History> {
                HistoryScreen(
                    onBack = { backStack.removeLastOrNull() },
                    onSelect = { barcode ->
                        backStack.removeLastOrNull()
                        compareViewModel.lookup(barcode)
                    },
                )
            }
        }
    )
}
